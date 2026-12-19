// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Cascadia PLM LLC

import { forwardRef } from 'react'
import type { HTMLAttributes } from 'react'
import { cn } from '@/utils'

export interface BadgeProps extends HTMLAttributes<HTMLDivElement> {
  variant?:
    | 'default'
    | 'secondary'
    | 'destructive'
    | 'outline'
    | 'plain'
    | 'success'
    | 'warning'
}

const Badge = forwardRef<HTMLDivElement, BadgeProps>(
  ({ className, variant = 'default', ...props }, ref) => {
    const variants = {
      default: 'bg-accent text-on-accent hover:bg-accent-hover',
      secondary: 'bg-surface-strong text-fg hover:bg-surface-stronger',
      destructive: 'bg-danger text-on-accent hover:bg-danger-hover',
      outline: 'border border-border-strong text-fg-secondary',
      // No colours of its own, for a badge whose className brings them. Any
      // other variant's colours would compete with those by stylesheet order.
      plain: '',
      success: 'bg-success text-on-accent hover:bg-success-hover',
      warning: 'bg-warning text-on-accent hover:bg-warning-hover',
    }

    return (
      <div
        ref={ref}
        className={cn(
          'inline-flex items-center rounded-full px-2.5 py-0.5 text-xs font-semibold transition-colors focus:outline-none focus:ring-2 focus:ring-ring focus:ring-offset-2',
          variants[variant],
          className,
        )}
        {...props}
      />
    )
  },
)

Badge.displayName = 'Badge'

export { Badge }
