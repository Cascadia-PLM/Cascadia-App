// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Cascadia PLM LLC

import { and, eq } from 'drizzle-orm'
import { BRANCH_TYPES } from '@cascadia/commons/versioning/branch-types'
import { db } from '../db'
import { branchItems, branches, items } from '../db/schema'
import { ConflictError, ResourceLockedError, ValidationError } from '../errors'
import type { TransactionClient } from '../db'

/**
 * Whether a branch item may take `mainItemId` in, as a rebase and a pull do.
 *
 * Both rewrite the branch's working copy from a version the caller names by
 * id, so the id is held to what the operation says it takes: the version that
 * the main branch of the branch's design tracks for this same item, now.
 *
 * - Another item, or another design's: `ValidationError`. So is a row of the
 *   main branch itself, where the working copy would be written past the
 *   protection main has.
 * - The same item, but no longer main's version: `ConflictError`. What the
 *   caller compared is out of date, so the comparison has to be made again.
 * - A checkout somebody else holds on the branch item: `ResourceLockedError`,
 *   as every other write to a working copy gives.
 *
 * Asked before either item is read, so a refusal repeats nothing of the
 * version named. On a transaction it also locks the branch row, which is what
 * keeps a checkout from landing between the answer and the write.
 *
 * A branch item or a version that does not exist is left to the caller, which
 * has its own answer for a missing row.
 */
export async function assertMainsCurrentVersion(
  branchItemId: string,
  mainItemId: string,
  userId: string,
  tx?: TransactionClient,
): Promise<void> {
  const client = tx ?? db
  const target = client
    .select({
      itemMasterId: branchItems.itemMasterId,
      checkedOutBy: branchItems.checkedOutBy,
      designId: branches.designId,
      branchType: branches.branchType,
    })
    .from(branchItems)
    .innerJoin(branches, eq(branchItems.branchId, branches.id))
    .where(eq(branchItems.id, branchItemId))
  const branchItem = (
    await (tx ? target.for('update', { of: branchItems }) : target)
  ).at(0)
  if (!branchItem) return

  if (branchItem.branchType === BRANCH_TYPES.main) {
    throw new ValidationError(
      'Main has nothing to take in: a rebase and a pull work on a branch',
    )
  }

  if (branchItem.checkedOutBy && branchItem.checkedOutBy !== userId) {
    throw new ResourceLockedError('Item', 'checked out by another user')
  }

  const onMain = (
    await client
      .select({ currentItemId: branchItems.currentItemId })
      .from(branchItems)
      .innerJoin(branches, eq(branchItems.branchId, branches.id))
      // An item moved to another design leaves its row on main behind
      .innerJoin(
        items,
        and(
          eq(branchItems.currentItemId, items.id),
          eq(items.designId, branches.designId),
        ),
      )
      .where(
        and(
          eq(branches.designId, branchItem.designId),
          eq(branches.branchType, BRANCH_TYPES.main),
          eq(branchItems.itemMasterId, branchItem.itemMasterId),
        ),
      )
  ).at(0)
  if (onMain?.currentItemId === mainItemId) return

  const named = (
    await client
      .select({ masterId: items.masterId, designId: items.designId })
      .from(items)
      .where(eq(items.id, mainItemId))
  ).at(0)
  if (!named) return

  if (
    named.masterId !== branchItem.itemMasterId ||
    named.designId !== branchItem.designId
  ) {
    throw new ValidationError(
      'Only the version of this same item on main can be taken into the branch',
    )
  }
  throw new ConflictError(
    'This is not the version main holds now. Reload the conflicts and compare again.',
  )
}
