// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Cascadia PLM LLC

import { referenceDesignatorKey } from '@cascadia/commons/types/bom'
import {
  optionConditionKey,
  parseOptionText,
} from '@cascadia/commons/types/variants'
import { formatCount, throwIfStopped } from './bulk-run'
import type { BulkRunOptions } from './bulk-run'
import type {
  BaseItem,
  PersistedItem,
} from '@cascadia/commons/items/types/base'
import type {
  BomImportResult,
  ImportDocumentsRequest,
  ImportIssuesRequest,
  ImportPartsWithBomRequest,
  ImportResult,
} from '@cascadia/commons/import'
import type { JudgedContent } from '@/items/hold-content'
import type { EditContext, ItemRow } from '@/services/system-edit'
import { permissionService } from '@/auth/permission-service'
import { AlreadyExistsError, AppError } from '@/errors'
import { ItemService } from '@/items/services/ItemService'
import { lineKey, linesOf } from '@/services/item-structure'
import {
  SystemEdits,
  numberKey,
  resolveEditContext,
  visibleItemsByNumber,
} from '@/services/system-edit'
import '@/items/registerItemTypes.server'

/**
 * The message a failed row or relationship may carry back to the caller.
 *
 * These loops passed `error.message` through verbatim, which for anything
 * the service layer did not classify is the driver's exception — the full
 * INSERT with its column list and every bound parameter, once per failed row,
 * inside a result that a human is meant to read. An AppError's message is ours
 * and is written to be read; anything else gets the generic fallback and stays
 * in the log, where the query text belongs.
 */
export function importErrorMessage(error: unknown, fallback: string): string {
  return error instanceof AppError ? error.message : fallback
}

/** Row 1 is the header, so a sheet's data starts at row 2. */
export const FIRST_DATA_ROW = 2

/** What every design-scoped sheet import is told about where to write. */
interface DesignImportRequest {
  designId: string
  branchId?: string
  bypassBranchProtection: boolean
  importAsReleased: boolean
}

/**
 * Where a design-scoped import works: on its branch, or on main. An
 * administrator's override and a formal release imported as such go to main
 * whatever branch is named. Asked before the first row, so that a branch of
 * another design is refused with nothing written.
 */
export async function importContext(
  request: DesignImportRequest,
): Promise<EditContext> {
  const named = await resolveEditContext(request.designId, request.branchId)
  return request.bypassBranchProtection || request.importAsReleased
    ? { designId: request.designId }
    : named
}

/**
 * How a design-scoped import creates its rows: each a commit on the import's
 * branch, or an item on main.
 *
 * A number that is given out already is refused, at whatever revision the item
 * there stands. A second item under it would be another item, not a new
 * version of that one, and a branch that held it could not be released. Main is
 * asked beside the branch: what the branch deletes is main's until its release.
 * Looked up once, for all rows of the sheet.
 */
export async function sheetRowWriter(
  itemType: string,
  request: DesignImportRequest & { rows: Array<{ itemNumber?: string }> },
  context: EditContext,
  userId: string,
): Promise<(data: BaseItem, commitMessage: string) => Promise<BaseItem>> {
  const { designId, rows, bypassBranchProtection, importAsReleased } = request
  const numbers = rows.flatMap(({ itemNumber }) => itemNumber ?? [])
  const taken = new Set<string>()
  for (const place of context.branchId ? [context, { designId }] : [context]) {
    const shown = await visibleItemsByNumber(place, itemType, numbers)
    for (const number of shown.keys()) taken.add(number)
  }

  return async (data, commitMessage) => {
    if (data.itemNumber && taken.has(numberKey(data.itemNumber))) {
      throw new AlreadyExistsError(`${itemType} number`, data.itemNumber)
    }
    const created = context.branchId
      ? (
          await ItemService.createOnBranch(
            itemType,
            data,
            context.branchId,
            commitMessage,
            userId,
          )
        ).item
      : await ItemService.create(itemType, data, userId, {
          bypassBranchProtection: bypassBranchProtection || importAsReleased,
          importAsReleased,
        })
    if (created.itemNumber) taken.add(numberKey(created.itemNumber))
    return created
  }
}

export function emptyResult(totalRows: number): ImportResult {
  return {
    totalRows,
    successCount: 0,
    errorCount: 0,
    createdItems: [],
    failedRows: [],
  }
}

type BomLine = NonNullable<
  ImportPartsWithBomRequest['bomRelationships']
>[number]

/** What the BOM lines of one parts import share. Parts by lowercased number. */
interface BomRun {
  /** The parts this import created, as it created them. */
  created: Map<string, JudgedContent>
  /** Parts that were there before it, as its branch or main shows them. */
  existing: Map<string, ItemRow>
  /** The lines each of those had, read once per assembly the sheet names. */
  linesBefore: Map<string, Set<string>>
  /** Its user may change parts that were there before it. */
  mayUpdateParts: boolean
  edits: SystemEdits
  /** An administrator said to write on a protected main. */
  bypassBranchProtection: boolean
  seenEdges: Set<string>
  userId: string
  result: BomImportResult
}

export interface PartImportOptions extends BulkRunOptions {
  /**
   * Whether the import may put lines under parts that are there already, which
   * takes the right to update parts. The route answers for the credential the
   * request came with; left out, the user's own roles decide.
   */
  mayUpdateParts?: boolean
}

/**
 * Sheet imports: parts (with their BOM), documents and issues. A module
 * package's item type brings its own (see `registerImportType`).
 *
 * Each method creates its rows one at a time and reports every row's outcome,
 * so one bad row never costs the rest of the sheet. They run on the jobs
 * worker — the `/api/v1/import/*` routes authorize the request and submit it
 * as a job — and they assume that authorization has happened: design access,
 * branch access, the administrator role for `bypassBranchProtection` and
 * `importAsReleased`, and the post-release branch requirement are all the
 * route's to check before anything is queued. What a line may do to a part
 * that is there already is decided here, line by line.
 *
 * There is no row cap. The run is bounded by its job's timeout and stops
 * between rows when its signal aborts; see `BulkRunOptions`.
 */
export class ImportService {
  static async importDocuments(
    request: ImportDocumentsRequest,
    userId: string,
    options: BulkRunOptions = {},
  ): Promise<ImportResult> {
    const { designId, rows } = request
    const result = emptyResult(rows.length)
    const context = await importContext(request)
    const createRow = await sheetRowWriter('Document', request, context, userId)

    for (const [i, row] of rows.entries()) {
      throwIfStopped(options.signal)
      const rowNumber = i + FIRST_DATA_ROW

      try {
        const documentData = {
          itemType: 'Document' as const,
          designId,
          name: row.name,
          revision: row.revision || '-',
          itemNumber: row.itemNumber,
          description: row.description,
          docType: row.docType,
          fileName: row.fileName,
          mimeType: row.mimeType,
          attributes: row.attributes,
        }

        const createdItem = await createRow(
          documentData,
          `Imported document: ${row.name}`,
        )

        result.successCount++
        result.createdItems.push({
          rowNumber,
          itemId: createdItem.id!,
          itemNumber: createdItem.itemNumber!,
        })
      } catch (error) {
        console.error(`Import row ${rowNumber} failed:`, error)
        result.errorCount++
        result.failedRows.push({
          rowNumber,
          errors: [importErrorMessage(error, 'Failed to create document')],
        })
      }

      await options.onProgress?.({
        done: i + 1,
        total: rows.length,
        message: `Processed ${formatCount(i + 1)} of ${formatCount(rows.length)} rows`,
      })
    }

    return result
  }

  static async importIssues(
    request: ImportIssuesRequest,
    userId: string,
    options: BulkRunOptions = {},
  ): Promise<ImportResult> {
    const { programId, rows } = request
    const result = emptyResult(rows.length)

    for (const [i, row] of rows.entries()) {
      throwIfStopped(options.signal)
      const rowNumber = i + FIRST_DATA_ROW

      try {
        // Issues use the free lifecycle — created directly in 'Open' — and do
        // not follow Part/Document versioning, so revision is always '-'.
        //
        // Date strings become Date objects for Drizzle's timestamp column.
        // Import rows are parsed from CSV/JSON, so this is always a string.
        const reportedDate = row.reportedDate
          ? new Date(row.reportedDate)
          : undefined

        const issueData = {
          itemType: 'Issue' as const,
          name: row.name,
          state: 'Open',
          revision: '-',
          itemNumber: row.itemNumber,
          description: row.description,
          severity: row.severity,
          priority: row.priority,
          category: row.category,
          reportedDate:
            reportedDate && !isNaN(reportedDate.getTime())
              ? reportedDate
              : undefined,
          resolution: row.resolution,
          rootCause: row.rootCause,
          programId,
          attributes: row.attributes,
        }

        // Issues have no branch protection — created directly.
        const createdItem: BaseItem = await ItemService.create(
          'Issue',
          issueData,
          userId,
          { bypassBranchProtection: true },
        )

        result.successCount++
        result.createdItems.push({
          rowNumber,
          itemId: createdItem.id!,
          itemNumber: createdItem.itemNumber!,
        })
      } catch (error) {
        console.error(`Import row ${rowNumber} failed:`, error)
        result.errorCount++
        result.failedRows.push({
          rowNumber,
          errors: [importErrorMessage(error, 'Failed to create issue')],
        })
      }

      await options.onProgress?.({
        done: i + 1,
        total: rows.length,
        message: `Processed ${formatCount(i + 1)} of ${formatCount(rows.length)} rows`,
      })
    }

    return result
  }

  static async importParts(
    request: ImportPartsWithBomRequest,
    userId: string,
    options: PartImportOptions = {},
  ): Promise<BomImportResult> {
    const { designId, rows, bypassBranchProtection } = request
    const bomRelationships = request.bomRelationships ?? []

    const result: BomImportResult = {
      ...emptyResult(rows.length),
      relationshipsCreated: 0,
      relationshipsFailed: 0,
      failedRelationships: [],
    }
    const context = await importContext(request)
    const createRow = await sheetRowWriter('Part', request, context, userId)
    const created: BomRun['created'] = new Map()

    // Rows first, then the BOM lines between them: one progress bar over both.
    const total = rows.length + bomRelationships.length
    let done = 0

    for (const [i, row] of rows.entries()) {
      throwIfStopped(options.signal)
      const rowNumber = i + FIRST_DATA_ROW

      try {
        const partData = {
          itemType: 'Part' as const,
          designId,
          name: row.name,
          revision: row.revision || '-',
          itemNumber: row.itemNumber,
          description: row.description,
          partType: row.partType,
          material: row.material,
          weight: row.weight,
          weightUnit: row.weightUnit,
          cost: row.cost,
          costCurrency: row.costCurrency,
          leadTimeDays: row.leadTimeDays,
          attributes: row.attributes,
        }

        const createdItem = await createRow(
          partData,
          `Imported part: ${row.name}`,
        )
        created.set(numberKey(createdItem.itemNumber!), {
          item: createdItem as PersistedItem,
          branch: context.branchId ? { branchId: context.branchId } : null,
        })

        result.successCount++
        result.createdItems.push({
          rowNumber,
          itemId: createdItem.id!,
          itemNumber: createdItem.itemNumber!,
        })
      } catch (error) {
        console.error(`Import row ${rowNumber} failed:`, error)
        result.errorCount++
        result.failedRows.push({
          rowNumber,
          errors: [importErrorMessage(error, 'Failed to create part')],
        })
      }

      done++
      await options.onProgress?.({
        done,
        total,
        message: `Processed ${formatCount(i + 1)} of ${formatCount(rows.length)} rows`,
      })
    }

    if (bomRelationships.length > 0) {
      // Resolve the parents/children this import references but did not
      // create, the rows it refused because they are there already among them:
      // after the rows, so that one somebody else added meanwhile is found
      // too. Looked up by exact item number rather than by paging a search: a
      // page cap here silently mapped nothing for designs larger than the
      // page, and every such relationship then failed with a "not found"
      // naming an item that plainly existed. A failure here makes every
      // external reference look missing, so it fails the run rather than
      // degrading to a misleading per-relationship error.
      const existing = await visibleItemsByNumber(
        context,
        'Part',
        bomRelationships
          .flatMap((rel) => [rel.parentItemNumber, rel.childItemNumber])
          .filter((n) => !created.has(numberKey(n))),
      )

      const run: BomRun = {
        created,
        existing,
        linesBefore: new Map(),
        mayUpdateParts:
          options.mayUpdateParts ??
          (await permissionService.canUser(userId, 'update', 'parts')),
        edits: new SystemEdits(context, userId),
        bypassBranchProtection,
        // Keep this identity aligned with ItemRelationshipService.edgeKey and
        // the unique index: one child may occur more than once when its option
        // condition, selected execution or reference designators differ.
        seenEdges: new Set(),
        userId,
        result,
      }

      try {
        for (const [r, rel] of bomRelationships.entries()) {
          throwIfStopped(options.signal)
          await this.importBomLine(rel, run)

          done++
          await options.onProgress?.({
            done,
            total,
            message: `Processed ${formatCount(r + 1)} of ${formatCount(bomRelationships.length)} BOM lines`,
          })
        }
      } finally {
        await run.edits.close()
      }
    }

    return result
  }

  /** One BOM line of a parts import, its outcome recorded on `result`. */
  private static async importBomLine(rel: BomLine, run: BomRun): Promise<void> {
    const { created, existing, seenEdges, userId, result } = run
    const fail = (error: string) => {
      result.relationshipsFailed++
      result.failedRelationships.push({
        parentItemNumber: rel.parentItemNumber,
        childItemNumber: rel.childItemNumber,
        error,
      })
    }

    const parentKey = numberKey(rel.parentItemNumber)
    const existingParent = existing.get(parentKey)
    const createdParent = created.get(parentKey)
    let parentId = createdParent?.item.id ?? existingParent?.id
    if (!parentId) {
      fail(`Parent item not found: ${rel.parentItemNumber}`)
      return
    }
    const childKey = numberKey(rel.childItemNumber)
    const existingChild = existing.get(childKey)
    const childId = created.get(childKey)?.item.id ?? existingChild?.id
    if (!childId) {
      fail(`Child item not found: ${rel.childItemNumber}`)
      return
    }
    // A line under an assembly this import did not create is an edit of it,
    // which the right to create parts does not cover
    if (existingParent && !run.mayUpdateParts) {
      fail(
        `${rel.parentItemNumber} cannot be changed: you do not have permission to update parts`,
      )
      return
    }

    try {
      const option = rel.option ? parseOptionText(rel.option) : null
      const edgeKey = [
        parentKey,
        childKey,
        optionConditionKey(option),
        rel.targetMakeCode?.trim().toUpperCase() ?? '',
        referenceDesignatorKey('BOM', rel.referenceDesignator),
      ].join('\u0000')
      if (seenEdges.has(edgeKey)) {
        fail(
          `${rel.parentItemNumber} already lists ${rel.childItemNumber} ` +
            'with the same option condition, target execution and reference designators on an earlier line; combine the lines and sum their quantities, or give each its own reference designators',
        )
        return
      }
      seenEdges.add(edgeKey)

      const line = {
        option,
        targetMakeCode: rel.targetMakeCode,
        referenceDesignator: rel.referenceDesignator,
      }
      if (existingParent) {
        // Before opening it: a sheet that restates a line changes nothing, so
        // it must not put the assembly on the change order either
        let linesBefore = run.linesBefore.get(parentKey)
        if (!linesBefore) {
          const lines = (await linesOf([parentId])).get(parentId) ?? []
          linesBefore = new Set(lines.map(({ key }) => key))
          run.linesBefore.set(parentKey, linesBefore)
        }
        const restated =
          existingChild &&
          lineKey(existingChild.masterId, { relationshipType: 'BOM', ...line })
        if (restated && linesBefore.has(restated)) {
          fail(`${rel.parentItemNumber} already lists ${rel.childItemNumber}`)
          return
        }
        const opened = await run.edits.open(existingParent)
        existing.set(parentKey, opened)
        parentId = opened.id
      }

      await ItemService.addRelationship(
        parentId,
        childId,
        'BOM',
        userId,
        { quantity: String(rel.quantity), findNumber: rel.findNumber, ...line },
        // An assembly this import created is its own to wire up. One that was
        // there before answers to the per-user edit gate like any other edit;
        // of that gate an administrator may waive main's protection, no more.
        {
          created: createdParent,
          bypassBranchProtection: run.bypassBranchProtection,
        },
      )
      result.relationshipsCreated++
    } catch (error) {
      // The service names the edge by item id, which is meaningless to
      // someone looking at the spreadsheet they uploaded.
      fail(
        error instanceof AlreadyExistsError
          ? `${rel.parentItemNumber} already lists ${rel.childItemNumber}`
          : importErrorMessage(error, 'Failed to create relationship'),
      )
    }
  }
}
