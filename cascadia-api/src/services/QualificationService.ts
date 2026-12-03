// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Cascadia PLM LLC

import { and, eq, inArray } from 'drizzle-orm'
import { qualificationSources } from './qualification-sources'
import { WorkOrderMaterialService } from './WorkOrderMaterialService'
import { db } from '@/db'
import { items, vaultFiles, workOrders } from '@/db/schema'
import { NotFoundError } from '@/errors'

/**
 * The qualification rollup of a work order
 * (docs/features/physical-parts-and-traceability.md Phase 5).
 *
 * Manufacturing execution owns the frame: the part versions a work order
 * brings into scope, the instances it consumed, and the gap list of consumed
 * instances carrying no documentation at all. What those are judged
 * *against* — the requirements in scope and the evidence asserted for them —
 * comes from whichever module package keeps such claims, through
 * `registerQualificationSource` (`./qualification-sources`). With none
 * registered the rollup is only the gap list, and a gap means "no documents".
 */

export interface QualificationRow {
  requirementMasterId: string
  requirementItemId: string
  requirementNumber: string
  requirementName: string | null
  /** The part that brought this requirement into scope */
  viaPartNumber: string | null
  viaPartName: string | null
  satisfied: boolean
  evidence: Array<{
    physicalPartItemId: string
    physicalPartNumber: string
    serialNumber: string | null
    lotNumber: string | null
    note: string | null
  }>
}

export interface QualificationGap {
  physicalPartItemId: string
  physicalPartNumber: string | null
  serialNumber: string | null
  lotNumber: string | null
  partItemNumber: string | null
  fileCount: number
}

export class QualificationService {
  /**
   * The qualification picture for one work order: requirements in scope
   * (via the built part and every consumed material's part lineage, through
   * SATISFIES edges), satisfaction from Evidences edges on this WO's
   * consumed instances, and the gap list of instances with no evidence.
   */
  static async rollupForWorkOrder(workOrderItemId: string): Promise<{
    rows: Array<QualificationRow>
    gaps: Array<QualificationGap>
  }> {
    const [wo] = await db
      .select({ id: items.id, partId: workOrders.partId })
      .from(items)
      .innerJoin(workOrders, eq(workOrders.itemId, items.id))
      .where(eq(items.id, workOrderItemId))
      .limit(1)
    if (!wo) throw new NotFoundError('Work Order', workOrderItemId)

    const materials = await WorkOrderMaterialService.list(workOrderItemId)

    // Part version rows in scope: the built part version + every version of
    // each consumed material's lineage (SATISFIES edges hang off versions).
    const lineageMasterIds = [
      ...new Set(materials.map((m) => m.partMasterId).filter(Boolean)),
    ]
    const scopeVersionRows: Array<{
      id: string
      itemNumber: string
      name: string | null
    }> = []
    if (wo.partId) {
      const [built] = await db
        .select({
          id: items.id,
          itemNumber: items.itemNumber,
          name: items.name,
        })
        .from(items)
        .where(eq(items.id, wo.partId))
        .limit(1)
      if (built) scopeVersionRows.push(built)
    }
    if (lineageMasterIds.length > 0) {
      const versions = await db
        .select({
          id: items.id,
          itemNumber: items.itemNumber,
          name: items.name,
        })
        .from(items)
        .where(
          and(
            inArray(items.masterId, lineageMasterIds),
            eq(items.itemType, 'Part'),
          ),
        )
      scopeVersionRows.push(...versions)
    }
    if (scopeVersionRows.length === 0) return { rows: [], gaps: [] }

    // What the consumed instances are judged against, from each source
    const consumed = materials.filter((m) => m.kind !== 'bulk')
    const rowsByMaster = new Map<string, QualificationRow>()
    const evidencedSources = new Set<string>()
    for (const source of qualificationSources()) {
      const contribution = await source({
        workOrderItemId,
        partVersions: scopeVersionRows,
        consumed: consumed.map((m) => ({
          itemId: m.targetItemId,
          physicalPartNumber: m.physicalPartNumber,
          serialNumber: m.serialNumber,
          lotNumber: m.lotNumber,
        })),
      })
      for (const row of contribution.rows) {
        if (!rowsByMaster.has(row.requirementMasterId)) {
          rowsByMaster.set(row.requirementMasterId, row)
        }
      }
      for (const id of contribution.evidencedInstanceIds) {
        evidencedSources.add(id)
      }
    }

    // Gaps: consumed instances with neither evidence links nor documents
    const gaps: Array<QualificationGap> = []
    for (const material of materials) {
      if (material.kind === 'bulk') continue
      if (evidencedSources.has(material.targetItemId)) continue
      const files = await db
        .select({ id: vaultFiles.id })
        .from(vaultFiles)
        .where(eq(vaultFiles.itemId, material.targetItemId))
      if (files.length === 0) {
        gaps.push({
          physicalPartItemId: material.targetItemId,
          physicalPartNumber: material.physicalPartNumber,
          serialNumber: material.serialNumber,
          lotNumber: material.lotNumber,
          partItemNumber: material.partItemNumber,
          fileCount: 0,
        })
      }
    }

    return { rows: [...rowsByMaster.values()], gaps }
  }
}
