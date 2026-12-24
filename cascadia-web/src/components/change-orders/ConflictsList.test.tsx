// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Cascadia PLM LLC

/**
 * Settling a line that two change orders both changed, from the Conflicts tab.
 *
 * What the person sees here decides what the release removes, so three things
 * have to hold: every line is told apart and shown as the server wrote it, the
 * answer goes back under the very name the server gave, and an answer the
 * server could not carry out is said to have failed. A dialog that closes on a
 * failure reads as "settled".
 *
 * Run: npx vitest run cascadia-web/src/components/change-orders/ConflictsList.test.tsx
 */

import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import {
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { ConflictsList } from './ConflictsList'
import type { FieldConflict } from '@cascadia/commons/services/types/conflicts'
import type { EnrichedItemConflict } from '@cascadia/commons/services/types/conflict-review'
import { AlertDialogProvider } from '@/hooks/useAlertDialog'

const apiFetch = vi.hoisted(() => vi.fn())
vi.mock('@/api/client', () => ({ apiFetch }))
// A write refreshes the page it was made on, through the router
vi.mock('@tanstack/react-router', async (original) => ({
  ...(await original<object>()),
  useRouter: () => ({ invalidate: () => Promise.resolve() }),
}))

const CONFLICTS = '/api/v1/change-orders/order-b/conflicts'
const RESOLVE = '/api/v1/change-orders/order-b/resolve-conflicts'
const REBASE = '/api/v1/branch-items/branch-item/rebase'

/** Two lines of one child, which only the place they sit in tells apart. */
const LINES: Array<FieldConflict> = [
  {
    fieldName: 'BOM line BOLT-1 at R1',
    baseValue: 'quantity 1',
    ourValue: 'quantity 31',
    theirValue: 'quantity 21',
  },
  {
    fieldName: 'BOM line BOLT-1 at R2',
    baseValue: 'quantity 2',
    ourValue: 'quantity 32',
    theirValue: 'removed',
  },
]

const ASSEMBLY: EnrichedItemConflict = {
  itemMasterId: 'assembly',
  itemNumber: 'ASM-1',
  itemName: 'Assembly',
  conflictType: 'field_conflict',
  severity: 'error',
  ourBranchItemId: 'branch-item',
  ourItemId: 'ours',
  ourRevision: '-',
  ourBranchId: 'branch-b',
  ourBranchName: 'ECO-B',
  theirItemId: 'theirs',
  theirRevision: 'B',
  theirBranchId: 'main',
  theirBranchName: 'main',
  fieldConflicts: LINES,
  suggestedResolution: 'manual',
  isReviewed: false,
  needsReReview: false,
}

describe('settling a line both change orders changed', () => {
  let conflict: EnrichedItemConflict
  /** What the server answers a request to settle something. */
  let answer: () => Promise<unknown>

  beforeEach(() => {
    conflict = ASSEMBLY
    answer = () => Promise.resolve({ data: { success: true, results: [] } })
    apiFetch.mockImplementation((path: string) => {
      if (path === RESOLVE || path === REBASE) return answer()
      if (path !== CONFLICTS) return Promise.reject(new Error(path))
      return Promise.resolve({
        data: {
          hasConflicts: true,
          hasBlockingConflicts: true,
          conflicts: [conflict],
          checkedAt: new Date(0),
          summary: {
            total: 1,
            errors: 1,
            warnings: 0,
            info: 0,
            reviewedWarnings: 0,
            unreviewedWarnings: 0,
          },
        },
      })
    })
  })

  afterEach(() => {
    cleanup()
    vi.clearAllMocks()
  })

  function show(): void {
    render(
      <QueryClientProvider
        client={
          new QueryClient({ defaultOptions: { queries: { retry: false } } })
        }
      >
        <AlertDialogProvider>
          <ConflictsList ecoId="order-b" ecoNumber="ECO-B" />
        </AlertDialogProvider>
      </QueryClientProvider>,
    )
  }

  async function openDialog(): Promise<HTMLElement> {
    show()
    return reopenDialog()
  }

  async function reopenDialog(): Promise<HTMLElement> {
    fireEvent.click(
      await screen.findByRole('button', { name: 'Resolve before releasing' }),
    )
    return screen.findByRole('dialog')
  }

  /** What the server was asked to settle, and how. */
  const sent = (): unknown => {
    const [, init] = apiFetch.mock.calls.find(([path]) => path === RESOLVE)!
    return JSON.parse((init as { body: string }).body)
  }

  const press = (dialog: HTMLElement, name: string, nth = 0) =>
    fireEvent.click(within(dialog).getAllByRole('button', { name })[nth]!)

  const submit = (dialog: HTMLElement) =>
    fireEvent.click(within(dialog).getByRole('button', { name: /^Resolve/ }))

  it('counts a conflict it may not list, and says that it does', async () => {
    apiFetch.mockResolvedValue({
      data: {
        hasConflicts: true,
        hasBlockingConflicts: true,
        conflicts: [],
        checkedAt: new Date(0),
        summary: {
          total: 1,
          errors: 1,
          warnings: 0,
          info: 0,
          reviewedWarnings: 0,
          unreviewedWarnings: 0,
        },
        hasRestricted: true,
      },
    })
    show()

    expect(
      await screen.findByTestId('conflicts-restricted-notice'),
    ).toBeTruthy()
    expect(screen.queryByText(/no conflicts/i)).toBeNull()
  })

  it('shows each line by its own name, with what either side made of it', async () => {
    const dialog = await openDialog()

    for (const line of LINES) {
      expect(within(dialog).getByText(line.fieldName)).toBeTruthy()
      expect(within(dialog).getByText(String(line.ourValue))).toBeTruthy()
      expect(within(dialog).getByText(String(line.theirValue))).toBeTruthy()
    }
  })

  it('sends the choice made for each line under the name it came with', async () => {
    const dialog = await openDialog()
    press(dialog, 'Ours', 0)
    press(dialog, 'Theirs', 1)
    submit(dialog)

    await waitFor(() =>
      expect(apiFetch).toHaveBeenCalledWith(RESOLVE, expect.anything()),
    )
    // And nothing else: a choice for the whole item is one nobody made here
    expect(sent()).toEqual({
      resolutions: [
        {
          itemId: 'assembly',
          fieldResolutions: {
            'BOM line BOLT-1 at R1': 'ours',
            'BOM line BOLT-1 at R2': 'theirs',
          },
        },
      ],
    })
  })

  it('sends a choice made for the whole item, and no other', async () => {
    const dialog = await openDialog()
    press(dialog, 'Ours', 0)
    press(dialog, 'Keep Main Version')
    submit(dialog)

    await waitFor(() =>
      expect(apiFetch).toHaveBeenCalledWith(RESOLVE, expect.anything()),
    )
    expect(sent()).toEqual({
      resolutions: [{ itemId: 'assembly', resolution: 'keep_theirs' }],
    })
  })

  it('asks anew after an answer was carried out', async () => {
    const dialog = await openDialog()
    press(dialog, 'Ours', 0)
    press(dialog, 'Theirs', 1)
    submit(dialog)
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())

    // Main has moved again, and the same lines are in the way once more
    const again = await reopenDialog()
    const resolve = within(again).getByRole('button', { name: /^Resolve/ })
    expect((resolve as HTMLButtonElement).disabled).toBe(true)
  })

  it('offers only the answers that settle it', async () => {
    conflict = { ...ASSEMBLY, settledBy: ['skip'] }
    const dialog = await openDialog()
    const enabled = within(dialog)
      .getAllByRole<HTMLButtonElement>('button')
      .filter((button) => !button.disabled)
      .map((button) => button.textContent)
    expect(enabled).toContain('Skip Item')
    for (const refused of ['Ours', 'Theirs']) {
      expect(enabled).not.toContain(refused)
    }
    expect(enabled.filter((name) => name.startsWith('Keep'))).toEqual([])
  })

  it('says why an item could not be settled, when the answer names one that failed', async () => {
    answer = () =>
      Promise.resolve({
        data: {
          success: false,
          results: [
            {
              itemId: 'assembly',
              resolution: 'keep_theirs',
              success: false,
              error: 'SUB-1 would contain itself',
            },
          ],
        },
      })
    const dialog = await openDialog()
    press(dialog, 'Keep Main Version')
    submit(dialog)

    expect(
      await screen.findAllByText(/SUB-1 would contain itself/),
    ).not.toEqual([])
  })

  it('says why, when the whole request is refused', async () => {
    answer = () =>
      Promise.reject(new Error('The change order is already released'))
    const dialog = await openDialog()
    press(dialog, 'Keep Main Version')
    submit(dialog)

    expect(
      await screen.findAllByText(/The change order is already released/),
    ).not.toEqual([])
  })

  it("says why, when main's changes could not be taken in", async () => {
    conflict = {
      ...ASSEMBLY,
      conflictType: 'concurrent_modification',
      suggestedResolution: 'rebase',
    }
    answer = () => Promise.reject(new Error('Somebody else has it open'))
    show()
    fireEvent.click(
      await screen.findByRole('button', { name: /^Pull latest changes/ }),
    )

    expect(await screen.findAllByText(/Somebody else has it open/)).not.toEqual(
      [],
    )
  })
})
