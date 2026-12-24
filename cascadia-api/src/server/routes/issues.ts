// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Cascadia PLM LLC

import { Hono } from 'hono'
import { tagged } from '../adapter'
import type { Issue } from '@cascadia/commons/items/types/issue'
import { ItemService } from '@/items/services/ItemService'
import { NotFoundError } from '@/errors'
import { apiHandler } from '@/api/handler'
import { itemReadEchoFields } from '@/api/item-read-echo'
import { issueUpdateSchema } from '@/api/schemas'
import { requireItemAccess } from '@/auth/access'
import { requireNamedReachOnItem } from '@/auth/item-body-gates'
// Register item types (server-side version)
import '@/items/registerItemTypes.server'

const adapt = tagged('Issues')

const app = new Hono()

// GET /api/issues/:id
app.get(
  '/:id',
  adapt(
    apiHandler<{ id: string }>(
      { permission: ['issues', 'read'] },
      async ({ params, user }) => {
        const { id } = params
        await requireItemAccess(user.id, id)
        const issue = await ItemService.findById(id)
        if (!issue) throw new NotFoundError('Issue', id)
        return { issue }
      },
    ),
  ),
)

// PUT /api/issues/:id
app.put(
  '/:id',
  adapt(
    apiHandler<{ id: string }>(
      {
        permission: ['issues', 'update'],
        access: ({ params, user }) => requireItemAccess(user.id, params.id),
        body: issueUpdateSchema,
        ignoreKeys: () => itemReadEchoFields('Issue'),
      },
      // The schema permits `null` where the column is nullable, which the
      // Issue interface spells as an absent optional; both the service and the
      // type handler read null as "clear the column".
      async ({ params, body, user }) => {
        // The `access` gate above answered for the issue where it sits now,
        // not for the program and the designs it is being filed under, nor
        // for the items it names. Clearing one needs no such check: that only
        // narrows the row's reach, to cross-program authority.
        await requireNamedReachOnItem(user.id, params.id, body)

        const issue = await ItemService.update<Issue>(
          params.id,
          body as Partial<Issue>,
          user.id,
        )
        return { issue }
      },
    ),
  ),
)

// DELETE /api/issues/:id
app.delete(
  '/:id',
  adapt(
    apiHandler<{ id: string }>(
      { permission: ['issues', 'delete'] },
      async ({ params, user }) => {
        await requireItemAccess(user.id, params.id)
        await ItemService.delete(params.id, user.id)
        return { success: true }
      },
    ),
  ),
)

export default app
