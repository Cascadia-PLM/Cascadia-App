// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Cascadia PLM LLC

import { cn } from '@/utils'

interface DetailHeaderProps {
  /** The way back to the list: usually a `<Link>` around an icon button. */
  back?: React.ReactNode
  /** A thumbnail or type icon, shown before the title. */
  media?: React.ReactNode
  /** What the item is called here: its number. Rendered as the `<h1>`. */
  title: React.ReactNode
  /** State, context and lock badges, in a row beside the title. */
  badges?: React.ReactNode
  /** One line under the title: revision, name, and other short facts. */
  summary?: React.ReactNode
  /** The item's actions, right-aligned. Put the primary button last. */
  children?: React.ReactNode
  className?: string
}

/**
 * The header band of a detail page (a part, a change order, a design): the
 * item's number as the title with its badges beside it, one summary line
 * beneath, and the actions on the right.
 *
 * The list-page counterpart is `PageHeader`.
 */
export function DetailHeader({
  back,
  media,
  title,
  badges,
  summary,
  children,
  className,
}: DetailHeaderProps) {
  return (
    <div
      className={cn(
        'flex flex-wrap items-start justify-between gap-x-4 gap-y-2',
        className,
      )}
    >
      <div className="flex min-w-0 items-center gap-3">
        {back}
        {media}
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
            <h1 className="text-xl font-semibold text-fg">{title}</h1>
            {badges}
          </div>
          {summary && <p className="mt-0.5 text-sm text-fg-muted">{summary}</p>}
        </div>
      </div>
      {children && (
        <div className="flex flex-wrap items-center gap-2">{children}</div>
      )}
    </div>
  )
}
