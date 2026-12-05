// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Cascadia PLM LLC

/**
 * The physical domain of the item relationship graph: work orders and
 * physical parts, bridged to the parts they build and instantiate.
 *
 * Two gaps the stored-edge walk cannot cover, and this fills both through
 * `@/services/graph-contributions`:
 *
 *  - derived links — `physical_parts.partMasterId` and `work_orders.partId`
 *    are columns, not relationships;
 *  - stored `Consumes` / `Produces` edges, which pin an exact part *version
 *    row* other than the one the graph renders for the lineage.
 */

import { and, eq, inArray } from 'drizzle-orm'
import type {
  GraphDerivedEdge,
  GraphLevel,
} from '@/services/graph-contributions'
import { db } from '@/db'
import { notDeleted } from '@/db/filters'
import { items } from '@/db/schema/items'
import { physicalParts } from '@/db/schema/manufacturing'
import { workOrders } from '@/db/schema/work-orders'
import {
  registerGraphEdgeSource,
  registerGraphPinnedSourceEdgeTypes,
} from '@/services/graph-contributions'

/**
 * Synthetic physical-domain edge types derived from columns rather than
 * stored relationships. They are emitted in top-down display direction —
 * part → instance and part → work order — so the physical domain hangs below
 * the design domains and expanding a part downstream reveals it.
 */
const GRAPH_INSTANCE_OF = 'INSTANCE_OF'
const GRAPH_BUILDS = 'BUILDS'

/** Stored physical edges this module writes; a WO is always the source. */
const PHYSICAL_STORED_TYPES = ['Consumes', 'Produces']

function byItemId<T extends { itemId: string }>(a: T, b: T): number {
  return a.itemId < b.itemId ? -1 : a.itemId > b.itemId ? 1 : 0
}

async function derivePhysicalEdges(
  level: GraphLevel,
): Promise<Map<string, Array<GraphDerivedEdge>>> {
  const { direction, typeAllowed } = level
  const edges = new Map<string, Array<GraphDerivedEdge>>()
  const emit = (
    itemId: string,
    sourceId: string,
    targetId: string,
    relationshipType: string,
  ) => {
    const list = edges.get(itemId) ?? []
    list.push({ sourceId, targetId, relationshipType })
    edges.set(itemId, list)
  }

  // ---- Up: from a work order or an instance to the part ----
  const walkUp = direction !== 'outgoing'
  const woItemIds = walkUp
    ? level.items.filter((i) => i.itemType === 'WorkOrder').map((i) => i.id)
    : []
  const woRows =
    woItemIds.length > 0 && typeAllowed(GRAPH_BUILDS)
      ? await db
          .select({ itemId: workOrders.itemId, partId: workOrders.partId })
          .from(workOrders)
          .where(inArray(workOrders.itemId, woItemIds))
      : []
  const woPartByItem = new Map(woRows.map((r) => [r.itemId, r.partId]))

  const ppItemIds = walkUp
    ? level.items.filter((i) => i.itemType === 'PhysicalPart').map((i) => i.id)
    : []
  const ppRows =
    ppItemIds.length > 0 && typeAllowed(GRAPH_INSTANCE_OF)
      ? await db
          .select({
            itemId: physicalParts.itemId,
            partMasterId: physicalParts.partMasterId,
            asBuiltItemId: physicalParts.asBuiltItemId,
          })
          .from(physicalParts)
          .where(inArray(physicalParts.itemId, ppItemIds))
      : []
  const ppByItem = new Map(ppRows.map((r) => [r.itemId, r]))
  // The as-built pin when recorded (and not deleted — a deleted as-built row
  // yields no edge, it does not fall back), else the lineage's current
  // version.
  const asBuiltIds = ppRows
    .map((r) => r.asBuiltItemId)
    .filter((id): id is string => id !== null)
  const asBuiltRows =
    asBuiltIds.length > 0
      ? await db
          .select({ id: items.id })
          .from(items)
          .where(and(inArray(items.id, asBuiltIds), notDeleted()))
      : []
  const liveAsBuilt = new Set(asBuiltRows.map((r) => r.id))
  const fallbackMasterIds = [
    ...new Set(
      ppRows.filter((r) => !r.asBuiltItemId).map((r) => r.partMasterId),
    ),
  ]
  const currentPartRows =
    fallbackMasterIds.length > 0
      ? await db
          .select({ id: items.id, masterId: items.masterId })
          .from(items)
          .where(
            and(
              inArray(items.masterId, fallbackMasterIds),
              eq(items.itemType, 'Part'),
              eq(items.isCurrent, true),
              notDeleted(),
            ),
          )
      : []
  currentPartRows.sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0))
  const currentPartByMaster = new Map<string, string>()
  for (const row of currentPartRows) {
    if (row.masterId && !currentPartByMaster.has(row.masterId)) {
      currentPartByMaster.set(row.masterId, row.id)
    }
  }

  // ---- Down: physical instances and building work orders of the Parts ----
  const partItems = level.items.filter(
    (i) => i.itemType === 'Part' && i.masterId !== null,
  )
  const walkDown = direction !== 'incoming' && partItems.length > 0
  const partMasterIds = walkDown
    ? [...new Set(partItems.map((i) => i.masterId as string))]
    : []
  const instanceRows =
    partMasterIds.length > 0 && typeAllowed(GRAPH_INSTANCE_OF)
      ? await db
          .select({
            itemId: physicalParts.itemId,
            partMasterId: physicalParts.partMasterId,
          })
          .from(physicalParts)
          .innerJoin(items, eq(items.id, physicalParts.itemId))
          .where(
            and(
              inArray(physicalParts.partMasterId, partMasterIds),
              notDeleted(),
            ),
          )
      : []
  instanceRows.sort(byItemId)
  const instancesByMaster = new Map<string, Array<string>>()
  for (const row of instanceRows) {
    const list = instancesByMaster.get(row.partMasterId) ?? []
    list.push(row.itemId)
    instancesByMaster.set(row.partMasterId, list)
  }
  const partLineageIds = walkDown
    ? [...new Set(partItems.flatMap((i) => [...i.lineageIds]))]
    : []
  const buildingWoRows =
    partLineageIds.length > 0 && typeAllowed(GRAPH_BUILDS)
      ? await db
          .select({ itemId: workOrders.itemId, partId: workOrders.partId })
          .from(workOrders)
          .innerJoin(items, eq(items.id, workOrders.itemId))
          .where(and(inArray(workOrders.partId, partLineageIds), notDeleted()))
      : []
  buildingWoRows.sort(byItemId)
  const buildingWosByPartVersion = new Map<string, Array<string>>()
  for (const row of buildingWoRows) {
    if (!row.partId) continue
    const list = buildingWosByPartVersion.get(row.partId) ?? []
    list.push(row.itemId)
    buildingWosByPartVersion.set(row.partId, list)
  }

  // ---- Emit, per level item ----
  for (const item of level.items) {
    if (item.itemType === 'WorkOrder') {
      // Bridge up to the exact part version this WO builds.
      const partId = woPartByItem.get(item.id)
      if (partId) emit(item.id, partId, item.id, GRAPH_BUILDS)
    } else if (item.itemType === 'PhysicalPart') {
      // Bridge up to the part this instance instantiates.
      const pp = ppByItem.get(item.id)
      if (!pp) continue
      const partId = pp.asBuiltItemId
        ? liveAsBuilt.has(pp.asBuiltItemId)
          ? pp.asBuiltItemId
          : undefined
        : currentPartByMaster.get(pp.partMasterId)
      if (partId) emit(item.id, partId, item.id, GRAPH_INSTANCE_OF)
    } else if (item.itemType === 'Part' && item.masterId && walkDown) {
      // Physical instances of this lineage (units and lots).
      for (const instanceId of instancesByMaster.get(item.masterId) ?? []) {
        emit(item.id, item.id, instanceId, GRAPH_INSTANCE_OF)
      }
      // Work orders building any version of this lineage.
      for (const versionId of item.lineageIds) {
        for (const woId of buildingWosByPartVersion.get(versionId) ?? []) {
          emit(item.id, item.id, woId, GRAPH_BUILDS)
        }
      }
    }
  }

  return edges
}

let done = false

/**
 * Add the physical domain to the item graph. Data layer: the graph reads
 * rows that exist whether or not the module's surface is on, and core's own
 * visibility filter is what hides them then.
 */
export function registerManufacturingGraph(): void {
  if (done) return
  done = true

  registerGraphEdgeSource({
    edgeLabels: {
      [GRAPH_INSTANCE_OF]: 'instance',
      [GRAPH_BUILDS]: 'built by',
    },
    deriveEdges: derivePhysicalEdges,
  })
  registerGraphPinnedSourceEdgeTypes(PHYSICAL_STORED_TYPES)
}
