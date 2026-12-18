// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Cascadia PLM LLC

import { cn } from '@/utils'

interface PageHeaderProps {
  /** The page's name. One per page; rendered as the `<h1>`. */
  title: React.ReactNode
  /** Sits beside the title: a state badge, a version-context badge. */
  badge?: React.ReactNode
  /** The page's actions, right-aligned. Put the primary button last. */
  children?: React.ReactNode
  className?: string
}

/**
 * The one header row every page starts with: title on the left, actions on
 * the right, 40px tall. It deliberately has no subtitle and no count — a list
 * shows its total once, in the pager under the table.
 */
export function PageHeader({
  title,
  badge,
  children,
  className,
}: PageHeaderProps) {
  return (
    <div
      className={cn(
        'flex min-h-10 flex-wrap items-center justify-between gap-x-4 gap-y-2',
        className,
      )}
    >
      <div className="flex min-w-0 items-center gap-3">
        <h1 className="truncate text-xl font-semibold text-fg">{title}</h1>
        {badge}
      </div>
      {children && <div className="flex items-center gap-2">{children}</div>}
    </div>
  )
}
