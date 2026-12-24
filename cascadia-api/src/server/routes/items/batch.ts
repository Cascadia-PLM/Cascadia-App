// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Cascadia PLM LLC

import { Hono } from 'hono'
import { tagged } from '../../adapter'
import { batchItemError } from './batch-refusal'
import type { ResourceType } from '@cascadia/commons/auth/permissions'
import type { BaseItem } from '@cascadia/commons/items/types/base'
import { requirePermission } from '@/auth/server'
import { ValidationError } from '@/errors'
import { getResourceType } from '@/items/item-type-resources'
import { ItemService } from '@/items/services/ItemService'
import { apiHandler, jsonResponse } from '@/api/handler'
import {
  requireBranchAccess,
  requireDesignAccess,
  requireItemAccess,
} from '@/auth/access'
import {
  requireNamedReach,
  requireNamedReachOfRows,
} from '@/auth/item-body-gates'
import { batchCreateRequestSchema } from '@/api'
import {
  batchDeleteRequestSchema,
  batchUpdateRequestSchema,
  itemUpdateSchemaFor,
} from '@/api/schemas'
import {
  jobAccepted,
  jobAcceptedSchema,
  submitForRequest,
} from '@/jobs/accepted'
import { BATCH_CREATE_JOB_TYPE } from '@/jobs/definitions/import/config'

const adapt = tagged('Items')

const app = new Hono()

interface BatchDeleteResult {
  deleted: Array<{
    id: string
    masterId: string
  }>
  errors: Array<{
    id: string
    error: string
    details?: string
  }>
}

interface BatchUpdateResult {
  updated: Array<BaseItem>
  errors: Array<{
    id: string
    error: string
    details?: string
  }>
}

// POST /api/items/batch-create
//
// Queues the batch as a background job and answers 202 — there is no size
// limit, because the rows are no longer written inside this request. Every
// check below runs first, against the whole batch, so a batch is either
// refused here or queued whole.
app.post(
  '/batch-create',
  adapt(
    apiHandler(
      {
        body: batchCreateRequestSchema,
        openapi: {
          summary: 'Create many items in one request',
          description:
            'Queues the batch as a background job and answers 202 with its ' +
            'id. Poll `GET /api/v1/jobs/{id}` (also given in the `Location` ' +
            "header); once it completes, the job's `result` is " +
            '`{ created, errors }` — every created item, and every row that ' +
            'failed with the reason. There is no size limit. The whole batch ' +
            'is authorized before it is queued: the create permission for ' +
            'each item type in it, access to every design and branch it ' +
            'names, and `system:manage` for `bypassBranchProtection`. Runs ' +
            'on the jobs worker: answers 503 when the job queue cannot be ' +
            'reached.',
          responses: {
            202: { schema: jobAcceptedSchema, description: 'Batch queued' },
          },
        },
      },
      async ({ request, user, body }) => {
        const userId = user.id

        const { items: requestItems, bypassBranchProtection } = body

        // Gate every distinct item type up front, before anything is queued —
        // a mixed batch must not half-apply and then 403.
        const requiredResources = new Set(
          requestItems.map((i) => getResourceType(i.itemType)),
        )
        for (const resource of requiredResources) {
          await requirePermission(request, resource, 'create')
        }

        // Writing directly to a protected branch is an admin override, not a
        // caller-supplied option.
        if (bypassBranchProtection) {
          await requirePermission(request, 'system', 'manage')
        }

        // A change order is defined by the designs it touches and this route
        // has no way to take them, so one created here would be linked to
        // nothing — outside every program and therefore visible to everyone.
        // `POST /api/v1/items` refuses it for that reason; this was the last
        // live path to the same link-less ECO.
        if (requestItems.some((i) => i.itemType === 'ChangeOrder')) {
          throw new ValidationError(
            'Create change orders via POST /api/v1/change-orders, which takes the designs they affect',
          )
        }

        // The type verb above is instance-blind: it answers "may this caller
        // create parts", never "here". Program membership is what answers
        // that, and this route had no such check on either write path — a
        // caller holding the type verb could write into any program's design
        // or branch by knowing an id. Same pre-flight shape as the RBAC loop
        // and for the same reason: a mixed batch must fail whole.
        //
        // `data` is `z.record(z.string(), z.unknown())`, so nothing narrows
        // for free — read both ids defensively, or a branchId that arrived as
        // a number slips past the gate into `createOnBranch`.
        //
        // `branchId` wins over `designId` on a row that carries both, because
        // `createOnBranch` takes the design from the branch and ignores what
        // the body says — checking the id it will actually use is the only
        // check worth making.
        //
        // A row carrying neither is admitted, exactly as `POST /api/v1/items`
        // admits one at its `if (itemData.designId)`. With ChangeOrder gone
        // above, none of the types left here legitimately lacks a design, so
        // such a row is the open design-less-item-type question rather than
        // this route's to settle.
        const branchIds = new Set<string>()
        const designIds = new Set<string>()
        for (const { data } of requestItems) {
          const { branchId, designId } = data as {
            branchId?: unknown
            designId?: unknown
          }
          if (typeof branchId === 'string') {
            branchIds.add(branchId)
          } else if (typeof designId === 'string') {
            designIds.add(designId)
          }
        }
        for (const branchId of branchIds) {
          await requireBranchAccess(userId, branchId)
        }
        for (const designId of designIds) {
          await requireDesignAccess(userId, designId)
        }

        // The same for what else a row names: a definition, a parent, a part
        for (const itemType of new Set(requestItems.map((i) => i.itemType))) {
          await requireNamedReachOfRows(
            userId,
            itemType,
            requestItems
              .filter((i) => i.itemType === itemType)
              .map((i) => i.data),
          )
        }

        // Admitted whole: every row of the batch is one this caller may
        // write. The rows are written on the jobs worker
        // (`BatchCreateService`), which re-checks none of the above.
        const job = await submitForRequest(
          BATCH_CREATE_JOB_TYPE,
          { userId, request: body },
          userId,
        )
        return jobAccepted(job)
      },
    ),
  ),
)

// POST /api/items/batch-delete
app.post(
  '/batch-delete',
  adapt(
    apiHandler(
      { body: batchDeleteRequestSchema },
      async ({ request, user, body }) => {
        const userId = user.id
        const { itemIds, branchId, commitMessage } = body

        // Limit batch size to prevent abuse
        if (itemIds.length > 100) {
          throw new ValidationError('Batch size limited to 100 items')
        }

        // Verify branch exists and user has access
        await requireBranchAccess(user.id, branchId)

        // Resolve items first so type permissions are checked before any
        // deletion — a mixed batch must not half-apply and then 403.
        const resolvedItems = new Map<
          string,
          Awaited<ReturnType<typeof ItemService.findById>>
        >()
        const requiredResources = new Set<ResourceType>()
        for (const itemId of itemIds) {
          const item = await ItemService.findById(itemId)
          resolvedItems.set(itemId, item)
          if (item) {
            requiredResources.add(getResourceType(item.itemType))
          }
        }
        for (const resource of requiredResources) {
          await requirePermission(request, resource, 'delete')
        }

        const deleted: Array<{ id: string; masterId: string }> = []
        const errors: Array<{ id: string; error: string; details?: string }> =
          []

        // Process each item
        for (const itemId of itemIds) {
          try {
            const item = resolvedItems.get(itemId) ?? null
            if (!item) {
              errors.push({
                id: itemId,
                error: 'Item not found',
              })
              continue
            }

            if (!item.masterId) {
              errors.push({
                id: itemId,
                error: 'Item has no masterId',
              })
              continue
            }

            await requireItemAccess(userId, itemId)

            // Delete the item on the branch
            await ItemService.deleteOnBranch(
              item.masterId,
              branchId,
              commitMessage || `Batch delete: ${item.itemNumber}`,
              userId,
            )

            deleted.push({
              id: itemId,
              masterId: item.masterId,
            })
          } catch (error) {
            errors.push({
              id: itemId,
              ...batchItemError(error, 'Failed to delete item'),
            })
          }
        }

        const result: BatchDeleteResult = {
          deleted,
          errors,
        }

        // Return 207 Multi-Status if there are both successes and errors
        // Return 200 OK if all succeeded
        // Return 400 Bad Request if all failed
        let status = 200
        if (errors.length > 0 && deleted.length > 0) {
          status = 207 // Multi-Status
        } else if (errors.length > 0 && deleted.length === 0) {
          status = 400
        }

        return jsonResponse(result, status)
      },
    ),
  ),
)

// POST /api/items/batch-update
app.post(
  '/batch-update',
  adapt(
    apiHandler(
      { body: batchUpdateRequestSchema },
      async ({ request, user, body }) => {
        const userId = user.id
        const { items: requestItems, commitMessage } = body

        if (requestItems.length > 100) {
          throw new ValidationError('Batch size limited to 100 items')
        }

        // Resolve item types first so permissions are checked before any
        // update — a mixed batch must not half-apply and then 403. The items
        // are kept because the update schema depends on their type (below).
        const requiredResources = new Set<ResourceType>()
        const storedById = new Map<
          string,
          NonNullable<Awaited<ReturnType<typeof ItemService.findById>>>
        >()
        for (const itemRequest of requestItems) {
          const item = await ItemService.findById(itemRequest.id)
          if (item) {
            storedById.set(itemRequest.id, item)
            requiredResources.add(getResourceType(item.itemType))
          }
        }
        for (const resource of requiredResources) {
          await requirePermission(request, resource, 'update')
        }

        const updated: Array<BaseItem> = []
        const errors: Array<{ id: string; error: string; details?: string }> =
          []

        for (const itemRequest of requestItems) {
          try {
            const { id, data } = itemRequest

            // The type verb above never says "this one"
            await requireItemAccess(userId, id)

            // Validate against the stored item's own update schema, the same
            // way `PUT /api/v1/items/:id` does. `ItemService.update` does not
            // validate — the merge and conflict paths feed it stored rows,
            // not user input — so without this the request body reached the
            // type handler as sent: a bogus `partType` was written to a
            // varchar with no CHECK behind it, and a non-numeric
            // `leadTimeDays` surfaced as a raw Postgres message.
            //
            // An id that resolved to nothing above is left alone, so
            // `ItemService.update` raises the NotFoundError and the catch
            // below records it against that row like any other failure.
            const stored = storedById.get(id)
            let validatedData: Record<string, unknown> = data
            if (stored) {
              const parsed = itemUpdateSchemaFor(stored.itemType).safeParse(
                data,
              )
              if (!parsed.success) {
                throw ValidationError.fromZodError(parsed.error)
              }
              validatedData = parsed.data
              await requireNamedReach(
                userId,
                stored.itemType,
                validatedData,
                stored,
              )
            }

            // Build update data - spread item data and add commit message if provided
            const updateData: Record<string, unknown> = { ...validatedData }
            if (commitMessage) {
              updateData.commitMessage = commitMessage
            }

            // Update the item using ItemService
            const updatedItem = await ItemService.update(id, updateData, userId)
            updated.push(updatedItem)
          } catch (error) {
            errors.push({
              id: itemRequest.id,
              ...batchItemError(error, 'Failed to update item'),
            })
          }
        }

        const result: BatchUpdateResult = {
          updated,
          errors,
        }

        // Return 207 Multi-Status if there are both successes and errors
        // Return 200 OK if all succeeded
        // Return 400 Bad Request if all failed
        let status = 200
        if (errors.length > 0 && updated.length > 0) {
          status = 207 // Multi-Status
        } else if (errors.length > 0 && updated.length === 0) {
          status = 400
        }

        return jsonResponse(result, status)
      },
    ),
  ),
)

export default app
