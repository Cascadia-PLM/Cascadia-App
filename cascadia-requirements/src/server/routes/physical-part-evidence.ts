// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Cascadia PLM LLC

/**
 * The requirements a physical unit or lot carries evidence for. Mounted under
 * `/api/v1/physical-parts` through the `physical-parts` mount point: the
 * routes exist only where both this module and manufacturing execution run.
 */

import { Hono } from 'hono'
import type { z } from 'zod'
import { tagged } from '@/server/adapter'
import { EvidenceService, addEvidenceSchema } from '@/services/EvidenceService'
import { apiHandler, created } from '@/api/handler'
import { requirePhysicalPartAccess } from '@/auth/access'

const adapt = tagged('PhysicalParts')
const app = new Hono()

// GET /api/v1/physical-parts/:id/evidence — requirement evidence links
app.get(
  '/:id/evidence',
  adapt(
    apiHandler<{ id: string }>(
      { permission: ['physical_parts', 'read'] },
      async ({ params, user }) => {
        await requirePhysicalPartAccess(user.id, params.id)
        const evidence = await EvidenceService.listEvidence(params.id)
        return { evidence }
      },
    ),
  ),
)

// POST /api/v1/physical-parts/:id/evidence — assert requirement evidence
app.post(
  '/:id/evidence',
  adapt(
    apiHandler<{ id: string }, z.infer<typeof addEvidenceSchema>>(
      {
        body: addEvidenceSchema,
        permission: ['physical_parts', 'update'],
        openapi: {
          summary:
            "Assert that this instance's documents evidence a requirement",
        },
      },
      async ({ body: { requirementId, note }, params, user }) => {
        await requirePhysicalPartAccess(user.id, params.id)
        const link = await EvidenceService.addEvidence(
          params.id,
          requirementId,
          user.id,
          note,
        )
        return created({ link })
      },
    ),
  ),
)

// DELETE /api/v1/physical-parts/:id/evidence/:edgeId
app.delete(
  '/:id/evidence/:edgeId',
  adapt(
    apiHandler<{ id: string; edgeId: string }>(
      { permission: ['physical_parts', 'update'] },
      async ({ params, user }) => {
        await requirePhysicalPartAccess(user.id, params.id)
        await EvidenceService.removeEvidence(params.id, params.edgeId)
        return { success: true }
      },
    ),
  ),
)

export default app
