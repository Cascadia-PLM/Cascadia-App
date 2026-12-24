// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Cascadia PLM LLC

/**
 * Source typed at a branch is saved to the branch, also when Main is chosen
 * before it was.
 *
 * Run: npx vitest run cascadia-web/src/components/software/SoftwareDetail.test.tsx
 */

import { act, render, screen, waitFor } from '@testing-library/react'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import {
  Outlet,
  RouterProvider,
  createMemoryHistory,
  createRootRoute,
  createRoute,
  createRouter,
} from '@tanstack/react-router'
import { expect, it, vi } from 'vitest'
import { useEffect, useState } from 'react'
import { SoftwareDetail } from './SoftwareDetail'
import type { ReactNode } from 'react'
import type { Software } from '@cascadia/commons/items/types/software'
import { AlertDialogProvider } from '@/hooks/useAlertDialog'
import { ToastProvider } from '@/hooks/useToast'

const MAIN_ROW = 'row-of-main'
const COPY = 'copy-of-the-branch'

const { apiFetch, saved } = vi.hoisted(() => ({
  apiFetch: vi.fn(),
  saved: [] as Array<string>,
}))
vi.mock('@/api/client', () => ({ apiFetch }))
vi.mock('@/components/layout', () => ({
  PageContainer: (props: { children: ReactNode }) => props.children,
}))

/** A stand-in for the editor: text typed in it goes to the row it is at. */
vi.mock('./SourceViewer', () => ({
  SourceViewer: function Viewer(props: {
    itemId: string
    onUnsavedChange?: (hasUnsaved: boolean) => void
  }) {
    const [typed, setTyped] = useState(false)
    const { itemId, onUnsavedChange } = props
    useEffect(() => {
      onUnsavedChange?.(typed)
    }, [typed, onUnsavedChange])
    return typed ? (
      <button
        onClick={() => {
          saved.push(itemId)
          setTyped(false)
        }}
      >
        Save source
      </button>
    ) : (
      <button onClick={() => setTyped(true)}>Type source</button>
    )
  },
}))

const row = (id: string) =>
  ({
    id,
    masterId: 'the-master',
    itemType: 'Software',
    itemNumber: 'SW-1',
    name: id,
    revision: id === COPY ? '-0a1b2c3d' : '-',
    state: 'Draft',
    designId: 'the-design',
    sourceMode: 'internal',
    attributes: {},
  }) as unknown as Software
const ROWS: Record<string, Software> = {
  [COPY]: row(COPY),
  [MAIN_ROW]: row(MAIN_ROW),
}

it('saves unsaved source to the branch’s copy before going on to main’s row', async () => {
  apiFetch.mockImplementation((url: string) =>
    url.includes('at-context')
      ? Promise.resolve({
          data: {
            item: ROWS[MAIN_ROW],
            existsAtContext: true,
            resolvedItemId: MAIN_ROW,
          },
        })
      : Promise.resolve({ data: {} }),
  )
  const root = createRootRoute({ component: Outlet })
  const page = createRoute({
    getParentRoute: () => root,
    path: '/software/$id',
    validateSearch: (search: { branch?: string }) => search,
    component: () => (
      <SoftwareDetail
        software={ROWS[page.useParams().id]}
        onSave={vi.fn()}
        onCancel={vi.fn()}
        activeTab="source"
      />
    ),
  })
  const router = createRouter({
    routeTree: root.addChildren([page]),
    history: createMemoryHistory({
      initialEntries: [`/software/${COPY}?branch=the-branch`],
    }),
  })
  render(
    <QueryClientProvider
      client={
        new QueryClient({ defaultOptions: { queries: { retry: false } } })
      }
    >
      <ToastProvider>
        <AlertDialogProvider>
          <RouterProvider router={router} />
        </AlertDialogProvider>
      </ToastProvider>
    </QueryClientProvider>,
  )
  const press = (name: string) =>
    act(() => screen.getByRole('button', { name }).click())
  await screen.findByRole('button', { name: 'Type source' })
  press('Type source')

  await act(() => router.navigate({ to: '.', search: {} }))
  await waitFor(() =>
    expect(apiFetch).toHaveBeenCalledWith(
      expect.stringContaining('released=true'),
    ),
  )
  await act(() => new Promise((resolve) => setTimeout(resolve, 20)))
  press('Save source')
  expect(saved).toEqual([COPY])
  await waitFor(() =>
    expect(router.state.location.pathname).toBe(`/software/${MAIN_ROW}`),
  )
})
