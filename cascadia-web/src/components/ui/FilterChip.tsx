// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Cascadia PLM LLC

import * as React from 'react'
import { cn } from '@/utils'

export interface FilterChipProps extends React.ButtonHTMLAttributes<HTMLButtonElement> {
  /** Whether this chip's value is part of the current filter. */
  selected: boolean
}

/**
 * A pill that toggles one value of a filter on or off — the type filters above
 * the graph views. For a lifecycle-state filter use `LifecycleStateChips`.
 */
export const FilterChip = React.forwardRef<HTMLButtonElement, FilterChipProps>(
  ({ selected, className, disabled, ...props }, ref) => (
    <button
      ref={ref}
      type="button"
      aria-pressed={selected}
      disabled={disabled}
      className={cn(
        'rounded-full border px-3 py-1 text-xs transition-colors',
        'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring',
        selected
          ? 'border-accent bg-accent-soft text-accent-fg'
          : 'border-border-strong bg-surface-muted text-fg-muted',
        disabled
          ? 'cursor-not-allowed opacity-50'
          : 'cursor-pointer hover:border-accent',
        className,
      )}
      {...props}
    />
  ),
)
FilterChip.displayName = 'FilterChip'
