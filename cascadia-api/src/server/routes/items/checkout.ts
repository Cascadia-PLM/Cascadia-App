// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Cascadia PLM LLC

import { Hono } from 'hono'
import { z } from 'zod'
import { tagged } from '../../adapter'
import { batchItemError } from './batch-refusal'
import type { items } from '@/db/schema'
import { NotFoundError, ValidationError } from '@/errors'
import { ItemService } from '@/items/services/ItemService'
import { getResourceType } from '@/items/item-type-resources'
import { canEditOnMain } from '@/items/branch-protection'
import { BranchService } from '@/services/BranchService'
import { CheckoutService } from '@/services/CheckoutService'
import { apiHandler, created, jsonResponse } from '@/api/handler'
import { requireBranchAccess, requireItemAccess } from '@/auth/access'
import { requestMay, requireKeyScope, requirePermission } from '@/auth/server'
import { apiLogger } from '@/logging/logger'
import {
  batchCheckinRequestSchema,
  batchCheckoutRequestSchema,
} from '@/api/schemas'

const adapt = tagged('Items')

const app = new Hono()

/**
 * The role permission every route here that writes asks for: updating the
 * item's own type, as saving it does.
 *
 * A checkout is the start of an edit. It takes a lock nobody else can then
 * have, and on a branch it writes a working copy, so a caller who may not save
 * the item may not take or return its checkout either. Giving one up is
 * another matter: see `cancelItemCheckout`.
 */
async function requireItemUpdate(
  request: Request,
  item: { itemType: string },
): Promise<void> {
  await requirePermission(request, getResourceType(item.itemType), 'update')
}

/**
 * `requireItemUpdate` for a batch: asked once per item type, with the answer
 * kept for every other item of it. A refusal is kept as well, so each item of
 * a type the caller may not update is refused and none is let through.
 */
function itemUpdateOncePerType(
  request: Request,
): (item: { itemType: string }) => Promise<void> {
  const answers = new Map<string, Promise<void>>()
  return (item) => {
    const answer =
      answers.get(item.itemType) ?? requireItemUpdate(request, item)
    answers.set(item.itemType, answer)
    return answer
  }
}

/** Whether the user holds the checkout of this item on this branch. */
async function holdsCheckout(
  itemId: string,
  branchId: string,
  userId: string,
): Promise<boolean> {
  const ids = z.array(z.string().uuid()).safeParse([itemId, branchId])
  if (!ids.success) return false
  const item = await ItemService.findById(itemId)
  if (!item) return false
  const { checkedOutBy } = await CheckoutService.getCheckoutStatus(
    item.masterId,
    branchId,
  )
  return checkedOutBy?.id === userId
}

/**
 * Cancel a checkout.
 *
 * Whoever holds one can always give it back, whatever their role allows by now
 * and whether or not they can still open the item: it is their lock, and as
 * long as it stands it keeps everybody else out. For anyone else the item and
 * the branch must be theirs to open, and only an administrator can end a
 * checkout they do not hold.
 */
async function cancelItemCheckout(
  request: Request,
  itemId: string,
  branchId: string,
  userId: string,
): Promise<{ currentItemId: string | null }> {
  const holds = await holdsCheckout(itemId, branchId, userId)
  if (!holds) await requireItemAccess(userId, itemId)
  const item = await ItemService.findById(itemId)
  if (!item) throw new NotFoundError('Item', itemId)
  if (holds) {
    // A key drawn narrower than its owner still needs the action
    await requireKeyScope(request, getResourceType(item.itemType), 'update')
    return CheckoutService.cancelCheckout(item.masterId, branchId, userId)
  }

  const ofAnyHolder = await requestMay(request, 'system', 'manage')
  if (!ofAnyHolder) await requireItemUpdate(request, item)
  await requireBranchAccess(userId, branchId)
  const shown = await CheckoutService.cancelCheckout(
    item.masterId,
    branchId,
    userId,
    { ofAnyHolder },
  )
  if (ofAnyHolder) {
    apiLogger.info(
      { itemId, branchId, userId },
      'An administrator released the checkout of an item',
    )
  }
  return shown
}

/** Body of the single-item checkout lifecycle routes. */
const checkoutBranchBodySchema = z.object({
  branchId: z.string().uuid(),
})

interface BatchCheckinResult {
  checkedIn: Array<{
    itemId: string
    masterId: string
  }>
  errors: Array<{
    itemId: string
    error: string
    details?: string
  }>
}

interface BatchCheckoutResult {
  checkedOut: Array<{
    itemId: string
    masterId: string
    branchItemId: string
    /**
     * The row to edit from here on, as `branchItem.currentItemId` is in the
     * answer to a single checkout. `itemId` only repeats the id asked for.
     */
    currentItemId: string | null
  }>
  errors: Array<{
    itemId: string
    error: string
    details?: string
  }>
}

// POST /api/items/batch-checkin
app.post(
  '/batch-checkin',
  adapt(
    apiHandler(
      { body: batchCheckinRequestSchema },
      async ({ body, request, user }) => {
        const { itemIds, branchId } = body

        // Limit batch size to prevent abuse
        if (itemIds.length > 100) {
          throw new ValidationError('Batch size limited to 100 items')
        }

        // Verify branch exists and user has access
        await requireBranchAccess(user.id, branchId)

        const checkedIn: Array<{ itemId: string; masterId: string }> = []
        const errors: Array<{
          itemId: string
          error: string
          details?: string
        }> = []
        const mayUpdate = itemUpdateOncePerType(request)

        // Process each item
        for (const itemId of itemIds) {
          try {
            // Get the item to retrieve masterId
            const item = await ItemService.findById(itemId)
            if (!item) {
              errors.push({
                itemId,
                error: 'Item not found',
              })
              continue
            }
            await requireItemAccess(
              user.id,
              item as unknown as typeof items.$inferSelect,
            )
            await mayUpdate(item)

            if (!item.masterId) {
              errors.push({
                itemId,
                error: 'Item has no masterId',
              })
              continue
            }

            // Check in the item (release checkout but keep changes)
            await CheckoutService.checkin(item.masterId, branchId, user.id)

            checkedIn.push({
              itemId,
              masterId: item.masterId,
            })
          } catch (error) {
            errors.push({
              itemId,
              ...batchItemError(error, 'Failed to checkin item'),
            })
          }
        }

        const result: BatchCheckinResult = {
          checkedIn,
          errors,
        }

        // Return 207 Multi-Status if there are both successes and errors
        // Return 200 OK if all succeeded
        // Return 400 Bad Request if all failed
        let status = 200
        if (errors.length > 0 && checkedIn.length > 0) {
          status = 207 // Multi-Status
        } else if (errors.length > 0 && checkedIn.length === 0) {
          status = 400
        }

        return jsonResponse(result, status)
      },
    ),
  ),
)

// POST /api/items/batch-checkout
app.post(
  '/batch-checkout',
  adapt(
    apiHandler(
      { body: batchCheckoutRequestSchema },
      async ({ body, request, user }) => {
        const { itemIds, branchId } = body

        // Limit batch size to prevent abuse
        if (itemIds.length > 100) {
          throw new ValidationError('Batch size limited to 100 items')
        }

        // Verify branch exists and user has access
        await requireBranchAccess(user.id, branchId)

        const checkedOut: BatchCheckoutResult['checkedOut'] = []
        const errors: Array<{
          itemId: string
          error: string
          details?: string
        }> = []
        const mayUpdate = itemUpdateOncePerType(request)

        // Process each item
        for (const itemId of itemIds) {
          try {
            // Get the item to retrieve masterId
            const item = await ItemService.findById(itemId)
            if (!item) {
              errors.push({
                itemId,
                error: 'Item not found',
              })
              continue
            }
            await requireItemAccess(
              user.id,
              item as unknown as typeof items.$inferSelect,
            )
            await mayUpdate(item)

            if (!item.masterId) {
              errors.push({
                itemId,
                error: 'Item has no masterId',
              })
              continue
            }

            // Checkout the item
            const branchItem = await CheckoutService.checkout(
              { itemMasterId: item.masterId, branchId },
              user.id,
            )

            checkedOut.push({
              itemId,
              masterId: item.masterId,
              branchItemId: branchItem.id,
              currentItemId: branchItem.currentItemId,
            })
          } catch (error) {
            errors.push({
              itemId,
              ...batchItemError(error, 'Failed to checkout item'),
            })
          }
        }

        const result: BatchCheckoutResult = {
          checkedOut,
          errors,
        }

        // Return 207 Multi-Status if there are both successes and errors
        // Return 201 Created if all succeeded
        // Return 400 Bad Request if all failed
        let status = 201
        if (errors.length > 0 && checkedOut.length > 0) {
          status = 207 // Multi-Status
        } else if (errors.length > 0 && checkedOut.length === 0) {
          status = 400
        }

        return jsonResponse(result, status)
      },
    ),
  ),
)

// POST /api/items/:id/cancel-checkout
app.post(
  '/:id/cancel-checkout',
  adapt(
    apiHandler<{ id: string }, z.infer<typeof checkoutBranchBodySchema>>(
      { body: checkoutBranchBodySchema },
      async ({ request, params, user, body }) => {
        // The body schema rejects first, but that 400 is decided by the body
        // alone — identical for any caller and any item id, so it discloses
        // nothing.
        const { currentItemId } = await cancelItemCheckout(
          request,
          params.id,
          body.branchId,
          user.id,
        )

        // The row to go on with: the one asked about may have been the
        // branch's copy, which a cancelled checkout can take away again
        return { success: true, currentItemId }
      },
    ),
  ),
)

// POST /api/items/:id/checkin
app.post(
  '/:id/checkin',
  adapt(
    apiHandler<{ id: string }, z.infer<typeof checkoutBranchBodySchema>>(
      { body: checkoutBranchBodySchema },
      async ({ request, params, user, body }) => {
        // The body schema rejects first, but that 400 is decided by the body
        // alone — identical for any caller and any item id, so it discloses
        // nothing. With a valid body, whether the item in the path is
        // reachable is still the first per-item answer: without that, these
        // routes told an outsider what to send next.
        await requireItemAccess(user.id, params.id)

        const { branchId } = body

        // Get the item to get its masterId
        const item = await ItemService.findById(params.id)
        if (!item) {
          throw new NotFoundError('Item', params.id)
        }
        await requireItemUpdate(request, item)

        // Check access to branch/design
        await requireBranchAccess(user.id, branchId)

        await CheckoutService.checkin(item.masterId, branchId, user.id)

        return { success: true }
      },
    ),
  ),
)

// GET /api/items/:id/checkout
app.get(
  '/:id/checkout',
  adapt(
    apiHandler<{ id: string }>({}, async ({ request, params, user }) => {
      // The item in the path is reachable or it is not, whatever branch the
      // caller names — so that answer comes first. Without it these four
      // routes refused an outsider with a 400 about a missing branchId, which
      // both leaks that the item exists and tells them what to send next.
      await requireItemAccess(user.id, params.id)

      const url = new URL(request.url)
      const branchId = url.searchParams.get('branchId')

      if (!branchId) {
        throw new ValidationError('branchId query parameter is required')
      }

      // Get the item to get its masterId
      const item = await ItemService.findById(params.id)
      if (!item) {
        throw new NotFoundError('Item', params.id)
      }

      // Check access to branch/design
      await requireBranchAccess(user.id, branchId)

      const status = await CheckoutService.getCheckoutStatus(
        item.masterId,
        branchId,
      )

      return { status }
    }),
  ),
)

// POST /api/items/:id/checkout
app.post(
  '/:id/checkout',
  adapt(
    apiHandler<{ id: string }, z.infer<typeof checkoutBranchBodySchema>>(
      { body: checkoutBranchBodySchema },
      async ({ request, params, user, body }) => {
        // The body schema rejects first, but that 400 is decided by the body
        // alone — identical for any caller and any item id, so it discloses
        // nothing. With a valid body, whether the item in the path is
        // reachable is still the first per-item answer: without that, these
        // routes told an outsider what to send next.
        await requireItemAccess(user.id, params.id)

        const { branchId } = body

        // Get the item to get its masterId
        const item = await ItemService.findById(params.id)
        if (!item) {
          throw new NotFoundError('Item', params.id)
        }
        await requireItemUpdate(request, item)

        // Check access to branch/design
        await requireBranchAccess(user.id, branchId)

        // `branchItem.currentItemId` is the row to edit from here on: checking
        // an item out gives the branch a version of its own.
        const branchItem = await CheckoutService.checkout(
          { itemMasterId: item.masterId, branchId },
          user.id,
        )

        return created({ branchItem })
      },
    ),
  ),
)

// GET /api/items/:id/edit-context
// Where does the edit lock for this item version live? Returns the branch
// carrying the lock (the working-copy branch, or unprotected main), current
// lock holder, and protection state — everything a detail page needs to
// drive its Edit button.
app.get(
  '/:id/edit-context',
  adapt(
    apiHandler<{ id: string }>({}, async ({ params, user }) => {
      await requireItemAccess(user.id, params.id)
      const item = await ItemService.findById(params.id)
      if (!item) {
        throw new NotFoundError('Item', params.id)
      }

      const branchInfo = await ItemService.getItemBranchInfo(params.id, {
        userId: user.id,
      })
      let lockBranchId: string | null = branchInfo?.branchId ?? null
      let branchType: string | null = branchInfo?.branchType ?? null
      let isMainProtected = false

      if (item.designId) {
        // Protection describes main, independently of where this item's lock
        // currently lives. A branch can track main's own row (a type edited in
        // place, or a checkout taken before it made a copy); treating the mere
        // presence of that row as "main is unprotected" re-enabled the global
        // Edit/Delete buttons when the item was reopened without ?branch=.
        //
        // The answer is `canEditOnMain`'s — the policy the write and the
        // checkout on main both enforce — so the Edit button is offered on
        // main exactly where saving there will succeed: exempt types (work
        // instructions) always, and under the `released-items` scope any item
        // that is neither released nor beneath a released item in main's BOM.
        // A row on no live branch is main's own, and its state is checked as
        // the write would check it.
        const onMain = await canEditOnMain({
          designId: item.designId,
          itemType: item.itemType,
          masterId: item.masterId,
          ...(branchInfo ? {} : { state: item.state }),
        })
        isMainProtected = !onMain.allowed
        if (!branchInfo && !isMainProtected) {
          const mainBranch = await BranchService.getMainBranch(item.designId)
          lockBranchId = mainBranch?.id ?? null
          branchType = lockBranchId ? 'main' : null
        }
      }

      let checkedOutBy: {
        id: string
        name: string | null
        email: string
      } | null = null
      if (lockBranchId) {
        const status = await CheckoutService.getCheckoutStatus(
          item.masterId,
          lockBranchId,
        )
        checkedOutBy = status.checkedOutBy ?? null
      }

      return {
        editContext: {
          lockBranchId,
          branchType,
          existsOnMain: branchInfo?.changeType !== 'added',
          isBranchLocked: branchInfo?.isLocked ?? false,
          isMainProtected,
          checkedOutBy,
          state: item.state,
          designId: item.designId ?? null,
        },
      }
    }),
  ),
)

// DELETE /api/items/:id/checkout
app.delete(
  '/:id/checkout',
  adapt(
    apiHandler<{ id: string }>({}, async ({ request, params, user }) => {
      // The item in the path is reachable or it is not, whatever branch the
      // caller names — so that answer comes first. Without it these four
      // routes refused an outsider with a 400 about a missing branchId, which
      // both leaks that the item exists and tells them what to send next.
      const branchId = new URL(request.url).searchParams.get('branchId')
      if (!branchId) {
        await requireItemAccess(user.id, params.id)
        throw new ValidationError('branchId query parameter is required')
      }

      const { currentItemId } = await cancelItemCheckout(
        request,
        params.id,
        branchId,
        user.id,
      )

      return { success: true, currentItemId }
    }),
  ),
)

export default app
