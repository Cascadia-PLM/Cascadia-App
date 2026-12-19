// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Cascadia PLM LLC

import * as React from 'react'
import { cn } from '@/utils'

export interface NativeSelectProps extends Omit<
  React.SelectHTMLAttributes<HTMLSelectElement>,
  'size'
> {
  /** `sm` is the 28px, 12px-text size used inside toolbars and table rows. */
  size?: 'default' | 'sm'
}

/**
 * The browser's own `<select>`, dressed like the other inputs.
 *
 * Use it for a short, fixed list inside a toolbar or a dense editor, where the
 * platform's picker is exactly right and a value may be the empty string. For
 * a form field, a long list or anything that needs search, use `Select` or
 * `SearchableSelect`.
 */
const NativeSelect = React.forwardRef<HTMLSelectElement, NativeSelectProps>(
  ({ className, size = 'default', ...props }, ref) => (
    <select
      ref={ref}
      className={cn(
        'rounded-md border border-border-strong bg-surface text-fg ring-offset-surface',
        'focus:outline-none focus:ring-2 focus:ring-ring focus:ring-offset-2',
        'disabled:cursor-not-allowed disabled:opacity-50',
        size === 'sm' ? 'h-7 px-1.5 text-xs' : 'h-8 px-2 text-sm',
        className,
      )}
      {...props}
    />
  ),
)
NativeSelect.displayName = 'NativeSelect'

export { NativeSelect }
