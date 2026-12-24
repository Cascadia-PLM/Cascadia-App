// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Cascadia PLM LLC

/**
 * The requirements sheet import and its template. Mounted under
 * `/api/v1/import` through the `import` mount point.
 */

import { Hono } from 'hono'
import { REQUIREMENT_FIELDS } from '@/import/field-configs/requirement-fields'
import { importRequirementsRequestSchema } from '@/import/types/requirement'
import { tagged } from '@/server/adapter'
import {
  authorizeDesignImport,
  importOpenApi,
  templateResponse,
} from '@/server/routes/import-helpers'
import { apiHandler } from '@/api/handler'
import { jobAccepted, submitForRequest } from '@/jobs/accepted'
import { requireNamedReachOfRows } from '@/auth/item-body-gates'
import { IMPORT_REQUIREMENTS_JOB_TYPE } from '@/jobs/definitions/import-requirements'

const adapt = tagged('Import')
const app = new Hono()

// POST /api/import/requirements
app.post(
  '/requirements',
  adapt(
    apiHandler(
      {
        permission: ['requirements', 'create'],
        body: importRequirementsRequestSchema,
        openapi: importOpenApi(
          'requirements and their hierarchy',
          'ImportRequirementsResult',
        ),
      },
      async ({ body, request, user }) => {
        await authorizeDesignImport(request, user.id, body)
        await requireNamedReachOfRows(user.id, 'Requirement', body.rows)
        const job = await submitForRequest(
          IMPORT_REQUIREMENTS_JOB_TYPE,
          { userId: user.id, request: body },
          user.id,
        )
        return jobAccepted(job)
      },
    ),
  ),
)

// GET /api/import/templates/requirements
app.get(
  '/templates/requirements',
  adapt(
    apiHandler({ public: true }, async ({ request }) => {
      const url = new URL(request.url)
      const format = url.searchParams.get('format') || 'csv'
      return templateResponse(REQUIREMENT_FIELDS, 'requirements', format)
    }),
  ),
)

export default app
