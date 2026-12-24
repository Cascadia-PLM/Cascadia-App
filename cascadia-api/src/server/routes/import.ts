// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Cascadia PLM LLC

import { Hono } from 'hono'
import {
  DOCUMENT_FIELDS,
  ISSUE_FIELDS,
  PART_FIELDS,
  importDocumentsRequestSchema,
  importIssuesRequestSchema,
  importPartsWithBomRequestSchema,
} from '@cascadia/commons/import'
import { tagged } from '../adapter'
import {
  authorizeDesignImport,
  importOpenApi,
  templateResponse,
} from './import-helpers'
import { AccessControlService } from '@/auth/AccessControlService'
import { requireNamedReachOfRows } from '@/auth/item-body-gates'
import { requestMay } from '@/auth/server'
import { apiHandler } from '@/api/handler'
import { mountRoutes } from '@/api/route-registry'
import { PermissionDeniedError } from '@/errors'
import { jobAccepted, submitForRequest } from '@/jobs/accepted'
import { IMPORT_JOB_TYPES } from '@/jobs/definitions/import/config'

const adapt = tagged('Import')

const app = new Hono()

/**
 * Every write route here declares the `create` permission for the item type it
 * produces, rather than settling for auth-only (`apiHandler({})`).
 *
 * Two things were wrong without it. A session user whose role lacks `create`
 * — Approver, View Only — could still bulk-create items through import,
 * routing around their own role. And `apiHandler` applies API-key scope
 * narrowing only inside its declared-permission branch, so on an undeclared
 * route a key scoped to `{ parts: ['read'] }` got full import write access;
 * the scope was inert precisely where it mattered most.
 *
 * The `bypassBranchProtection` flag is gated separately via `requireRole`,
 * which consults the key's role scope — a distinct axis from these
 * permissions. The two together are what a narrowly-scoped key needs to be
 * genuinely narrow.
 *
 * **Every write route here queues its work and answers 202.** An import is
 * a background job on the jobs worker (`ImportService` does the writing), so
 * its size is not bounded by an HTTP request; these routes were capped at 500
 * rows when the rows were written inside one. What stays here is everything
 * that must answer before anything is queued: the request's shape, the
 * permission above, design and branch access, the administrator role for an
 * override, and the post-release branch requirement. The worker writes as the
 * submitting user and re-checks none of it; what the caller may do beyond
 * creating, the job is told (`mayUpdateParts`).
 */
// POST /api/import/documents
app.post(
  '/documents',
  adapt(
    apiHandler(
      {
        permission: ['documents', 'create'],
        body: importDocumentsRequestSchema,
        openapi: importOpenApi('documents', 'ImportResult'),
      },
      async ({ body, request, user }) => {
        await authorizeDesignImport(request, user.id, body)
        await requireNamedReachOfRows(user.id, 'Document', body.rows)
        const job = await submitForRequest(
          IMPORT_JOB_TYPES.documents,
          { userId: user.id, request: body },
          user.id,
        )
        return jobAccepted(job)
      },
    ),
  ),
)

// POST /api/import/issues
app.post(
  '/issues',
  adapt(
    apiHandler(
      {
        permission: ['issues', 'create'],
        body: importIssuesRequestSchema,
        openapi: importOpenApi('issues', 'ImportResult'),
      },
      async ({ body, user }) => {
        // Verify program membership if programId is provided
        if (body.programId) {
          const canAccess = await AccessControlService.canAccessProgram(
            user.id,
            body.programId,
          )
          if (!canAccess) {
            throw new PermissionDeniedError('program', 'access')
          }
        }
        await requireNamedReachOfRows(user.id, 'Issue', body.rows)

        const job = await submitForRequest(
          IMPORT_JOB_TYPES.issues,
          { userId: user.id, request: body },
          user.id,
        )
        return jobAccepted(job)
      },
    ),
  ),
)

// POST /api/import/parts
app.post(
  '/parts',
  adapt(
    apiHandler(
      {
        permission: ['parts', 'create'],
        body: importPartsWithBomRequestSchema,
        openapi: importOpenApi('parts and their BOM', 'BomImportResult'),
      },
      async ({ body, request, user }) => {
        await authorizeDesignImport(request, user.id, body)
        await requireNamedReachOfRows(user.id, 'Part', body.rows)
        const job = await submitForRequest(
          IMPORT_JOB_TYPES.parts,
          {
            userId: user.id,
            request: body,
            // A line under an assembly that is there already is an edit of it
            mayUpdateParts: await requestMay(request, 'parts', 'update'),
          },
          user.id,
        )
        return jobAccepted(job)
      },
    ),
  ),
)

// GET /api/import/templates/documents
app.get(
  '/templates/documents',
  adapt(
    apiHandler({ public: true }, async ({ request }) => {
      const url = new URL(request.url)
      const format = url.searchParams.get('format') || 'csv'
      return templateResponse(DOCUMENT_FIELDS, 'documents', format)
    }),
  ),
)

// GET /api/import/templates/issues
app.get(
  '/templates/issues',
  adapt(
    apiHandler({ public: true }, async ({ request }) => {
      const url = new URL(request.url)
      const format = url.searchParams.get('format') || 'csv'
      return templateResponse(ISSUE_FIELDS, 'issues', format)
    }),
  ),
)

// GET /api/import/templates/parts
app.get(
  '/templates/parts',
  adapt(
    apiHandler({ public: true }, async ({ request }) => {
      const url = new URL(request.url)
      const format = url.searchParams.get('format') || 'csv'
      return templateResponse(PART_FIELDS, 'parts', format)
    }),
  ),
)

// The sheet import of an item type a module package owns: its write route
// and its template, under the same paths core's have.
mountRoutes(app, 'import')

export default app
