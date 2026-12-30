// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Cascadia PLM LLC

/**
 * The lines and links of a cloned design: which the clone gets, and what each
 * of them names there.
 */

import { and, inArray, notInArray } from 'drizzle-orm'
import { userMetadataOf } from '@cascadia/commons/items/relationships/metadata'
import { db } from '@cascadia/api/db'
import { withSerializableRetry } from '@cascadia/api/db/retry'
import { itemRelationships, items } from '@cascadia/api/db/schema/items'
import { TRACEABILITY_RELATIONSHIP_TYPES } from '@cascadia/api/items/traceability-relationships'
import {
  affirmationOf,
  carryAffirmation,
  isSuspectable,
  withAffirmation,
} from '@cascadia/api/items/trace-affirmation'
import { findForeignDrafts } from '@cascadia/api/services/foreign-drafts'
import { lineKey } from '@cascadia/api/services/item-structure'
import { mainVersions } from '@cascadia/api/services/main-version'
import { RevisionService } from '@cascadia/api/services/RevisionService'
import { threadDerivationTypes } from '@cascadia/api/services/thread-lanes'
import type { TransactionClient } from '@cascadia/api/db'

type ItemRow = typeof items.$inferSelect
type Line = typeof itemRelationships.$inferSelect

/** Lines per statement: some 20 values each. */
const LINES_PER_INSERT = 1000

/** What of an item says which version of it a line in the clone names. */
type NamedItem = Pick<
  ItemRow,
  'id' | 'masterId' | 'designId' | 'itemNumber' | 'revision'
>

/** A line of the source, with the version it names. */
interface SourceLine {
  line: Line
  target: NamedItem & Pick<ItemRow, 'createdAt'>
  /** That version is a change order's or a workspace's, and not main's yet. */
  isTargetForeign: boolean
}

/**
 * The lines these item versions own, with the item each of them names.
 *
 * A version's own lines are its structure, as for `GET /designs/:id/structure`
 * and the release. Whoever makes a version gives it its lines, so one that has
 * none has an empty structure, not one to look for on another version.
 *
 * Not sorted, because the structure page does not sort them either: the order
 * they are read in is the order it lists them in, and the clone's will be read
 * in the order they are written in.
 */
async function getLinesOf(
  tx: TransactionClient,
  sourceItems: ReadonlyArray<Pick<ItemRow, 'id'>>,
): Promise<Array<SourceLine>> {
  const lines = await tx
    .select()
    .from(itemRelationships)
    .where(
      and(
        inArray(
          itemRelationships.sourceId,
          sourceItems.map((item) => item.id),
        ),
        // Where an item comes from is for `usageOf` to say, and nothing that
        // was derived from the source was derived from its clone
        notInArray(itemRelationships.relationshipType, [
          'DerivedFrom',
          ...threadDerivationTypes(),
        ]),
      ),
    )
  const targets = new Map(
    (
      await tx
        .select({
          id: items.id,
          masterId: items.masterId,
          designId: items.designId,
          itemNumber: items.itemNumber,
          createdAt: items.createdAt,
          revision: items.revision,
        })
        .from(items)
        .where(
          inArray(items.id, [...new Set(lines.map((line) => line.targetId))]),
        )
    ).map((target) => [target.id, target]),
  )
  // Nobody protects a test case, so a test link made on a branch hangs off
  // main's own test case, and names the version the branch works on
  const isTrace = (line: Line) =>
    TRACEABILITY_RELATIONSHIP_TYPES.has(line.relationshipType)
  const drafts = await findForeignDrafts(
    lines.filter(isTrace).flatMap((line) => targets.get(line.targetId) ?? []),
    new Set(),
    tx,
  )
  return lines.flatMap((line) => {
    const target = targets.get(line.targetId)
    return target
      ? [
          {
            line,
            target,
            isTargetForeign: isTrace(line) && drafts.has(target.id),
          },
        ]
      : []
  })
}

/** The lines a clone gets. */
export interface LinePlan {
  lines: ReadonlyArray<{
    line: Line
    /** What it names: the version main shows of an item, or another design's. */
    target: NamedItem
  }>
  /** What it does not get, in words. */
  leftOut: Array<string>
  /**
   * The versions named here that are another design's drafts in use, which a
   * first release replaces. Not by `isCurrent`: a draft saved under a checkout
   * on main leaves that on the version nobody uses any more.
   */
  drafts: ReadonlySet<string>
}

/**
 * Which lines the clone gets. `onMain` is what the source's main has a row of,
 * including the items that have moved to another design.
 *
 * One snapshot: a release between two of the reads would show a line as it was
 * before, and what it names as it is after.
 */
export function planLines(
  sourceDesignId: string,
  onMain: ReadonlyArray<NamedItem>,
): Promise<LinePlan> {
  return db.transaction(
    async (tx) => {
      const sourceLines = await getLinesOf(
        tx,
        onMain.filter((item) => item.designId === sourceDesignId),
      )
      const chosen = chooseLines(sourceDesignId, onMain, sourceLines)
      const unreleased = chosen.lines
        .map(({ target }) => target)
        .filter(
          ({ designId, revision }) =>
            designId !== sourceDesignId &&
            RevisionService.isWorkingRevision(revision),
        )
      const inUse = await versionsInUse(tx, unreleased)
      const drafts = unreleased.filter(
        ({ id, masterId }) => inUse.get(masterId) === id,
      )
      return { ...chosen, drafts: new Set(drafts.map(({ id }) => id)) }
    },
    { isolationLevel: 'repeatable read' },
  )
}

/** By master, the version main has of each item, in the design it is in. */
export async function versionsInUse(
  tx: TransactionClient,
  named: ReadonlyArray<Pick<ItemRow, 'masterId' | 'designId'>>,
): Promise<Map<string, string>> {
  const inUse = new Map<string, string>()
  for (const designId of new Set(named.map((item) => item.designId))) {
    if (!designId) continue
    const ofDesign = named.filter((item) => item.designId === designId)
    const onMain = await mainVersions(
      designId,
      ofDesign.map((item) => item.masterId),
      tx,
    )
    for (const { id, masterId } of onMain.values()) inUse.set(masterId, id)
  }
  return inUse
}

function chooseLines(
  sourceDesignId: string,
  onMain: ReadonlyArray<NamedItem>,
  sourceLines: ReadonlyArray<SourceLine>,
): Pick<LinePlan, 'lines' | 'leftOut'> {
  const byId = new Map(onMain.map((item) => [item.id, item]))
  const byMaster = new Map(onMain.map((item) => [item.masterId, item]))
  const leftOut: Array<string> = []
  const leave = ({ line, target }: SourceLine, why: string) => {
    const said = [
      line.relationshipType,
      line.quantity && `quantity ${Number(line.quantity)}`,
      line.findNumber !== null && `find number ${line.findNumber}`,
    ].filter(Boolean)
    leftOut.push(
      `${byId.get(line.sourceId)!.itemNumber} → ${target.itemNumber} (${said.join(', ')}): ${why}`,
    )
  }

  /**
   * By master: a line goes on naming the version it was written against after
   * its child is revised. And by master before by design: an item that has
   * moved leaves its earlier versions, and the lines that name them, in the
   * design it was in. A line to another design's item names what it named.
   */
  const inClone = ({ target }: SourceLine): NamedItem | undefined => {
    const child = byMaster.get(target.masterId)
    const isElsewhere =
      target.designId !== sourceDesignId && child?.designId !== sourceDesignId
    return isElsewhere ? target : child
  }

  // Two that name two versions of one child in one place are one line in the
  // clone: the one that names the version the clone's will, or else the newer
  const placeOf = ({ line }: SourceLine, target: NamedItem) =>
    `${line.sourceId} ${lineKey(target.id, line)}`
  const kept = new Map<string, SourceLine>()
  for (const entry of sourceLines) {
    const target = inClone(entry)
    if (!target || entry.isTargetForeign) continue
    const other = kept.get(placeOf(entry, target))
    const wins =
      !other ||
      entry.target.id === target.id ||
      (other.target.id !== target.id &&
        entry.target.createdAt > other.target.createdAt)
    if (wins) kept.set(placeOf(entry, target), entry)
  }
  const says = ({ line }: SourceLine) =>
    JSON.stringify([
      line.quantity,
      line.findNumber,
      userMetadataOf(line.metadata),
    ])

  const lines: Array<LinePlan['lines'][number]> = []
  for (const entry of sourceLines) {
    const target = inClone(entry)
    if (entry.isTargetForeign) {
      leave(entry, 'names a draft that is not on main')
    } else if (!target) {
      // Deleted, or a draft on a change order. The clone has no copy of it, and
      // a line back into the source design is no substitute.
      leave(entry, `${entry.target.itemNumber} is not on main`)
    } else {
      const keeps = kept.get(placeOf(entry, target))!
      if (keeps === entry) {
        lines.push({ line: entry.line, target })
      } else if (says(keeps) !== says(entry)) {
        leave(
          entry,
          'a second line for the same item, naming an older revision',
        )
      }
    }
  }
  return { lines, leftOut: leftOut.sort() }
}

/**
 * Write the clone's lines, as they were when the job started, whatever has
 * been done to the source's since.
 *
 * But a part of a library, say, can have been released or deleted by now. A
 * first release points the lines that name the draft at the version it makes
 * (`services/first-release.ts`), and so it is done here with the clone's, which
 * it did not find. A line whose item is gone is left out.
 *
 * Serializable, as the release is: of the two at the same moment one starts
 * over, and then sees what the other wrote.
 */
export async function writeLines(
  { lines, drafts }: LinePlan,
  { cloneOf, userId }: { cloneOf: ReadonlyMap<string, string>; userId: string },
): Promise<number> {
  let written = 0
  for (let i = 0; i < lines.length; i += LINES_PER_INSERT) {
    const chunk = lines.slice(i, i + LINES_PER_INSERT)
    const elsewhere = chunk
      .map(({ target }) => target)
      .filter(({ id }) => !cloneOf.has(id))
    written += await withSerializableRetry(
      () =>
        db.transaction(
          async (tx) => {
            const successors = await successorsOf(
              tx,
              elsewhere.filter(({ id }) => drafts.has(id)),
            )
            const inClone = (id: string) =>
              cloneOf.get(id) ?? successors.get(id) ?? id
            const there = new Set(
              (
                await tx
                  .select({ id: items.id })
                  .from(items)
                  .where(
                    inArray(
                      items.id,
                      elsewhere.map((target) => inClone(target.id)),
                    ),
                  )
              ).map(({ id }) => id),
            )
            const values = chunk.flatMap(({ line, target: { id } }) =>
              cloneOf.has(id) || there.has(inClone(id))
                ? [cloneLine(line, id, inClone, userId)]
                : [],
            )
            if (values.length > 0) {
              await tx.insert(itemRelationships).values(values)
            }
            return values.length
          },
          { isolationLevel: 'serializable' },
        ),
      5,
      // Serialization failure, deadlock, and an item deleted under the line
      ['40001', '40P01', '23503'],
    )
  }
  return written
}

/** The version in use now of each of these drafts, wherever it is by now. */
async function successorsOf(
  tx: TransactionClient,
  drafts: ReadonlyArray<NamedItem>,
): Promise<Map<string, string>> {
  const now = await tx
    .select({
      id: items.id,
      masterId: items.masterId,
      designId: items.designId,
    })
    .from(items)
    .where(inArray(items.id, [...new Set(drafts.map(({ id }) => id))]))
  const inUse = await versionsInUse(tx, now)
  return new Map(now.map(({ id, masterId }) => [id, inUse.get(masterId) ?? id]))
}

/**
 * A line of the source as the clone has it. `inClone` is what stands in the
 * clone for a row the source names.
 */
function cloneLine(
  line: Line,
  targetId: string,
  inClone: (id: string) => string,
  userId: string,
): typeof itemRelationships.$inferInsert {
  const sourceId = inClone(line.sourceId)
  // A claim that holds in the source holds in the clone, between the clones of
  // its two ends. One that is suspect stays so: it was checked against a
  // version main has replaced, and goes on naming that. One that records no
  // check counts as checked against what it names.
  const claim =
    isSuspectable(line.relationshipType) && !affirmationOf(line.metadata)
      ? withAffirmation(line.metadata, {
          sourceId: line.sourceId,
          targetId: line.targetId,
          affirmedBy: line.createdBy,
          affirmedAt: line.createdAt.toISOString(),
        })
      : line.metadata
  return {
    sourceId,
    targetId: inClone(targetId),
    relationshipType: line.relationshipType,
    quantity: line.quantity,
    findNumber: line.findNumber,
    referenceDesignator: line.referenceDesignator,
    metadata: carryAffirmation(claim, {
      fromSourceId: line.sourceId,
      toSourceId: sourceId,
      resolveTarget: inClone,
    }),
    option: line.option,
    targetMakeCode: line.targetMakeCode,
    isComposite: line.isComposite,
    isDirected: line.isDirected,
    multiplicityLower: line.multiplicityLower,
    multiplicityUpper: line.multiplicityUpper,
    usageAttributes: line.usageAttributes,
    createdBy: userId,
    modifiedBy: userId,
  }
}
