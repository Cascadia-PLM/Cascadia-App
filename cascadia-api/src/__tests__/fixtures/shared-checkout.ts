// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Cascadia PLM LLC

import { db } from '@/db'
import { branchItems } from '@/db/schema'
import { ChangeOrderService } from '@/items/services/ChangeOrderService'

/**
 * A checkout as databases still hold them from before a checkout gave the
 * branch a version of its own: a lock on main's row, tracked as unchanged.
 *
 * No service writes one any more for an item under branch protection. What the
 * services do with the ones that are there is theirs to get right all the
 * same, because an open change order keeps them until it ends.
 */
export async function checkOutShared(
  branchId: string,
  item: { id: string; masterId: string },
  userId: string,
): Promise<void> {
  await db.insert(branchItems).values({
    branchId,
    itemMasterId: item.masterId,
    currentItemId: item.id,
    baseItemId: item.id,
    changeType: null,
    checkedOutBy: userId,
    checkedOutAt: new Date(),
  })
  await ChangeOrderService.registerBranchChange(
    branchId,
    item.masterId,
    item.id,
    userId,
  )
}
