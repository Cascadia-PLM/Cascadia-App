// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Cascadia PLM LLC

import type { ReleasePreviewItem } from '@/query/options/change-orders'
import { formatConflictName } from '@/components/change-orders/conflict-name'

const ID = /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i

/**
 * A value short enough to read in a list; null for one that is not, and for the
 * id of another record, which says nothing to a person.
 */
function short(value: unknown): string | null {
  if (value === null || value === undefined || value === '') return 'empty'
  if (typeof value === 'object') return null
  const text = String(value)
  return ID.test(text) ? null : text
}

/**
 * The fields the release changes, against what main says now. A version that
 * was started before main's was edited shows here what it would undo.
 */
export function ReleaseFieldChanges({
  items,
}: {
  items: Array<ReleasePreviewItem>
}) {
  const changes = items.flatMap((item) =>
    (item.fieldChanges ?? []).map((change) => ({ item, change })),
  )
  if (changes.length === 0) return null

  return (
    <div className="mt-1">
      <span className="font-medium">Fields changed on main:</span>
      <ul className="ml-4 list-disc break-words">
        {changes.map(({ item, change }) => {
          const [before, after] = [short(change.before), short(change.after)]
          return (
            <li key={`${item.itemNumber} ${change.field}`}>
              {item.itemNumber}: {formatConflictName(change.field)}
              {before !== null && after !== null && `, ${before} → ${after}`}
            </li>
          )
        })}
      </ul>
    </div>
  )
}
