// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Cascadia PLM LLC

/**
 * The list half of this module's access rules: each is the one-query twin of
 * a by-id gate in `@/auth/manufacturing-access`, and the two are registered
 * together there (`registerManufacturingAccess`) so core's shared item
 * predicate (`accessScopeCondition` in `@/db/filters`) and its by-id gate
 * (`requireItemAccess`) draw the boundary in the same place.
 */

import { eq, inArray, sql } from 'drizzle-orm'
import { alias } from 'drizzle-orm/pg-core'
import type { SQL } from 'drizzle-orm'
import { physicalParts } from '@/db/schema/manufacturing'
import { workOrders } from '@/db/schema/work-orders'
import { items } from '@/db/schema/items'

// Aliased so the subqueries below never bind to an outer join of the same
// table: search and report execution both `leftJoin` the item-type table, and
// for itemType 'WorkOrder' / 'PhysicalPart' that table is this one.
const scopedWorkOrders = alias(workOrders, 'wo_scope')
const scopedPhysicalParts = alias(physicalParts, 'pp_scope')
const scopedPartLineage = alias(items, 'pp_lineage')

/**
 * A work order names its program on its own row, so that is the axis.
 *
 * A program-less work order fails closed. It is a data gap, not a row sitting
 * outside every boundary — the ruling `requireWorkOrderAccess` and
 * `WorkOrderService.search` already implement. This is that same rule in the
 * shared item predicate, so the item list and the work-order list can no
 * longer answer one question two ways. Cross-program authority never reaches
 * here (a `null` scope returns before this is built), which is what keeps the
 * orphaned rows visible to the administrator who has to repair them.
 */
export function workOrderAccessScopeCondition(
  accessProgramIds: Array<string>,
): SQL<unknown> {
  return sql`EXISTS (
    SELECT 1 FROM ${workOrders} AS "wo_scope"
    WHERE ${eq(scopedWorkOrders.itemId, items.id)}
      AND ${inArray(scopedWorkOrders.programId, accessProgramIds)}
  )`
}

/**
 * A physical part is an instance of a part, and it is authorized as that
 * part: whoever may reach the lineage may reach the units built from it. A
 * serial number is not a separate thing to authorize.
 *
 * `requirePhysicalPartAccess` draws exactly this boundary for one row —
 * `part_master_id` to `items.master_id` to that item's design — including its
 * exception: a lineage whose rows carry no design, or that has no rows left,
 * is ungated for the same reason a design-less item is.
 *
 * One deliberate divergence, which cannot bite: the by-id gate reads an
 * arbitrary lineage row while this admits on *any* reachable row. They differ
 * only for a lineage split across designs, which the invariant that every
 * version of a part shares its design forbids.
 *
 * Exported so a physical-part list scopes on this expression rather than on a
 * second copy of the rule.
 */
export function physicalPartAccessScopeCondition(
  accessDesignIds: Array<string>,
): SQL<unknown> {
  return sql`EXISTS (
    SELECT 1 FROM ${physicalParts} AS "pp_scope"
    WHERE ${eq(scopedPhysicalParts.itemId, items.id)}
      AND (
        EXISTS (
          SELECT 1 FROM ${items} AS "pp_lineage"
          WHERE ${eq(scopedPartLineage.masterId, scopedPhysicalParts.partMasterId)}
            AND ${inArray(scopedPartLineage.designId, accessDesignIds)}
        )
        OR NOT EXISTS (
          SELECT 1 FROM ${items} AS "pp_lineage"
          WHERE ${eq(scopedPartLineage.masterId, scopedPhysicalParts.partMasterId)}
            AND ${scopedPartLineage.designId} IS NOT NULL
        )
      )
  )`
}
