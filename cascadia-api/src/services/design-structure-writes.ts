// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Cascadia PLM LLC

/**
 * Where a write to a design's structure lands, and whether it may.
 *
 * A structure write names a design and, on a change order or a workspace, the
 * branch it is made on. Everything it touches is then that branch's: a copy it
 * brings in is new content of the branch, and a line it re-points or a part it
 * takes off the top level is the branch's working copy, never the row main
 * reads. The questions are asked here once, for every writer, and all of them
 * before anything is written: they read on the pool, so they run ahead of the
 * transaction. What can change until it opens, a writer of new content asks
 * once more inside it (`holdTarget`).
 */

import { and, eq, inArray } from 'drizzle-orm'
import { BRANCH_TYPES } from '@cascadia/commons/versioning/branch-types'
import { db } from '../db'
import { notDeleted } from '../db/filters'
import { branchItems, itemRelationships, items } from '../db/schema'
import {
  BranchProtectionError,
  ConflictError,
  ItemCheckoutRequiredError,
  NotFoundError,
  ValidationError,
} from '../errors'
import { canEditOnMain } from '../items/branch-protection'
import { holdBranch, holdContent } from '../items/hold-content'
import { ItemRelationshipService } from '../items/services/ItemRelationshipService'
import { ItemService } from '../items/services/ItemService'
import { BranchService } from './BranchService'
import { assertBranchAcceptsNewItems } from './CheckoutService'
import { mainVersions } from './main-version'
import type { TransactionClient } from '../db'
import type { branches } from '../db/schema'
import type { JudgedContent } from '../items/hold-content'

type Client = TransactionClient | typeof db
type ItemRow = typeof items.$inferSelect
type Line = typeof itemRelationships.$inferSelect

export interface StructureTarget {
  designId: string
  branch: typeof branches.$inferSelect
  onMain: boolean
}

/** The branch a structure write is made on: main when none is named. */
export async function resolveStructureTarget(
  designId: string,
  branchId?: string | null,
): Promise<StructureTarget> {
  const branch = branchId
    ? await BranchService.getById(branchId)
    : await BranchService.getMainBranch(designId)
  if (branchId && branch?.designId !== designId) {
    throw new NotFoundError('Branch', branchId)
  }
  if (!branch) {
    throw new ValidationError('Target design has no main branch')
  }
  BranchService.assertNotArchived(branch, 'resolveStructureTarget')
  return { designId, branch, onMain: branch.branchType === BRANCH_TYPES.main }
}

/**
 * Assert new items of these types may be put on the target — what
 * `ItemService.create` asks on main and `CheckoutService.createOnBranch` on a
 * branch, since a copy brought into a design is a new item of it.
 */
export async function assertTakesNewItems(
  target: StructureTarget,
  itemTypes: Iterable<string>,
  tx?: TransactionClient,
): Promise<void> {
  if (!target.onMain) return assertBranchTakesContent(target.branch, tx)
  for (const itemType of new Set(itemTypes)) {
    await requireEditableOnMain(target.designId, { itemType }, tx)
  }
}

/**
 * Assert a branch takes structure it did not have: it is neither archived nor
 * locked, and the scope of the change order it belongs to is open. A
 * cross-design reference asks this as a copy does. On a transaction the
 * change order's workflow is held as it is until that ends.
 */
export async function assertBranchTakesContent(
  branch: typeof branches.$inferSelect,
  tx?: TransactionClient,
): Promise<void> {
  assertBranchOpen(branch)
  await assertBranchAcceptsNewItems(branch, tx)
}

function assertBranchOpen(branch: typeof branches.$inferSelect): void {
  BranchService.assertNotArchived(branch, 'assertBranchOpen')
  if (branch.isLocked) {
    throw new ValidationError(
      `Branch "${branch.name}" is locked: nothing can be added to it or taken off it`,
    )
  }
}

/**
 * The first step of a transaction that writes to the target's structure, once
 * it holds the change order's workflow and the items it is going to touch
 * (`items/hold-content.ts` has the order): ask again whether the target may be written, and takes new items of
 * these types if there are any, and keep the answer true until the end.
 *
 * The change order may have been submitted, released or cancelled since the
 * question was asked on the pool, the branch locked or archived, the first
 * item of the design released. The branch row is locked and, on a change
 * order, its workflow held, so that whatever would change the answer from here
 * on waits for the write and then sees all of it.
 */
export async function holdTarget(
  target: StructureTarget,
  itemTypes: ReadonlyArray<string>,
  tx: TransactionClient,
): Promise<void> {
  const branch = await holdBranch(tx, target.branch.id)
  if (!branch) throw new NotFoundError('Branch', target.branch.id)
  if (target.onMain) BranchService.assertNotArchived(branch, 'holdTarget')
  else assertBranchOpen(branch)
  if (itemTypes.length === 0) return
  await assertTakesNewItems({ ...target, branch }, itemTypes, tx)
}

async function requireEditableOnMain(
  designId: string,
  item: { itemType: string; masterId?: string; state?: string },
  tx?: TransactionClient,
): Promise<void> {
  const onMain = await canEditOnMain({ designId, ...item }, tx)
  if (!onMain.allowed) {
    throw new BranchProtectionError(
      `Cannot change this design's structure on main: ${onMain.reason}`,
      { designId, refusal: onMain.refusal },
    )
  }
}

/** What the target reads for one item's master. */
interface Reading {
  /** The row read there: the branch's own when it has one, else main's. */
  row: ItemRow | null
  /** Main's row; null for a master that is on other branches only. */
  mainRow: ItemRow | null
  /** The branch's own tracking of the master, when it has any. */
  tracked: { changeType: string | null; checkedOutBy: string | null } | null
}

/**
 * What the target reads for each of these masters. One that another branch has
 * added is not read here at all until that branch is merged, and neither is
 * one this branch deletes.
 */
async function readOnTarget(
  target: StructureTarget,
  masterIds: Array<string>,
  client: Client = db,
): Promise<Map<string, Reading>> {
  const readings = new Map<string, Reading>()
  if (masterIds.length === 0) return readings

  const onMain = await mainVersions(target.designId, masterIds, client)
  for (const masterId of masterIds) {
    const mainRow = onMain.get(masterId) ?? null
    readings.set(masterId, { row: mainRow, mainRow, tracked: null })
  }
  if (target.onMain) return readings

  const own = await client
    .select({
      masterId: branchItems.itemMasterId,
      changeType: branchItems.changeType,
      checkedOutBy: branchItems.checkedOutBy,
      item: items,
    })
    .from(branchItems)
    .leftJoin(items, and(eq(items.id, branchItems.currentItemId), notDeleted()))
    .where(
      and(
        eq(branchItems.branchId, target.branch.id),
        inArray(branchItems.itemMasterId, masterIds),
      ),
    )
  for (const { masterId, item, ...tracked } of own) {
    readings.set(masterId, {
      row: tracked.changeType === 'deleted' ? null : item,
      mainRow: onMain.get(masterId) ?? null,
      tracked,
    })
  }
  return readings
}

/**
 * The items among these that the target reads, by master: main's or the
 * branch's own. One another branch has added is not in this structure, and may
 * never be.
 */
export async function itemsOnTarget(
  target: StructureTarget,
  rows: Array<ItemRow>,
  client: Client = db,
): Promise<Map<string, ItemRow>> {
  const masterIds = [...new Set(rows.map((row) => row.masterId))]
  const found = new Map<string, ItemRow>()
  for (const [masterId, { row }] of await readOnTarget(
    target,
    masterIds,
    client,
  )) {
    if (row) found.set(masterId, row)
  }
  return found
}

/**
 * The row a structure edit of `item` writes on the target, once the caller may
 * make it: the ordinary content gate, asked of the branch's working copy when
 * the write is on a branch. A branch that has no copy of the item has nothing
 * of its own to write to, and main's row is not a stand-in for it.
 */
async function requireWritableRow(
  target: StructureTarget,
  item: ItemRow,
  userId: string,
): Promise<JudgedRow> {
  const { row, mainRow, tracked } = (
    await readOnTarget(target, [item.masterId])
  ).get(item.masterId)!
  if (!row || (item.id !== row.id && item.id !== mainRow?.id)) {
    throw new NotFoundError('Item', item.id)
  }

  if (!target.onMain) {
    if (
      !tracked ||
      (tracked.changeType === null && tracked.checkedOutBy !== userId)
    ) {
      throw new ItemCheckoutRequiredError(item.itemNumber, {
        itemId: item.id,
        branchId: target.branch.id,
        branchName: target.branch.name,
      })
    }
    if (tracked.changeType === null) {
      throw new ConflictError(
        `'${item.itemNumber}' has no version of its own on this branch yet, so its structure there is still main's. Check it out on the branch again, then make the change.`,
        { itemId: item.id, branchId: target.branch.id },
      )
    }
  }

  return requireRowEditable(
    target.designId,
    row,
    userId,
    target.onMain ? undefined : target.branch.id,
  )
}

/** A row that may be written, as judged: the write holds it (`holdContent`). */
interface JudgedRow extends JudgedContent {
  item: ItemRow
}

/**
 * `ItemService.requireContentEditable`, for a write that stays on the row. A
 * checkout that has made no copy yet holds main's own row, which main's
 * protection still speaks for.
 */
async function requireRowEditable(
  designId: string,
  row: ItemRow,
  userId: string,
  branchId?: string,
): Promise<JudgedRow> {
  const branch = await ItemService.requireContentEditable(row, userId, {
    branchId,
  })
  if (branch && branch.changeType === null) {
    await requireEditableOnMain(designId, row)
  }
  return { item: row, branch }
}

async function findItem(itemId: string): Promise<ItemRow | null> {
  const [row] = await db
    .select()
    .from(items)
    .where(and(eq(items.id, itemId), notDeleted()))
  return row ?? null
}

/**
 * The BOM line of this design an edit on the target writes, once the caller
 * may make it. On a branch the caller may name main's line, which is the one a
 * structure shows until the parent is checked out: the working copy carries
 * its own, found by what a line is known by, its child's master included. Its
 * parent comes with it, for the write to hold.
 */
export async function requireWritableLine(
  target: StructureTarget,
  lineId: string,
  userId: string,
): Promise<{ line: Line; parent: JudgedContent }> {
  const [named] = await db
    .select({ line: itemRelationships, parent: items })
    .from(itemRelationships)
    .innerJoin(items, eq(itemRelationships.sourceId, items.id))
    .where(
      and(
        eq(itemRelationships.id, lineId),
        eq(itemRelationships.relationshipType, 'BOM'),
        eq(items.designId, target.designId),
        notDeleted(),
      ),
    )
  if (!named) throw new NotFoundError('ItemRelationship', lineId)

  const judged = await requireWritableRow(target, named.parent, userId)
  const { item: parent } = judged
  if (parent.id === named.parent.id) return { line: named.line, parent: judged }

  const lines = await db
    .select({ line: itemRelationships, childMasterId: items.masterId })
    .from(itemRelationships)
    .innerJoin(items, eq(itemRelationships.targetId, items.id))
    .where(
      and(
        inArray(itemRelationships.sourceId, [named.line.sourceId, parent.id]),
        eq(itemRelationships.relationshipType, 'BOM'),
      ),
    )
  const identity = ({ line, childMasterId }: (typeof lines)[number]) =>
    ItemRelationshipService.edgeKey({
      ...line,
      sourceId: parent.id,
      targetId: childMasterId,
    })
  const wanted = lines.find(({ line }) => line.id === lineId)
  const match =
    wanted &&
    lines.find(
      (candidate) =>
        candidate.line.sourceId === parent.id &&
        identity(candidate) === identity(wanted),
    )
  if (!match) {
    throw new ConflictError(
      `The working copy of '${parent.itemNumber}' on this branch no longer has this line. Reload and try again.`,
      { itemId: parent.id, branchId: target.branch.id },
    )
  }
  return { line: match.line, parent: judged }
}

/**
 * Put a part on the top level of its design's structure, or take it off. With
 * no branch named the row written is the one named, so a branch's working copy
 * is still reached by its own id.
 */
export async function setInDesignStructure(
  input: {
    designId: string
    itemId: string
    inDesignStructure: boolean
    branchId?: string | null
  },
  userId: string,
): Promise<void> {
  const item = await findItem(input.itemId)
  if (!item) throw new NotFoundError('Item', input.itemId)
  if (item.designId !== input.designId) {
    throw new ValidationError('Item does not belong to this design')
  }

  const judged = input.branchId
    ? await requireWritableRow(
        await resolveStructureTarget(input.designId, input.branchId),
        item,
        userId,
      )
    : await requireRowEditable(input.designId, item, userId)

  await db.transaction(async (tx) => {
    await holdContent(tx, [judged])
    await tx
      .update(items)
      .set({
        inDesignStructure: input.inDesignStructure,
        modifiedBy: userId,
        modifiedAt: new Date(),
      })
      .where(eq(items.id, judged.item.id))
  })
}
