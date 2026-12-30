// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Cascadia PLM LLC

import { ImportService } from '@cascadia/api/import/ImportService'
import { BatchCreateService } from '@cascadia/api/items/services/BatchCreateService'
import {
  BATCH_CREATE_JOB_TYPE,
  IMPORT_JOB_TYPES,
} from '@cascadia/api/jobs/definitions/import/config'
import { bulkRunOptions, logged } from '@cascadia/api/import/bulk-job'
import type { BomImportResult, ImportResult } from '@cascadia/commons/import'
import type {
  BatchCreatePayload,
  BatchCreateResult,
  ImportDocumentsPayload,
  ImportIssuesPayload,
  ImportPartsPayload,
} from '@cascadia/api/jobs/definitions/import/types'
import type { JobHandler } from '@cascadia/api/jobs/types'

export const importPartsHandler: JobHandler<
  ImportPartsPayload,
  BomImportResult
> = {
  type: IMPORT_JOB_TYPES.parts,
  execute: (payload, context) =>
    logged(context, 'part import', payload.request.rows.length, () =>
      ImportService.importParts(payload.request, payload.userId, {
        ...bulkRunOptions(context),
        mayUpdateParts: payload.mayUpdateParts ?? false,
      }),
    ),
}

export const importDocumentsHandler: JobHandler<
  ImportDocumentsPayload,
  ImportResult
> = {
  type: IMPORT_JOB_TYPES.documents,
  execute: (payload, context) =>
    logged(context, 'document import', payload.request.rows.length, () =>
      ImportService.importDocuments(
        payload.request,
        payload.userId,
        bulkRunOptions(context),
      ),
    ),
}

export const importIssuesHandler: JobHandler<
  ImportIssuesPayload,
  ImportResult
> = {
  type: IMPORT_JOB_TYPES.issues,
  execute: (payload, context) =>
    logged(context, 'issue import', payload.request.rows.length, () =>
      ImportService.importIssues(
        payload.request,
        payload.userId,
        bulkRunOptions(context),
      ),
    ),
}

export const batchCreateHandler: JobHandler<
  BatchCreatePayload,
  BatchCreateResult
> = {
  type: BATCH_CREATE_JOB_TYPE,
  async execute(payload, context) {
    const total = payload.request.items.length
    await context.log.info('Starting batch create', { items: total })
    const result = await BatchCreateService.run(
      payload.request,
      payload.userId,
      bulkRunOptions(context),
    )
    await context.log.info(
      `Created ${result.created.length} of ${total}; ${result.errors.length} failed`,
      { created: result.created.length, failed: result.errors.length },
    )
    return result
  },
}

// The run options moved to the api beside `BulkRunOptions`, where a module
// package's own import handler can reach them.
export { bulkRunOptions }
