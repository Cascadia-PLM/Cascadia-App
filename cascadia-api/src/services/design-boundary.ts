// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Cascadia PLM LLC

/**
 * A branch holds the items of its own design, and nothing else.
 *
 * A merge releases a branch's rows onto the main of the branch's design, and
 * a change order's reach is read off the designs it changes. Both are only
 * true while no row on a branch tracks an item of another design, so every
 * writer of `branch_items` asks here first. An item of a second design goes on
 * the change order's branch *of that design*, which
 * `ChangeOrderService.addAffectedItem` creates.
 *
 * There is no exception for an item that belongs to no design: such an item
 * has no main, so there is nothing for a branch of it to be merged into.
 */

import { and, eq, inArray, isNull, ne, or } from 'drizzle-orm'
import { BRANCH_TYPES } from '@cascadia/commons/versioning/branch-types'
import { db } from '../db'
import {
  branchItems,
  branches,
  changeOrderAffectedItems,
  changeOrderDesigns,
  items,
} from '../db/schema'
import { ValidationError } from '../errors'
import type { TransactionClient } from '../db'

type Client = TransactionClient | typeof db

/**
 * Both versions a branch row names. A release writes to each: it publishes the
 * current one, and retires or replaces the one it was based on.
 */
const trackedByBranchItem = or(
  eq(items.id, branchItems.currentItemId),
  eq(items.id, branchItems.baseItemId),
)

/**
 * Refuse an item the branch may not track. `designId` is the item's own.
 *
 * The message does not name the item: the caller may be someone who cannot
 * open it.
 */
export function assertItemOfBranchDesign(
  branch: { designId: string },
  designId: string | null | undefined,
): void {
  if (designId === branch.designId) return
  throw new ValidationError(
    'This item belongs to another design than the branch. A branch only holds items of its own design.',
  )
}

/**
 * The rows on these branches that track an item of another design. No service
 * writes one; a database from an earlier version may still hold some.
 */
export async function findForeignBranchItems(
  branchIds: Array<string>,
  options: { itemMasterId?: string } = {},
  client: Client = db,
): Promise<
  Array<{ branchId: string; branchType: string; itemMasterId: string }>
> {
  if (branchIds.length === 0) return []
  return client
    .selectDistinct({
      branchId: branchItems.branchId,
      branchType: branches.branchType,
      itemMasterId: branchItems.itemMasterId,
    })
    .from(branchItems)
    .innerJoin(branches, eq(branchItems.branchId, branches.id))
    .innerJoin(items, trackedByBranchItem)
    .where(
      and(
        inArray(branchItems.branchId, branchIds),
        options.itemMasterId
          ? eq(branchItems.itemMasterId, options.itemMasterId)
          : undefined,
        or(isNull(items.designId), ne(items.designId, branches.designId)),
      ),
    )
}

/** What a release, and the preview of one, says about such a row. */
export const FOREIGN_BRANCH_ITEM =
  'The branch holds an item of another design, which cannot be changed from here. Remove it from the change order, or cancel the change order.'

/** The same of a workspace, whose owner is the one to put it right. */
const FOREIGN_WORKSPACE_ITEM =
  'The workspace holds an item of another design, which cannot be changed from here. Remove it from the workspace, or delete the workspace. The item itself is not touched.'

/**
 * Refuse to act on branches that already hold an item of another design —
 * all of their rows, or the one row of `itemMasterId`.
 */
export async function assertBranchHoldsOwnItems(
  branchIds: Array<string>,
  options: { itemMasterId?: string } = {},
  client: Client = db,
): Promise<void> {
  const foreign = await findForeignBranchItems(branchIds, options, client)
  const first = foreign.at(0)
  if (!first) return
  throw new ValidationError(
    first.branchType === BRANCH_TYPES.workspace
      ? FOREIGN_WORKSPACE_ITEM
      : FOREIGN_BRANCH_ITEM,
  )
}

/**
 * Every design a change order changes: the ones it links, those of the items
 * on its branches, and those of the items it lists as affected.
 *
 * The three are the same set for a change order built through the services.
 * They are read separately because the links are what a change order *says* it
 * touches, and whoever submits or releases it has to reach what it does.
 */
export async function designsChangedBy(
  changeOrderId: string,
): Promise<{ linked: Array<string>; all: Array<string> }> {
  const linked = (
    await db
      .selectDistinct({ designId: changeOrderDesigns.designId })
      .from(changeOrderDesigns)
      .where(eq(changeOrderDesigns.changeOrderId, changeOrderId))
  ).map((row) => row.designId)

  const held = await db
    .selectDistinct({ designId: items.designId })
    .from(changeOrderDesigns)
    .innerJoin(
      branchItems,
      eq(branchItems.branchId, changeOrderDesigns.branchId),
    )
    .innerJoin(items, trackedByBranchItem)
    .where(eq(changeOrderDesigns.changeOrderId, changeOrderId))

  const affected = await db
    .selectDistinct({ designId: items.designId })
    .from(changeOrderAffectedItems)
    .innerJoin(items, eq(changeOrderAffectedItems.affectedItemId, items.id))
    .where(eq(changeOrderAffectedItems.changeOrderId, changeOrderId))

  const all = new Set(linked)
  for (const { designId } of [...held, ...affected]) {
    if (designId) all.add(designId)
  }
  return { linked, all: [...all] }
}
