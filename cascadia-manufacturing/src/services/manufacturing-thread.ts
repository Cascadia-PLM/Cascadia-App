// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Cascadia PLM LLC

/**
 * What this module adds to the digital thread: the `manufacturing` lane (the
 * items of a Manufacturing design, reached over the EBOM → MBOM derivation),
 * the MBOM coverage figure, and the whole `physical` lane — work orders,
 * serialized units and lots, and the material edges between them. Core
 * declares the registries (`services/thread-lanes.ts`) and names none of
 * this.
 */

import { and, eq, inArray, or } from 'drizzle-orm'
import type { ThreadLaneWalk } from '@/services/thread-lanes'
import type { ThreadEdge } from '@cascadia/commons/thread/types'
import { db } from '@/db'
import { notDeleted } from '@/db/filters'
import { itemRelationships, items } from '@/db/schema'
import { physicalParts } from '@/db/schema/manufacturing'
import { workOrders } from '@/db/schema/work-orders'
import {
  MANUFACTURING_DESIGN_TYPE,
  MANUFACTURING_THREAD_DOMAIN,
  PHYSICAL_THREAD_DOMAIN,
} from '@/manufacturing/definitions'
import { EBOM_SOURCE_RELATIONSHIP } from '@/services/MbomService'
import {
  RELATIONSHIP_CONSUMES,
  RELATIONSHIP_PRODUCES,
} from '@/services/WorkOrderMaterialService'
import {
  physicalReachHandlersOf,
  registerThreadCoverage,
  registerThreadDerivation,
  registerThreadDesignType,
  registerThreadItemType,
  registerThreadLane,
} from '@/services/thread-lanes'

/**
 * Synthetic thread edge types (derived from columns, not stored edges):
 * INSTANCE_OF links a PhysicalPart to the Part lineage it instantiates;
 * BUILDS links a WorkOrder to the exact part version it builds.
 */
export const INSTANCE_OF_RELATIONSHIP = 'INSTANCE_OF'
export const BUILDS_RELATIONSHIP = 'BUILDS'

const MATERIAL_EDGE_TYPES = [RELATIONSHIP_CONSUMES, RELATIONSHIP_PRODUCES]

type ItemRow = typeof items.$inferSelect

/** Shared state for one physical-lane walk (the WO ↔ PhysicalPart web). */
interface PhysicalWalkContext {
  walk: ThreadLaneWalk
  /** Instances reached in this walk, for whatever follows on from them */
  physicalPartIds: Set<string>
}

/** Push an edge unless one with the same id is already recorded. */
function pushEdge(ctx: PhysicalWalkContext, edge: ThreadEdge): void {
  ctx.walk.pushEdgeUnique(edge)
}

/**
 * Walk the physical lane (live thread only — physical reality does not
 * time-travel, so a thread at a version context skips it).
 *
 * From a Part focal item: Consumes edges targeting any version row of its
 * lineage (bulk consumption, re-pointed to the focal node so the edge lands
 * on the lineage's representative in this graph) and the lineage's
 * PhysicalParts (linked with synthetic INSTANCE_OF edges), then each
 * instance's producing/consuming work orders. From a WorkOrder or
 * PhysicalPart focal item: both directions, plus a bridge node into the
 * design lanes (the built part / the instantiated part version). What
 * another module keeps on the reached instances follows on from here
 * (`registerPhysicalReach`) — the customer's requirement → lot walk.
 *
 * Depth counts WO↔PhysicalPart hops beyond the focal item's first ring.
 */
async function walkPhysical(walk: ThreadLaneWalk): Promise<void> {
  const { focal, depth } = walk
  const ctx: PhysicalWalkContext = { walk, physicalPartIds: new Set() }

  if (focal.itemType === 'WorkOrder') {
    await addBuiltPartBridge(focal.id, ctx)
    await walkWorkOrder(focal.id, depth, ctx)
  } else if (focal.itemType === 'PhysicalPart') {
    ctx.physicalPartIds.add(focal.id)
    await addInstancePartBridge(focal.id, ctx)
    await walkPhysicalPart(focal.id, depth, ctx)
  } else {
    // Versioned focal item (Part et al.): find its physical footprint.
    const versionRows = await db
      .select({ id: items.id })
      .from(items)
      .where(and(eq(items.masterId, focal.masterId), notDeleted()))
    const versionIds = versionRows.map((v) => v.id)

    // Bulk consumption pins exact part version rows as edge targets.
    if (versionIds.length > 0) {
      const bulkEdges = await db
        .select()
        .from(itemRelationships)
        .where(
          and(
            inArray(itemRelationships.targetId, versionIds),
            eq(itemRelationships.relationshipType, RELATIONSHIP_CONSUMES),
          ),
        )
      for (const rel of bulkEdges) {
        const added = await addPhysicalNode(rel.sourceId, ctx)
        pushEdge(ctx, {
          id: rel.id,
          sourceId: rel.sourceId,
          targetId: focal.id,
          relationshipType: rel.relationshipType,
          domain: 'cross',
          quantity: rel.quantity,
          option: rel.option ?? null,
          derivationMethod: null,
        })
        if (added) await walkWorkOrder(rel.sourceId, depth, ctx)
      }
    }

    // The lineage's physical instances (units and lots)
    const instances = await db
      .select({ itemId: physicalParts.itemId })
      .from(physicalParts)
      .innerJoin(items, eq(items.id, physicalParts.itemId))
      .where(and(eq(physicalParts.partMasterId, focal.masterId), notDeleted()))
    for (const instance of instances) {
      const added = await addPhysicalNode(instance.itemId, ctx)
      pushEdge(ctx, {
        id: `instance-${instance.itemId}-${focal.id}`,
        sourceId: instance.itemId,
        targetId: focal.id,
        relationshipType: INSTANCE_OF_RELATIONSHIP,
        domain: 'cross',
        quantity: null,
        derivationMethod: null,
      })
      if (added) await walkPhysicalPart(instance.itemId, depth, ctx)
    }
  }

  // What another module keeps on the reached instances — qualification
  // evidence, say. The handlers are registered with core, because neither
  // module may import the other.
  if (ctx.physicalPartIds.size > 0) {
    for (const handler of physicalReachHandlersOf()) {
      await handler({
        physicalPartIds: ctx.physicalPartIds,
        requestedDomains: walk.requestedDomains,
        lanes: walk.lanes,
        visitedIds: walk.visitedIds,
        toNode: walk.toNode,
        pushEdgeUnique: walk.pushEdgeUnique,
      })
    }
  }
}

/** Everything a work order consumed and produced, recursing outward. */
async function walkWorkOrder(
  workOrderId: string,
  depth: number,
  ctx: PhysicalWalkContext,
): Promise<void> {
  if (depth <= 0) return

  const materialEdges = await db
    .select()
    .from(itemRelationships)
    .where(
      and(
        eq(itemRelationships.sourceId, workOrderId),
        inArray(itemRelationships.relationshipType, MATERIAL_EDGE_TYPES),
      ),
    )

  for (const rel of materialEdges) {
    if (ctx.walk.relationships.some((r) => r.id === rel.id)) continue

    const [target] = await db
      .select()
      .from(items)
      .where(and(eq(items.id, rel.targetId), notDeleted()))
      .limit(1)
    if (!target) continue

    if (target.itemType === 'PhysicalPart') {
      const added = await addPhysicalNode(target.id, ctx)
      pushEdge(ctx, {
        id: rel.id,
        sourceId: workOrderId,
        targetId: target.id,
        relationshipType: rel.relationshipType,
        domain: 'same',
        quantity: rel.quantity,
        option: rel.option ?? null,
        derivationMethod: null,
      })
      if (added) await walkPhysicalPart(target.id, depth - 1, ctx)
    } else {
      // Bulk line: the target is a pinned part version row. Targets in the
      // focal lineage map onto the focal node; others enter their design
      // lane as pinned-version nodes.
      const isFocalLineage = target.masterId === ctx.walk.focal.masterId
      if (!isFocalLineage) {
        await addDesignNode(target, ctx)
      }
      pushEdge(ctx, {
        id: rel.id,
        sourceId: workOrderId,
        targetId: isFocalLineage ? ctx.walk.focal.id : target.id,
        relationshipType: rel.relationshipType,
        domain: 'cross',
        quantity: rel.quantity,
        option: rel.option ?? null,
        derivationMethod: null,
      })
    }
  }
}

/** Producing and consuming work orders of a physical instance. */
async function walkPhysicalPart(
  physicalPartId: string,
  depth: number,
  ctx: PhysicalWalkContext,
): Promise<void> {
  if (depth <= 0) return

  const woEdges = await db
    .select()
    .from(itemRelationships)
    .where(
      and(
        eq(itemRelationships.targetId, physicalPartId),
        inArray(itemRelationships.relationshipType, MATERIAL_EDGE_TYPES),
      ),
    )

  for (const rel of woEdges) {
    const alreadyRecorded = ctx.walk.relationships.some((r) => r.id === rel.id)
    const added = await addPhysicalNode(rel.sourceId, ctx)
    if (!alreadyRecorded) {
      pushEdge(ctx, {
        id: rel.id,
        sourceId: rel.sourceId,
        targetId: physicalPartId,
        relationshipType: rel.relationshipType,
        domain: 'same',
        quantity: rel.quantity,
        option: rel.option ?? null,
        derivationMethod: null,
      })
    }
    if (added) await walkWorkOrder(rel.sourceId, depth - 1, ctx)
  }
}

/**
 * Add a WorkOrder/PhysicalPart node to the physical lane.
 * Returns true when the node is new (caller may recurse from it).
 */
async function addPhysicalNode(
  itemId: string,
  ctx: PhysicalWalkContext,
): Promise<boolean> {
  const [item] = await db
    .select()
    .from(items)
    .where(and(eq(items.id, itemId), notDeleted()))
    .limit(1)
  if (!item) return false
  if (item.itemType !== 'WorkOrder' && item.itemType !== 'PhysicalPart') {
    return false
  }
  // Track instances for what follows on even when already visited (the
  // focal instance is pre-visited but still carries evidence).
  if (item.itemType === 'PhysicalPart') ctx.physicalPartIds.add(item.id)

  if (ctx.walk.visitedIds.has(item.id)) return false
  ctx.walk.visitedIds.add(item.id)

  ctx.walk.lanes.physical.push({
    id: item.id,
    masterId: item.masterId,
    itemNumber: item.itemNumber,
    name: item.name,
    itemType: item.itemType,
    revision: item.revision,
    state: item.state,
    domain: PHYSICAL_THREAD_DOMAIN,
    designId: null,
    designCode: null,
    designName: null,
    isFocalItem: false,
  })
  return true
}

/** Add a pinned part version row to its design lane (bulk consumption). */
async function addDesignNode(
  item: ItemRow,
  ctx: PhysicalWalkContext,
): Promise<void> {
  if (ctx.walk.visitedIds.has(item.id)) return
  ctx.walk.visitedIds.add(item.id)

  const node = await ctx.walk.toNode(item)
  if (node.domain === 'engineering') {
    ctx.walk.lanes.engineering.push(node)
  } else if (node.domain === MANUFACTURING_THREAD_DOMAIN) {
    ctx.walk.lanes.manufacturing.push(node)
  }
}

/** WorkOrder focal: bridge to the exact part version it builds. */
async function addBuiltPartBridge(
  workOrderId: string,
  ctx: PhysicalWalkContext,
): Promise<void> {
  const [wo] = await db
    .select({ partId: workOrders.partId })
    .from(workOrders)
    .where(eq(workOrders.itemId, workOrderId))
    .limit(1)
  if (!wo?.partId) return

  const [part] = await db
    .select()
    .from(items)
    .where(and(eq(items.id, wo.partId), notDeleted()))
    .limit(1)
  if (!part) return

  await addDesignNode(part, ctx)
  pushEdge(ctx, {
    id: `builds-${workOrderId}-${part.id}`,
    sourceId: workOrderId,
    targetId: part.id,
    relationshipType: BUILDS_RELATIONSHIP,
    domain: 'cross',
    quantity: null,
    derivationMethod: null,
  })
}

/** PhysicalPart focal: bridge to the part version it instantiates. */
async function addInstancePartBridge(
  physicalPartId: string,
  ctx: PhysicalWalkContext,
): Promise<void> {
  const [pp] = await db
    .select({
      partMasterId: physicalParts.partMasterId,
      asBuiltItemId: physicalParts.asBuiltItemId,
    })
    .from(physicalParts)
    .where(eq(physicalParts.itemId, physicalPartId))
    .limit(1)
  if (!pp) return

  // Prefer the as-built pin (exact version); fall back to the lineage's
  // current version for registered-not-yet-produced instances.
  const [part] = pp.asBuiltItemId
    ? await db
        .select()
        .from(items)
        .where(and(eq(items.id, pp.asBuiltItemId), notDeleted()))
        .limit(1)
    : await db
        .select()
        .from(items)
        .where(
          and(
            eq(items.masterId, pp.partMasterId),
            eq(items.itemType, 'Part'),
            eq(items.isCurrent, true),
            notDeleted(),
          ),
        )
        .limit(1)
  if (!part) return

  await addDesignNode(part, ctx)
  pushEdge(ctx, {
    id: `instance-${physicalPartId}-${part.id}`,
    sourceId: physicalPartId,
    targetId: part.id,
    relationshipType: INSTANCE_OF_RELATIONSHIP,
    domain: 'cross',
    quantity: null,
    derivationMethod: null,
  })
}

/**
 * The thread summary's physical count: Consumes/Produces edges touching the
 * item, plus — for a versioned item — the instances of its lineage.
 */
async function countPhysicalLinks(itemId: string): Promise<number> {
  const [item] = await db
    .select({ itemType: items.itemType, masterId: items.masterId })
    .from(items)
    .where(and(eq(items.id, itemId), notDeleted()))
    .limit(1)

  const edgeCount = await db
    .select()
    .from(itemRelationships)
    .where(
      and(
        or(
          eq(itemRelationships.sourceId, itemId),
          eq(itemRelationships.targetId, itemId),
        ),
        inArray(itemRelationships.relationshipType, MATERIAL_EDGE_TYPES),
      ),
    )
    .then((r) => r.length)
  const instanceCount =
    item && item.itemType !== 'WorkOrder' && item.itemType !== 'PhysicalPart'
      ? await db
          .select({ itemId: physicalParts.itemId })
          .from(physicalParts)
          .where(eq(physicalParts.partMasterId, item.masterId))
          .then((r) => r.length)
      : 0
  return edgeCount + instanceCount
}

let done = false

/** Register the module's thread contributions. Idempotent. */
export function registerManufacturingThread(): void {
  if (done) return
  done = true

  // The items of a Manufacturing design sit in the manufacturing lane, and
  // the EBOM → MBOM derivation is what the structure walk follows between
  // the two design lanes: upstream to the engineering original, downstream
  // to what manufacturing derived from it.
  registerThreadDesignType(
    MANUFACTURING_DESIGN_TYPE,
    MANUFACTURING_THREAD_DOMAIN,
  )
  registerThreadDerivation(EBOM_SOURCE_RELATIONSHIP)

  // Design-less operational items are the physical lane, wherever reached.
  registerThreadItemType('WorkOrder', { domain: PHYSICAL_THREAD_DOMAIN })
  registerThreadItemType('PhysicalPart', { domain: PHYSICAL_THREAD_DOMAIN })

  registerThreadLane({
    domain: PHYSICAL_THREAD_DOMAIN,
    liveOnly: true,
    walk: walkPhysical,
    countLinks: (itemId) => countPhysicalLinks(itemId),
  })

  // % of engineering items that have a corresponding manufacturing item
  registerThreadCoverage('mbomCoverage', (lanes, relationships) => {
    if (lanes.engineering.length === 0) return 0
    const engineeringIdsWithMbom = new Set<string>()
    for (const rel of relationships) {
      if (rel.relationshipType === EBOM_SOURCE_RELATIONSHIP) {
        engineeringIdsWithMbom.add(rel.sourceId)
      }
    }
    const coverage =
      (engineeringIdsWithMbom.size / lanes.engineering.length) * 100
    return Math.round(coverage * 10) / 10 // Round to 1 decimal place
  })
}

/** Reset the once-guard. Tests only. */
export function resetManufacturingThread(): void {
  done = false
}
