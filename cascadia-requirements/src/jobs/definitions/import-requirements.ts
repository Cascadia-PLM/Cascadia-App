// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Cascadia PLM LLC

import { z } from 'zod'
import type { ImportRequirementsResult } from '@/import/types/requirement'
import { importRequirementsRequestSchema } from '@/import/types/requirement'
import { bulkCreateConfig } from '@/jobs/definitions/import/config'
import {
  importResultSchema,
  userIdSchema,
} from '@/jobs/definitions/import/types'

/** The job a requirements sheet import runs as. */
export const IMPORT_REQUIREMENTS_JOB_TYPE = 'import.requirements'

export const importRequirementsPayloadSchema = z.object({
  userId: userIdSchema,
  request: importRequirementsRequestSchema,
})
export type ImportRequirementsPayload = z.infer<
  typeof importRequirementsPayloadSchema
>

export const importRequirementsResultSchema = importResultSchema.extend({
  parentsLinked: z.number(),
}) satisfies z.ZodType<ImportRequirementsResult>

export const importRequirementsConfig = bulkCreateConfig<
  ImportRequirementsPayload,
  ImportRequirementsResult
>(
  IMPORT_REQUIREMENTS_JOB_TYPE,
  'Import Requirements',
  importRequirementsPayloadSchema,
  importRequirementsResultSchema,
)
