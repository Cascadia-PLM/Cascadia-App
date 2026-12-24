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
 *
 * One version can hold the same line twice, naming two versions of the child.
 * Lines are therefore counted and never just looked for: each line of one side
 * stands for at most one line of the other.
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

/** What two lines have in common when nobody changed one into the other. */
const saying = (line: ItemLine) => JSON.stringify([line.key, describe(line)])

/** Whether two lines are the same line, saying the same. */
export const sayTheSame = (one: ItemLine, other: ItemLine): boolean =>
  saying(one) === saying(other)

/** The same lines saying the same things, in whatever order they come. */
function same(one: Array<ItemLine>, other: Array<ItemLine>): boolean {
  if (one.length !== other.length) return false
  const said = other.map(saying).sort()
  return one
    .map(saying)
    .sort()
    .every((line, i) => line === said[i])
}

type LinesByKey = Map<string, Array<ItemLine>>

/** The lines that share what `by` makes of them, together. */
export function grouped(
  lines: Array<ItemLine>,
  by: (line: ItemLine) => string,
): LinesByKey {
  const groups: LinesByKey = new Map()
  for (const line of lines) {
    const name = by(line)
    const group = groups.get(name)
    if (group) group.push(line)
    else groups.set(name, [line])
  }
  return groups
}

const inWords = (lines: Array<ItemLine>) =>
  lines
    .map((line) => describe(line) || 'present')
    .sort()
    .join('; ')

/**
 * The lines of one child, split into the pieces that can be decided apart: the
 * keys of each. What a side removed and what it added are one piece, and two
 * such pieces that share a line are one. Every other line is its own.
 */
function piecesOf(
  base: LinesByKey,
  ours: LinesByKey,
  theirs: LinesByKey,
): Array<Set<string>> {
  const movedBy = (side: LinesByKey) => {
    const removed = [...base.keys()].filter((key) => !side.has(key))
    const added = [...side.keys()].filter((key) => !base.has(key))
    return new Set(
      removed.length > 0 && added.length > 0 ? [...removed, ...added] : [],
    )
  }
  const byUs = movedBy(ours)
  const byThem = movedBy(theirs)
  const pieces = [...byUs].some((key) => byThem.has(key))
    ? [new Set([...byUs, ...byThem])]
    : [byUs, byThem].filter((piece) => piece.size > 0)

  const keys = new Set([base, ours, theirs].flatMap((side) => [...side.keys()]))
  for (const key of keys) {
    if (!byUs.has(key) && !byThem.has(key)) pieces.push(new Set([key]))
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
  // By child once, and by line once within it: a big assembly has thousands
  const allBase = grouped(versions.base, childOf)
  const allOurs = grouped(versions.ours, childOf)
  const allTheirs = grouped(versions.theirs, childOf)
  const children = new Set(
    [allBase, allOurs, allTheirs].flatMap((lines) => [...lines.keys()]),
  )
  const changes: Array<LineChange & { order: string }> = []

  for (const child of children) {
    const ofChild = (lines: LinesByKey) =>
      grouped(lines.get(child) ?? [], (line) => line.key)
    const base = ofChild(allBase)
    const ours = ofChild(allOurs)
    const theirs = ofChild(allTheirs)

    for (const piece of piecesOf(base, ours, theirs)) {
      const inPiece = (lines: LinesByKey) =>
        [...piece].flatMap((key) => lines.get(key) ?? [])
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
  const uses = new Map<string, number>()
  for (const { display } of changes) {
    uses.set(display.fieldName, (uses.get(display.fieldName) ?? 0) + 1)
  }
  return changes
    .sort((one, other) => (one.order < other.order ? -1 : 1))
    .map(({ order: _order, ...change }) => {
      const { fieldName } = change.display
      const [line] = [...change.theirs, ...change.ours]
      return line && uses.get(fieldName) !== 1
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

/** Pair the lines two sides agree on by `by`, each with one other at most. */
function pairOff(
  ours: Array<ItemLine>,
  theirs: Array<ItemLine>,
  by: (line: ItemLine) => string,
) {
  const waiting = grouped(ours, by)
  const pairs: Array<{ our: ItemLine; their: ItemLine }> = []
  const unpaired: Array<ItemLine> = []
  for (const their of theirs) {
    const our = waiting.get(by(their))?.pop()
    if (our) pairs.push({ our, their })
    else unpaired.push(their)
  }
  return { pairs, ours: [...waiting.values()].flat(), theirs: unpaired }
}

/**
 * Make the branch's lines of one change main's. A line both have as it is
 * stays, though its neighbours are exchanged.
 *
 * Lines naming the same version of the child are paired first, whatever they
 * say: to the database they are one row, so where they differ the branch's has
 * to go before main's can come. Only what is left over is looked for under
 * another version.
 */
function exchange({ ours, theirs }: LineChange): LineMergeActions {
  const row = (line: ItemLine) => JSON.stringify([line.key, line.row.targetId])
  const sameRow = pairOff(ours, theirs, row)
  const changed = sameRow.pairs.filter(
    ({ our, their }) => saying(our) !== saying(their),
  )
  const sameLine = pairOff(sameRow.ours, sameRow.theirs, saying)
  return {
    take: [...changed.map(({ their }) => their), ...sameLine.theirs],
    drop: [...changed.map(({ our }) => our), ...sameLine.ours],
  }
}

/** Turn a plan into row changes. Every conflict must have a side. */
export function lineMergeActions(
  changes: Array<LineChange>,
  sideOf: (change: LineChange) => LineMergeSide | null,
): LineMergeActions {
  const exchanges = changes.flatMap((change) => {
    const side = change.conflict ? sideOf(change) : 'theirs'
    if (!side) {
      throw new Error(`No side chosen for ${change.display.fieldName}`)
    }
    return side === 'theirs' ? [exchange(change)] : []
  })
  return {
    take: exchanges.flatMap(({ take }) => take),
    drop: exchanges.flatMap(({ drop }) => drop),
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
