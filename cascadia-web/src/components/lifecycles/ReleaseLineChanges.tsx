// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Cascadia PLM LLC

import type { ReleasePreviewItem } from '@/query/options/change-orders'

/**
 * What the release takes away from the structure main has now. Said line by
 * line: that an assembly gets a new revision does not say it loses a part.
 */
export function ReleaseLineChanges({
  items,
}: {
  items: Array<ReleasePreviewItem>
}) {
  const changes = items.flatMap((item) =>
    (item.lineChanges ?? []).map((change) => ({ item, change })),
  )
  if (changes.length === 0) return null

  return (
    <div className="mt-1">
      <span className="font-medium">
        Lines removed from or changed on main:
      </span>
      <ul className="ml-4 list-disc break-words">
        {changes.map(({ item, change }) => (
          <li key={`${item.itemNumber} ${change.line}`}>
            {item.itemNumber}: {change.line},{' '}
            {change.after === null
              ? `removed (was ${change.before})`
              : `${change.before} → ${change.after}`}
          </li>
        ))}
      </ul>
    </div>
  )
}
