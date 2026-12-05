// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Cascadia PLM LLC

/**
 * The test cases that validate a part. Mounted under `/api/v1/parts` through
 * the `parts` mount point.
 */

import { Hono } from 'hono'
import { z } from 'zod'
import { tagged } from '@/server/adapter'
import { VerificationService } from '@/services/VerificationService'
import { ValidationError } from '@/errors'
import { apiHandler, created } from '@/api/handler'
import { requireItemAccess, requireItemsAccess } from '@/auth/access'

const adapt = tagged('Parts')
const app = new Hono()

// POST /api/parts/:id/validate
app.post(
  '/:id/validate',
  adapt(
    apiHandler<{ id: string }, { testCaseIds: Array<string> }>(
      {
        // A validation link is the part's own claim about its tests (the
        // edit guard falls on the part end), so it charges the part's tuple.
        // Declared nowhere until 2026-10-09: role grants were never consulted
        // and a read-only key could rewire any part's validation.
        permission: ['parts', 'update'],
        access: ({ params, user }) => requireItemAccess(user.id, params.id),
        body: z.object({
          testCaseIds: z.array(z.string().uuid()).max(1000),
        }),
      },
      async ({ params, body: { testCaseIds }, user }) => {
        const { id } = params

        // The test cases, which `access:` cannot reach — it runs before the
        // body is read, and only the part is named in the path.
        await requireItemsAccess(user.id, testCaseIds)

        // Link each test case to this part (testCase -> part)
        for (const testCaseId of testCaseIds) {
          await VerificationService.linkValidation(testCaseId, [id], user.id)
        }

        return created({ success: true })
      },
    ),
  ),
)

// DELETE /api/parts/:id/validate
app.delete(
  '/:id/validate',
  adapt(
    apiHandler<{ id: string }>(
      { permission: ['parts', 'update'] },
      async ({ request, params, user }) => {
        const { id } = params
        await requireItemAccess(user.id, id)
        const url = new URL(request.url)
        const testCaseId = url.searchParams.get('testCaseId')

        if (!testCaseId) {
          throw new ValidationError('testCaseId query parameter is required')
        }

        await requireItemsAccess(user.id, [testCaseId])
        await VerificationService.unlinkValidation(testCaseId, id, user.id)

        return { success: true }
      },
    ),
  ),
)

// GET /api/parts/:id/validating-tests
app.get(
  '/:id/validating-tests',
  adapt(
    apiHandler<{ id: string }>(
      { permission: ['parts', 'read'] },
      async ({ params, user }) => {
        const { id } = params
        await requireItemAccess(user.id, id)
        const tests = await VerificationService.getValidatingTests(id)

        return { tests }
      },
    ),
  ),
)

export default app
