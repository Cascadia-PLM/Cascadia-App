// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Cascadia PLM LLC

import { Hono } from 'hono'
import { z } from 'zod'
import { eq } from 'drizzle-orm'
import { tagged } from '../adapter'
import type { Part } from '@cascadia/commons/items/types/part'
import type { PartUpdate } from '@/api/schemas'
import { ItemService } from '@/items/services/ItemService'
import { ParametricResolutionService } from '@/services/ParametricResolutionService'
import { NotFoundError } from '@/errors'
import { apiHandler } from '@/api/handler'
import { itemReadEchoFields } from '@/api/item-read-echo'
import { requireItemAccess } from '@/auth/access'
import { mountRoutes } from '@/api/route-registry'
import { partUpdateSchema } from '@/api/schemas'
import { db } from '@/db'
import {
  items,
  workInstructionPartAttachments,
  workInstructions,
} from '@/db/schema'
// Register item types (server-side version)
import '@/items/registerItemTypes.server'

const adapt = tagged('Parts')

const app = new Hono()

const partIdParamSchema = z.object({ id: z.string().uuid() })
const partResponseSchema = z
  .object({
    id: z.string().uuid(),
    name: z.string().nullable(),
    partType: z.string().nullable(),
  })
  .passthrough()

// GET /api/parts/:id
app.get(
  '/:id',
  adapt(
    apiHandler<{ id: string }>(
      {
        permission: ['parts', 'read'],
        openapi: {
          summary: 'Get a part by ID',
          request: { params: partIdParamSchema },
          responses: {
            200: { schema: z.object({ part: partResponseSchema }) },
          },
        },
      },
      async ({ params, user }) => {
        const { id } = params
        await requireItemAccess(user.id, id)
        const part = await ItemService.findById(id)
        if (!part) throw new NotFoundError('Part', id)
        return { part }
      },
    ),
  ),
)

// PUT /api/parts/:id
app.put(
  '/:id',
  adapt(
    // Both type arguments are spelled out: naming `TParams` turns off
    // inference for the rest, so `TBody` would fall back to `unknown` and
    // `body` would arrive untyped. Any route that declares both params and a
    // body schema names both.
    apiHandler<{ id: string }, PartUpdate>(
      {
        permission: ['parts', 'update'],
        body: partUpdateSchema,
        ignoreKeys: () => itemReadEchoFields('Part'),
        openapi: {
          summary: 'Update a part',
          request: { params: partIdParamSchema },
          responses: {
            200: { schema: z.object({ part: partResponseSchema }) },
          },
        },
      },
      async ({ params, body, user }) => {
        const { id } = params
        await requireItemAccess(user.id, id)
        // The schema permits `null` where the column is nullable, which the
        // Part interface spells as an absent optional. `ItemService.update`
        // and the part type handler both read null as "clear the column".
        const part = await ItemService.update<Part>(
          id,
          body as Partial<Part>,
          user.id,
        )
        return { part }
      },
    ),
  ),
)

// DELETE /api/parts/:id
app.delete(
  '/:id',
  adapt(
    apiHandler<{ id: string }>(
      {
        permission: ['parts', 'delete'],
        openapi: {
          summary: 'Delete a part',
          request: { params: partIdParamSchema },
          responses: {
            200: { schema: z.object({ success: z.boolean() }) },
          },
        },
      },
      async ({ params, user }) => {
        const { id } = params
        await requireItemAccess(user.id, id)
        await ItemService.delete(id, user.id)
        return { success: true }
      },
    ),
  ),
)

// Generative CAD actions on a part are contributed by an optional package and
// mount here. Nothing is registered on a core-only build. Placed ahead of the
// remaining /:id/* routes for readability; the paths do not overlap.
mountRoutes(app, 'parts')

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
