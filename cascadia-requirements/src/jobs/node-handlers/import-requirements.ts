// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Cascadia PLM LLC

import type { ImportRequirementsResult } from '@/import/types/requirement'
import type { ImportRequirementsPayload } from '@/jobs/definitions/import-requirements'
import type { JobHandler } from '@/jobs/types'
import { bulkRunOptions, logged } from '@/import/bulk-job'
import { importRequirements } from '@/import/RequirementImportService'
import { IMPORT_REQUIREMENTS_JOB_TYPE } from '@/jobs/definitions/import-requirements'

export const importRequirementsHandler: JobHandler<
  ImportRequirementsPayload,
  ImportRequirementsResult
> = {
  type: IMPORT_REQUIREMENTS_JOB_TYPE,
  execute: (payload, context) =>
    logged(context, 'requirement import', payload.request.rows.length, () =>
      importRequirements(
        payload.request,
        payload.userId,
        bulkRunOptions(context),
      ),
    ),
}
