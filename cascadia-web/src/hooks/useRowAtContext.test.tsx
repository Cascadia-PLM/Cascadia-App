// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Cascadia PLM LLC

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
import { beforeEach, expect, it, vi } from 'vitest'
import { useState } from 'react'
import { useMainRowOfItem } from './useRowAtContext'
import { parseVersionContext } from './useVersionContext'

const { apiFetch } = vi.hoisted(() => ({ apiFetch: vi.fn() }))
vi.mock('@/api/client', () => ({ apiFetch }))

const MAIN_ROW = 'row-of-main'
const COPY = 'copy-of-the-branch'
const NEW_ON_BRANCH = 'item-of-the-branch'

const REVISION: Record<string, string> = {
  [MAIN_ROW]: '-',
  [COPY]: '-0a1b2c3d',
  [NEW_ON_BRANCH]: '-0a1b2c3d',
}

/** What the list waits for before it is shown. */
let listIsReady = Promise.resolve()

beforeEach(() => {
  listIsReady = Promise.resolve()
  apiFetch.mockReset()
  apiFetch.mockImplementation((url: string) =>
    Promise.resolve({
      data: url.includes(NEW_ON_BRANCH)
        ? { item: null, existsAtContext: false }
        : {
            item: { id: MAIN_ROW },
            existsAtContext: true,
            resolvedItemId: MAIN_ROW,
          },
    }),
  )
})

/** A detail page like the real ones: the row its route names, and an editor. */
function open(url: string) {
  const root = createRootRoute({ component: Outlet })
  const list = createRoute({
    getParentRoute: () => root,
    path: '/things',
    loader: () => listIsReady,
  })
  const page = createRoute({
    getParentRoute: () => root,
    path: '/things/$id',
    validateSearch: (search: { branch?: string; tab?: string }) => search,
    component: function Page() {
      const { id } = page.useParams()
      const [isEditing, setIsEditing] = useState(false)
      const leaving = useMainRowOfItem(
        { id, designId: 'the-design', revision: REVISION[id] },
        parseVersionContext(page.useSearch()),
        { stay: isEditing },
      )
      return (
        <>
          <button onClick={() => setIsEditing(!isEditing)}>
            {isEditing ? 'Done' : 'Edit'}
          </button>
          <output>{leaving ? 'leaving' : 'here'}</output>
        </>
      )
    },
  })
  const router = createRouter({
    routeTree: root.addChildren([list, page]),
    history: createMemoryHistory({ initialEntries: ['/things', url] }),
  })
  render(
    <QueryClientProvider client={new QueryClient()}>
      <RouterProvider router={router} />
    </QueryClientProvider>,
  )
  return router
}

const settled = async () => {
  await screen.findByText('here')
  await act(() => Promise.resolve())
}

it('takes main from a branch’s copy to main’s own row, in place of it', async () => {
  const router = open(`/things/${COPY}?tab=history`)
  await waitFor(() =>
    expect(router.state.location.pathname).toBe(`/things/${MAIN_ROW}`),
  )
  await settled()
  expect(router.state.location.search).toEqual({ tab: 'history' })
  expect(apiFetch).toHaveBeenCalledTimes(1)

  act(() => router.history.back())
  await waitFor(() => expect(router.state.location.pathname).toBe('/things'))
})

it('does so when the page is switched from the branch to main, and not before', async () => {
  const router = open(`/things/${COPY}?branch=the-branch`)
  await settled()
  expect(router.state.location.pathname).toBe(`/things/${COPY}`)
  expect(apiFetch).not.toHaveBeenCalled()

  await act(() => router.navigate({ to: '.', search: {} }))
  await waitFor(() =>
    expect(router.state.location.pathname).toBe(`/things/${MAIN_ROW}`),
  )
})

it('does not call back a user who is on the way to another page', async () => {
  let showList = () => {}
  listIsReady = new Promise((resolve) => (showList = resolve))
  let answer = (_: unknown) => {}
  apiFetch.mockReturnValue(new Promise((resolve) => (answer = resolve)))
  const router = open(`/things/${COPY}`)
  await screen.findByText('leaving')

  act(() => void router.navigate({ to: '/things' }))
  // The answer arrives, and reaches the page, before the list does.
  await act(async () => {
    answer({ data: { item: { id: MAIN_ROW }, resolvedItemId: MAIN_ROW } })
    await new Promise((resolve) => setTimeout(resolve, 20))
  })
  showList()
  await waitFor(() => expect(router.state.status).toBe('idle'))
  expect(router.state.location.pathname).toBe('/things')
})

it('leaves a page alone while its form is open', async () => {
  const router = open(`/things/${COPY}?branch=the-branch`)
  await settled()
  act(() => screen.getByRole('button', { name: 'Edit' }).click())
  await act(() => router.navigate({ to: '.', search: {} }))
  await waitFor(() => expect(apiFetch).toHaveBeenCalled())
  await screen.findByText('leaving')
  expect(router.state.location.pathname).toBe(`/things/${COPY}`)

  act(() => screen.getByRole('button', { name: 'Done' }).click())
  await waitFor(() =>
    expect(router.state.location.pathname).toBe(`/things/${MAIN_ROW}`),
  )
})

it('stays on an item that main does not have, and asks once', async () => {
  const router = open(`/things/${NEW_ON_BRANCH}`)
  await waitFor(() => expect(apiFetch).toHaveBeenCalled())
  await settled()
  expect(router.state.location.pathname).toBe(`/things/${NEW_ON_BRANCH}`)
  expect(apiFetch).toHaveBeenCalledTimes(1)
})

it('asks nothing about a row that is main’s', async () => {
  open(`/things/${MAIN_ROW}`)
  await settled()
  expect(apiFetch).not.toHaveBeenCalled()
})
