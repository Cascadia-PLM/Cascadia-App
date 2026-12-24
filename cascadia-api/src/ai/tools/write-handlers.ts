// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Cascadia PLM LLC

/**
 * AI Write Tool Handlers
 *
 * Server-side implementations for write (mutation) tools.
 * Each handler:
 * 1. Gates the instance it is about to write — the wrapper's RBAC check is
 *    type-level, so this is where the program boundary is drawn
 * 2. Checks if confirmation is required
 * 3. Returns confirmation message if not yet confirmed
 * 4. Executes the operation after confirmation
 * 5. Enforces ECO-as-Branch model for protected designs
 *
 * Step 1 runs before step 2 on purpose: the preview names the design, the item
 * numbers and the current state back to the caller, so gating only the
 * execution would still disclose the target. The confirmation token is a UX
 * gate, not a security control.
 */

import { randomUUID } from 'node:crypto'

import { eq } from 'drizzle-orm'
import { catalogEntry } from '@cascadia/commons/items/relationships/catalog'
import { parseOptionText } from '@cascadia/commons/types/variants'
import { CREATE_FIELDS_BY_TYPE } from './write-definitions'
import { withWritePermissionAndAudit } from './permission-wrapper'
import {
  isAwaitingApproval,
  issueConfirmationToken,
  redeemConfirmationToken,
} from './confirmation-store'
import type { BaseItem } from '@cascadia/commons/items/types/base'
import type {
  ChangeOrderPriority,
  ChangeOrderType,
} from '@cascadia/commons/items/types/change-order'
import type { PartType } from '@cascadia/commons/items/types/part'
import type { TaskPriority } from '@cascadia/commons/items/types/task'
import type { MainEditDecision } from '@/items/branch-protection'
import type {
  PermissionSpec,
  ToolContext,
  WriteOperationMeta,
} from './permission-wrapper'
import { AppError } from '@/errors'

import { ChangeOrderService } from '@/items/services/ChangeOrderService'
import { ItemRelationshipService } from '@/items/services/ItemRelationshipService'
import { ItemService } from '@/items/services/ItemService'
import {
  SUSPECTABLE_RELATIONSHIP_TYPES,
  isSuspectable,
} from '@/items/trace-affirmation'
import { canEditOnMain } from '@/items/branch-protection'
import { DesignService } from '@/services/DesignService'
import { ProgramService } from '@/services/ProgramService'
import { getResourceType } from '@/items/item-type-resources'
import { aiLogger } from '@/logging/logger'
import { db } from '@/db'
import { itemRelationships, programs } from '@/db/schema'
import { permissionService } from '@/auth/permission-service'
import {
  requireChangeOrderAccess as requireChangeOrderAccess,
  requireDesignAccess,
  requireItemAccess,
  requireItemsAccess,
} from '@/auth/access'
import { requireNamedReach } from '@/auth/item-body-gates'
import { LifecycleInstanceService } from '@/lifecycles/LifecycleInstanceService'

// ============================================================================
// Input Types (manually defined for better type inference)
// ============================================================================

// The field unions below come from the item type schemas (via
// write-definitions.ts, which builds the tool enums from the same schemas).
// Writing them out by hand is what let the tool advertise requirement types
// and task priorities the server rejects.
interface CreateItemInput {
  /** Any registered item type except ChangeOrder (schema-validated). */
  itemType: string
  name: string
  designId?: string
  changeOrderId?: string
  description?: string
  partType?: PartType
  material?: string
  assignee?: string
  priority?: TaskPriority
  dueDate?: string
  confirmed?: boolean
  confirmationToken?: string
}

interface UpdateItemInput {
  itemId: string
  name?: string
  description?: string
  partType?: PartType
  material?: string
  weight?: number
  weightUnit?: string
  cost?: number
  costCurrency?: string
  assignee?: string
  priority?: TaskPriority
  dueDate?: string
  changeOrderId?: string
  confirmed?: boolean
  confirmationToken?: string
}

interface CreateRelationshipInput {
  sourceItemId: string
  targetItemId: string
  relationshipType: 'BOM' | 'Document' | 'Affects'
  quantity?: number
  findNumber?: number
  referenceDesignator?: string
  option?: string
  targetMakeCode?: string
  confirmed?: boolean
  confirmationToken?: string
}

interface AffirmLinkInput {
  relationshipId: string
  confirmed?: boolean
  confirmationToken?: string
}

interface TransitionItemStateInput {
  itemId: string
  targetState: string
  comments?: string
  confirmed?: boolean
  confirmationToken?: string
}

interface CreateChangeOrderInput {
  name: string
  changeType: ChangeOrderType
  priority?: ChangeOrderPriority
  reasonForChange?: string
  impactDescription?: string
  affectedItemIds?: Array<string>
  designIds?: Array<string>
  confirmed?: boolean
  confirmationToken?: string
}

interface CreateProgramInput {
  name: string
  code?: string
  description?: string
  customer?: string
  confirmed?: boolean
  confirmationToken?: string
}

// Write tool response structure
interface WriteToolResponse {
  requiresConfirmation: boolean
  confirmationMessage?: string
  /** Server-issued single-use token the confirmed call must present. */
  confirmationToken?: string
  confirmationDetails?: {
    action: string
    itemType?: string
    itemName?: string
    designName?: string
    changeOrderNumber?: string
    additionalInfo?: Array<string>
  }
  success?: boolean
  itemId?: string
  itemNumber?: string
  error?: string
  suggestCreateChangeOrder?: boolean
  suggestChangeOrderMessage?: string
}

// ============================================================================
// Helper Functions
// ============================================================================

/**
 * Resolve a design identifier to a UUID.
 * Accepts either a UUID or a design code (e.g., "PC-PROTO").
 */
async function resolveDesignId(
  designIdOrCode: string | undefined,
): Promise<string | undefined> {
  if (!designIdOrCode) return undefined

  // Check if it's already a UUID (basic pattern check)
  const uuidPattern =
    /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
  if (uuidPattern.test(designIdOrCode)) {
    return designIdOrCode
  }

  // Otherwise, treat as design code and look it up
  const design = await DesignService.getByCode(designIdOrCode)
  if (!design) {
    throw new Error(`Design not found: "${designIdOrCode}"`)
  }
  return design.id
}

/**
 * Why main refuses a write, or null when it takes it — `canEditOnMain`, the
 * policy the write itself enforces, so the tool never goes ahead with what
 * would be refused, and passes on the reason that would be given.
 *
 * For a new item pass no `masterId`: it is asked about in its lifecycle's
 * initial state, which is what `ItemService.create` will write. For an
 * existing item pass its master and the row's state; a working copy on a live
 * branch is not on main, so the caller does not ask about it at all.
 */
async function mainRefuses(target: {
  designId: string
  itemType: string
  masterId?: string
  state?: string | null
}): Promise<MainEditDecision | null> {
  const decision = await canEditOnMain(target)
  return decision.allowed ? null : decision
}

/**
 * Get design name for display in confirmation messages.
 */
async function getDesignName(designId: string): Promise<string> {
  const design = await DesignService.getById(designId)
  return design?.name || design?.code || 'Unknown Design'
}

/**
 * Build a confirmation response (operation not executed yet).
 */
function confirmationRequired(
  action: string,
  details: WriteToolResponse['confirmationDetails'],
  message?: string,
): WriteToolResponse {
  return {
    requiresConfirmation: true,
    confirmationMessage:
      message || `Are you sure you want to ${action.toLowerCase()}?`,
    confirmationDetails: details,
  }
}

/**
 * Build an ECO suggestion response.
 */
function suggestChangeOrder(
  itemNumber: string,
  reason: string | null,
): WriteToolResponse {
  return {
    requiresConfirmation: false,
    suggestCreateChangeOrder: true,
    suggestChangeOrderMessage: `Item ${itemNumber} cannot be changed directly: ${reason} Would you like me to create a change order to make these changes?`,
  }
}

/**
 * Build a success response.
 */
function successResponse(
  itemId: string,
  itemNumber: string,
  message?: string,
): WriteToolResponse {
  return {
    requiresConfirmation: false,
    success: true,
    itemId,
    itemNumber,
    confirmationMessage: message,
  }
}

/**
 * Render a thrown error as a message the calling model can act on.
 *
 * `ValidationError` carries the offending fields in `fieldErrors` and leaves
 * `message` as the bare string "Validation failed" — enough for a human
 * looking at a form that highlights its own fields, useless to an agent
 * holding only the tool response. Without the field detail the model cannot
 * tell which argument it got wrong, let alone what would have been accepted,
 * so it retries the same call. Fold the field errors into the message so a
 * write failure reads like the MCP layer's own argument errors do.
 */
function toErrorMessage(error: unknown, fallback: string): string {
  if (!(error instanceof Error)) return fallback

  const fieldErrors = error instanceof AppError ? (error.fieldErrors ?? []) : []
  if (fieldErrors.length === 0) return error.message

  const details = fieldErrors
    .map(({ field, message }) => (field ? `${field}: ${message}` : message))
    .join('; ')
  return `${error.message}: ${details}`
}

/**
 * Build an error response.
 */
function errorResponse(error: string): WriteToolResponse {
  return {
    requiresConfirmation: false,
    success: false,
    error,
  }
}

/**
 * True on a surface with a person in front of it. There the model's own
 * repeat of the call is not enough: the user has to have approved the preview
 * through the panel first (`POST /ai/confirmations/respond`).
 */
function needsHumanApproval(context: ToolContext): boolean {
  return context.surface === 'chat' || context.surface === 'search'
}

/**
 * The response for a call that repeats a preview the user has not answered
 * yet, or `null` when the call should go on to `consumeConfirmation`.
 *
 * It has to be its own answer rather than a fresh preview. A model that
 * re-calls eagerly would otherwise mint a second card for the same write on
 * every attempt, and the token is left untouched — burning it here would kill
 * the card the user is still reading.
 */
async function awaitingApproval(
  input: { confirmationToken?: string },
  context: ToolContext,
): Promise<WriteToolResponse | null> {
  if (!input.confirmationToken || !needsHumanApproval(context)) return null
  const waiting = await isAwaitingApproval(
    context.userId,
    input.confirmationToken,
  )
  return waiting
    ? errorResponse(
        'Not executed: the user has not approved this yet. The chat panel is showing them a Confirm button for it. Stop here, do not call this tool again, and wait for their next message.',
      )
    : null
}

/**
 * Redeem the call's confirmation token, if it carries one. `false` means
 * "produce a preview": no token, an expired or already-used token, another
 * user's token, or a token minted for different parameters all land here —
 * the caller gets a fresh preview (with a fresh token) rather than an error,
 * which is also how old-style `confirmed: true` calls degrade.
 */
async function consumeConfirmation(
  toolName: string,
  input: { confirmationToken?: string },
  context: ToolContext,
): Promise<boolean> {
  if (!input.confirmationToken) return false
  return redeemConfirmationToken(
    context.userId,
    toolName,
    input,
    input.confirmationToken,
    { requireApproved: needsHumanApproval(context) },
  )
}

/**
 * Attach a freshly minted token to a preview response. The token binds this
 * user, this tool, and exactly these parameters — the confirmed call must
 * repeat the previewed call. Minted for the chat panel, it also waits on the
 * user's own approval.
 */
async function withConfirmationToken<T extends WriteToolResponse>(
  response: T,
  toolName: string,
  input: object,
  context: ToolContext,
): Promise<T> {
  const confirmationToken = await issueConfirmationToken(
    context.userId,
    toolName,
    input as Record<string, unknown>,
    { requiresApproval: needsHumanApproval(context) },
  )
  return { ...response, confirmationToken }
}

/**
 * The permission a write against an *existing* item must satisfy: that item's
 * own RBAC resource, plus `update`.
 *
 * `update_item` and `transition_item_state` are single entry points onto every
 * registered item type, so a fixed tuple is wrong in both directions — the
 * tools charged `parts:update` and `change_orders:update` respectively, which
 * let a parts-only grant rename a Document and drive a Task through its
 * states, while a documents-only grant could not edit its own Documents. This
 * is the same resolution the REST layer performs (`routes/items/core.ts` maps
 * `item.itemType` to a resource for both the generic update and the transition
 * endpoint), and the wrapper is the only RBAC gate on the tool path: neither
 * `ItemService.update` nor `LifecycleInstanceService.transitionFreeItem` re-checks it.
 *
 * `create_relationship` shares the same shape below via
 * `sourceItemUpdatePermission` — `ItemService.addRelationship` has no RBAC of
 * its own either, so the wrapper is the only gate there too.
 *
 * `getResourceType` is fail-closed, for the reason the item
 * routes made the same swap: it is fail-closed, charging `parts` for a type
 * with no mapping instead of skipping the check. A *missing* item falls back
 * the same way on purpose — the wrapper runs before the handler, so refusing
 * here would replace the handler's own not-found message (`update_item`'s
 * "Item with ID … not found", `create_relationship`'s "Source item … not
 * found") with a permission error that tells the caller nothing, and nothing
 * is written on that path either way. A lookup that *fails* is not caught: it
 * propagates, is audit-logged by the wrapper, and no write happens.
 */
async function itemOwnUpdatePermission(
  itemId: string,
): Promise<PermissionSpec> {
  const item = await ItemService.findById(itemId)
  if (!item) {
    return { resource: 'parts', action: 'update' }
  }
  return { resource: getResourceType(item.itemType), action: 'update' }
}

async function targetItemUpdatePermission(input: {
  itemId: string
}): Promise<PermissionSpec> {
  return itemOwnUpdatePermission(input.itemId)
}

/**
 * `create_relationship`'s permission: the *source* item's own RBAC resource,
 * plus `update` — the end the tool mutates (its relationships gain an edge).
 * The target is deliberately not charged here: `requireItemAccess` inside the
 * handler already gates both ends at the instance level, so this only narrows
 * which *type* of item a grant may attach edges to, and charging just the
 * source matches how the REST layer treats the owning item. A cross-type
 * `Affects` edge (e.g. ECO → Part) therefore charges the ECO's resource, not
 * the part's, and adding a component to an assembly still charges the
 * assembly's `parts:update` once, not twice.
 */
async function sourceItemUpdatePermission(input: {
  sourceItemId: string
}): Promise<PermissionSpec> {
  return itemOwnUpdatePermission(input.sourceItemId)
}

/** Said after an item went on a change order (`leavesOutUsages`). */
const LEFT_OUT_USAGES =
  '. Some designs that hold usage copies of it were not linked to the change order, because access to them is missing.'

// ============================================================================
// create_item handler
// ============================================================================

async function createItemHandlerImpl(
  input: CreateItemInput,
  context: ToolContext,
): Promise<WriteToolResponse> {
  try {
    // Step 1: Resolve design if provided
    const designId = await resolveDesignId(input.designId)

    // Step 1b: Instance-level access, the gate the wrapper cannot supply.
    // Its RBAC check answers "may this user create Parts", never "may they
    // create one *here*" — so without this a chatbot user or an MCP agent
    // holding `parts:create` could plant an item in any program's design by
    // knowing its id or its code (`resolveDesignId` accepts either), and
    // `ItemService.create` has no gate of its own the way `update` and
    // `delete` do. The ECO arm is gated for the same reason: routing a
    // creation through a change order writes on that ECO's branch.
    //
    // Both gates sit above the preview step below, so a foreign target is
    // refused without minting a confirmation token and without the design's
    // name or its released state coming back in the response.
    if (designId) await requireDesignAccess(context.userId, designId)
    if (input.changeOrderId) {
      await requireChangeOrderAccess(context.userId, input.changeOrderId)
    }
    // And for what else the input names, a module's own fields included
    await requireNamedReach(context.userId, input.itemType, input)

    // Step 2: Check whether main takes the new item directly
    if (designId && !input.changeOrderId) {
      if (await mainRefuses({ designId, itemType: input.itemType })) {
        const designName = await getDesignName(designId)
        return {
          requiresConfirmation: false,
          suggestCreateChangeOrder: true,
          suggestChangeOrderMessage: `The design "${designName}" has released items and requires a change order to add new items. Would you like me to create one first?`,
        }
      }
    }

    // Step 3: Without a redeemed confirmation token, return the preview
    const waiting = await awaitingApproval(input, context)
    if (waiting) return waiting
    if (!(await consumeConfirmation('create_item', input, context))) {
      const designName = designId ? await getDesignName(designId) : undefined
      return withConfirmationToken(
        confirmationRequired(
          `Create ${input.itemType}`,
          {
            action: 'create',
            itemType: input.itemType,
            itemName: input.name,
            designName,
            additionalInfo: [
              input.description
                ? `Description: ${input.description.slice(0, 50)}...`
                : '',
              input.changeOrderId ? `Change order: ${input.changeOrderId}` : '',
            ].filter(Boolean),
          },
          `Create new ${input.itemType} "${input.name}"${designName ? ` in ${designName}` : ''}?`,
        ),
        'create_item',
        input,
        context,
      )
    }

    // Step 4: Execute creation
    const itemData: Partial<BaseItem> = {
      name: input.name,
      designId: designId,
    }

    // Add type-specific fields
    if (input.description) {
      ;(itemData as any).description = input.description
    }

    // Part-specific fields
    if (input.itemType === 'Part') {
      if (input.partType) (itemData as any).partType = input.partType
      if (input.material) (itemData as any).material = input.material
    }

    // Task-specific fields
    if (input.itemType === 'Task') {
      if (input.assignee) (itemData as any).assignee = input.assignee
      if (input.priority) (itemData as any).priority = input.priority
      if (input.dueDate) (itemData as any).dueDate = input.dueDate
    }

    // The fields a module package's type adds to the tool, passed through
    // under their own names for the type's create schema to read.
    for (const field of CREATE_FIELDS_BY_TYPE[input.itemType] ?? []) {
      const value = (input as unknown as Record<string, unknown>)[field]
      if (value !== undefined && value !== null && value !== '') {
        ;(itemData as any)[field] = value
      }
    }

    // If we have an ECO, create via branch checkout
    if (input.changeOrderId && designId) {
      // Get the ECO's branch for this design
      const changeOrderDesigns = await ChangeOrderService.getChangeOrderDesigns(
        input.changeOrderId,
      )
      const changeOrderDesign = changeOrderDesigns.find(
        (ed) => ed.designId === designId,
      )

      if (changeOrderDesign?.branchId) {
        const { item } = await ItemService.createOnBranch(
          input.itemType,
          itemData as BaseItem,
          changeOrderDesign.branchId,
          `Created ${input.itemType} ${input.name}`,
          context.userId,
        )
        return successResponse(
          item.id || '',
          item.itemNumber || '',
          `Created ${input.itemType} ${item.itemNumber || 'item'} "${input.name}"`,
        )
      }
    }

    // Otherwise, create directly (pre-release design or no design)
    const item = await ItemService.create(
      input.itemType,
      itemData as BaseItem,
      context.userId,
    )

    return successResponse(
      item.id || '',
      item.itemNumber || '',
      `Created ${input.itemType} ${item.itemNumber || 'item'} "${input.name}"`,
    )
  } catch (e) {
    return errorResponse(toErrorMessage(e, 'Failed to create item'))
  }
}

export const createItemHandler = (
  input: CreateItemInput,
  context: ToolContext,
) => {
  const meta: WriteOperationMeta = {
    actionType: 'create',
    affectedItemIds: [],
    wasConfirmed: input.confirmationToken != null || (input.confirmed ?? false),
    transactionId: randomUUID(),
  }

  return withWritePermissionAndAudit<CreateItemInput, WriteToolResponse>(
    'create_item',
    // Permission follows the requested type (creating a Document checks
    // documents:create, a WorkOrder checks work_orders:create, ...) so
    // widening the tool to every registered item type cannot let a
    // parts-only grant create other types.
    { resource: getResourceType(input.itemType), action: 'create' },
    createItemHandlerImpl,
  )(input, context, meta)
}

// ============================================================================
// update_item handler
// ============================================================================

async function updateItemHandlerImpl(
  input: UpdateItemInput,
  context: ToolContext,
): Promise<WriteToolResponse> {
  try {
    // Step 1: Get the item
    const item = await ItemService.findById(input.itemId)
    if (!item) {
      return errorResponse(`Item with ID ${input.itemId} not found`)
    }

    // Above every answer that describes the item: the suggestion names its
    // design, and the preview names the item itself
    await requireItemAccess(context.userId, item.id)
    if (input.changeOrderId) {
      await requireChangeOrderAccess(context.userId, input.changeOrderId)
    }
    await requireNamedReach(context.userId, item.itemType, input, item)

    // Step 2: Check if the item needs a change order to be edited — asked of
    // the same policy the update will run into, so the two cannot disagree. A
    // working copy on a live branch is edited there, not on main.
    const hasDesign = !!item.designId
    const onBranch = hasDesign
      ? await ItemService.getItemBranchInfo(item.id, { userId: context.userId })
      : null
    const refused =
      hasDesign && !onBranch
        ? await mainRefuses({
            designId: item.designId!,
            itemType: item.itemType,
            masterId: item.masterId,
            state: item.state,
          })
        : null

    if (refused && !input.changeOrderId) {
      // The change order it needs is there already, and a second one would
      // only have to be merged with it
      if (refused.refusal === 'held-by-change-order') {
        return errorResponse(
          `Item ${item.itemNumber} cannot be changed directly: ${refused.reason}`,
        )
      }
      return suggestChangeOrder(item.itemNumber, refused.reason)
    }

    // Step 3: Without a redeemed confirmation token, return the preview
    const waiting = await awaitingApproval(input, context)
    if (waiting) return waiting
    if (!(await consumeConfirmation('update_item', input, context))) {
      const changes: Array<string> = []
      if (input.name) changes.push(`Name: "${input.name}"`)
      if (input.description)
        changes.push(`Description: "${input.description.slice(0, 30)}..."`)
      if (input.partType) changes.push(`Type: ${input.partType}`)
      if (input.material) changes.push(`Material: ${input.material}`)
      if (input.weight)
        changes.push(`Weight: ${input.weight} ${input.weightUnit || ''}`)
      if (input.cost)
        changes.push(`Cost: ${input.cost} ${input.costCurrency || ''}`)
      if (input.priority) changes.push(`Priority: ${input.priority}`)
      if (input.assignee) changes.push(`Assignee: ${input.assignee}`)

      return withConfirmationToken(
        confirmationRequired(
          `Update ${item.itemType}`,
          {
            action: 'update',
            itemType: item.itemType,
            itemName: item.name || item.itemNumber,
            additionalInfo:
              changes.length > 0 ? changes : ['No changes specified'],
          },
          `Update ${item.itemType} ${item.itemNumber}?`,
        ),
        'update_item',
        input,
        context,
      )
    }

    // Step 4: Build update data
    const updateData: Partial<BaseItem> = {}
    if (input.name !== undefined) updateData.name = input.name
    if (input.description !== undefined)
      (updateData as any).description = input.description
    if (input.partType !== undefined)
      (updateData as any).partType = input.partType
    if (input.material !== undefined)
      (updateData as any).material = input.material
    if (input.weight !== undefined) (updateData as any).weight = input.weight
    if (input.weightUnit !== undefined)
      (updateData as any).weightUnit = input.weightUnit
    if (input.cost !== undefined) (updateData as any).cost = input.cost
    if (input.costCurrency !== undefined)
      (updateData as any).costCurrency = input.costCurrency
    if (input.assignee !== undefined)
      (updateData as any).assignee = input.assignee
    if (input.priority !== undefined)
      (updateData as any).priority = input.priority
    if (input.dueDate !== undefined) (updateData as any).dueDate = input.dueDate

    // Step 5: Execute update
    // If an ECO is provided and main refuses the edit, checkout first. The
    // checkout acquires the edit lock and yields the branch working copy — the
    // update must target that copy, not main's row (which branch protection
    // rightly rejects).
    let targetItemId = input.itemId
    let leftOut = false
    if (input.changeOrderId && refused) {
      // Routing an edit through an ECO mutates that ECO's scope (design
      // association, branch, working copy, affected item). The tool's own
      // parts:update grant does not cover that.
      const canUpdateChangeOrders = await permissionService.canUser(
        context.userId,
        'update',
        'change_orders',
      )
      if (!canUpdateChangeOrders) {
        return errorResponse(
          "Permission denied: You don't have update access to change_orders, " +
            'which is required to add items to a change order.',
        )
      }

      const checkout = await ChangeOrderService.checkoutItem(
        input.changeOrderId,
        input.itemId,
        context.userId,
      )
      targetItemId = checkout.branchItem.currentItemId ?? input.itemId
      leftOut = await ChangeOrderService.leavesOutUsages(input.changeOrderId, [
        input.itemId,
      ])
    }

    const updated = await ItemService.update(
      targetItemId,
      updateData,
      context.userId,
    )

    return successResponse(
      updated.id || '',
      updated.itemNumber || '',
      `Updated ${updated.itemType} ${updated.itemNumber || 'item'}${leftOut ? LEFT_OUT_USAGES : ''}`,
    )
  } catch (e) {
    return errorResponse(toErrorMessage(e, 'Failed to update item'))
  }
}

export const updateItemHandler = (
  input: UpdateItemInput,
  context: ToolContext,
) => {
  const meta: WriteOperationMeta = {
    actionType: 'update',
    affectedItemIds: [input.itemId],
    wasConfirmed: input.confirmationToken != null || (input.confirmed ?? false),
    transactionId: randomUUID(),
  }

  return withWritePermissionAndAudit<UpdateItemInput, WriteToolResponse>(
    'update_item',
    // Permission follows the target's own type, not a fixed `parts`.
    // Routing the edit through an ECO additionally requires
    // `change_orders:update`, checked in the impl where the ECO branch is
    // actually taken.
    targetItemUpdatePermission,
    updateItemHandlerImpl,
  )(input, context, meta)
}

// ============================================================================
// create_relationship handler
// ============================================================================

async function createRelationshipHandlerImpl(
  input: CreateRelationshipInput,
  context: ToolContext,
): Promise<WriteToolResponse & { relationshipId?: string }> {
  try {
    // Step 1: Get source and target items, and gate both.
    //
    // The wrapper's RBAC check (`sourceItemUpdatePermission`) is type-level
    // and instance-blind, so until this gate existed a caller holding the
    // source's resource grant could hang any program's item off any other
    // program's item by knowing two ids — `ItemService.addRelationship`
    // writes the edge with no boundary check of its own.
    //
    // The gate runs after each read rather than replacing it, the shape the
    // read tools settled on: `findById` applies the not-deleted filter and
    // merges the type-specific fields, neither of which `requireItemAccess`
    // does, and the not-found messages stay the model-facing ones they have
    // always been. Sequential rather than the previous `Promise.all` so the
    // refusal is deterministically the source's and then the target's, and
    // both gates land above the preview below — a foreign pair never mints a
    // confirmation token, and never gets the two item numbers echoed back.
    const sourceItem = await ItemService.findById(input.sourceItemId)
    if (!sourceItem) {
      return errorResponse(`Source item ${input.sourceItemId} not found`)
    }
    await requireItemAccess(context.userId, sourceItem.id)

    const targetItem = await ItemService.findById(input.targetItemId)
    if (!targetItem) {
      return errorResponse(`Target item ${input.targetItemId} not found`)
    }
    await requireItemAccess(context.userId, targetItem.id)

    // Step 2: Validate relationship type is appropriate
    if (input.relationshipType === 'BOM') {
      if (sourceItem.itemType !== 'Part') {
        return errorResponse('BOM relationships can only be created from Parts')
      }
      if (targetItem.itemType !== 'Part') {
        return errorResponse('BOM relationships can only target Parts')
      }
      // Check for circular reference
      if (sourceItem.id === targetItem.id) {
        return errorResponse('Cannot create BOM relationship to itself')
      }
    }

    // Step 3: Without a redeemed confirmation token, return the preview
    const waiting = await awaitingApproval(input, context)
    if (waiting) return waiting
    if (!(await consumeConfirmation('create_relationship', input, context))) {
      const relationshipInfo = [
        `${sourceItem.itemNumber} → ${targetItem.itemNumber}`,
      ]
      if (input.quantity) relationshipInfo.push(`Quantity: ${input.quantity}`)
      if (input.findNumber) relationshipInfo.push(`Find #: ${input.findNumber}`)
      if (input.referenceDesignator)
        relationshipInfo.push(`Ref Des: ${input.referenceDesignator}`)
      if (input.option) relationshipInfo.push(`Option: ${input.option}`)
      if (input.targetMakeCode)
        relationshipInfo.push(`Target execution: ${input.targetMakeCode}`)

      return withConfirmationToken(
        confirmationRequired(
          `Create ${input.relationshipType} Relationship`,
          {
            action: 'relationship',
            itemType: input.relationshipType,
            itemName: `${sourceItem.itemNumber} → ${targetItem.itemNumber}`,
            additionalInfo: relationshipInfo,
          },
          `Add ${targetItem.itemNumber} to ${sourceItem.itemNumber}'s ${input.relationshipType}?`,
        ),
        'create_relationship',
        input,
        context,
      )
    }

    // Step 4: Create relationship
    const relationship = await ItemService.addRelationship(
      input.sourceItemId,
      input.targetItemId,
      input.relationshipType,
      context.userId,
      {
        quantity: input.quantity?.toString(),
        findNumber: input.findNumber,
        referenceDesignator: input.referenceDesignator,
        option: input.option ? parseOptionText(input.option) : null,
        targetMakeCode: input.targetMakeCode,
      },
    )

    return {
      requiresConfirmation: false,
      success: true,
      relationshipId: relationship.id,
      confirmationMessage: `Added ${input.relationshipType} relationship: ${sourceItem.itemNumber} → ${targetItem.itemNumber}`,
    }
  } catch (e) {
    return errorResponse(toErrorMessage(e, 'Failed to create relationship'))
  }
}

export const createRelationshipHandler = (
  input: CreateRelationshipInput,
  context: ToolContext,
) => {
  const meta: WriteOperationMeta = {
    actionType: 'relationship',
    affectedItemIds: [input.sourceItemId, input.targetItemId],
    wasConfirmed: input.confirmationToken != null || (input.confirmed ?? false),
    transactionId: randomUUID(),
  }

  return withWritePermissionAndAudit<
    CreateRelationshipInput,
    WriteToolResponse & { relationshipId?: string }
  >(
    'create_relationship',
    // Permission follows the source item's own type, not a fixed `parts` —
    // see `sourceItemUpdatePermission` above.
    sourceItemUpdatePermission,
    createRelationshipHandlerImpl,
  )(input, context, meta)
}

// ============================================================================
// transition_item_state handler
// ============================================================================

async function transitionItemStateHandlerImpl(
  input: TransitionItemStateInput,
  context: ToolContext,
): Promise<
  WriteToolResponse & {
    previousState?: string
    newState?: string
    transitionedAt?: string
  }
> {
  try {
    // Step 1: Get the item and gate it.
    //
    // Only the ChangeOrder arm below is re-gated downstream
    // (`executeWorkflowTransition` calls `requireChangeOrderAccess`). The other arm —
    // every non-ECO item — reaches `LifecycleInstanceService.transitionFreeItem`,
    // which validates the lifecycle and the eligibility rules but checks no
    // design or program boundary, so a caller holding the tool's RBAC could
    // drive any program's item through its states by knowing an id.
    //
    // Read-then-gate, and above the preview, for the reasons spelled out on
    // `create_relationship`.
    const item = await ItemService.findById(input.itemId)
    if (!item) {
      return errorResponse(`Item with ID ${input.itemId} not found`)
    }
    await requireItemAccess(context.userId, item.id)

    const currentState = item.state

    // Step 2: Without a redeemed confirmation token, return the preview
    const waiting = await awaitingApproval(input, context)
    if (waiting) return waiting
    if (!(await consumeConfirmation('transition_item_state', input, context))) {
      return withConfirmationToken(
        confirmationRequired(
          `Transition ${item.itemType}`,
          {
            action: 'transition',
            itemType: item.itemType,
            itemName: item.name || item.itemNumber,
            additionalInfo: [
              `From: ${currentState}`,
              `To: ${input.targetState}`,
              input.comments ? `Comments: ${input.comments}` : '',
            ].filter(Boolean),
          },
          `Transition ${item.itemType} ${item.itemNumber} from ${currentState} to ${input.targetState}?`,
        ),
        'transition_item_state',
        input,
        context,
      )
    }

    // Step 3: Handle transition based on item type
    if (item.itemType === 'ChangeOrder') {
      // Use ChangeOrderService for ECO transitions
      const result = await ChangeOrderService.transitionWorkflow(
        input.itemId,
        input.targetState,
        context.userId,
        input.comments,
      )

      if (!result.success) {
        return errorResponse(result.error || 'Transition failed')
      }

      // Get updated state
      const updatedItem = await ItemService.findById(input.itemId)

      return {
        requiresConfirmation: false,
        success: true,
        itemId: input.itemId,
        itemNumber: item.itemNumber,
        previousState: currentState,
        newState: updatedItem?.state || input.targetState,
        transitionedAt: new Date().toISOString(),
        confirmationMessage: `Transitioned ${item.itemNumber} from ${currentState} to ${input.targetState}`,
      }
    } else {
      // Free-lifecycle items transition through the lifecycle service — the
      // same enforcement path as POST /api/v1/items/:id/transition (validated
      // against the lifecycle's transitions, recorded in history). Driven
      // items are rejected there: their state changes at ECO release.
      const transitioned = await LifecycleInstanceService.transitionFreeItem(
        input.itemId,
        input.targetState,
        context.userId,
        input.comments,
      )

      return {
        requiresConfirmation: false,
        success: true,
        itemId: input.itemId,
        itemNumber: item.itemNumber,
        previousState: currentState,
        newState: transitioned.toStateName,
        transitionedAt: new Date().toISOString(),
        confirmationMessage: `Transitioned ${item.itemNumber} from ${currentState} to ${transitioned.toStateName}`,
      }
    }
  } catch (e) {
    return errorResponse(toErrorMessage(e, 'Failed to transition item state'))
  }
}

export const transitionItemStateHandler = (
  input: TransitionItemStateInput,
  context: ToolContext,
) => {
  const meta: WriteOperationMeta = {
    actionType: 'transition',
    affectedItemIds: [input.itemId],
    wasConfirmed: input.confirmationToken != null || (input.confirmed ?? false),
    transactionId: randomUUID(),
  }

  return withWritePermissionAndAudit<
    TransitionItemStateInput,
    WriteToolResponse & {
      previousState?: string
      newState?: string
      transitionedAt?: string
    }
  >(
    'transition_item_state',
    // Permission follows the target's own type. A ChangeOrder still charges
    // `change_orders:update` — it is simply no longer what a Task charges.
    targetItemUpdatePermission,
    transitionItemStateHandlerImpl,
  )(input, context, meta)
}

// ============================================================================
// create_change_order handler
// ============================================================================

async function createChangeOrderHandlerImpl(
  input: CreateChangeOrderInput,
  context: ToolContext,
): Promise<
  WriteToolResponse & {
    changeOrderId?: string
    branchIds?: Array<string>
    affectedItemsAdded?: number
    hasRestricted?: boolean
  }
> {
  try {
    // Step 1: Resolve design IDs if provided
    const resolvedDesignIds: Array<string> = []
    if (input.designIds) {
      for (const designIdOrCode of input.designIds) {
        const designId = await resolveDesignId(designIdOrCode)
        if (designId) resolvedDesignIds.push(designId)
      }
    }

    // Creating the change order links and branches each design, and brings each
    // item into scope with a working copy where it is a revise. All of them
    // are checked before any of that, so one out of reach refuses the whole.
    for (const designId of resolvedDesignIds) {
      await requireDesignAccess(context.userId, designId)
    }
    await requireItemsAccess(context.userId, input.affectedItemIds ?? [])

    // Step 2: Without a redeemed confirmation token, return the preview
    const waiting = await awaitingApproval(input, context)
    if (waiting) return waiting
    if (!(await consumeConfirmation('create_change_order', input, context))) {
      const additionalInfo: Array<string> = [
        `Type: ${input.changeType}`,
        `Priority: ${input.priority || 'medium'}`,
      ]
      if (input.reasonForChange)
        additionalInfo.push(`Reason: ${input.reasonForChange.slice(0, 50)}...`)
      if (input.affectedItemIds?.length)
        additionalInfo.push(`Affected Items: ${input.affectedItemIds.length}`)
      if (resolvedDesignIds.length)
        additionalInfo.push(`Designs: ${resolvedDesignIds.length}`)

      return withConfirmationToken(
        confirmationRequired(
          'Create Change Order',
          {
            action: 'create',
            itemType: 'ChangeOrder',
            itemName: input.name,
            additionalInfo,
          },
          `Create ${input.changeType} "${input.name}"?`,
        ),
        'create_change_order',
        input,
        context,
      )
    }

    // Step 3: Create the change order
    const changeOrderData: Partial<BaseItem> & {
      changeType: string
      priority: string
      reasonForChange?: string
      impactDescription?: string
    } = {
      name: input.name,
      changeType: input.changeType,
      priority: input.priority || 'medium',
      reasonForChange: input.reasonForChange,
      impactDescription: input.impactDescription,
    }

    // The designs and the workflow are part of the creation, not steps after
    // it. This used to create the ECO and then attach designs in a loop that
    // logged and swallowed failures, so a run that could not attach any left
    // a change order belonging to no design — outside every program, and
    // therefore readable by every user in the instance — and then started the
    // workflow the same way, leaving a change order with no instance when the
    // change type had none configured.
    const changeOrder = await ChangeOrderService.create(
      changeOrderData,
      resolvedDesignIds,
      context.userId,
    )

    const changeOrderId = changeOrder.id || ''

    // Step 4: Collect the branches `create` made for each design
    const branchIds = (
      await ChangeOrderService.getChangeOrderDesigns(changeOrderId)
    )
      .map((d) => d.branchId)
      .filter((id): id is string => id !== null)

    // Step 6: Add affected items if provided
    let affectedItemsAdded = 0
    if (input.affectedItemIds && changeOrderId) {
      for (const itemId of input.affectedItemIds) {
        try {
          const item = await ItemService.findById(itemId)
          if (item) {
            await ChangeOrderService.addAffectedItem(
              changeOrderId,
              {
                affectedItemId: itemId,
                // Inferred from the item's lifecycle, the same way the checkout
                // routes do, rather than from the literal 'Released'
                changeAction:
                  (await ChangeOrderService.inferChangeAction(
                    item.itemType,
                    item.state,
                  )) ?? 'release',
              },
              context.userId,
            )
            affectedItemsAdded++
          }
        } catch (e) {
          aiLogger.warn({ err: e, itemId }, 'Failed to add affected item')
        }
      }
    }

    const hasRestricted = await ChangeOrderService.leavesOutUsages(
      changeOrderId,
      input.affectedItemIds ?? [],
    )

    return {
      requiresConfirmation: false,
      success: true,
      itemId: changeOrderId || undefined,
      itemNumber: changeOrder.itemNumber || undefined,
      changeOrderId: changeOrderId || undefined,
      branchIds,
      affectedItemsAdded,
      hasRestricted,
      confirmationMessage: `Created ${input.changeType} ${changeOrder.itemNumber || 'change order'} "${input.name}"${hasRestricted ? LEFT_OUT_USAGES : ''}`,
    }
  } catch (e) {
    return errorResponse(toErrorMessage(e, 'Failed to create change order'))
  }
}

export const createChangeOrderHandler = (
  input: CreateChangeOrderInput,
  context: ToolContext,
) => {
  const meta: WriteOperationMeta = {
    actionType: 'create',
    affectedItemIds: input.affectedItemIds || [],
    wasConfirmed: input.confirmationToken != null || (input.confirmed ?? false),
    transactionId: randomUUID(),
  }

  return withWritePermissionAndAudit<
    CreateChangeOrderInput,
    WriteToolResponse & {
      changeOrderId?: string
      branchIds?: Array<string>
      affectedItemsAdded?: number
      hasRestricted?: boolean
    }
  >(
    'create_change_order',
    { resource: 'change_orders', action: 'create' },
    createChangeOrderHandlerImpl,
  )(input, context, meta)
}

// ============================================================================
// create_program handler
// ============================================================================

/**
 * Derive a program code from a name: uppercase alphanumeric with hyphens.
 * Deterministic so the code shown in the confirmation step matches the one
 * used when the tool is re-invoked with the confirmation token.
 */
function programCodeFromName(name: string): string {
  const base = name
    .toUpperCase()
    .replace(/[^A-Z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 20)
    .replace(/-+$/g, '')
  return base || 'PROGRAM'
}

/** Find a free program code: the name-derived base, or base-2, base-3, ... */
async function findAvailableProgramCode(name: string): Promise<string> {
  const base = programCodeFromName(name)
  for (let i = 0; i < 50; i++) {
    const candidate = i === 0 ? base : `${base}-${i + 1}`
    const existing = await db
      .select({ id: programs.id })
      .from(programs)
      .where(eq(programs.code, candidate))
      .limit(1)
    if (existing.length === 0) return candidate
  }
  return `${base}-${Date.now().toString(36).toUpperCase()}`
}

async function createProgramHandlerImpl(
  input: CreateProgramInput,
  context: ToolContext,
): Promise<
  WriteToolResponse & {
    programId?: string
    programCode?: string
    programName?: string
  }
> {
  try {
    const code = input.code
      ? input.code.toUpperCase()
      : await findAvailableProgramCode(input.name)

    const waiting = await awaitingApproval(input, context)

    if (waiting) return waiting

    if (!(await consumeConfirmation('create_program', input, context))) {
      return withConfirmationToken(
        confirmationRequired(
          'Create Program',
          {
            action: 'create',
            itemType: 'Program',
            itemName: input.name,
            additionalInfo: [
              `Code: ${code}`,
              input.customer ? `Customer: ${input.customer}` : '',
              'You will be added as the program admin.',
            ].filter(Boolean),
          },
          `Create new program "${input.name}" (${code})?`,
        ),
        'create_program',
        input,
        context,
      )
    }

    const program = await ProgramService.create(
      {
        name: input.name,
        code,
        description: input.description,
        customer: input.customer,
      },
      context.userId,
    )
    return {
      requiresConfirmation: false,
      success: true,
      programId: program.id,
      programCode: program.code,
      programName: program.name,
      confirmationMessage: `Created program ${program.code} "${program.name}" — you are its admin`,
    }
  } catch (e) {
    return errorResponse(toErrorMessage(e, 'Failed to create program'))
  }
}

export const createProgramHandler = (
  input: CreateProgramInput,
  context: ToolContext,
) => {
  const meta: WriteOperationMeta = {
    actionType: 'create_program',
    affectedItemIds: [],
    wasConfirmed: input.confirmationToken != null || (input.confirmed ?? false),
    transactionId: randomUUID(),
  }

  return withWritePermissionAndAudit<
    CreateProgramInput,
    WriteToolResponse & {
      programId?: string
      programCode?: string
      programName?: string
    }
  >(
    'create_program',
    { resource: 'programs', action: 'create' },
    createProgramHandlerImpl,
  )(input, context, meta)
}

// ============================================================================
// affirm_link handler
// ============================================================================

type AffirmLinkResponse = WriteToolResponse & {
  relationshipId?: string
  suspect?: boolean
  reasons?: Array<'source_revised' | 'target_revised'>
}

/** "PN-001 revised" / "REQ-004 revised": the end that moved, by number. */
function suspectReasonText(
  reasons: Array<'source_revised' | 'target_revised'>,
  source: { itemNumber: string },
  target: { itemNumber: string },
): string {
  return reasons
    .map((reason) =>
      reason === 'source_revised'
        ? `${source.itemNumber} revised`
        : `${target.itemNumber} revised`,
    )
    .join(', ')
}

async function affirmLinkHandlerImpl(
  input: AffirmLinkInput,
  context: ToolContext,
): Promise<AffirmLinkResponse> {
  try {
    const [edge] = await db
      .select()
      .from(itemRelationships)
      .where(eq(itemRelationships.id, input.relationshipId))
      .limit(1)
    if (!edge) {
      return errorResponse(`Trace link ${input.relationshipId} not found`)
    }
    if (!isSuspectable(edge.relationshipType)) {
      return errorResponse(
        `${edge.relationshipType} links carry no affirmation; only ${[...SUSPECTABLE_RELATIONSHIP_TYPES].join(', ')} links can be affirmed`,
      )
    }

    // Both ends gated at the instance level, before the preview names them.
    const sourceItem = await ItemService.findById(edge.sourceId)
    if (!sourceItem) {
      return errorResponse(`Source item ${edge.sourceId} not found`)
    }
    await requireItemAccess(context.userId, sourceItem.id)
    const targetItem = await ItemService.findById(edge.targetId)
    if (!targetItem) {
      return errorResponse(`Target item ${edge.targetId} not found`)
    }
    await requireItemAccess(context.userId, targetItem.id)

    const state = (
      await ItemRelationshipService.suspectStatesFor([edge.id])
    ).get(edge.id)
    const claim = `${sourceItem.itemNumber} ${catalogEntry(edge.relationshipType)?.label.toLowerCase() ?? edge.relationshipType} ${targetItem.itemNumber}`

    const waiting = await awaitingApproval(input, context)

    if (waiting) return waiting

    if (!(await consumeConfirmation('affirm_link', input, context))) {
      const info = [claim]
      if (state?.suspect) {
        info.push(
          `Suspect: ${suspectReasonText(state.reasons, sourceItem, targetItem)}`,
        )
      } else {
        info.push('Not suspect today; affirming records a fresh review')
      }
      return withConfirmationToken(
        confirmationRequired(
          'Affirm Trace Link',
          {
            action: 'affirm_link',
            itemType: edge.relationshipType,
            itemName: claim,
            additionalInfo: info,
          },
          `Affirm that ${claim} still holds for the versions its ends now name?`,
        ),
        'affirm_link',
        input,
        context,
      )
    }

    const affirmed = await ItemRelationshipService.affirmRelationship(
      edge.id,
      context.userId,
    )
    return {
      requiresConfirmation: false,
      success: true,
      relationshipId: affirmed.relationship.id,
      suspect: affirmed.state.suspect,
      reasons: affirmed.state.reasons,
      confirmationMessage: `Affirmed: ${claim}`,
    }
  } catch (e) {
    return errorResponse(toErrorMessage(e, 'Failed to affirm trace link'))
  }
}

/**
 * `affirm_link`'s permission: `update` on the *source* item's own type, the
 * tuple `POST /relationships/:id/affirm` charges. Resolved from the edge,
 * since the caller names only the link; a missing edge falls back to `parts`
 * for the reason `itemOwnUpdatePermission` does — the handler's own
 * not-found message is the one the model needs.
 */
async function edgeSourceUpdatePermission(input: {
  relationshipId: string
}): Promise<PermissionSpec> {
  const [edge] = await db
    .select({ sourceId: itemRelationships.sourceId })
    .from(itemRelationships)
    .where(eq(itemRelationships.id, input.relationshipId))
    .limit(1)
  if (!edge) {
    return { resource: 'parts', action: 'update' }
  }
  return itemOwnUpdatePermission(edge.sourceId)
}

export const affirmLinkHandler = (
  input: AffirmLinkInput,
  context: ToolContext,
) => {
  const meta: WriteOperationMeta = {
    actionType: 'affirm_link',
    affectedItemIds: [],
    wasConfirmed: input.confirmationToken != null || (input.confirmed ?? false),
    transactionId: randomUUID(),
  }

  return withWritePermissionAndAudit<AffirmLinkInput, AffirmLinkResponse>(
    'affirm_link',
    edgeSourceUpdatePermission,
    affirmLinkHandlerImpl,
  )(input, context, meta)
}
