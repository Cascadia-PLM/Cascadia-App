// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Cascadia PLM LLC

/**
 * The requirements an item satisfies. Mounted under `/api/v1/items` through
 * the `items` mount point.
 */

import { Hono } from 'hono'
import { tagged } from '@/server/adapter'
import { getResourceType } from '@/items/item-type-resources'
import { RequirementService } from '@/services/RequirementService'
import { apiHandler } from '@/api/handler'
import { requireItemAccess } from '@/auth/access'
import { requirePermission } from '@/auth/server'

const adapt = tagged('Items')
const app = new Hono()

// GET /api/items/:id/satisfied-requirements
//
// See the tuple note above GET /:id/at-context.
app.get(
  '/:id/satisfied-requirements',
  adapt(
    apiHandler<{ id: string }>({}, async ({ params, request, user }) => {
      const subject = await requireItemAccess(user.id, params.id)
      await requirePermission(
        request,
        getResourceType(subject.itemType),
        'read',
      )
      const { id } = params
      const satisfiedRequirements =
        await RequirementService.getRequirementsSatisfiedBy(id)

      return { requirements: satisfiedRequirements }
    }),
  ),
)

export default app
