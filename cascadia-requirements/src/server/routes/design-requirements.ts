// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Cascadia PLM LLC

/**
 * What the module reads across one design: the traceability matrix, coverage,
 * the gap analysis and the requirements sheet. Mounted under
 * `/api/v1/designs` through the `designs` mount point, so these keep the URLs
 * they had when the designs router declared them.
 */

import { Hono } from 'hono'
import { z } from 'zod'
import { REQUIREMENT_SHEET_FIELDS } from '@/import/field-configs/requirement-fields'
import { tagged } from '@/server/adapter'
import {
  requireBranchOfDesign,
  requireCommitOfDesign,
  requireTagOfDesign,
  rtmLinkSchema,
  rtmQuerySchema,
} from '@/server/routes/design-context'
import { DesignService } from '@/services/DesignService'
import { VersionResolver } from '@/services/VersionResolver'
import { RequirementsMatrixService } from '@/services/RequirementsMatrixService'
import { parseSheetFormat, sheetResponse } from '@/import/sheet'
import { RequirementService } from '@/services/RequirementService'
import { VerificationService } from '@/services/VerificationService'
import {
  GapAnalysisService,
  gapAnalysisRequestSchema,
} from '@/services/GapAnalysisService'
import { requireDesignAccess } from '@/auth/access'
import { NotFoundError } from '@/errors'
import { apiHandler, parseQuery } from '@/api/handler'

const adapt = tagged('Designs')
const app = new Hono()

// POST /api/designs/:designId/gap-analysis
app.post(
  '/:designId/gap-analysis',
  adapt(
    apiHandler<{ designId: string }, z.infer<typeof gapAnalysisRequestSchema>>(
      {
        // The five analysis routes below read a whole design — its
        // requirements, their coverage and the gaps between them — and none of
        // them declared an instance gate, so a member of any program could
        // enumerate another program's requirements by naming its design id.
        // The services behind them take a designId and check nothing
        // themselves.
        access: ({ params, user }) =>
          requireDesignAccess(user.id, params.designId),
        body: gapAnalysisRequestSchema,
      },
      async ({ body, params }) => {
        const result = await GapAnalysisService.analyze({
          designId: params.designId,
          ...body,
        })

        return result
      },
    ),
  ),
)

// GET /api/designs/:designId/gap-analysis
app.get(
  '/:designId/gap-analysis',
  adapt(
    apiHandler<{ designId: string }>(
      {
        access: ({ params, user }) =>
          requireDesignAccess(user.id, params.designId),
      },
      async ({ params }) => {
        const { designId } = params

        // GET request runs with default settings
        const result = await GapAnalysisService.analyze({ designId })

        return result
      },
    ),
  ),
)

// GET /api/designs/:designId/requirements-coverage
app.get(
  '/:designId/requirements-coverage',
  adapt(
    apiHandler<{ designId: string }>(
      {
        access: ({ params, user }) =>
          requireDesignAccess(user.id, params.designId),
      },
      async ({ params }) => {
        const { designId } = params
        const coverage = await RequirementService.getCoverage(designId)

        return coverage
      },
    ),
  ),
)

// GET /api/designs/:designId/rtm — the requirements traceability matrix
/** An allocation carries the second hop when its target is a system element. */
const rtmAllocationLinkSchema = rtmLinkSchema.extend({
  realizedBy: z.array(rtmLinkSchema).optional(),
})
export const rtmGapSchema = z.enum([
  'not_allocated',
  'not_satisfied',
  'not_verified',
])
export const rtmTotalsSchema = z.object({
  total: z.number().int(),
  allocated: z.number().int(),
  satisfied: z.number().int(),
  verified: z.number().int(),
  suspect: z.number().int(),
  gaps: z.object({
    not_allocated: z.number().int(),
    not_satisfied: z.number().int(),
    not_verified: z.number().int(),
  }),
})
export const requirementsMatrixSchema = z.object({
  designId: z.string().uuid(),
  designCode: z.string(),
  designName: z.string(),
  context: z.object({
    type: z.enum(['released', 'branch', 'tag', 'commit']),
    id: z.string().uuid().nullable(),
  }),
  rows: z.array(
    z.object({
      requirement: z.object({
        id: z.string().uuid(),
        masterId: z.string().uuid(),
        itemNumber: z.string(),
        name: z.string().nullable(),
        revision: z.string(),
        state: z.string(),
        priority: z.string().nullable(),
        requirementType: z.string().nullable(),
        verificationMethod: z.string().nullable(),
        verificationStatus: z.string().nullable(),
      }),
      allocatedTo: z.array(rtmAllocationLinkSchema),
      satisfiedBy: z.array(rtmLinkSchema),
      verifiedBy: z.array(
        rtmLinkSchema.extend({
          executionStatus: z.string().nullable(),
          lastExecutedAt: z.string().nullable(),
        }),
      ),
      verified: z.boolean(),
      suspectCount: z.number().int(),
      gaps: z.array(rtmGapSchema),
    }),
  ),
  totals: rtmTotalsSchema,
})

app.get(
  '/:designId/rtm',
  adapt(
    apiHandler<{ designId: string }>(
      {
        access: ({ params, user }) =>
          requireDesignAccess(user.id, params.designId),
        openapi: {
          summary: 'Requirements traceability matrix for a design',
          description:
            'Every requirement of the design with what it is allocated to, what satisfies it and what verifies it, read at a version context: main as it stands when no context is given, else the branch, tag or commit named. Each link carries its suspect state, each row the one "verified" rule and its gaps, and the totals count rows. A tag is the compliance snapshot: claims are judged against the rows the tag holds.',
          request: {
            params: z.object({ designId: z.string().uuid() }),
            query: rtmQuerySchema,
          },
          responses: {
            200: { schema: requirementsMatrixSchema },
          },
        },
      },
      async ({ params, request }) => {
        const { designId } = params
        const query = parseQuery(request, rtmQuerySchema)
        // The context is the query string's word, and the design check above
        // says nothing about it — same rule as GET /:id/structure.
        if (query.branch) await requireBranchOfDesign(designId, query.branch)
        if (query.tag) await requireTagOfDesign(designId, query.tag)
        if (query.commit) await requireCommitOfDesign(designId, query.commit)
        const context = VersionResolver.parseContext({
          designId,
          branch: query.branch,
          tag: query.tag,
          commit: query.commit,
        }) ?? { type: 'released', designId }
        return RequirementsMatrixService.forDesign(designId, context)
      },
    ),
  ),
)

// GET /api/designs/:designId/requirements-export — the requirements as a sheet
// the requirements import reads back: every import field but the revision,
// the parent by item number. CSV by default, XLSX with `format=xlsx`.
app.get(
  '/:designId/requirements-export',
  adapt(
    apiHandler<{ designId: string }>(
      {
        permission: ['requirements', 'read'],
        access: ({ params, user }) =>
          requireDesignAccess(user.id, params.designId),
      },
      async ({ params, request, user }) => {
        const design = await DesignService.getById(params.designId)
        if (!design) throw new NotFoundError('Design', params.designId)
        const url = new URL(request.url, 'http://localhost')
        const format = parseSheetFormat(url.searchParams.get('format'))
        const rows = await RequirementService.exportRows(
          params.designId,
          user.id,
        )
        return sheetResponse({
          fields: REQUIREMENT_SHEET_FIELDS,
          rows: rows.map((row) => ({ ...row })),
          format,
          fileName: `${design.code}-requirements`,
          sheetName: 'Requirements',
        })
      },
    ),
  ),
)

// GET /api/designs/:designId/test-coverage
app.get(
  '/:designId/test-coverage',
  adapt(
    apiHandler<{ designId: string }>(
      {
        access: ({ params, user }) =>
          requireDesignAccess(user.id, params.designId),
      },
      async ({ params }) => {
        const { designId } = params
        const coverage = await VerificationService.getTestCoverage(designId)

        return { coverage }
      },
    ),
  ),
)

// GET /api/designs/:designId/verification-gaps
app.get(
  '/:designId/verification-gaps',
  adapt(
    apiHandler<{ designId: string }>(
      {
        access: ({ params, user }) =>
          requireDesignAccess(user.id, params.designId),
      },
      async ({ params }) => {
        const { designId } = params
        const gaps = await VerificationService.getVerificationGaps(designId)

        return { gaps }
      },
    ),
  ),
)

export default app
