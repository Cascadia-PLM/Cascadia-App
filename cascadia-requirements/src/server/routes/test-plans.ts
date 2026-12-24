// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Cascadia PLM LLC

import { Hono } from 'hono'
import { z } from 'zod'
import { tagged } from '@/server/adapter'
import { requireBranchOfDesign } from '@/server/routes/design-context'
import { VerificationService } from '@/services/VerificationService'
import { apiHandler, parseQuery } from '@/api/handler'
import { requireItemAccess } from '@/auth/access'
import '@/items/registerItemTypes.server'

const adapt = tagged('Test Plans')

const app = new Hono()

const testCaseSummarySchema = z.object({
  id: z.string().uuid(),
  itemNumber: z.string(),
  name: z.string().nullable(),
  state: z.string(),
  testType: z.string().nullable(),
  executionStatus: z.string().nullable(),
  lastExecutedAt: z.date().nullable(),
})

/** The branch the plan is read at: main when none is named. */
const testCasesQuerySchema = z.object({ branch: z.string().uuid().optional() })

// GET /api/v1/test-plans/:id/test-cases
app.get(
  '/:id/test-cases',
  adapt(
    apiHandler<{ id: string }>(
      {
        permission: ['test_plans', 'read'],
        openapi: {
          summary: 'List the test cases belonging to a test plan',
          request: {
            params: z.object({ id: z.string().uuid() }),
            query: testCasesQuerySchema,
          },
          responses: {
            200: {
              schema: z.object({ testCases: z.array(testCaseSummarySchema) }),
            },
          },
        },
      },
      async ({ params, request, user }) => {
        const plan = await requireItemAccess(user.id, params.id)
        const { branch } = parseQuery(request, testCasesQuerySchema)
        // The branch is the query string's word, and the check above says
        // nothing about it
        if (branch) await requireBranchOfDesign(plan.designId ?? '', branch)
        const testCases = await VerificationService.getTestCasesForPlan(
          params.id,
          branch,
        )
        return { testCases }
      },
    ),
  ),
)

export default app
