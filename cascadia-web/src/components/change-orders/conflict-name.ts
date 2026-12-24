// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Cascadia PLM LLC

/** Columns whose name says how the content is stored and not what it is. */
const LABELS = new Map([['manifestId', 'Source files']])

/**
 * How the thing two branches disagree about reads in a list.
 *
 * Most are columns, `partType`, and get their words spaced out. One with a
 * space in it is a phrase already, `BOM line BOLT-10 at R1` or
 * `File Bracket.STEP`.
 */
export function formatConflictName(name: string): string {
  const label = LABELS.get(name)
  if (label) return label
  if (name.includes(' ')) return name
  return name
    .replace(/([A-Z])/g, ' $1')
    .replace(/^./, (first) => first.toUpperCase())
    .trim()
}
