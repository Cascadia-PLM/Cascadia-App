// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Cascadia PLM LLC
import { useTranslation } from 'react-i18next'
import { lifecycleStateChips_i18n_namespace } from './LifecycleStateChips.i18n'
import { common_i18n_namespace } from '@/i18n/common.i18n'


import { useQuery } from '@tanstack/react-query'
import type { ColumnFiltersState } from '@tanstack/react-table'
import type { ItemFilters } from '@/query'
import { itemCountsQuery, lifecycleByItemTypeQuery } from '@/query'
import { cn } from '@/utils'

interface LifecycleStateChipsProps {
  itemType: string
  /** The list's current filters; counts are scoped to the same rows */
  filters: ItemFilters
  /**
   * Supply counts directly instead of querying (for lists that already hold
   * every row, e.g. the task board). Keys are state IDs.
   */
  counts?: Record<string, number>
  /**
   * The state IDs the list is currently filtered to. Supply together with
   * `onSelectedChange` to make the chips filter the list; without it they are
   * a read-only summary.
   */
  selected?: Array<string>
  onSelectedChange?: (stateIds: Array<string>) => void
}

/**
 * The two halves of wiring the chips to a grid whose `state` column is a
 * multi-select of state IDs: read the selection out of the grid's column
 * filters, and write a new selection back without touching the others.
 */
export function selectedStateIds(
  columnFilters: ColumnFiltersState,
): Array<string> {
  const value = columnFilters.find((filter) => filter.id === 'state')?.value
  if (Array.isArray(value)) return value.map(String)
  return typeof value === 'string' && value ? [value] : []
}

export function withSelectedStateIds(
  columnFilters: ColumnFiltersState,
  stateIds: Array<string>,
): ColumnFiltersState {
  const others = columnFilters.filter((filter) => filter.id !== 'state')
  return stateIds.length > 0
    ? [...others, { id: 'state', value: stateIds }]
    : others
}

const chipBase =
  'inline-flex h-6 items-center gap-1.5 rounded-full border px-2.5 text-xs font-medium whitespace-nowrap'
const chipIdle = 'border-border-strong bg-surface text-fg-secondary'
const chipActive = 'border-accent bg-accent-soft text-accent-fg'

/**
 * The summary row of a list page: one chip per state of the item type's
 * lifecycle that has rows — in the lifecycle's own order, under its own names,
 * however many there are. Nothing here knows what a state is called.
 *
 * Counts come from `/items?countStates=`, where the *client* names the states
 * it wants — which is fine, because it names them from the lifecycle it just
 * loaded, not from code.
 *
 * A state with no rows is left out, unless the list is filtered to it (the
 * chip is then the way back). There is no total: the pager under the table
 * already shows it.
 */
export function LifecycleStateChips({
  itemType,
  filters,
  counts: providedCounts,
  selected = [],
  onSelectedChange,
}: LifecycleStateChipsProps) {
  const { t } = useTranslation(lifecycleStateChips_i18n_namespace)
  const { t: tc } = useTranslation(common_i18n_namespace)
  const { data: lifecycle } = useQuery(lifecycleByItemTypeQuery(itemType))
  const states = lifecycle?.states ?? []
  const stateIds = states.map((s) => s.id)

  const { data: queriedCounts } = useQuery({
    ...itemCountsQuery(filters, stateIds),
    enabled: providedCounts === undefined && stateIds.length > 0,
  })
  const counts = providedCounts ?? queriedCounts

  const shown = states.filter(
    (state) => (counts?.[state.id] ?? 0) > 0 || selected.includes(state.id),
  )
  if (shown.length === 0) return null

  if (!onSelectedChange) {
    return (
      <div className="flex flex-wrap items-center gap-1.5">
        {shown.map((state) => (
          <span key={state.id} className={cn(chipBase, chipIdle)}>
            {state.name}
            <span className="tabular-nums text-fg-muted">
              {counts?.[state.id] ?? 0}
            </span>
          </span>
        ))}
      </div>
    )
  }

  return (
    <div
      className="flex flex-wrap items-center gap-1.5"
      role="group"
      aria-label={t('filterByState')}
    >
      <button
        type="button"
        aria-pressed={selected.length === 0}
        onClick={() => onSelectedChange([])}
        className={cn(
          chipBase,
          'transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring',
          selected.length === 0
            ? chipActive
            : cn(chipIdle, 'hover:bg-surface-muted'),
        )}
      >
        {tc('all')}
      </button>
      {shown.map((state) => {
        const active = selected.includes(state.id)
        return (
          <button
            key={state.id}
            type="button"
            aria-pressed={active}
            onClick={() => onSelectedChange(active ? [] : [state.id])}
            className={cn(
              chipBase,
              'transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring',
              active ? chipActive : cn(chipIdle, 'hover:bg-surface-muted'),
            )}
          >
            {state.name}
            <span
              className={cn(
                'tabular-nums',
                active ? 'text-accent-fg' : 'text-fg-muted',
              )}
            >
              {counts?.[state.id] ?? 0}
            </span>
          </button>
        )
      })}
    </div>
  )
}
