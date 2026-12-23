// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Cascadia PLM LLC

import type { BulkRunOptions } from '@/import/bulk-run'
import type {
  ImportRequirementsRequest,
  ImportRequirementsResult,
} from '@/import/types/requirement'
import type { BaseItem } from '@cascadia/commons/items/types/base'
import { formatCount, throwIfStopped } from '@/import/bulk-run'
import {
  FIRST_DATA_ROW,
  emptyResult,
  importContext,
  importErrorMessage,
  writesOnBranch,
} from '@/import/ImportService'
import { planRequirementHierarchy } from '@/import/requirement-hierarchy'
import { ItemService } from '@/items/services/ItemService'
import { visibleItemsByNumber } from '@/services/system-edit'

/**
 * The requirements sheet import: every row a requirement, parents before
 * their children. Runs on the jobs worker, under the same contract as core's
 * `ImportService` — the route has authorized the request before it is queued.
 */
export async function importRequirements(
  request: ImportRequirementsRequest,
  userId: string,
  options: BulkRunOptions = {},
): Promise<ImportRequirementsResult> {
  const { designId, rows, bypassBranchProtection, importAsReleased } = request
  const context = await importContext(request)

  const result: ImportRequirementsResult = {
    ...emptyResult(rows.length),
    parentsLinked: 0,
  }
  const failedRowNumbers = new Set<number>()
  const fail = (rowNumber: number, message: string) => {
    result.errorCount++
    result.failedRows.push({ rowNumber, errors: [message] })
    failedRowNumbers.add(rowNumber)
  }

  // Parents first. The plan orders the sheet so a parent is created before
  // its children, and names the rows no order can satisfy — a row that is
  // its own parent, a chain of parents that loops.
  const plan = planRequirementHierarchy(
    rows.map((row, i) => ({
      rowNumber: i + FIRST_DATA_ROW,
      itemNumber: row.itemNumber,
      parentItemNumber: row.parentItemNumber,
    })),
  )
  for (const [rowNumber, message] of plan.errors) fail(rowNumber, message)

  // A parent the sheet names but does not define is one the design already
  // holds — looked up by exact item number, as this import's branch or main
  // shows it, the way the BOM import resolves an external parent.
  const existingByNumber = await visibleItemsByNumber(
    context,
    'Requirement',
    plan.externalParents,
  )
  const createdByNumber = new Map<string, string>()

  // One row of the plan: resolve its parent, then create it.
  const importRow = async (rowNumber: number): Promise<void> => {
    const row = rows[rowNumber - FIRST_DATA_ROW]!
    let parentRequirementId: string | undefined
    if (row.parentItemNumber) {
      const key = row.parentItemNumber.trim().toLowerCase()
      const parentRow = plan.parentRow.get(rowNumber)
      if (parentRow !== undefined) {
        if (failedRowNumbers.has(parentRow)) {
          fail(
            rowNumber,
            `Parent requirement ${row.parentItemNumber} (row ${parentRow}) was not imported`,
          )
          return
        }
        parentRequirementId = createdByNumber.get(key)
      } else {
        parentRequirementId = existingByNumber.get(key)?.id
      }
      if (!parentRequirementId) {
        fail(rowNumber, `Parent requirement not found: ${row.parentItemNumber}`)
        return
      }
    }

    try {
      const requirementData = {
        itemType: 'Requirement' as const,
        designId,
        name: row.name,
        revision: row.revision || '-',
        itemNumber: row.itemNumber,
        description: row.description,
        type: row.type,
        priority: row.priority,
        category: row.category,
        source: row.source,
        acceptanceCriteria: row.acceptanceCriteria,
        verificationMethod: row.verificationMethod,
        parentRequirementId,
        attributes: row.attributes,
      }

      let createdItem: BaseItem
      if (writesOnBranch(request)) {
        const branchResult = await ItemService.createOnBranch(
          'Requirement',
          requirementData,
          request.branchId,
          `Imported requirement: ${row.name}`,
          userId,
        )
        createdItem = branchResult.item
      } else {
        createdItem = await ItemService.create(
          'Requirement',
          requirementData,
          userId,
          {
            bypassBranchProtection: bypassBranchProtection || importAsReleased,
            importAsReleased,
          },
        )
      }

      result.successCount++
      result.createdItems.push({
        rowNumber,
        itemId: createdItem.id!,
        itemNumber: createdItem.itemNumber!,
      })
      if (parentRequirementId) result.parentsLinked++
      if (createdItem.itemNumber) {
        createdByNumber.set(
          createdItem.itemNumber.trim().toLowerCase(),
          createdItem.id!,
        )
      }
    } catch (error) {
      console.error(`Import row ${rowNumber} failed:`, error)
      fail(rowNumber, importErrorMessage(error, 'Failed to create requirement'))
    }
  }

  // Progress counts every row: the ones the plan refused are already done.
  let done = plan.errors.size

  for (const rowNumber of plan.order) {
    throwIfStopped(options.signal)
    await importRow(rowNumber)
    done++
    await options.onProgress?.({
      done,
      total: rows.length,
      message: `Processed ${formatCount(done)} of ${formatCount(rows.length)} rows`,
    })
  }

  // The sheet's order back, so a caller reads failures top to bottom.
  result.failedRows.sort((a, b) => a.rowNumber - b.rowNumber)
  return result
}
