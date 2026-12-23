// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Cascadia PLM LLC

/**
 * The three-way merge of one item's relationship lines: what a branch has to
 * take in when main released the item meanwhile. The sibling of
 * `vault/services/file-merge.ts`, for the other thing that hangs off an item
 * *version* and shows on no column of it.
 *
 * Two lines of two versions are the same line when they agree on what the
 * unique index tells lines apart by, with the child's *master* in place of its
 * version: type, child, option condition, execution and, on a BOM line, the
 * reference designators. A line that only names another version of its child
 * has not been changed by anybody.
 *
 * Designators, option and execution can be edited too, and the edited line then
 * has another identity: one line gone and one more there. Compared line by line,
 * R1 moved to R2 on main and to R3 on the branch would be two additions beside
 * one agreed removal, and the assembly would end up with both. So what a side
 * removed of one child and what it added of the same child is one change, and
 * two such changes are one question as soon as they share a line.
 */

import {
  normalizeReferenceDesignator,
  referenceDesignatorKey,
} from '@cascadia/commons/types/bom'
import { formatOptionText } from '@cascadia/commons/types/variants'
import { userMetadataOf } from '@cascadia/commons/items/relationships/metadata'
import type {
  FieldConflict,
  ReleaseLineChange,
} from '@cascadia/commons/services/types/conflicts'
import type { itemRelationships } from '../db/schema'

export type RelationshipRow = typeof itemRelationships.$inferSelect

/** One relationship line of an item version, with the item it names. */
export interface ItemLine {
  row: RelationshipRow
  /** Which line it is, whichever version of the child it names. */
  key: string
  targetMasterId: string
  targetNumber: string
}

export type LineMergeSide = 'ours' | 'theirs'

/** One line, or one group of re-identified lines, that main changed. */
export interface LineChange {
  /** Both sides changed it, so somebody has to choose. */
  conflict: boolean
  /** How it reads in a conflict list, and the name a resolution goes by. */
  display: FieldConflict
  /** The branch's lines of it. */
  ours: Array<ItemLine>
  /** Main's lines of it. */
  theirs: Array<ItemLine>
}

/** What to do to the branch's rows, worked out from a plan and its choices. */
export interface LineMergeActions {
  /** Main's lines to copy in. */
  take: Array<ItemLine>
  /** The branch's lines that main's stand in for, or that main removed. */
  drop: Array<ItemLine>
}

/** The child a line is about, and in what role: every line of it is a sibling. */
export const childOf = (line: ItemLine) =>
  `${line.row.relationshipType}\u0000${line.targetMasterId}`

/** Where on its parent a line sits, as far as that tells it from another. */
function placeOf({ row }: ItemLine): string {
  const at = referenceDesignatorKey(
    row.relationshipType,
    row.referenceDesignator,
  )
  return [
    at && `at ${at}`,
    row.option && `if ${formatOptionText(row.option)}`,
    row.targetMakeCode && `as ${row.targetMakeCode}`,
  ]
    .filter(Boolean)
    .join(' ')
}

/**
 * Everything a line says, in words. It is also what two lines are compared by,
 * so a difference that makes a conflict is one the reader is shown, and no two
 * answers read alike.
 *
 * What the row records about itself is left out: its dates and authors, the
 * designs its two ends are in, and a trace link's affirmation, which is a
 * review of the claim and not part of it.
 */
function describe({ row }: ItemLine): string {
  const metadata = userMetadataOf(row.metadata)
  const designator = normalizeReferenceDesignator(row.referenceDesignator)
  return [
    // A decimal column: the same quantity can be written with or without zeros
    row.quantity !== null && `quantity ${Number(row.quantity)}`,
    designator && `at ${designator}`,
    row.option && `if ${formatOptionText(row.option)}`,
    row.targetMakeCode && `as ${row.targetMakeCode}`,
    row.findNumber !== null && `find number ${row.findNumber}`,
    // As Postgres hands it back, a `jsonb` document has one key order
    metadata && `metadata ${JSON.stringify(metadata)}`,
    row.isComposite === true && 'composite',
    row.isDirected === false && 'undirected',
    ((row.multiplicityLower ?? 1) !== 1 || row.multiplicityUpper !== null) &&
      `multiplicity ${row.multiplicityLower ?? 1}..${row.multiplicityUpper ?? '*'}`,
    row.usageAttributes &&
      `usage attributes ${JSON.stringify(row.usageAttributes)}`,
    row.derivationMethod && `derivation ${row.derivationMethod}`,
    row.derivationNotes &&
      `derivation notes ${JSON.stringify(row.derivationNotes)}`,
  ]
    .filter(Boolean)
    .join(', ')
}

/** The same lines saying the same things, in whatever order they come. */
function same(one: Array<ItemLine>, other: Array<ItemLine>): boolean {
  const said = (lines: Array<ItemLine>) =>
    JSON.stringify(lines.map((line) => [line.key, describe(line)]).sort())
  return said(one) === said(other)
}

const inWords = (lines: Array<ItemLine>) =>
  lines
    .map((line) => describe(line) || 'present')
    .sort()
    .join('; ')

/**
 * The lines of one child, split into the pieces that can be decided apart.
 * What a side removed and what it added are one piece, and pieces that share a
 * line are one.
 */
function piecesOf(
  base: Set<string>,
  sides: Array<Set<string>>,
): Array<Set<string>> {
  let pieces = [...new Set([base, ...sides].flatMap((keys) => [...keys]))].map(
    (key) => new Set([key]),
  )
  for (const side of sides) {
    const removed = [...base].filter((key) => !side.has(key))
    const added = [...side].filter((key) => !base.has(key))
    if (removed.length === 0 || added.length === 0) continue
    const moved = [...removed, ...added]
    const touched = pieces.filter((piece) =>
      moved.some((key) => piece.has(key)),
    )
    pieces = [
      ...pieces.filter((piece) => !touched.includes(piece)),
      new Set(touched.flatMap((piece) => [...piece])),
    ]
  }
  return pieces
}

/**
 * Compare the lines of three versions of one item: what main changed since the
 * base, and where the branch changed the same.
 */
export function planLineMerge(versions: {
  /** The version the branch was based on. */
  base: Array<ItemLine>
  /** The branch's working copy. */
  ours: Array<ItemLine>
  /** Main's current version. */
  theirs: Array<ItemLine>
}): Array<LineChange> {
  const { base, ours, theirs } = versions
  const changes: Array<LineChange & { order: string }> = []

  for (const child of new Set([...theirs, ...ours, ...base].map(childOf))) {
    const ofChild = (lines: Array<ItemLine>) =>
      lines.filter((line) => childOf(line) === child)
    const keysOf = (lines: Array<ItemLine>) =>
      new Set(ofChild(lines).map((line) => line.key))

    for (const piece of piecesOf(keysOf(base), [
      keysOf(ours),
      keysOf(theirs),
    ])) {
      const inPiece = (lines: Array<ItemLine>) =>
        ofChild(lines).filter((line) => piece.has(line.key))
      const before = inPiece(base)
      const our = inPiece(ours)
      const their = inPiece(theirs)
      if (same(before, their) || same(our, their)) continue

      const named = before.length > 0 ? before : [...their, ...our]
      const { row, targetNumber } = named[0]!
      const places = [...new Set(named.map(placeOf))].filter(Boolean).sort()
      const had = (lines: Array<ItemLine>) =>
        lines.length > 0 ? inWords(lines) : before.length > 0 ? 'removed' : null
      changes.push({
        conflict: !same(before, our),
        display: {
          fieldName:
            `${row.relationshipType} ${row.relationshipType === 'BOM' ? 'line' : 'link'} ` +
            [targetNumber, places.join(', ')].filter(Boolean).join(' '),
          baseValue: before.length > 0 ? inWords(before) : null,
          ourValue: had(our),
          theirValue: had(their),
          lineItemMasterId: named[0]!.targetMasterId,
        },
        ours: our,
        theirs: their,
        order: [...piece].sort()[0]!,
      })
    }
  }

  // The name is what an answer goes by. Two children can share an item number,
  // one of them from another design, so those are told apart by the item.
  const names = changes.map(({ display }) => display.fieldName)
  const isShared = (name: string) =>
    names.indexOf(name) !== names.lastIndexOf(name)
  return changes
    .sort((one, other) => (one.order < other.order ? -1 : 1))
    .map(({ order: _order, ...change }) => {
      const { fieldName } = change.display
      const [line] = [...change.theirs, ...change.ours]
      return line && isShared(fieldName)
        ? {
            ...change,
            display: {
              ...change.display,
              fieldName: `${fieldName} (item ${line.targetMasterId.slice(0, 8)})`,
            },
          }
        : change
    })
}

/** Turn a plan into row changes. Every conflict must have a side. */
export function lineMergeActions(
  changes: Array<LineChange>,
  sideOf: (change: LineChange) => LineMergeSide | null,
): LineMergeActions {
  const decided = changes.map((change) => {
    const side = change.conflict ? sideOf(change) : 'theirs'
    if (!side) {
      throw new Error(`No side chosen for ${change.display.fieldName}`)
    }
    return { change, side }
  })
  // A line both have as it is stays, though its neighbours are exchanged
  const without = (lines: Array<ItemLine>, others: Array<ItemLine>) =>
    lines.filter((line) => !others.some((other) => same([line], [other])))
  const mains = decided
    .filter(({ side }) => side === 'theirs')
    .map(({ change }) => change)
  return {
    take: mains.flatMap(({ ours, theirs }) => without(theirs, ours)),
    drop: mains.flatMap(({ ours, theirs }) => without(ours, theirs)),
  }
}

/**
 * What releasing `after` would take away from `before`, main's version now: the
 * lines it removes, and those it changes. A line it adds is not one of them.
 */
export function linesLost(
  before: Array<ItemLine>,
  after: Array<ItemLine>,
): Array<ReleaseLineChange> {
  return planLineMerge({ base: before, ours: before, theirs: after }).flatMap(
    ({ display, theirs }) =>
      typeof display.baseValue === 'string'
        ? [
            {
              line: display.fieldName,
              before: display.baseValue,
              after: theirs.length > 0 ? inWords(theirs) : null,
              lineItemMasterId: display.lineItemMasterId,
            },
          ]
        : [],
  )
}
