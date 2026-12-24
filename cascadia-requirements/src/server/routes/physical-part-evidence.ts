// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Cascadia PLM LLC

/**
 * The requirements a physical unit or lot carries evidence for.
 *
 * Built by a factory rather than exported as a router because the routes
 * belong to two packages at once: they live under manufacturing's
 * `/api/v1/physical-parts` and are charged that package's permissions, and
 * neither package imports the other. The composition root
 * (`cascadia-app/src/modules.server.ts`) knows both, so it supplies the
 * permission tuples and mounts the result — only where both modules run.
 */

import { Hono } from 'hono'
import type { z } from 'zod'
import type {
  PermissionAction,
  ResourceType,
} from '@cascadia/commons/auth/permissions'
import { tagged } from '@/server/adapter'
import { EvidenceService, addEvidenceSchema } from '@/services/EvidenceService'
import { apiHandler, created } from '@/api/handler'
import { requireItemAccess } from '@/auth/access'
import { NotFoundError } from '@/errors'

const adapt = tagged('PhysicalParts')

/**
 * The physical instance a path names, authorized as its own package rules it
 * (`requireItemAccess` dispatches the rule Manufacturing registered). This
 * package cannot import that one, so the type is checked by name: any other
 * item's id is not a physical part here.
 */
async function requirePhysicalPartAccess(
  userId: string,
  physicalPartId: string,
): Promise<void> {
  const item = await requireItemAccess(userId, physicalPartId)
  if (item.itemType !== 'PhysicalPart') {
    throw new NotFoundError('Physical part', physicalPartId)
  }
}

/** What the instance's own package charges for reading and writing it. */
export interface PhysicalPartEvidencePermissions {
  read: [ResourceType, PermissionAction]
  update: [ResourceType, PermissionAction]
}

/** The evidence routes, to mount under the physical-part resource. */
export function createPhysicalPartEvidenceRoutes(
  permissions: PhysicalPartEvidencePermissions,
): Hono {
  const app = new Hono()

  // GET /api/v1/physical-parts/:id/evidence — requirement evidence links
  app.get(
    '/:id/evidence',
    adapt(
      apiHandler<{ id: string }>(
        { permission: permissions.read },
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
          permission: permissions.update,
          openapi: {
            summary:
              "Assert that this instance's documents evidence a requirement",
          },
        },
        async ({ body: { requirementId, note }, params, user }) => {
          await requirePhysicalPartAccess(user.id, params.id)
          // Evidence is written onto the requirement, and read back from it
          await requireItemAccess(user.id, requirementId)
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
        { permission: permissions.update },
        async ({ params, user }) => {
          await requirePhysicalPartAccess(user.id, params.id)
          await EvidenceService.removeEvidence(params.id, params.edgeId)
          return { success: true }
        },
      ),
    ),
  )

  return app
}
