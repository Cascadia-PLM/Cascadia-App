// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Cascadia PLM LLC

/**
 * What a change order that is not completed has put on main already.
 *
 * A release merges its designs one after the other, each in a transaction of
 * its own. When a later one cannot merge, or the server stops in between, the
 * earlier ones stay released while the change order is still open. From then on
 * it can only be completed: cancelled or deleted, its content would be on main
 * and no change order would say why.
 */

import { and, eq, isNotNull } from 'drizzle-orm'
import {
  branchItems,
  changeOrderDesigns,
  changeOrders,
  designs,
} from '../db/schema'
import { MergeConflictError, ValidationError } from '../errors'
import { db } from '../db'
import type { TransactionClient } from '../db'

/** The designs that have merged, by name, and whether the last step ran too. */
async function released(
  changeOrderId: string,
  tx?: TransactionClient,
): Promise<{ designs: Array<string>; toTheEnd: boolean }> {
  const client = tx ?? db
  const merged = await client
    .select({ name: designs.name })
    .from(changeOrderDesigns)
    .innerJoin(designs, eq(designs.id, changeOrderDesigns.designId))
    .where(
      and(
        eq(changeOrderDesigns.changeOrderId, changeOrderId),
        eq(changeOrderDesigns.mergeStatus, 'merged'),
      ),
    )
    .orderBy(designs.name)
  const ended = await client
    .select({ at: changeOrders.implementedAt })
    .from(changeOrders)
    .where(eq(changeOrders.itemId, changeOrderId))
  return {
    designs: merged.map(({ name }) => `"${name}"`),
    toTheEnd: ended.some(({ at }) => at !== null),
  }
}

/** The way on, which is the same wherever the user meets it. */
const COMPLETE_IT =
  'Release the change order again to complete it. If something in another design stops that, move it back to its initial state and settle that there first'

/**
 * Refuse to end a change order without its release once part of it is on main.
 *
 * The caller has to have checked that the user reaches the whole change order,
 * because the message names its designs.
 */
export async function assertNothingReleased(
  changeOrderId: string,
  verb: 'cancel' | 'delete',
  tx?: TransactionClient,
): Promise<void> {
  const { designs: names, toTheEnd } = await released(changeOrderId, tx)
  if (names.length === 0 && !toTheEnd) return
  const what =
    names.length > 0 ? `design ${names.join(', ')} is` : 'its content is'
  throw new ValidationError(
    `Cannot ${verb} this change order: ${what} already released with it. ${COMPLETE_IT}`,
  )
}

/**
 * Refuse to take an item off a change order that has released it: the change
 * order is what says why the item has its revision. An item of a released
 * design that the merge did not carry is not on main yet, and can go.
 */
export async function assertItemNotReleased(
  changeOrderId: string,
  itemMasterId: string,
  mayOpen: (designId: string) => boolean,
  tx?: TransactionClient,
): Promise<void> {
  const holding = await (tx ?? db)
    .select({ designId: designs.id, name: designs.name })
    .from(changeOrderDesigns)
    .innerJoin(designs, eq(designs.id, changeOrderDesigns.designId))
    .innerJoin(
      branchItems,
      and(
        eq(branchItems.branchId, changeOrderDesigns.branchId),
        eq(branchItems.itemMasterId, itemMasterId),
        isNotNull(branchItems.changeType),
      ),
    )
    .where(
      and(
        eq(changeOrderDesigns.changeOrderId, changeOrderId),
        eq(changeOrderDesigns.mergeStatus, 'merged'),
      ),
    )
  const design = holding.find(({ designId }) => mayOpen(designId))
  if (!design) return
  throw new ValidationError(
    `Cannot take this item off the change order: design "${design.name}" is already released with it, and the item with the design. ${COMPLETE_IT}`,
  )
}

/**
 * What a design's merge was refused with, and which designs are released all
 * the same: the user has to know that the change order is half way.
 */
export async function withWhatIsReleased(
  error: unknown,
  changeOrderId: string,
): Promise<unknown> {
  const refused =
    error instanceof MergeConflictError || error instanceof ValidationError
  if (!refused) return error
  const { designs: names } = await released(changeOrderId)
  if (names.length > 0) {
    error.message += `. Design ${names.join(', ')} is already released with this change order. ${COMPLETE_IT}`
  }
  return error
}
