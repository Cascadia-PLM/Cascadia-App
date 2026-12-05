// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Cascadia PLM LLC

/**
 * What manufacturing adds beneath a part: the attributes a parametric block
 * can resolve, and the work instructions attached to it. Mounted under
 * `/api/v1/parts` through the `parts` mount point.
 */

import { Hono } from 'hono'
import { eq } from 'drizzle-orm'
import { tagged } from '@/server/adapter'
import { ParametricResolutionService } from '@/services/ParametricResolutionService'
import { NotFoundError } from '@/errors'
import { apiHandler } from '@/api/handler'
import { requireItemAccess } from '@/auth/access'
import { db } from '@/db'
import { items } from '@/db/schema'
import {
  workInstructionPartAttachments,
  workInstructions,
} from '@/db/schema/manufacturing'

const adapt = tagged('Parts')
const app = new Hono()

// GET /api/parts/:id/resolvable-attributes
app.get(
  '/:id/resolvable-attributes',
  adapt(
    apiHandler<{ id: string }>(
      { permission: ['parts', 'read'] },
      async ({ params, user }) => {
        const { id } = params
        await requireItemAccess(user.id, id)
        const attributes =
          await ParametricResolutionService.getResolvableAttributes(id)

        return { attributes }
      },
    ),
  ),
)

// GET /api/parts/:id/work-instructions
app.get(
  '/:id/work-instructions',
  adapt(
    apiHandler<{ id: string }>(
      { permission: ['parts', 'read'] },
      async ({ params, user }) => {
        const { id } = params
        // Verify part exists
        const [part] = await db
          .select()
          .from(items)
          .where(eq(items.id, id))
          .limit(1)

        if (!part || part.itemType !== 'Part') {
          throw new NotFoundError('Part', id)
        }

        // The row is already in hand, so this costs no second read.
        await requireItemAccess(user.id, part)

        // Get work instructions attached to this part
        const attachedWIs = await db
          .select({
            attachmentId: workInstructionPartAttachments.id,
            inheritToMBOM: workInstructionPartAttachments.inheritToMBOM,
            createdAt: workInstructionPartAttachments.createdAt,
            workInstruction: {
              id: items.id,
              itemNumber: items.itemNumber,
              name: items.name,
              revision: items.revision,
              state: items.state,
            },
            workInstructionDetails: {
              description: workInstructions.description,
              estimatedTime: workInstructions.estimatedTime,
              difficulty: workInstructions.difficulty,
            },
          })
          .from(workInstructionPartAttachments)
          .innerJoin(
            items,
            eq(workInstructionPartAttachments.workInstructionId, items.id),
          )
          .innerJoin(
            workInstructions,
            eq(
              workInstructionPartAttachments.workInstructionId,
              workInstructions.itemId,
            ),
          )
          .where(eq(workInstructionPartAttachments.partId, id))

        // Flatten the response
        const workInstructionsList = attachedWIs.map((row) => ({
          attachmentId: row.attachmentId,
          inheritToMBOM: row.inheritToMBOM,
          attachedAt: row.createdAt,
          id: row.workInstruction.id,
          itemNumber: row.workInstruction.itemNumber,
          name: row.workInstruction.name,
          revision: row.workInstruction.revision,
          state: row.workInstruction.state,
          description: row.workInstructionDetails.description,
          estimatedTime: row.workInstructionDetails.estimatedTime,
          difficulty: row.workInstructionDetails.difficulty,
        }))

        return { workInstructions: workInstructionsList }
      },
    ),
  ),
)

export default app
