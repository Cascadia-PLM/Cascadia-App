// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Cascadia PLM LLC

/**
 * What the two add-part dialogs send when parts are copied into a design.
 *
 * A copy brings its whole subtree along, so two requests in flight at once can
 * each be making a copy of the same part, and the server refuses the later one.
 * Several parts are therefore added one after another. And on a change order
 * the reason given for an import has to reach its list of affected items, which
 * is what the reviewers read.
 *
 * About the requests, not the rendering.
 *
 * Run: npx vitest run cascadia-web/src/components/designs/add-part-dialogs.test.tsx
 */

import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import {
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { AddPartToDesignDialog } from './AddPartToDesignDialog'
import type { ReactElement } from 'react'
import { AddPartFromDesignDialog } from '@/components/change-orders/AddPartFromDesignDialog'

const apiFetch = vi.hoisted(() => vi.fn())
vi.mock('@/api/client', () => ({ apiFetch }))
vi.mock('@tanstack/react-router', async (importOriginal) => ({
  ...(await importOriginal<object>()),
  useRouter: () => ({ invalidate: vi.fn() }),
}))
vi.mock('@/hooks/useAlertDialog', () => ({
  useAlertDialog: () => ({ alert: vi.fn(), confirm: vi.fn() }),
}))
vi.mock('@/hooks/useErrorHandler', () => ({
  useErrorHandler: () => ({ handleError: vi.fn(), showWarning: vi.fn() }),
}))

const DESIGN_ID = 'design-1'
const PARTS = ['P-1', 'P-2', 'P-3'].map((itemNumber) => ({
  id: itemNumber,
  itemNumber,
  name: `Part ${itemNumber}`,
  revision: 'A',
  itemType: 'Part',
  state: 'Released',
  designId: 'design-2',
}))

/** The parts copied so far, and how many requests were ever open at once. */
let copies: Array<Record<string, unknown>>
/** The affected items asked for by themselves. */
let affected: Array<Record<string, unknown>>
let open: number
let mostOpen: number

beforeEach(() => {
  copies = []
  affected = []
  open = 0
  mostOpen = 0
  apiFetch.mockReset()
  apiFetch.mockImplementation(async (url: string, init?: RequestInit) => {
    if (url === `/api/v1/designs/${DESIGN_ID}/items` && init?.method) {
      open++
      mostOpen = Math.max(mostOpen, open)
      await new Promise((resolve) => setTimeout(resolve, 10))
      open--
      const copy = JSON.parse(String(init.body)) as Record<string, unknown>
      copies.push(copy)
      return { data: { items: [{ id: `copy of ${String(copy.itemId)}` }] } }
    }
    if (url.endsWith('/affected-items') && init?.method) {
      affected.push(
        ...(JSON.parse(String(init.body)) as { items: typeof affected }).items,
      )
      return { data: { affectedItems: [] } }
    }
    if (url.startsWith('/api/v1/items/search')) {
      return { data: { items: PARTS, results: PARTS, total: PARTS.length } }
    }
    return { data: {} }
  })
})

function show(dialog: ReactElement) {
  render(
    <QueryClientProvider
      client={
        new QueryClient({ defaultOptions: { queries: { retry: false } } })
      }
    >
      {dialog}
    </QueryClientProvider>,
  )
}

/** Tick the box in the row that shows this item number. */
async function pick(itemNumber: string) {
  const cell = await screen.findByText(itemNumber)
  const row = cell.closest('label')!
  fireEvent.click(within(row).getByRole('checkbox'))
}

describe('copying parts into a design', () => {
  it('adds several parts one after another', async () => {
    const onSuccess = vi.fn()
    show(
      <AddPartToDesignDialog
        open
        onOpenChange={vi.fn()}
        designId={DESIGN_ID}
        designCode="D-1"
        designName="Design"
        onSuccess={onSuccess}
      />,
    )
    fireEvent.click(screen.getByTestId('add-part-use-existing'))
    for (const { itemNumber } of PARTS) await pick(itemNumber)
    fireEvent.click(screen.getByRole('button', { name: /^add/i }))

    await waitFor(() => expect(onSuccess).toHaveBeenCalled())
    expect(copies.map((copy) => copy.itemId)).toEqual(PARTS.map((p) => p.id))
    expect(mostOpen).toBe(1)
  })

  it.each([
    ['on the change order’s branch', 'branch-1'],
    ['into a design that has no branch on it yet', undefined],
  ])('keeps the reason for an import %s', async (_where, branchId) => {
    const onSuccess = vi.fn()
    show(
      <AddPartFromDesignDialog
        open
        onOpenChange={vi.fn()}
        designId={DESIGN_ID}
        designName="Library"
        designType="Library"
        changeOrderId="co-1"
        branchId={branchId}
        onSuccess={onSuccess}
      />,
    )
    fireEvent.click(screen.getByRole('button', { name: 'Import from Designs' }))
    fireEvent.change(screen.getByPlaceholderText(/part number or name/), {
      target: { value: 'P-' },
    })
    await pick('P-1')
    fireEvent.click(screen.getByRole('button', { name: /^review/i }))
    fireEvent.change(screen.getByLabelText(/description/i), {
      target: { value: 'For the pilot run' },
    })
    fireEvent.click(screen.getByRole('button', { name: /^import 1 part/i }))

    await waitFor(() => expect(onSuccess).toHaveBeenCalled())
    // Listed by the copy itself where there is a branch, asked for where not
    const listed = branchId ? copies : affected
    expect(listed).toEqual([
      expect.objectContaining({ changeDescription: 'For the pilot run' }),
    ])
  })
})
