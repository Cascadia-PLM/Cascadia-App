// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Cascadia PLM LLC

import { act, renderHook, waitFor } from '@testing-library/react'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { beforeEach, expect, it, vi } from 'vitest'
import { useEditLock } from './useEditLock'
import type { ReactNode } from 'react'

const { apiFetch } = vi.hoisted(() => ({ apiFetch: vi.fn() }))
vi.mock('@/api/client', () => ({ apiFetch }))

const MAIN_ROW = 'row-of-main'
const BRANCH_ROW = 'row-of-the-branch'
const me = { id: 'me', name: 'Me', email: 'me@example.com' }

/** What the server holds: which row the branch shows, and who has the lock. */
let server: { row: string; holder: typeof me | null }

beforeEach(() => {
  server = { row: MAIN_ROW, holder: null }
  apiFetch.mockReset()
  apiFetch.mockImplementation((url: string) => {
    if (url.endsWith('/checkout') && !url.includes('?')) {
      server = { row: BRANCH_ROW, holder: me }
      return Promise.resolve({
        data: { branchItem: { currentItemId: server.row } },
      })
    }
    if (url.endsWith('/cancel-checkout')) {
      server = { row: MAIN_ROW, holder: null }
      return Promise.resolve({ data: { currentItemId: server.row } })
    }
    return Promise.resolve({
      data: {
        status: {
          isCheckedOut: server.holder !== null,
          ...(server.holder ? { checkedOutBy: server.holder } : {}),
        },
      },
    })
  })
})

function open(client: QueryClient, itemId: string) {
  const wrapper = ({ children }: { children: ReactNode }) => (
    <QueryClientProvider client={client}>{children}</QueryClientProvider>
  )
  return renderHook(
    (props: { itemId: string }) =>
      useEditLock({
        itemId: props.itemId,
        context: { type: 'branch', branchId: 'the-branch' },
        editContext: null,
        currentUserId: me.id,
      }),
    { wrapper, initialProps: { itemId } },
  )
}

it('answers with the row to edit, and the page that opens it holds the lock', async () => {
  const view = open(new QueryClient(), MAIN_ROW)

  let row = ''
  await act(async () => {
    row = await view.result.current.acquire()
  })
  expect(row).toBe(BRANCH_ROW)

  // No moment at which the page of that row offers no editing
  view.rerender({ itemId: row })
  expect(view.result.current.heldByMe).toBe(true)
})

it('answers with the row the branch shows after a cancel', async () => {
  server = { row: BRANCH_ROW, holder: me }
  const view = open(new QueryClient(), BRANCH_ROW)
  await waitFor(() => expect(view.result.current.heldByMe).toBe(true))

  let row: string | undefined
  await act(async () => {
    row = await view.result.current.cancel()
  })
  expect(row).toBe(MAIN_ROW)
  view.rerender({ itemId: row! })
  expect(view.result.current.heldByMe).toBe(false)
  expect(view.result.current.lockedByOther).toBe(false)
})
