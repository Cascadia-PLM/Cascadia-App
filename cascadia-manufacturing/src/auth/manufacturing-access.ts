// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Cascadia PLM LLC

/**
 * Who may reach a work order or a physical instance.
 *
 * Neither carries a `designId` — they are not versioned and belong to no
 * design — so core's design arm would pass both vacuously. Each names its
 * boundary on its own row instead, and that rule is registered with core
 * (`registerItemAccessRule`) in two halves that must not drift: the by-id
 * gate here, and its one-query twin in `@/db/manufacturing-filters`.
 *
 * Registering is what covers the generic `/items/:id` sub-routes —
 * transition, lock, relationships, files, checkout — and the AI tool
 * handlers, which all reach these types through `requireItemAccess` and no
 * other function. Until they were dispatched there, a work order or a
 * physical instance was gated by authentication alone on every one of those
 * surfaces while the item list and both typed routers refused the same rows.
 */

import { eq } from 'drizzle-orm'
import { AccessControlService } from '@/auth/AccessControlService'
import { requireDesignAccess } from '@/auth/access'
import { registerItemAccessRule } from '@/auth/item-access-rules'
import { db } from '@/db'
import { items } from '@/db/schema/items'
import { physicalParts } from '@/db/schema/manufacturing'
import {
  physicalPartAccessScopeCondition,
  workOrderAccessScopeCondition,
} from '@/db/manufacturing-filters'
import { workOrders } from '@/db/schema/work-orders'
import { NotFoundError, PermissionDeniedError } from '@/errors'

/**
 * Assert the caller may reach a work order.
 *
 * A work order carries no `designId` — it is not versioned and belongs to no
 * design — so `requireItemAccess` would pass it vacuously. It names its
 * program directly instead, which is the axis the work-order list already
 * scopes on, so this is that same rule for one row.
 *
 * A program-less work order is reachable by cross-program authority alone —
 * the rule `requireChangeOrderAccess` applies to a link-less ECO, for the same
 * reason. A row with no program is a data gap, not a row that sits outside
 * every boundary: this is the only instance-level gate the work-order routes
 * have, and it covers the traveler, sign-off, material consumption and
 * production, so "no program" must not mean "everyone may write it". Creation
 * now derives the program from the part being built
 * (`WorkOrderService.create`), and administrators keep reach precisely so they
 * can open and repair the rows that predate that.
 *
 * Throws `NotFoundError` when the `work_orders` row is missing, so an `items`
 * row of the type without one answers 404 rather than passing; the two-table
 * pattern makes that unreachable.
 */
export async function requireWorkOrderAccess(
  userId: string,
  workOrderItemId: string,
): Promise<typeof workOrders.$inferSelect> {
  const [workOrder] = await db
    .select()
    .from(workOrders)
    .where(eq(workOrders.itemId, workOrderItemId))
    .limit(1)
  if (!workOrder) throw new NotFoundError('Work order', workOrderItemId)

  const allowed = workOrder.programId
    ? await AccessControlService.canAccessProgram(userId, workOrder.programId)
    : await AccessControlService.hasCrossProgramAccess(userId)
  if (!allowed) throw new PermissionDeniedError('work order', 'read')

  return workOrder
}

/**
 * Assert the caller may reach a physical instance.
 *
 * Like a work order, a physical part carries no `designId` of its own. What it
 * does carry is `partMasterId`: the lineage of the part it is an instance of.
 * That part is in a design, and whoever may reach the part may reach its
 * units — the serial number is not a separate thing to be authorized, it is
 * this part, built.
 *
 * Any row of the lineage answers the question: every version of a part shares
 * its design. An instance whose part has no design, or whose lineage has no
 * rows left, is ungated for the same reason a design-less item is.
 */
export async function requirePhysicalPartAccess(
  userId: string,
  physicalPartItemId: string,
): Promise<typeof physicalParts.$inferSelect> {
  const [physicalPart] = await db
    .select()
    .from(physicalParts)
    .where(eq(physicalParts.itemId, physicalPartItemId))
    .limit(1)
  if (!physicalPart) {
    throw new NotFoundError('Physical part', physicalPartItemId)
  }

  const partVersion = await db.query.items.findFirst({
    where: eq(items.masterId, physicalPart.partMasterId),
  })
  if (partVersion?.designId) {
    await requireDesignAccess(userId, partVersion.designId)
  }

  return physicalPart
}

let done = false

/**
 * Hand both rules to core. Data layer: the rows exist whether or not the
 * deployment runs the module's surface, and an unregistered type falls
 * through to the design arm, which passes a design-less row to everyone.
 */
export function registerManufacturingAccess(): void {
  if (done) return
  done = true

  registerItemAccessRule('WorkOrder', {
    require: async (userId, itemId) => {
      await requireWorkOrderAccess(userId, itemId)
    },
    scope: ({ programIds }) => workOrderAccessScopeCondition(programIds),
  })
  registerItemAccessRule('PhysicalPart', {
    require: async (userId, itemId) => {
      await requirePhysicalPartAccess(userId, itemId)
    },
    scope: ({ designIds }) => physicalPartAccessScopeCondition(designIds),
  })
}
