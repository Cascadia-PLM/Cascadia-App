// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Cascadia PLM LLC

import type { ReleasePreviewItem } from '@/query/options/change-orders'

/** By the numbers people know the items by, so R2 comes before R10. */
const { compare } = new Intl.Collator('en', { numeric: true })

/**
 * The items of a release, and the lines of each, in the order of a parts list.
 *
 * The server lists them as it found them, which is no order at all, and
 * somebody reading thirty lines before signing looks for the one they know.
 */
export function inReadingOrder(
  items: Array<ReleasePreviewItem>,
): Array<ReleasePreviewItem> {
  return [...items]
    .sort((a, b) => compare(a.itemNumber, b.itemNumber))
    .map((item) => ({
      ...item,
      lineChanges: item.lineChanges
        ? [...item.lineChanges].sort((a, b) => compare(a.line, b.line))
        : undefined,
    }))
}
