// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Cascadia PLM LLC

/**
 * The last thing a person reads before a release: which lines of the released
 * structure it takes away. Nothing asks again after this dialog.
 *
 * Run: npx vitest run cascadia-web/src/components/lifecycles/TransitionDialog.test.tsx
 */

import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { act, cleanup, render, screen } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { TransitionDialog } from './TransitionDialog'
import type {
  ReleaseFieldChange,
  ReleaseLineChange,
} from '@cascadia/commons/services/types/conflicts'
import type { LifecycleState } from '@cascadia/commons/lifecycles/types'

const apiFetch = vi.hoisted(() => vi.fn())
vi.mock('@/api/client', () => ({ apiFetch }))

const state = (values: Partial<LifecycleState>): LifecycleState => ({
  id: 'review',
  name: 'Review',
  color: 'gray',
  description: '',
  ...values,
})
const REVIEW = state({})
const RELEASED = state({
  id: 'released',
  name: 'Released',
  isFinal: true,
  finalKind: 'release',
})

describe('confirming a release', () => {
  let lineChanges: Array<ReleaseLineChange> | undefined
  let fieldChanges: Array<ReleaseFieldChange> | undefined
  let hasRestricted: boolean

  beforeEach(() => {
    hasRestricted = false
    apiFetch.mockImplementation(() =>
      Promise.resolve({
        data: {
          canRelease: true,
          validationIssues: [],
          totalItems: 1,
          hasRestricted,
          designs: [
            {
              designId: 'design',
              designName: 'Gearbox',
              items: [
                {
                  itemId: 'assembly',
                  itemNumber: 'ASM-1',
                  currentRevision: 'B',
                  newRevision: 'C',
                  changeType: 'modified',
                  lineChanges,
                  fieldChanges,
                },
              ],
            },
          ],
        },
      }),
    )
  })

  afterEach(() => {
    cleanup()
    vi.clearAllMocks()
  })

  const open = (client = new QueryClient()) =>
    render(
      <QueryClientProvider client={client}>
        <TransitionDialog
          isOpen
          onClose={vi.fn()}
          changeOrderId="order"
          changeOrderNumber="ECO-1"
          currentState={REVIEW}
          availableTransitions={[
            {
              transition: {
                id: 'release',
                name: 'Release',
                fromStateId: REVIEW.id,
                toStateId: RELEASED.id,
              },
              canTransition: true,
              guardResults: [],
            },
          ]}
          allStates={[REVIEW, RELEASED]}
          onConfirm={() => Promise.resolve()}
        />
      </QueryClientProvider>,
    )

  it('names each line it removes or changes, with what main has', async () => {
    lineChanges = [
      { line: 'BOM line BOLT-1 at R1', before: 'quantity 21', after: null },
      {
        line: 'BOM line NUT-1',
        before: 'quantity 2',
        after: 'quantity 9',
      },
    ]
    open()

    const removed = await screen.findByText(/BOLT-1 at R1/)
    expect(removed.textContent).toMatch(/ASM-1/)
    expect(removed.textContent).toMatch(/removed/)
    expect(removed.textContent).toMatch(/quantity 21/)
    const changed = screen.getByText(/NUT-1/)
    expect(changed.textContent).toMatch(/quantity 2\b.*quantity 9/)
    expect(changed.textContent).not.toMatch(/removed/)
  })

  it('lists the lines in the order of their numbers', async () => {
    lineChanges = ['R10', 'R2', 'R1'].map((number) => ({
      line: `BOM line ${number}`,
      before: 'quantity 4',
      after: 'quantity 6',
    }))
    open()

    await screen.findByText(/BOM line R10/)
    expect(
      screen
        .getAllByText(/BOM line/)
        .map((line) => /R\d+/.exec(line.textContent)?.[0]),
    ).toEqual(['R1', 'R2', 'R10'])
  })

  it('leaves the reader where they are when it is asked again', async () => {
    lineChanges = [
      { line: 'BOM line BOLT-1', before: 'quantity 21', after: null },
    ]
    const bringIntoView = vi.spyOn(Element.prototype, 'scrollIntoView')
    const client = new QueryClient()
    open(client)
    await screen.findByText(/BOLT-1/)
    expect(bringIntoView).toHaveBeenCalledTimes(1)

    // Asked again, as when the window comes back into focus
    let answer = (_value: unknown) => {}
    const second = new Promise((resolve) => {
      answer = resolve
    })
    const [first] = apiFetch.mock.results
    apiFetch.mockReturnValue(second)
    act(() => void client.invalidateQueries())
    await vi.waitFor(() => expect(apiFetch).toHaveBeenCalledTimes(2))

    // What was there stays, and cannot be confirmed before it is known to hold
    const confirm = screen.getByRole<HTMLButtonElement>('button', {
      name: 'Confirm Transition',
    })
    await vi.waitFor(() => expect(confirm.disabled).toBe(true))
    expect(screen.getByText(/BOLT-1/)).toBeTruthy()

    await act(async () => answer(await first?.value))
    await vi.waitFor(() => expect(confirm.disabled).toBe(false))
    expect(bringIntoView).toHaveBeenCalledTimes(1)
  })

  it('names each field it changes on main', async () => {
    fieldChanges = [
      { field: 'material', before: 'Steel', after: null },
      { field: 'optionModel', before: null, after: { options: [] } },
    ]
    open()

    const material = await screen.findByText(/Material/)
    expect(material.textContent).toMatch(/ASM-1.*Steel.*empty/)
    expect(screen.getByText(/Option Model/).textContent).toMatch(/ASM-1/)
  })

  it('has nothing to say of a release that takes nothing away', async () => {
    lineChanges = []
    fieldChanges = []
    open()

    await screen.findByText(/ASM-1 B→C/)
    expect(screen.queryByText(/removed/i)).toBeNull()
    expect(screen.queryByTestId('release-restricted-notice')).toBeNull()
  })

  it('does not pass off what the reader may open as all of it', async () => {
    hasRestricted = true
    open()

    await screen.findByText(/ASM-1 B→C/)
    expect(screen.getByTestId('release-restricted-notice')).toBeTruthy()
  })
})
