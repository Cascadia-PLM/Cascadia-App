// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Cascadia PLM LLC

/**
 * As-designed against as-built for one produced unit. It was a method of
 * core's thread comparison (`ThreadComparisonService.compareAsBuilt`) and
 * answers the same route, `GET /physical-parts/:id/as-built-comparison`.
 */

import { and, eq } from 'drizzle-orm'
import { db } from '@/db'
import { itemRelationships, items } from '@/db/schema'
import { physicalParts } from '@/db/schema/manufacturing'
import { NotFoundError } from '@/errors'
import { WorkOrderMaterialService } from '@/services/WorkOrderMaterialService'

/**
 * One part lineage in an as-designed vs as-built comparison.
 */
export interface AsBuiltLine {
  partMasterId: string
  partItemNumber: string | null
  partName: string | null
  /** BOM quantity per one built unit; null when the lineage is not designed in */
  designedQuantity: number | null
  /** Total the producing WO consumed of this lineage; null when never consumed */
  consumedQuantity: number | null
  status: 'match' | 'missing' | 'extra' | 'quantity_mismatch'
  /** The actual consumed instances/lines behind consumedQuantity */
  consumed: Array<{
    itemId: string
    kind: 'unit' | 'lot' | 'bulk'
    serialNumber: string | null
    lotNumber: string | null
    quantity: number
  }>
}

/**
 * As-designed vs as-built picture for one produced unit.
 */
export interface AsBuiltComparison {
  physicalPart: {
    itemId: string
    itemNumber: string
    serialNumber: string | null
    lotNumber: string | null
  }
  /** The exact part version the unit was built as (the as-built pin) */
  asBuiltItem: {
    id: string
    itemNumber: string
    name: string | null
    revision: string
  } | null
  workOrder: { id: string; itemNumber: string } | null
  /** Units the producing WO produced — the batch the consumption spans */
  producedUnitCount: number
  lines: Array<AsBuiltLine>
}

export class AsBuiltComparisonService {
  /**
   * As-designed vs as-built for one produced unit.
   *
   * As-designed is the BOM of the exact part version the unit was built as
   * (`asBuiltItemId`): BOM edges hang off immutable version rows, so no
   * commit walk is needed — reading the pinned row's BOM edges *is* the BOM
   * at build time. As-built is what the producing work order consumed (the
   * level-1 genealogy composition). Matching is per part lineage; quantity
   * comparison is batch-level (designed × produced units vs consumed) at the
   * documented WO-level v1 precision.
   */
  static async compareAsBuilt(
    physicalPartItemId: string,
  ): Promise<AsBuiltComparison> {
    const [unit] = await db
      .select({
        itemId: items.id,
        itemNumber: items.itemNumber,
        serialNumber: physicalParts.serialNumber,
        lotNumber: physicalParts.lotNumber,
        asBuiltItemId: physicalParts.asBuiltItemId,
        producingWorkOrderId: physicalParts.producingWorkOrderId,
      })
      .from(items)
      .innerJoin(physicalParts, eq(physicalParts.itemId, items.id))
      .where(eq(items.id, physicalPartItemId))
      .limit(1)
    if (!unit) throw new NotFoundError('PhysicalPart', physicalPartItemId)

    const result: AsBuiltComparison = {
      physicalPart: {
        itemId: unit.itemId,
        itemNumber: unit.itemNumber,
        serialNumber: unit.serialNumber,
        lotNumber: unit.lotNumber,
      },
      asBuiltItem: null,
      workOrder: null,
      producedUnitCount: 0,
      lines: [],
    }

    // A unit that was never produced by a WO has no as-built record.
    if (!unit.producingWorkOrderId) return result

    const [wo] = await db
      .select({ id: items.id, itemNumber: items.itemNumber })
      .from(items)
      .where(eq(items.id, unit.producingWorkOrderId))
      .limit(1)
    result.workOrder = wo ?? null

    // As-designed: BOM lines of the pinned as-built part version
    interface DesignedLine {
      quantity: number
      itemNumber: string | null
      name: string | null
    }
    const designedByMaster = new Map<string, DesignedLine>()
    if (unit.asBuiltItemId) {
      const [asBuiltItem] = await db
        .select({
          id: items.id,
          itemNumber: items.itemNumber,
          name: items.name,
          revision: items.revision,
        })
        .from(items)
        .where(eq(items.id, unit.asBuiltItemId))
        .limit(1)
      result.asBuiltItem = asBuiltItem ?? null

      const bomRows = await db
        .select({
          quantity: itemRelationships.quantity,
          childMasterId: items.masterId,
          childItemNumber: items.itemNumber,
          childName: items.name,
        })
        .from(itemRelationships)
        .innerJoin(items, eq(itemRelationships.targetId, items.id))
        .where(
          and(
            eq(itemRelationships.sourceId, unit.asBuiltItemId),
            eq(itemRelationships.relationshipType, 'BOM'),
          ),
        )
      for (const row of bomRows) {
        const existing = designedByMaster.get(row.childMasterId)
        designedByMaster.set(row.childMasterId, {
          quantity: (existing?.quantity ?? 0) + Number(row.quantity ?? 1),
          itemNumber: row.childItemNumber,
          name: row.childName,
        })
      }
    }

    // As-built: everything the producing WO consumed, grouped per lineage
    const materials = await WorkOrderMaterialService.list(
      unit.producingWorkOrderId,
    )
    result.producedUnitCount = (
      await WorkOrderMaterialService.listProduced(unit.producingWorkOrderId)
    ).length

    interface ConsumedGroup {
      quantity: number
      itemNumber: string | null
      name: string | null
      consumed: AsBuiltLine['consumed']
    }
    const consumedByMaster = new Map<string, ConsumedGroup>()
    for (const line of materials) {
      const group = consumedByMaster.get(line.partMasterId) ?? {
        quantity: 0,
        itemNumber: line.partItemNumber,
        name: line.partName,
        consumed: [],
      }
      group.quantity += line.quantity
      group.consumed.push({
        itemId: line.targetItemId,
        kind: line.kind,
        serialNumber: line.serialNumber,
        lotNumber: line.lotNumber,
        quantity: line.quantity,
      })
      consumedByMaster.set(line.partMasterId, group)
    }

    // Merge per lineage: designed-only → missing, consumed-only → extra,
    // both → quantity check against the batch (designed × produced units).
    const batchSize = Math.max(result.producedUnitCount, 1)
    const allMasterIds = new Set([
      ...designedByMaster.keys(),
      ...consumedByMaster.keys(),
    ])
    for (const masterId of allMasterIds) {
      const designed = designedByMaster.get(masterId)
      const consumed = consumedByMaster.get(masterId)
      let status: AsBuiltLine['status']
      if (designed && !consumed) {
        status = 'missing'
      } else if (!designed && consumed) {
        status = 'extra'
      } else {
        const expected = designed!.quantity * batchSize
        status =
          Math.abs(consumed!.quantity - expected) < 1e-9
            ? 'match'
            : 'quantity_mismatch'
      }
      result.lines.push({
        partMasterId: masterId,
        partItemNumber: designed?.itemNumber ?? consumed?.itemNumber ?? null,
        partName: designed?.name ?? consumed?.name ?? null,
        designedQuantity: designed?.quantity ?? null,
        consumedQuantity: consumed?.quantity ?? null,
        status,
        consumed: consumed?.consumed ?? [],
      })
    }
    // Stable presentation: problems first, then part number
    const statusRank = { missing: 0, extra: 1, quantity_mismatch: 2, match: 3 }
    result.lines.sort(
      (a, b) =>
        statusRank[a.status] - statusRank[b.status] ||
        (a.partItemNumber ?? '').localeCompare(b.partItemNumber ?? ''),
    )

    return result
  }
}
