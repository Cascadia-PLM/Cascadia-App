// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Cascadia PLM LLC

import { Hono } from 'hono'
import type { z } from 'zod'
import { tagged } from '@/server/adapter'
import {
  MbomService,
  createMbomSchema,
  reviewUpstreamChangeSchema,
} from '@/services/MbomService'
import { DesignService } from '@/services/DesignService'
import { NotFoundError, ValidationError } from '@/errors'
import { requireDesignAccess } from '@/auth/access'
import { requireDesignUpdateAuthority } from '@/auth/design-authority'
import { requireKeyScope } from '@/auth/server'
import { apiHandler, created } from '@/api/handler'

const adapt = tagged('MBOM')

const app = new Hono()

// POST /api/mbom
app.post(
  '/',
  adapt(
    apiHandler<Record<string, string>, z.infer<typeof createMbomSchema>>(
      { permission: ['designs', 'create'], body: createMbomSchema },
      async ({ body, user }) => {
        // Verify user has access to the source design
        await requireDesignAccess(user.id, body.sourceDesignId)

        const result = await MbomService.createFromEbom(body, user.id)

        return created(result)
      },
    ),
  ),
)

// GET /api/mbom/:designId/upstream-changes
app.get(
  '/:designId/upstream-changes',
  adapt(
    apiHandler<{ designId: string }>({}, async ({ params, user }) => {
      const { designId } = params

      // Verify design exists and is a Manufacturing design
      const design = await DesignService.getById(designId)
      if (!design) {
        throw new NotFoundError('Design', designId)
      }

      if (design.designType !== 'Manufacturing') {
        throw new ValidationError('Design is not a Manufacturing design')
      }

      // Verify user has access to the design
      await requireDesignAccess(user.id, designId)

      const changes = await MbomService.getPendingUpstreamChanges(designId)

      return { changes }
    }),
  ),
)

// POST /api/mbom/:designId/upstream-changes/:id/review
app.post(
  '/:designId/upstream-changes/:id/review',
  adapt(
    apiHandler<
      { designId: string; id: string },
      z.infer<typeof reviewUpstreamChangeSchema>
    >({ body: reviewUpstreamChangeSchema }, async (context) => {
      const { body, params, request, user } = context
      const { designId, id } = params

      // Verify design exists and is a Manufacturing design
      const design = await DesignService.getById(designId)
      if (!design) {
        throw new NotFoundError('Design', designId)
      }

      if (design.designType !== 'Manufacturing') {
        throw new ValidationError('Design is not a Manufacturing design')
      }

      // The answer is the MBOM's record of what its owners decided, so giving
      // it is changing the MBOM
      await requireDesignUpdateAuthority(user.id, designId)
      await requireKeyScope(request, 'designs', 'update')

      const result = await MbomService.reviewUpstreamChange(
        designId,
        id,
        body,
        user.id,
      )

      return result
    }),
  ),
)

export default app
