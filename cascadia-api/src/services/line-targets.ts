// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Cascadia PLM LLC

/**
 * Which version of an item a line may name, once the version it names is gone
 * or was never meant for it.
 *
 * On a change order a line names the branch's own copy of its child, and the
 * release points it at the revision that copy becomes. Two things break that:
 *
 * - The child leaves the change order and the assembly stays. The line then
 *   names main's version, which is what the child is again.
 * - The line names a draft of another branch. Nothing the release does makes
 *   that an item of main, so it is not published: main's assembly would name a
 *   version nobody released, and nobody could open.
 */

import { and, eq, inArray, isNotNull, isNull, like, ne, or } from 'drizzle-orm'
import { alias } from 'drizzle-orm/pg-core'
import { userMetadataOf } from '@cascadia/commons/items/relationships/metadata'
import { db } from '../db'
import {
  branchItems,
  changeOrderAffectedItems,
  changeOrderDesigns,
  itemRelationships,
  items,
} from '../db/schema'
import { ValidationError } from '../errors'
import { carryAffirmation } from '../items/trace-affirmation'
import { RevisionService } from './RevisionService'
import { ThreadCacheService } from './ThreadCacheService'
import { removeLines, rewriteLines } from './first-release'
import { linesOf } from './item-structure'
import { mainVersions } from './main-version'
import type { TransactionClient } from '../db'
import type { ItemLine } from './line-merge'

/** Values per query, well under Postgres's 65,535 bind parameters. */
const LOOKUP_CHUNK = 10_000

// ----------------------------------------------------------------------------
// A copy that leaves its branch
// ----------------------------------------------------------------------------

/** Whether two lines to one child say the same about it. */
const sameValues = ({ row: one }: ItemLine, { row: other }: ItemLine) =>
  Number(one.quantity) === Number(other.quantity) &&
  one.findNumber === other.findNumber &&
  JSON.stringify(userMetadataOf(one.metadata)) ===
    JSON.stringify(userMetadataOf(other.metadata))

/**
 * Point every line that names a branch's working copy at main's version of the
 * item, because the copy is being taken off the branch.
 *
 * The line goes on saying what it said: it only names another version of the
 * same child, which is nobody's edit and is published by no event, as when a
 * release does it. An assembly that lists main's version in the same place
 * already keeps one line of the two. If they differ, somebody has to say which.
 *
 * An item main has since deleted leaves the line at the version the branch
 * started from, for the release to refuse and a person to see.
 */
export async function pointLinesAtMain(args: {
  branch: { id: string; designId: string }
  copy: Pick<
    typeof branchItems.$inferSelect,
    'itemMasterId' | 'currentItemId' | 'baseItemId'
  >
  /** The copy says what main's version says: what was checked against it holds */
  sameContent?: boolean
  userId: string
  tx: TransactionClient
}): Promise<void> {
  const { branch, copy, userId, tx } = args
  const { itemMasterId, currentItemId: copyId, baseItemId } = copy
  if (!copyId || copyId === baseItemId) return
  const naming = await tx
    .select()
    .from(itemRelationships)
    .where(eq(itemRelationships.targetId, copyId))
    .orderBy(itemRelationships.id)
    .for('update')
  if (naming.length === 0) return

  const onMain = await mainVersions(branch.designId, [itemMasterId], tx)
  const targetId = onMain.get(itemMasterId)?.id ?? baseItemId
  if (!targetId || targetId === copyId) return

  const sourceIds = [...new Set(naming.map((line) => line.sourceId))]
  const linesByParent = await linesOf(sourceIds, tx)
  const parents = new Map(
    (
      await tx
        .select({ id: branchItems.currentItemId, itemNumber: items.itemNumber })
        .from(branchItems)
        .innerJoin(items, eq(items.id, branchItems.currentItemId))
        .where(
          and(
            eq(branchItems.branchId, branch.id),
            inArray(branchItems.currentItemId, sourceIds),
          ),
        )
    ).map((parent) => [parent.id, parent.itemNumber]),
  )

  const moved: Array<ItemLine['row']> = []
  const superfluous: Array<ItemLine> = []
  for (const parentId of sourceIds) {
    const lines = linesByParent.get(parentId) ?? []
    for (const line of lines.filter(({ row }) => row.targetId === copyId)) {
      const twin = lines.find(
        (other) => other !== line && other.key === line.key,
      )
      if (!twin) {
        const { metadata, sourceId } = line.row
        moved.push({
          ...line.row,
          targetId,
          metadata: args.sameContent
            ? carryAffirmation(metadata, {
                fromSourceId: sourceId,
                toSourceId: sourceId,
                resolveTarget: (id) => (id === copyId ? targetId : id),
              })
            : metadata,
          modifiedAt: new Date(),
          modifiedBy: userId,
        })
        continue
      }
      // What another branch says is not decided here
      const parent = parents.get(parentId)
      if (parent && !sameValues(line, twin)) {
        throw new ValidationError(
          `${parent} lists ${line.targetNumber} twice in the same place: once as this change order's version and once as main's, and the two lines differ. Remove one of them first`,
        )
      }
      superfluous.push(line)
    }
  }

  await rewriteLines(tx, moved)
  await removeLines(
    tx,
    superfluous.map(({ row }) => row),
    userId,
  )
  ThreadCacheService.invalidateForItemsSoon([...sourceIds, copyId, targetId])
}

// ----------------------------------------------------------------------------
// What a release publishes
// ----------------------------------------------------------------------------

/** A line that would leave an item of main naming something main has not. */
export interface LineToNowhere {
  /** The two items it is about, for whoever has to mend it. */
  message: string
  /** The designs of both ends. */
  designIds: Array<string | null>
}

/**
 * The lines a release would publish whose child is neither on main nor part of
 * the same release.
 *
 * It asks about the versions the release puts on main: the branches' copies,
 * and the drafts it releases where they stand. A line the released revision of
 * an assembly has already is not held against the next one: it is on main, and
 * a release that has nothing to do with it does not wait for its repair.
 */
export async function linesToNowhere(
  changeOrderId: string,
  tx?: TransactionClient,
): Promise<Array<LineToNowhere>> {
  const client = tx ?? db

  // Everything the release brings to main, by the row that will be there
  const onBranches = await client
    .select({
      branchId: branchItems.branchId,
      masterId: branchItems.itemMasterId,
      itemId: branchItems.currentItemId,
      changeType: branchItems.changeType,
    })
    .from(branchItems)
    .innerJoin(
      changeOrderDesigns,
      eq(changeOrderDesigns.branchId, branchItems.branchId),
    )
    .where(
      and(
        eq(changeOrderDesigns.changeOrderId, changeOrderId),
        or(
          ne(changeOrderDesigns.mergeStatus, 'merged'),
          isNull(changeOrderDesigns.mergeStatus),
        ),
        isNotNull(branchItems.changeType),
        isNotNull(branchItems.currentItemId),
      ),
    )
  const listed = await client
    .select({
      masterId: items.masterId,
      itemId: items.id,
      revision: items.revision,
    })
    .from(changeOrderAffectedItems)
    .innerJoin(items, eq(items.id, changeOrderAffectedItems.affectedItemId))
    .where(
      and(
        eq(changeOrderAffectedItems.changeOrderId, changeOrderId),
        eq(changeOrderAffectedItems.changeAction, 'release'),
      ),
    )
  const branched = new Set(onBranches.map((row) => row.masterId))
  /** Published version to the branch it is on, or null for main's own draft. */
  const published = new Map<string, string | null>([
    ...listed
      .filter(
        (row) =>
          !branched.has(row.masterId) &&
          RevisionService.isWorkingRevision(row.revision),
      )
      .map((row) => [row.itemId, null] as const),
    ...onBranches
      .filter((row) => row.changeType !== 'deleted')
      .map((row) => [row.itemId!, row.branchId] as const),
  ])
  /** A line to any version of these is pointed at the released one. */
  const releasedFrom = new Set(
    onBranches
      .filter((row) => row.changeType !== 'deleted')
      .map((row) => `${row.branchId}/${row.masterId}`),
  )

  const parent = alias(items, 'line_parent')
  const child = alias(items, 'line_child')
  const parentIds = [...published.keys()]
  const suspects: Array<{
    line: typeof itemRelationships.$inferSelect
    parent: typeof items.$inferSelect
    child: typeof items.$inferSelect
  }> = []
  for (let i = 0; i < parentIds.length; i += LOOKUP_CHUNK) {
    // Most lines name a current revision, and those are on main for certain
    suspects.push(
      ...(await client
        .select({ line: itemRelationships, parent, child })
        .from(itemRelationships)
        .innerJoin(parent, eq(parent.id, itemRelationships.sourceId))
        .innerJoin(child, eq(child.id, itemRelationships.targetId))
        .where(
          and(
            inArray(
              itemRelationships.sourceId,
              parentIds.slice(i, i + LOOKUP_CHUNK),
            ),
            isNotNull(child.designId),
            or(
              like(child.revision, '-%'),
              eq(child.isCurrent, false),
              eq(child.isDeleted, true),
            ),
          ),
        )
        .orderBy(parent.itemNumber, child.itemNumber)),
    )
  }
  const unknown = suspects.filter(
    ({ line, child: { id, masterId } }) =>
      !published.has(id) &&
      !releasedFrom.has(`${published.get(line.sourceId)}/${masterId}`),
  )
  if (unknown.length === 0) return []

  const holds = async (rows: Array<typeof items.$inferSelect>) => {
    const masters = new Map<string, Set<string>>()
    for (const { designId, masterId } of rows) {
      if (!designId) continue
      masters.set(designId, (masters.get(designId) ?? new Set()).add(masterId))
    }
    const found = new Map<string, typeof items.$inferSelect>()
    for (const [designId, masterIds] of masters) {
      for (const [masterId, item] of await mainVersions(
        designId,
        masterIds,
        client,
      )) {
        found.set(masterId, item)
      }
    }
    return found
  }
  const children = await holds(unknown.map((row) => row.child))
  const stray = unknown.filter(({ child: named }) => {
    const main = children.get(named.masterId)
    // An earlier revision is an item of main, a branch's copy of it is not
    return !main || (main.id !== named.id && /^-./.test(named.revision))
  })
  if (stray.length === 0) return []

  const mains = await holds(stray.map((row) => row.parent))
  const onMain = await linesOf(
    [...mains.values()]
      .filter((main) => !RevisionService.isWorkingRevision(main.revision))
      .map((main) => main.id),
    tx,
  )
  const there = (masterId: string) =>
    onMain.get(mains.get(masterId)?.id ?? '') ?? []
  return stray
    .filter(
      ({ line, parent: { masterId } }) =>
        !there(masterId).some(({ row }) => row.targetId === line.targetId),
    )
    .map(({ line, parent: source, child: target }) => ({
      message:
        `${source.itemNumber} has a ${line.relationshipType} line to a version of ${target.itemNumber} ` +
        'that is neither on main nor part of this change order. Remove that line, and add the item again if main has it',
      designIds: [...new Set([source.designId, target.designId])],
    }))
}

/** Refuse a release that would publish such a line, before it writes anything. */
export async function assertLinesLeadToMain(
  changeOrderId: string,
  tx?: TransactionClient,
): Promise<void> {
  const lines = await linesToNowhere(changeOrderId, tx)
  if (lines.length === 0) return
  const named = lines.slice(0, 10).map(({ message }) => message)
  throw new ValidationError(
    `Cannot release: ${named.join('. ')}${lines.length > named.length ? `. And ${lines.length - named.length} more` : ''}`,
    undefined,
    { operation: 'merge', resource: 'ChangeOrder' },
  )
}
