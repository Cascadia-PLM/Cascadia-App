// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Cascadia PLM LLC

import { eq } from 'drizzle-orm'
import type { Part } from '@cascadia/commons/items/types/part'
import { db } from '@/db'
import { takeFirst } from '@/db/take-first'
import { items } from '@/db/schema'
import { ChangeOrderService } from '@/items/services/ChangeOrderService'
import { ItemService } from '@/items/services/ItemService'
import { BranchService } from '@/services/BranchService'

/**
 * A draft saved under a checkout on main, as databases still hold it from
 * before such a save changed the draft itself: a second row beside it, under
 * the working revision of the branch `main`, which main tracks from then on.
 * What named the draft goes on naming the first row.
 */
export async function saveBesideDraft(
  itemId: string,
  /** What the save changed; none, for one that changed nothing. */
  description: string | undefined,
  userId: string,
): Promise<string> {
  const draft = takeFirst(
    await db.select().from(items).where(eq(items.id, itemId)),
  )
  const main = await BranchService.getMainBranch(draft.designId!)
  const { workingCopy } = await ChangeOrderService.createRevisionWorkingCopy(
    draft,
    main!.id,
    userId,
  )
  if (description !== undefined) {
    await ItemService.update<Part>(workingCopy.id, { description }, userId)
  }
  return workingCopy.id
}
