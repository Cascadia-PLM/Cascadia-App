// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Cascadia PLM LLC

import type { BulkRunOptions } from '@/import/bulk-run'
import type {
  ImportRequirementsRequest,
  ImportRequirementsResult,
} from '@/import/types/requirement'
import { formatCount, throwIfStopped } from '@/import/bulk-run'
import {
  FIRST_DATA_ROW,
  emptyResult,
  importContext,
  importErrorMessage,
  sheetRowWriter,
} from '@/import/ImportService'
import { planRequirementHierarchy } from '@/import/requirement-hierarchy'
import { numberKey, visibleItemsByNumber } from '@/services/system-edit'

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
  const { designId, rows } = request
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

  // The parents that are there already, as this import's branch or main shows
  // them: those the sheet does not define, and those it need not have. Such a
  // row is refused, and its children go to the requirement that is there, the
  // way the lines of a BOM import do.
  const existingByNumber = await visibleItemsByNumber(
    context,
    'Requirement',
    rows.flatMap((row) => row.parentItemNumber ?? []),
  )
  const createRow = await sheetRowWriter(
    'Requirement',
    request,
    context,
    userId,
  )
  const createdByNumber = new Map<string, string>()

  // One row of the plan: resolve its parent, then create it.
  const importRow = async (rowNumber: number): Promise<void> => {
    const row = rows[rowNumber - FIRST_DATA_ROW]!
    let parentRequirementId: string | undefined
    if (row.parentItemNumber) {
      const key = numberKey(row.parentItemNumber)
      parentRequirementId =
        createdByNumber.get(key) ?? existingByNumber.get(key)?.id
      const parentRow = plan.parentRow.get(rowNumber)
      if (
        !parentRequirementId &&
        parentRow !== undefined &&
        failedRowNumbers.has(parentRow)
      ) {
        fail(
          rowNumber,
          `Parent requirement ${row.parentItemNumber} (row ${parentRow}) was not imported`,
        )
        return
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

      const createdItem = await createRow(
        requirementData,
        `Imported requirement: ${row.name}`,
      )

      result.successCount++
      result.createdItems.push({
        rowNumber,
        itemId: createdItem.id!,
        itemNumber: createdItem.itemNumber!,
      })
      if (parentRequirementId) result.parentsLinked++
      if (createdItem.itemNumber) {
        createdByNumber.set(numberKey(createdItem.itemNumber), createdItem.id!)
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
