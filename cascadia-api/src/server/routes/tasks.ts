// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Cascadia PLM LLC

import { Hono } from 'hono'
import { tagged } from '../adapter'
import type { Task } from '@cascadia/commons/items/types/task'
import { ItemService } from '@/items/services/ItemService'
import { NotFoundError } from '@/errors'
import { apiHandler } from '@/api/handler'
import { itemReadEchoFields } from '@/api/item-read-echo'
import { taskUpdateSchema } from '@/api/schemas'
import { requireItemAccess } from '@/auth/access'
import { requireNamedReachOnItem } from '@/auth/item-body-gates'
// Register item types (server-side version)
import '@/items/registerItemTypes.server'

const adapt = tagged('Tasks')

const app = new Hono()

// GET /api/tasks/:id
app.get(
  '/:id',
  adapt(
    apiHandler<{ id: string }>(
      { permission: ['tasks', 'read'] },
      async ({ params, user }) => {
        const { id } = params
        await requireItemAccess(user.id, id)
        const task = await ItemService.findById(id)
        if (!task) throw new NotFoundError('Task', id)
        return { task }
      },
    ),
  ),
)

// PUT /api/tasks/:id
app.put(
  '/:id',
  adapt(
    apiHandler<{ id: string }>(
      {
        permission: ['tasks', 'update'],
        access: ({ params, user }) => requireItemAccess(user.id, params.id),
        body: taskUpdateSchema,
        ignoreKeys: () => itemReadEchoFields('Task'),
      },
      // The schema permits `null` where the column is nullable, which the
      // Task interface spells as an absent optional; both the service and the
      // type handler read null as "clear the column".
      async ({ params, body, user }) => {
        await requireNamedReachOnItem(user.id, params.id, body)
        const task = await ItemService.update<Task>(
          params.id,
          body as Partial<Task>,
          user.id,
        )
        return { task }
      },
    ),
  ),
)

// DELETE /api/tasks/:id
app.delete(
  '/:id',
  adapt(
    apiHandler<{ id: string }>(
      { permission: ['tasks', 'delete'] },
      async ({ params, user }) => {
        await requireItemAccess(user.id, params.id)
        await ItemService.delete(params.id, user.id)
        return { success: true }
      },
    ),
  ),
)

export default app
