// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Cascadia PLM LLC

import {
  and,
  asc,
  countDistinct,
  desc,
  eq,
  inArray,
  isNotNull,
  isNull,
  ne,
  or,
  sql,
} from 'drizzle-orm'
import {
  CHANGE_ACTION_LABELS,
  changeOrderTypeSchema,
} from '@cascadia/commons/items/types/change-order'
import { isDrivingDefinition } from '@cascadia/commons/lifecycles/normalize'
import { BRANCH_TYPES } from '@cascadia/commons/versioning/branch-types'
import { db, withTx } from '../../db'
import { withSerializableRetry } from '../../db/retry'
import { parseBaselineReleaseRevision } from '../../import/baseline-revision'
import {
  CHANGE_ORDER_CANCELLED,
  CHANGE_ORDER_RELEASED,
  ITEM_UPDATED,
  publishDomainEvent,
} from '../../events'
import { resolveChangeOrderProgram } from '../../events/program-scope'
import {
  branchItems,
  branches,
  changeOrderAffectedItems,
  changeOrderDesigns,
  changeOrderImpactReports,
  changeOrderImpactedItems,
  changeOrderRisks,
  changeOrders,
  commits,
  designWorkflowPolicies,
  designs,
  itemRelationships,
  items,
  lifecycleDefinitions,
  lifecycleInstances,
  vaultFiles,
} from '../../db/schema'
import { changeOrderAccessScopeCondition, notDeleted } from '../../db/filters'
import { BranchService } from '../../services/BranchService'
import { CheckoutService } from '../../services/CheckoutService'
import {
  recordLockTransfer,
  releaseBranchLocks,
} from '../../services/checkout-locks'
import { CommitService } from '../../services/CommitService'
import { DesignService } from '../../services/DesignService'
import { ChangeOrderMergeService } from '../../services/ChangeOrderMergeService'
import {
  assertBranchHoldsOwnItems,
  assertItemOfBranchDesign,
  designsChangedBy,
  findForeignBranchItems,
} from '../../services/design-boundary'
import { AccessControlService } from '../../auth/AccessControlService'
import {
  discardAdded,
  duplicateOf,
  duplicateReason,
  settleWithMains,
} from '../../services/duplicate-usages'
import {
  assertNoForeignDraft,
  findForeignDrafts,
  foreignDraftReason,
} from '../../services/foreign-drafts'
import { pointLinesAtMain } from '../../services/line-targets'
import {
  assertItemNotReleased,
  assertNothingReleased,
} from '../../services/released-already'
import { LifecycleService } from '../../services/LifecycleService'
import { RevisionService } from '../../services/RevisionService'
import { FileService } from '../../vault/services/FileService'
import {
  ConflictError,
  InternalError,
  NotFoundError,
  PermissionDeniedError,
  ResourceLockedError,
  ValidationError,
} from '../../errors'
import {
  asPostgresError,
  constraintOf,
  isUniqueViolation,
  safeErrorMessage,
} from '../../errors/pg'
import { linesOf } from '../../services/item-structure'
import { mainVersions } from '../../services/main-version'
import {
  filesOnSharedRows,
  freeWorkingRevision,
  removeFilesOnSharedRows,
  untouchedCopies,
  workingStateOf,
} from '../../services/working-copy'
import { holdContent } from '../hold-content'
import { copyTypeSpecificData } from '../type-handlers/copy'
import { ItemService } from './ItemService'
import { ItemRelationshipService } from './ItemRelationshipService'
import type { TransactionClient } from '../../db'
import type {
  AffectedItem,
  ChangeAction,
  ChangeActionOptions,
  ChangeOrderType,
  ImpactReport,
  Risk,
} from '@cascadia/commons/items/types/change-order'
import type {
  BaseItem,
  PersistedItem,
} from '@cascadia/commons/items/types/base'
import type {
  FinalKind,
  LifecycleInstance,
  TransitionResult,
} from '@cascadia/commons/lifecycles/types'

// Lazy-cached dynamic imports to avoid circular dependencies
// (same pattern as src/items/registry.ts)
import type { LifecycleDefinitionService as LifecycleDefinitionServiceType } from '../../lifecycles/LifecycleDefinitionService'
import type { LifecycleInstanceService as LifecycleInstanceServiceType } from '../../lifecycles/LifecycleInstanceService'
import type { ConflictDetectionService as ConflictDetectionServiceType } from '../../services/ConflictDetectionService'
import type { ItemTypeRegistry as ItemTypeRegistryType } from '../registry'
import type { requireChangeOrderAccess as requireChangeOrderAccessType } from '../../auth/access'
import { takeFirst } from '@/db/take-first'

/**
 * `withTx` for a scope change. Putting an item in scope and checking it out
 * lock the same rows, and the database ends one of the two when they meet
 * half way. That one starts over, unless the transaction is its caller's.
 */
function withScopeTx<T>(
  outerTx: TransactionClient | undefined,
  fn: (tx: TransactionClient) => Promise<T>,
): Promise<T> {
  return outerTx
    ? fn(outerTx)
    : withSerializableRetry(() => withTx(undefined, fn), 3, ['40001', '40P01'])
}

/** A BOM edit on the ECO's working copy of an affected item */
export interface BomChangeInput {
  parentItemId: string
  childItemId: string
  quantity: number
  findNumber?: number
  action: 'add' | 'remove' | 'modify'
}

/** One affected item in a transition preview */
export interface TransitionPreviewItem {
  itemId: string | null
  itemNumber: string | null
  changeAction: ChangeAction
  currentState: string | null
  predictedTransitions: Array<{
    fromState: string
    toState: string
    lifecycleName: string
  }>
}

/**
 * What `validateTransition` reports: the transition does not exist from the
 * current state, a guard refuses it, or the release preview — which is
 * invalid when the change-action mappings would refuse the release.
 */
export type TransitionValidation =
  | { valid: false; error: string }
  | {
      valid: boolean
      workflowGuardErrors: Array<string>
      affectedItemErrors: Array<string>
      affectedItemsPreview: Array<TransitionPreviewItem>
      transitionName?: string
      fromState?: string
      toState?: string
    }

/**
 * The arbiter for `uq_coai_change_order_master` — the partial unique index
 * that makes "one scope row per master per change order" a database fact
 * rather than three separate read-then-write guards.
 *
 * The predicate has to travel with the target. Postgres infers a *partial*
 * unique index only from an `ON CONFLICT` clause carrying an index predicate
 * that implies the index's own; hand it the columns alone and it matches no
 * index and raises 42P10, turning a race that used to duplicate a row into
 * one that 500s. Keep this in step with the `.where()` on the index in
 * `schema/items.ts`.
 */
const AFFECTED_ITEM_MASTER_CONFLICT = {
  target: [
    changeOrderAffectedItems.changeOrderId,
    changeOrderAffectedItems.affectedItemMasterId,
  ],
  where: isNotNull(changeOrderAffectedItems.affectedItemMasterId),
}

export interface AffectedItemInput {
  affectedItemId?: string | null
  affectedItemMasterId?: string | null
  changeAction: ChangeAction
  /**
   * Fallback snapshot for inputs that name no existing item (`newItemData`).
   * When `affectedItemId` resolves, the item's real state/revision win.
   */
  currentState?: string | null
  currentRevision?: string | null
  replacementItemId?: string | null
  newItemData?: Record<string, any> | null
  newItemType?: string | null
  changeDescription?: string | null
}

export interface ValidationResult {
  valid: boolean
  severity: 'error' | 'warning' | 'info'
  message: string
  affectedItems?: Array<string>
  suggestion?: string
}

/** What the release-conflicts dialog offers per item. */
export type ConflictResolution = 'keep_ours' | 'keep_theirs' | 'skip'

export interface ConflictResolutionInput {
  /** The item's master id — what the dialog calls `itemId`. */
  itemId: string
  /** One choice for everything the two sides disagree about. */
  resolution?: ConflictResolution
  /**
   * A choice for each, keyed by the name the conflict came with. A field left
   * out falls back to `resolution`; a file or a relationship line does not.
   */
  fieldResolutions?: Record<string, 'ours' | 'theirs'>
}

export interface ConflictResolutionOutcome {
  itemId: string
  resolution?: ConflictResolution
  success: boolean
  error?: string
}

let _LifecycleDefinitionService: typeof LifecycleDefinitionServiceType | null =
  null
async function getLifecycleDefinitionService() {
  if (!_LifecycleDefinitionService) {
    const module = await import('../../lifecycles/LifecycleDefinitionService')
    _LifecycleDefinitionService = module.LifecycleDefinitionService
  }
  return _LifecycleDefinitionService
}

let _LifecycleInstanceService: typeof LifecycleInstanceServiceType | null = null
async function getLifecycleInstanceService() {
  if (!_LifecycleInstanceService) {
    const module = await import('../../lifecycles/LifecycleInstanceService')
    _LifecycleInstanceService = module.LifecycleInstanceService
  }
  return _LifecycleInstanceService
}

/**
 * Lazily imported for the same reason as the services above: access.ts pulls
 * in FileService statically, and loading that eagerly here would close a
 * require cycle through the item services.
 */
let _requireChangeOrderAccess: typeof requireChangeOrderAccessType | null = null
async function getRequireChangeOrderAccess() {
  if (!_requireChangeOrderAccess) {
    const module = await import('../../auth/access')
    _requireChangeOrderAccess = module.requireChangeOrderAccess
  }
  return _requireChangeOrderAccess
}

let _ConflictDetectionService: typeof ConflictDetectionServiceType | null = null
async function getConflictDetectionService() {
  if (!_ConflictDetectionService) {
    const module = await import('../../services/ConflictDetectionService')
    _ConflictDetectionService = module.ConflictDetectionService
  }
  return _ConflictDetectionService
}

let _ItemTypeRegistry: typeof ItemTypeRegistryType | null = null
async function getItemTypeRegistry() {
  if (!_ItemTypeRegistry) {
    const module = await import('../registry')
    _ItemTypeRegistry = module.ItemTypeRegistry
  }
  return _ItemTypeRegistry
}

/**
 * Set in a workflow instance's context when a design's workflow policy, not
 * the global change-type mapping, chose the workflow.
 */
const DESIGN_POLICY_CONTEXT_KEY = 'startedByDesignPolicy'

/**
 * Service layer for change order operations
 * Handles lifecycle management, affected items, and workflow transitions
 */
export class ChangeOrderService {
  /**
   * Create a change order against one or more designs.
   *
   * A change order must touch at least one design, and this is where that
   * becomes true rather than merely intended. It is not a tidiness rule: the
   * designs are what place an ECO inside a program, so one with none sits
   * outside every boundary — which is how every ECO in the instance came to
   * be visible to every user, and how the `canCreateEco` and `canApproveEco`
   * member flags came to gate nothing.
   *
   * The designs are equal and unordered; the first is not special. Nothing is
   * written to `items.designId`, which stays NULL on change orders precisely
   * so that no design can read as the primary one.
   *
   * Linking is part of the creation, not a follow-up. Both call sites that
   * used to link afterwards did so best-effort — one logged a warning and
   * carried on, the other swallowed rejections from `Promise.allSettled` —
   * so a failure there left exactly the design-less ECO this refuses to make.
   * If a link fails, the change order is removed and the error raised.
   *
   * So is starting the workflow. Three creators used to call
   * `autoStartWorkflow` afterwards — the route and the AI tool swallowed a
   * failure with a warning, the design engine threw — and none rolled the
   * change order back, so a missing workflow configuration left a change
   * order with no instance: every `/workflow` endpoint answered 404, and the
   * editable-change-orders list offered it because it had no instance to be
   * locked. A change order exists with its designs, its branches and a
   * running instance, or not at all.
   */
  static async create(
    data: Partial<BaseItem> & Record<string, unknown>,
    designIds: Array<string>,
    userId: string,
    options?: { bypassBranchProtection?: boolean },
  ): Promise<BaseItem> {
    const uniqueDesignIds = [...new Set(designIds)]
    if (uniqueDesignIds.length === 0) {
      throw new ValidationError(
        'A change order must be created against at least one design',
      )
    }

    // The change type decides which workflow runs, so an unknown one is
    // refused here rather than discovered — or, as the route used to do,
    // silently skipped — after the change order exists
    const changeType = changeOrderTypeSchema.safeParse(data.changeType)
    if (!changeType.success) {
      throw new ValidationError(
        `A change order needs a changeType of ${changeOrderTypeSchema.options.join(', ')}`,
      )
    }

    // `designId` is dropped rather than honoured, whatever the caller sent. A
    // change order's designs are the link rows below; a column holding one of
    // them would be a primary design by another name, and the access checks
    // that used to read it treated a NULL as "no program" and waved the ECO
    // through.
    //
    // Cast through `unknown`: callers hand this a request body Zod has already
    // shaped, and `ItemService.create` validates against the type registry.
    const { designId: _ignored, ...withoutDesign } = data
    const changeOrder = await ItemService.create(
      'ChangeOrder',
      withoutDesign as unknown as BaseItem,
      userId,
      options,
    )

    if (!changeOrder.id) {
      throw new ValidationError('Failed to create change order')
    }

    try {
      for (const designId of uniqueDesignIds) {
        await this.addDesign(changeOrder.id, designId, userId)
      }
      await this.autoStartWorkflow(
        changeOrder.id,
        changeType.data,
        userId,
        uniqueDesignIds,
      )
    } catch (error) {
      // Undo the creation. The design-link rows cascade with the item, and the
      // delete archives the branches those links created in its transaction.
      // Not charged for its designs: a link may be what failed.
      await ItemService.delete(changeOrder.id, userId, {
        skipAccessCheck: true,
      }).catch(() => {
        // The link or start failure is the error worth reporting; a cleanup
        // that also fails must not mask it.
      })
      throw error
    }

    // The workflow start stamped the state; hand back what is stored
    return (await ItemService.findById(changeOrder.id)) ?? changeOrder
  }

  /**
   * The row already recording this item on the change order, if any.
   *
   * Keyed on masterId rather than on the item version's id. The same logical
   * item can be referenced by more than one `items.id` — its released version
   * and a branch working copy are different rows — so an id-keyed lookup
   * reports "not present" for an item that is.
   *
   * One row per item per change order is the invariant: two rows for the same
   * item (say 'revise' and 'obsolete') each validate on their own, and the
   * merge processes them in unspecified table order, so the released state
   * depended on which came back first. The invariant is now held by
   * `uq_coai_change_order_master`, the partial unique index on
   * (change_order_id, affected_item_master_id); this lookup is what turns a
   * hit into an answer each caller can use, not what makes it true.
   *
   * `addAffectedItem` treats a hit as an error and `addAffectedItemsBatch`
   * treats it as already-done — the same question with two policies, which is
   * why the lookup lives here instead of being written twice. It used to be
   * written twice, and the two disagreed: the batch keyed on `affectedItemId`,
   * so an item already present under a different version id slipped past its
   * check and made `addAffectedItem` throw, failing the whole batch the check
   * existed to let it skip.
   */
  private static async findExistingAffectedItem(
    changeOrderId: string,
    itemMasterId: string,
    tx?: TransactionClient,
  ): Promise<AffectedItem | null> {
    const existing = await (tx ?? db)
      .select()
      .from(changeOrderAffectedItems)
      .where(
        and(
          eq(changeOrderAffectedItems.changeOrderId, changeOrderId),
          eq(changeOrderAffectedItems.affectedItemMasterId, itemMasterId),
        ),
      )
      .limit(1)
      .then((r) => r.at(0))

    return (existing as AffectedItem | undefined) ?? null
  }

  /**
   * Scope — the affected items, the designs and the branch content under
   * review — is open while the workflow sits in its initial state and locked
   * once it leaves it (`scopeLocked`, set by the first transition out and
   * cleared by a rework transition back). Every scope change asks this first,
   * and a completed workflow refuses them all.
   *
   * Resolved from the instance, never from a state name: the initial state is
   * whatever the change order's workflow calls it. The five refusals this
   * replaces each named "Draft".
   */
  private static async assertScopeOpen(
    changeOrderId: string,
    verb: string,
    tx?: TransactionClient,
  ): Promise<LifecycleInstance | null> {
    const LifecycleInstanceService = await getLifecycleInstanceService()
    const instance = await LifecycleInstanceService.getInstanceByItemId(
      changeOrderId,
      tx,
    )
    if (instance?.completedAt) {
      throw new ValidationError(
        `Cannot ${verb}: the change order's workflow has completed`,
      )
    }
    if (instance?.scopeLocked) {
      throw new ValidationError(
        `Cannot ${verb}: the change order's scope is locked after leaving its initial state. Move the change order back to that state first`,
      )
    }
    return instance
  }

  /**
   * Add an affected item to a change order.
   * If the item belongs to a design, automatically creates the ECO-Design association.
   * For 'revise' actions on Released items, creates a working copy on the ECO branch.
   *
   * @throws Error if scope is locked (ECO has left initial state)
   */
  static async addAffectedItem(
    changeOrderId: string,
    item: AffectedItemInput,
    userId: string,
    outerTx?: TransactionClient,
    unnamedReach?: (designId: string) => boolean,
  ): Promise<AffectedItem> {
    const workflowInstance = await this.assertScopeOpen(
      changeOrderId,
      'add affected items',
      outerTx,
    )
    // Resolved before the transaction, which must not wait for a second
    // connection
    const mayLink =
      unnamedReach ?? (await this.unnamedDesignReach(changeOrderId, userId))

    // Everything from here writes (design association, ECO branch, working
    // copy, the affected-item row itself) — one transaction, so a failure
    // part-way leaves nothing behind. Every read in it takes `tx` as well.
    return withScopeTx(outerTx, async (tx) => {
      let workingCopyId: string | null = null
      let changeOrderDesign: typeof changeOrderDesigns.$inferSelect | null =
        null
      let named: PersistedItem | null = null
      let affectedItem: PersistedItem | null = null
      // Target state and revision are resolved from the item's lifecycle below,
      // never taken from the caller. They used to be accepted from the request
      // body, which is how a browser-side revision guess ('[' for an item at
      // revision Z) reached the database and, on the revise-without-a-working-
      // copy release path, became the released revision.
      let targetState: string | null = null
      let targetRevision: string | null = null

      // If we have an affectedItemId, check if the item belongs to a design
      // and auto-create the changeOrderDesigns record
      if (item.affectedItemId) {
        named = await ItemService.findById(item.affectedItemId, tx)

        if (named?.masterId) {
          const duplicate = await this.findExistingAffectedItem(
            changeOrderId,
            named.masterId,
            tx,
          )
          if (duplicate) {
            throw new ValidationError(
              `${named.itemNumber} is already an affected item of this change order. Remove it first to change its action.`,
            )
          }
          // A change order releases what is on its list, so what another
          // change order or a workspace has not finished cannot be on it
          await assertNoForeignDraft([named], new Set([changeOrderId]), tx)
        }
        affectedItem =
          named && (await this.versionToList(changeOrderId, named, tx))

        // Validate that the change action is valid for this item's current
        // state, and that this ECO's Driving lifecycle is an authorized driver
        // of the item's lifecycle (WI-4.4)
        if (affectedItem) {
          const validation = await LifecycleService.canApplyAction(
            affectedItem.itemType,
            affectedItem.state,
            item.changeAction,
            {
              drivingLifecycleId:
                workflowInstance?.workflowDefinitionId ?? undefined,
              tx,
            },
          )
          if (!validation.valid) {
            throw new ValidationError(
              `Cannot apply "${item.changeAction}" action to ${affectedItem.itemNumber}: ${validation.error}`,
            )
          }
        }

        if (affectedItem?.designId) {
          await this.assertScopeWorkflowCompatible(
            changeOrderId,
            affectedItem.designId,
            tx,
          )
          changeOrderDesign = await this.ensureDesignAssociation(
            changeOrderId,
            affectedItem.designId,
            userId,
            tx,
          )
          // Auto-associate all other designs containing usage copies of this
          // part — but NOT for a `release`. Releasing a definition must not pull
          // designs that merely hold usage copies of it into the release ECO:
          // they would be associated (an ECO branch created on each) and the
          // ECO's baseline stamped onto them, even though they have no affected
          // items in this ECO. Revise/obsolete/promote still propagate.
          if (named?.id && item.changeAction !== 'release') {
            await this.associateRelatedDesigns(
              changeOrderId,
              {
                id: named.id,
                designId: named.designId ?? null,
                usageOf: named.usageOf ?? null,
              },
              mayLink,
              userId,
              tx,
            )
          }
        }
      }

      // One resolver for every action's target state and revision, so the
      // Affected Items list predicts what the merge will do rather than what a
      // dialog guessed.
      if (affectedItem) {
        const target = await LifecycleService.resolveActionTarget(
          affectedItem.itemType,
          item.changeAction,
          affectedItem.revision,
        )
        if (target) {
          targetState = target.toState
          targetRevision = target.assignsRevision ? target.revision : null
        }
      }

      // For 'revise', create the working copy the engineer will edit. Gated on
      // the lifecycle's own revise mapping rather than the literal 'Released',
      // so a lifecycle whose released state is named differently still gets one
      // (without it the change order silently fell through to the merge's
      // legacy no-working-copy path).
      if (
        item.changeAction === 'revise' &&
        affectedItem &&
        changeOrderDesign?.branchId &&
        !RevisionService.isWorkingRevision(affectedItem.revision)
      ) {
        // Check if working copy already exists on this branch (idempotency)
        const existingWorkingCopy = await this.findExistingWorkingCopy(
          affectedItem.masterId,
          changeOrderDesign.branchId,
          tx,
        )

        if (existingWorkingCopy) {
          // Reuse existing working copy
          workingCopyId = existingWorkingCopy.id
        } else {
          // Create new working copy
          // Cast to items.$inferSelect since we know the item exists with required fields
          const { workingCopy } = await this.createRevisionWorkingCopy(
            affectedItem as typeof items.$inferSelect,
            changeOrderDesign.branchId,
            userId,
            tx,
          )
          workingCopyId = workingCopy.id
        }
      }

      try {
        const affectedItemRecord = takeFirst(
          await tx
            .insert(changeOrderAffectedItems)
            .values({
              changeOrderId,
              affectedItemId: affectedItem?.id ?? (item.affectedItemId || null),
              affectedItemMasterId:
                affectedItem?.masterId ?? item.affectedItemMasterId ?? null,
              changeAction: item.changeAction,
              // Snapshot the item's real state at add-time rather than trusting
              // the caller's copy of it
              currentState: affectedItem?.state ?? item.currentState ?? null,
              currentRevision:
                affectedItem?.revision ?? item.currentRevision ?? null,
              targetState,
              targetRevision,
              replacementItemId: item.replacementItemId || null,
              newItemData: item.newItemData || null,
              newItemType: item.newItemType || null,
              changeDescription: item.changeDescription || null,
              workingCopyId,
              createdBy: userId,
            })
            .returning(),
        )

        return affectedItemRecord as AffectedItem
      } catch (error) {
        // The `findExistingAffectedItem` check above is a fast path with a
        // sentence a user can act on, not a guarantee: another request — a
        // second Add dialog, a checkout of the same item onto this ECO — can
        // land its row between that read and this insert. Losing that race is
        // the same condition the check reports, so it gets the same answer
        // rather than a 500 naming `uq_coai_change_order_master`.
        //
        // No `onConflictDoNothing` here, unlike the two registration paths:
        // this one owes its caller the row it created, and doing nothing
        // returns none.
        const pgError = asPostgresError(error)
        if (
          isUniqueViolation(error) &&
          pgError !== null &&
          constraintOf(pgError) === 'uq_coai_change_order_master'
        ) {
          throw new ValidationError(
            `${affectedItem?.itemNumber ?? 'That item'} is already an affected item of this change order. Remove it first to change its action.`,
          )
        }
        throw error
      }
    })
  }

  /**
   * Add several affected items, skipping any already on the change order.
   *
   * Used for parent propagation, where the parents of a nested item are added
   * alongside it and some are routinely already present — hence skip-and-return
   * rather than the error `addAffectedItem` raises for the same condition.
   *
   * **Atomic.** One transaction wraps the whole batch, threaded through every
   * write on the way down — `ensureDesignAssociation`,
   * `BranchService.getOrCreateChangeOrderBranch`, `CommitService.create`,
   * `createRevisionWorkingCopy` — so a failure part-way leaves nothing added.
   * (An earlier version opened `db.transaction` and ignored the handle, which
   * wrapped nothing — see `withTx`.) In-transaction reads matter as much as the
   * writes:
   * the duplicate check and the association/branch existence checks run on the
   * transaction so later items see what earlier items created a moment ago.
   */
  static async addAffectedItemsBatch(
    changeOrderId: string,
    itemsToAdd: Array<AffectedItemInput>,
    userId: string,
    outerTx?: TransactionClient,
  ): Promise<Array<AffectedItem>> {
    const mayLink = await this.unnamedDesignReach(changeOrderId, userId)
    return withScopeTx(outerTx, async (tx) => {
      const results: Array<AffectedItem> = []

      for (const item of itemsToAdd) {
        // Resolve the master the same way `addAffectedItem` does, so both agree
        // on what "already present" means.
        const itemMasterId =
          item.affectedItemMasterId ??
          (item.affectedItemId
            ? ((await ItemService.findById(item.affectedItemId, tx))
                ?.masterId ?? null)
            : null)

        if (itemMasterId) {
          const existing = await this.findExistingAffectedItem(
            changeOrderId,
            itemMasterId,
            tx,
          )
          if (existing) {
            results.push(
              await this.describeListedItem(
                existing,
                itemMasterId,
                item.changeDescription,
                tx,
              ),
            )
            continue
          }
        }

        results.push(
          await this.addAffectedItem(changeOrderId, item, userId, tx, mayLink),
        )
      }

      return results
    })
  }

  /**
   * An item a checkout or a pull-in listed says nothing about why. A caller
   * that adds it afterwards, and says so, is telling the reviewers the reason;
   * one already given is not replaced.
   */
  private static async describeListedItem(
    listed: AffectedItem,
    itemMasterId: string,
    changeDescription: string | null | undefined,
    tx: TransactionClient,
  ): Promise<AffectedItem> {
    if (!changeDescription?.trim() || listed.changeDescription) return listed
    await this.assertScopeOpen(
      listed.changeOrderId,
      'describe affected items',
      tx,
    )
    const described = await tx
      .update(changeOrderAffectedItems)
      .set({ changeDescription })
      .where(
        and(
          eq(changeOrderAffectedItems.changeOrderId, listed.changeOrderId),
          eq(changeOrderAffectedItems.affectedItemMasterId, itemMasterId),
          isNull(changeOrderAffectedItems.changeDescription),
        ),
      )
      .returning()
    return (described.at(0) as AffectedItem | undefined) ?? listed
  }

  /**
   * Write the ECO/design link, absorbing a concurrent caller's row.
   *
   * Every caller reaches here through `ensureDesignAssociation`, having just
   * read on its own transaction that no link exists, and nothing holds a lock
   * in between: two callers in two transactions routinely both insert, and
   * `change_order_designs_unique` rejects the second with a raw 23505 —
   * surfaced as RESOURCE_ALREADY_EXISTS, for an operation whose whole
   * contract is "link this design if it is not linked yet".
   *
   * The row the loser wanted is the row the winner made, so absorb the
   * conflict and re-resolve it — the same shape `CheckoutService.checkout`
   * uses for `branch_items`.
   */
  private static async insertDesignAssociation(
    changeOrderId: string,
    designId: string,
    branchId: string,
    tx?: TransactionClient,
  ): Promise<typeof changeOrderDesigns.$inferSelect> {
    const inserted = await (tx ?? db)
      .insert(changeOrderDesigns)
      .values({
        changeOrderId,
        designId,
        branchId,
        mergeStatus: 'pending',
      })
      .onConflictDoNothing({
        target: [changeOrderDesigns.changeOrderId, changeOrderDesigns.designId],
      })
      .returning()

    const created = inserted.at(0)
    if (created) {
      return created
    }

    // Lost the insert. `onConflictDoNothing` waited on the winner before
    // reporting nothing, so this read — a new statement, a new snapshot —
    // sees the row it stood down for.
    return takeFirst(
      await (tx ?? db)
        .select()
        .from(changeOrderDesigns)
        .where(
          and(
            eq(changeOrderDesigns.changeOrderId, changeOrderId),
            eq(changeOrderDesigns.designId, designId),
          ),
        )
        .limit(1),
      'change order design',
    )
  }

  /**
   * Link a design to a change order: the association row, the ECO branch it
   * names and the branch's registration commit — the one path every caller
   * links a design through (`addAffectedItem`, `addDesign`,
   * `checkoutItem`, `adoptWorkspaceItems`), on the caller's
   * transaction, so a failure part-way leaves none of the three behind.
   *
   * Idempotent: an existing link is returned as it is, and one written
   * before every path created the branch with the link takes the branch now.
   */
  private static async ensureDesignAssociation(
    changeOrderId: string,
    designId: string,
    userId: string,
    tx?: TransactionClient,
  ): Promise<typeof changeOrderDesigns.$inferSelect> {
    // On a caller's transaction the read goes through it, so an association
    // inserted earlier in the same batch is seen rather than re-created
    const existingAssociation = await (tx ?? db)
      .select()
      .from(changeOrderDesigns)
      .where(
        and(
          eq(changeOrderDesigns.changeOrderId, changeOrderId),
          eq(changeOrderDesigns.designId, designId),
        ),
      )
      .limit(1)
      .then((r) => r.at(0))

    if (existingAssociation?.branchId) {
      return existingAssociation
    }

    // Get or create ECO branch for this design (idempotent)
    const { branch, created } =
      await BranchService.getOrCreateChangeOrderBranch(
        designId,
        changeOrderId,
        userId,
        tx,
      )

    // Create "ChangeOrder created" commit when design is first linked
    // This makes the ECO visible in the program graph view for this design
    if (created) {
      const changeOrder = await ItemService.findById(changeOrderId, tx)
      if (changeOrder) {
        await CommitService.create(
          {
            branchId: branch.id,
            message: `ChangeOrder ${changeOrder.itemNumber} created`,
            itemChanges: [], // No item changes, just branch/ECO registration
          },
          userId,
          tx,
        )
      }
    }

    if (existingAssociation) {
      return takeFirst(
        await (tx ?? db)
          .update(changeOrderDesigns)
          .set({ branchId: branch.id, updatedAt: new Date() })
          .where(eq(changeOrderDesigns.id, existingAssociation.id))
          .returning(),
        'change order design',
      )
    }

    return this.insertDesignAssociation(changeOrderId, designId, branch.id, tx)
  }

  /**
   * The other designs holding this item's definition or a usage copy of it.
   */
  private static async designsSharingDefinition(
    affectedItem: {
      id: string
      designId: string | null
      usageOf: string | null
    },
    tx?: TransactionClient,
  ): Promise<Array<string>> {
    // Determine the definition item ID:
    // Usage copy (has usageOf) → definition is usageOf
    // Definition (no usageOf) → definition is its own id
    const definitionId = affectedItem.usageOf ?? affectedItem.id

    // Find all distinct designs containing items linked to this definition
    const relatedDesigns = await (tx ?? db)
      .selectDistinct({ designId: items.designId })
      .from(items)
      .where(
        and(
          or(eq(items.usageOf, definitionId), eq(items.id, definitionId)),
          isNotNull(items.designId),
          affectedItem.designId
            ? sql`${items.designId} != ${affectedItem.designId}`
            : sql`true`,
          eq(items.isCurrent, true),
          notDeleted(),
        ),
      )
    return relatedDesigns.flatMap((row) => row.designId ?? [])
  }

  /**
   * Which designs may be linked to a change order that nobody named for it.
   *
   * Submitting, releasing or cancelling takes access to every linked design.
   * So one that came along by itself is linked only when the person adding the
   * item and the creator of the change order can both open it: it must not put
   * the change order out of their hands.
   */
  private static async unnamedDesignReach(
    changeOrderId: string,
    userId: string,
  ): Promise<(designId: string) => boolean> {
    const changeOrder = await ItemService.findById(changeOrderId)
    const people = new Set([userId, changeOrder?.createdBy ?? userId])
    const reaches = await Promise.all(
      [...people].map((person) => this.designReach(person)),
    )
    return (designId) => reaches.every((mayOpen) => mayOpen(designId))
  }

  /**
   * Auto-associate the designs containing usage copies of the given item, so
   * the ECO shows in them and its Affected Items tab shows the reach. Those
   * that `mayLink` refuses are left out, and `leavesOutUsages` says so.
   *
   * The release loses nothing by it. It changes no usage copy: a copy goes on
   * naming the version of the definition it was made from, in a linked design
   * as in any other.
   */
  private static async associateRelatedDesigns(
    changeOrderId: string,
    affectedItem: {
      id: string
      designId: string | null
      usageOf: string | null
    },
    mayLink: (designId: string) => boolean,
    userId: string,
    tx?: TransactionClient,
  ): Promise<void> {
    const relatedDesigns = await this.designsSharingDefinition(affectedItem, tx)
    for (const designId of relatedDesigns) {
      if (mayLink(designId)) {
        await this.ensureDesignAssociation(changeOrderId, designId, userId, tx)
      }
    }
  }

  /**
   * Whether putting these items on the change order left out a design that
   * holds usage copies of one. A yes or no and never which design: the reader
   * may have no access to it. A `release` links none of them by design, and
   * says nothing.
   */
  static async leavesOutUsages(
    changeOrderId: string,
    itemIds: Array<string>,
  ): Promise<boolean> {
    if (itemIds.length === 0) return false
    const [added, linked] = await Promise.all([
      db
        .select({
          id: items.id,
          designId: items.designId,
          usageOf: items.usageOf,
        })
        .from(changeOrderAffectedItems)
        .innerJoin(items, eq(items.id, changeOrderAffectedItems.affectedItemId))
        .where(
          and(
            eq(changeOrderAffectedItems.changeOrderId, changeOrderId),
            ne(changeOrderAffectedItems.changeAction, 'release'),
            inArray(items.id, itemIds),
          ),
        ),
      this.getChangeOrderDesigns(changeOrderId),
    ])
    const included = new Set(linked.map((design) => design.designId))
    for (const item of added) {
      const related = await this.designsSharingDefinition(item)
      if (related.some((designId) => !included.has(designId))) return true
    }
    return false
  }

  /**
   * Cut a branch's own row of an item from the version main holds: of a
   * released version to revise it, of one never released to go on with it.
   * This allows users to edit the item during the ECO lifecycle.
   *
   * Working copies use a branch-specific placeholder revision (e.g., "-abc12345").
   * The actual revision letter is assigned at merge time (ECO release) to support
   * concurrent ECOs modifying the same item on different branches.
   *
   * @throws ValidationError when the branch belongs to another design
   * @throws ConflictError when the branch has an item of this number already,
   * or the version to copy was released, replaced or moved meanwhile
   */
  static async createRevisionWorkingCopy(
    original: typeof items.$inferSelect,
    branchId: string,
    userId: string,
    outerTx?: TransactionClient,
  ): Promise<{
    workingCopy: typeof items.$inferSelect
    branchItem: typeof branchItems.$inferSelect
  }> {
    const branch = await BranchService.getById(branchId, outerTx)
    if (!branch) {
      throw new NotFoundError('Branch', branchId, {
        operation: 'createRevisionWorkingCopy',
      })
    }
    assertItemOfBranchDesign(branch, original.designId)

    const workingState = await workingStateOf(original)
    const isReleased = await LifecycleService.isReleasedFamilyState(
      original.itemType,
      original.state,
    )

    // Use branch-specific placeholder revision to allow multiple ECOs to have
    // working copies of the same item (unique constraint is on item_number + revision)
    // Format: "-{first8CharsOfBranchId}" e.g., "-abc12345"
    const placeholderRevision = RevisionService.getWorkingRevision(branchId)

    // One transaction for the whole operation: the working copy, its
    // type-specific rows, relationships, files, branch tracking and commit
    // either all exist or none do. CommitService.create accepts the
    // transaction and nests as a savepoint, so the historical reason this was
    // split into a transaction for item creation plus a free-standing commit
    // no longer holds.
    return withTx(outerTx, async (tx) => {
      // Main edits a draft where it stands. An edit that is under way is part
      // of the copy, and one that comes later finds the copy (`holdContent`).
      // A released version is not held: nobody edits it, and a batch copies
      // several, in the order they were asked for.
      if (!isReleased) {
        await holdContent(tx, [
          { item: original, branch: null, isOnlyRead: true },
        ])
      }
      const sourceItem = takeFirst(
        await tx.select().from(items).where(eq(items.id, original.id)),
      )
      await freeWorkingRevision(branchId, sourceItem, userId, tx)

      // 1. Create the working copy under the placeholder revision
      const workingCopyData = {
        masterId: sourceItem.masterId, // Same master - it's a new revision of the same logical item
        designId: sourceItem.designId,
        itemNumber: sourceItem.itemNumber,
        revision: placeholderRevision,
        itemType: sourceItem.itemType,
        name: sourceItem.name,
        state: workingState,
        isCurrent: false, // Not current until released - original stays current
        attributes: sourceItem.attributes || {},
        // SysML metadata - preserve from source item
        sysmlType: sourceItem.sysmlType,
        metamodel: sourceItem.metamodel,
        usageOf: sourceItem.usageOf,
        // Carried like the other structural columns: the working copy is
        // what the branch shows and what the merge releases, so a root
        // assembly whose copy lost its designation would vanish from the
        // branch's structure and, on release, from main's.
        inDesignStructure: sourceItem.inDesignStructure,
        createdBy: userId,
        modifiedBy: userId,
      }

      const wc = takeFirst(
        await tx
          .insert(items)
          .values(workingCopyData)
          .returning()
          .catch((error: unknown) => {
            // One of two things, told apart only by looking again: the branch
            // was given this item since the caller looked, or an item created
            // there goes by this number
            if (!isUniqueViolation(error, { table: 'items' })) throw error
            throw new ConflictError(
              `${sourceItem.itemNumber} cannot be opened on this branch, which has an item under that number already: either somebody opened it there a moment ago, or a new item was created there with the same number. Reload to see which. A new item has to be taken off the branch first.`,
              { operation: 'createRevisionWorkingCopy', branchId },
            )
          }),
      )

      // 2. Copy type-specific data (parts table, documents table, etc.)
      await copyTypeSpecificData(
        sourceItem.itemType,
        sourceItem.id,
        wc.id,
        tx,
        {
          isSameDraft: !isReleased,
        },
      )

      // 3. Copy the item's outgoing relationships (BOM lines, document links)
      //    onto the working copy. Without this the branch copy of an assembly
      //    has an empty structure: you cannot see its children on the ECO
      //    branch, let alone re-quantify or DELETE a line there. With it, the
      //    working copy carries the real structure and is the thing the merge
      //    releases, so edits made on the branch are what ship.
      await ItemRelationshipService.copyRelationshipsToItem({
        sourceItemId: sourceItem.id,
        targetItemId: wc.id,
        userId,
        tx,
      })

      // 3b. Carry the item's files onto the working copy, for the same reason
      //     its structure is carried: the working copy is what the branch
      //     shows and what the merge releases. Without this the engineer opens
      //     the part on the ECO branch to find no CAD and no attachments, and
      //     releasing the copy in place publishes a revision that has none.
      await FileService.copyFilesToItem({
        sourceItemId: sourceItem.id,
        targetItemId: wc.id,
        visibleOn: { branchId },
        branchId,
        tx,
      })
      // Earlier versions attached a branch's files to main's row, and main can
      // hold another one by now. They belong to this copy all the same.
      const elsewhere = (
        await filesOnSharedRows(branchId, tx, sourceItem.masterId)
      ).filter((file) => file.item.id !== sourceItem.id)
      for (const rowId of new Set(elsewhere.map((file) => file.item.id))) {
        await FileService.copyFilesToItem({
          sourceItemId: rowId,
          targetItemId: wc.id,
          visibleOn: { branchId },
          branchId,
          only: new Set(elsewhere.map((file) => file.id)),
          tx,
        })
      }

      // 4. Create (or repoint) the branchItem entry tracking this on the
      // branch. A plain checkout may have created the row already, pointing
      // at the shared released version — upsert so it now tracks the working
      // copy while preserving any held checkout lock.
      const bi = takeFirst(
        await tx
          .insert(branchItems)
          .values({
            branchId,
            itemMasterId: sourceItem.masterId,
            currentItemId: wc.id,
            baseItemId: sourceItem.id, // The version main holds
            changeType: 'modified',
          })
          .onConflictDoUpdate({
            target: [branchItems.branchId, branchItems.itemMasterId],
            set: {
              currentItemId: wc.id,
              baseItemId: sourceItem.id,
              changeType: 'modified',
            },
          })
          .returning(),
      )

      // 5. Create commit for history tracking, in the same transaction
      const commit = await CommitService.create(
        {
          branchId,
          message: RevisionService.isWorkingRevision(sourceItem.revision)
            ? `Started work on ${sourceItem.itemType} ${sourceItem.itemNumber}`
            : `Started revision of ${sourceItem.itemType} ${sourceItem.itemNumber} (from ${sourceItem.revision})`,
          itemChanges: [
            {
              itemId: wc.id,
              changeType: 'modified',
              previousItemId: sourceItem.id,
            },
          ],
        },
        userId,
        tx,
      )

      // 6. Update item with commitId
      await tx
        .update(items)
        .set({ commitId: commit.id })
        .where(eq(items.id, wc.id))

      return { workingCopy: wc, branchItem: bi }
    })
  }

  /**
   * Find an existing working copy for an item on a branch (for idempotency).
   */
  private static async findExistingWorkingCopy(
    itemMasterId: string,
    branchId: string,
    tx?: TransactionClient,
  ): Promise<typeof items.$inferSelect | null> {
    const result = await (tx ?? db)
      .select({ item: items })
      .from(branchItems)
      .innerJoin(items, eq(branchItems.currentItemId, items.id))
      .where(
        and(
          eq(branchItems.branchId, branchId),
          eq(branchItems.itemMasterId, itemMasterId),
          eq(branchItems.changeType, 'modified'),
        ),
      )
      .limit(1)

    return result.at(0)?.item || null
  }

  /**
   * The version of an item that adding it to this change order is about.
   *
   * Of an item that has not been released before, that is the version the
   * change order's own open branch holds, if it holds one: approved there, it
   * can be released from there, while main's row is the draft it was. Whoever
   * adds it may name either, and a search finds main's.
   *
   * An item with a revision is judged as it is on main, where a revise starts.
   */
  private static async versionToList(
    changeOrderId: string,
    named: PersistedItem,
    tx?: TransactionClient,
  ): Promise<PersistedItem> {
    if (!RevisionService.isWorkingRevision(named.revision)) {
      return named
    }
    const own = await (tx ?? db)
      .select({ itemId: branchItems.currentItemId })
      .from(branchItems)
      .innerJoin(branches, eq(branchItems.branchId, branches.id))
      .where(
        and(
          eq(branches.changeOrderItemId, changeOrderId),
          eq(branches.isArchived, false),
          eq(branchItems.itemMasterId, named.masterId),
          inArray(branchItems.changeType, ['added', 'modified']),
        ),
      )
      .limit(1)
      .then((rows) => rows.at(0)?.itemId)
    if (!own || own === named.id) return named
    return (await ItemService.findById(own, tx)) ?? named
  }

  /**
   * Which change action an item's current state implies.
   *
   * A state already carrying a released version is a revision; anything the
   * lifecycle lets us release for the first time is a release. Resolved from
   * the lifecycle's own mappings rather than by comparing against the literal
   * 'Released', so a lifecycle whose released state is named differently
   * still routes correctly.
   *
   * Returns null when neither action is configured for that state - the
   * caller decides whether that is an error.
   */
  static async inferChangeAction(
    itemType: string,
    state: string | null | undefined,
  ): Promise<'revise' | 'release' | null> {
    // A stateless item can take no action; there is no assumed default state
    if (state == null) return null
    const validActions = await LifecycleService.getValidActions(itemType, state)
    if (validActions.includes('revise')) return 'revise'
    if (validActions.includes('release')) return 'release'
    return null
  }

  /**
   * What adding each of these items to this change order would do.
   *
   * The dialogs used to answer this themselves, from a hardcoded list of the
   * seeded state names and a client-side revision increment. That made
   * `promote` unreachable, showed an empty action list for any lifecycle whose
   * released state is named something else, and mispredicted every revision
   * outside single-letter alpha. Everything here is resolved from the item's
   * own lifecycle, so the dialog shows what the server will actually do.
   *
   * `targetRevision` is a prediction — see
   * `LifecycleService.resolveActionTarget`. `blockedReason` is set when the
   * item cannot be added at all, so the dialog can say why instead of
   * offering an action that will be rejected.
   */
  static async getChangeActionOptions(
    changeOrderId: string,
    itemIds: Array<string>,
  ): Promise<Array<ChangeActionOptions>> {
    const LifecycleInstanceService = await getLifecycleInstanceService()
    const workflowInstance =
      await LifecycleInstanceService.getInstanceByItemId(changeOrderId)
    const drivingLifecycleId = workflowInstance?.workflowDefinitionId

    const alreadyListed = new Set(
      (
        await db
          .select({ masterId: changeOrderAffectedItems.affectedItemMasterId })
          .from(changeOrderAffectedItems)
          .where(eq(changeOrderAffectedItems.changeOrderId, changeOrderId))
      )
        .map((r) => r.masterId)
        .filter((id): id is string => id !== null),
    )

    const results: Array<ChangeActionOptions> = []

    for (const itemId of itemIds) {
      const named = await ItemService.findById(itemId)
      if (!named) continue
      const item = await this.versionToList(changeOrderId, named)

      const base = {
        itemId,
        itemNumber: item.itemNumber,
        currentState: item.state,
        currentRevision: item.revision,
      }

      if (alreadyListed.has(item.masterId)) {
        results.push({
          ...base,
          actions: [],
          defaultAction: null,
          blockedReason: 'Already an affected item of this change order',
        })
        continue
      }

      const foreign = (
        await findForeignDrafts([named], new Set([changeOrderId]))
      ).get(named.id)
      if (foreign) {
        results.push({
          ...base,
          actions: [],
          defaultAction: null,
          blockedReason: foreignDraftReason(foreign),
        })
        continue
      }

      const validActions = await LifecycleService.getValidActions(
        item.itemType,
        item.state,
      )

      const actions: ChangeActionOptions['actions'] = []
      for (const action of validActions) {
        // The drivers allow-list can rule an action out even when the state
        // allows it; ask the same validator the write path will use
        const validation = await LifecycleService.canApplyAction(
          item.itemType,
          item.state,
          action,
          { drivingLifecycleId: drivingLifecycleId ?? undefined },
        )
        if (!validation.valid) continue

        const target = await LifecycleService.resolveActionTarget(
          item.itemType,
          action,
          item.revision,
        )

        actions.push({
          action,
          label: CHANGE_ACTION_LABELS[action],
          targetState: target?.toState ?? null,
          targetRevision: target?.revision ?? null,
        })
      }

      results.push({
        ...base,
        actions,
        defaultAction: actions.at(0)?.action ?? null,
        blockedReason:
          actions.length === 0
            ? `No change action is configured for ${item.itemType} items in "${item.state}" state`
            : undefined,
      })
    }

    return results
  }

  /**
   * Record branch content on the change order that owns the branch.
   *
   * The merge releases branch content, not this table, so a branch change
   * with no affected-item row releases without ever appearing in the scope
   * reviewers approved. Checkout, create-on-branch and delete-on-branch all
   * reach ECO branches directly (the item routes, the checkout dialog, the
   * AI tools), so they register here rather than relying on callers to
   * remember.
   *
   * Idempotent, and a no-op for branches that are not ECO branches. An item
   * already listed stays as it is, except that a first release becomes a
   * revision once the branch opens a version that has one.
   */
  static async registerBranchChange(
    branchId: string,
    itemMasterId: string,
    itemId: string | null,
    userId: string,
    tx?: TransactionClient,
    changeDescription?: string,
  ): Promise<void> {
    const client = tx ?? db
    // Resolved through the caller's transaction, not the pool. Three write
    // paths enter here from inside an open transaction —
    // `createRevisionWorkingCopy`, `createOnBranch`, `deleteOnBranch`, plus
    // `adoptWorkspaceIntoChangeOrder` once per adopted row — and a pool-bound read
    // made every one of them need a SECOND connection while the first was
    // still held. N concurrent writers then want 2N connections and each can
    // sit on one while queueing for another, which is a livelock on a bounded
    // pool rather than a queue. `branches` is never written by any of these
    // transactions, so reading it through `tx` returns the same row and
    // changes nothing visible; `CommitService.create` already resolves the
    // branch this way.
    const branch = await BranchService.getById(branchId, tx)
    if (
      !branch ||
      branch.branchType !== BRANCH_TYPES.changeOrder ||
      !branch.changeOrderItemId
    ) {
      return
    }
    const changeOrderId = branch.changeOrderItemId

    const existing = await client
      .select({
        id: changeOrderAffectedItems.id,
        changeAction: changeOrderAffectedItems.changeAction,
      })
      .from(changeOrderAffectedItems)
      .where(
        and(
          eq(changeOrderAffectedItems.changeOrderId, changeOrderId),
          eq(changeOrderAffectedItems.affectedItemMasterId, itemMasterId),
        ),
      )
      .limit(1)
      .then((r) => r.at(0))

    if (existing && existing.changeAction !== 'release') return

    const item = itemId ? await ItemService.findById(itemId, tx) : null
    if (!item) return

    // What the branch says about this master decides how the change order
    // records it, because the branch is what merges. Content the branch
    // created is a first release whatever state it is in: `mergeBranchToMain`
    // gives every 'added' row the scheme's initial revision and the
    // lifecycle's release state without consulting the release mapping's
    // `fromState`. Reading the action from the item's state instead recorded
    // nothing at all for every type whose release starts somewhere other than
    // the initial state — Requirement releases from Approved, and 34 newly
    // authored requirements silently stayed out of scope until the merge
    // refused to release, naming items it had never been given the chance to
    // list. Existing items brought onto the branch keep the state-based
    // inference: a checkout of a Released item is a revision.
    const branchChangeType = await client
      .select({ changeType: branchItems.changeType })
      .from(branchItems)
      .where(
        and(
          eq(branchItems.branchId, branchId),
          eq(branchItems.itemMasterId, itemMasterId),
        ),
      )
      .limit(1)
      .then((r) => r.at(0)?.changeType)

    const isNewOnBranch = branchChangeType === 'added'
    // A master the branch records as deleted is retired by the merge, so the
    // scope row that describes it is `obsolete`. Recorded unconditionally,
    // with no check that the item's lifecycle configures an obsolete action:
    // the merge's branch path is what actually applies the deletion and it
    // handles the unmapped case on purpose ("Free lifecycles: the deleted
    // item keeps its state and is marked deleted only"), and
    // `applyRemainingActions` skips every master the merged branch already
    // handled — so this row is scope paperwork the reviewers read, not an
    // instruction anything executes. Skipping it would leave branch content
    // the affected-items list does not show, which `findUnlistedBranchContent`
    // reports and `assertScopeMatchesBranchContent` refuses at release, with
    // no in-app way out.
    const isDeletedOnBranch = branchChangeType === 'deleted'
    // The two `LifecycleService` reads below (`inferChangeAction` here,
    // `getRevisionScheme` for `targetRevision`) take no `tx`: they answer from
    // `ItemTypeRegistry`'s process-wide cache, which reads through the running
    // transaction by itself when it has to and keeps what it read there out of
    // the cache.
    const changeAction = isNewOnBranch
      ? 'release'
      : isDeletedOnBranch
        ? 'obsolete'
        : await this.inferChangeAction(item.itemType, item.state)
    if (!changeAction) return

    if (existing) {
      // Listed for its first release, which another change order has made since:
      // the copy just cut is of a version with a revision, and will be the next
      // one. The list says so, as it would had the item not been on it, and the
      // first revision that was asked for has no use any more.
      if (
        changeAction !== 'revise' ||
        branchChangeType !== 'modified' ||
        RevisionService.isWorkingRevision(item.revision)
      ) {
        return
      }
      const target = await LifecycleService.resolveActionTarget(
        item.itemType,
        changeAction,
        item.revision,
      )
      await client
        .update(changeOrderAffectedItems)
        .set({
          affectedItemId: item.id,
          changeAction,
          currentState: item.state,
          currentRevision: item.revision,
          targetState: target?.toState ?? null,
          targetRevision: target?.assignsRevision ? target.revision : null,
          initialRevisionOverride: null,
        })
        .where(eq(changeOrderAffectedItems.id, existing.id))
      return
    }

    // The revision the merge will assign, so the affected-items list predicts
    // what release does rather than leaving it blank.
    const targetRevision = isNewOnBranch
      ? RevisionService.getInitialRevision(
          await LifecycleService.getRevisionScheme(item.itemType),
        )
      : undefined

    // The `existing` read above short-circuits the common case; this absorbs
    // the race it cannot. Eight callers checking the same item out of the same
    // ECO all read "not registered" and all arrive here, and the scope row
    // they each want is identical — so the loser wanting nothing to happen is
    // exactly what happened. Idempotent is this method's contract, and a
    // conflict is the strongest evidence it was already met.
    await client
      .insert(changeOrderAffectedItems)
      .values({
        changeOrderId,
        affectedItemId: item.id,
        affectedItemMasterId: itemMasterId,
        changeAction,
        currentState: item.state,
        currentRevision: item.revision,
        targetRevision,
        changeDescription: changeDescription || null,
        isDirectlyAffected: true,
        createdBy: userId,
      })
      .onConflictDoNothing(AFFECTED_ITEM_MASTER_CONFLICT)
  }

  /**
   * Drop a master from the change order's scope when the branch stops
   * carrying it.
   *
   * The mirror of `registerBranchChange`, and it exists for the same reason:
   * the affected-items list and the branch content have to say the same
   * thing. Deleting an item that was *created* on the branch removes the
   * branch row outright — the item exists nowhere else — so a scope row left
   * behind describes a release of something that no longer exists, and the
   * branchless merge path would go on to apply it.
   *
   * Deliberately narrow: the row goes only when *no* branch of this change
   * order carries the master any more. An item still present on a second
   * design's branch is still in scope, and one with released content behind
   * it was never this path's to remove — `removeAffectedItem` is the
   * deliberate, guarded way to shrink a change order.
   */
  static async unregisterBranchChange(
    branchId: string,
    itemMasterId: string,
    tx?: TransactionClient,
  ): Promise<void> {
    const client = tx ?? db
    // Through the caller's transaction, for the reason `registerBranchChange`
    // gives: `deleteOnBranch` calls this from inside its transaction on the
    // branch-added path, and a pool read here would make that transaction
    // hold two connections at once.
    const branch = await BranchService.getById(branchId, tx)
    if (
      !branch ||
      branch.branchType !== BRANCH_TYPES.changeOrder ||
      !branch.changeOrderItemId
    ) {
      return
    }
    const changeOrderId = branch.changeOrderItemId

    const stillOnABranch = await client
      .select({ id: branchItems.id })
      .from(branchItems)
      .innerJoin(branches, eq(branchItems.branchId, branches.id))
      .where(
        and(
          eq(branches.changeOrderItemId, changeOrderId),
          eq(branches.branchType, 'eco'),
          eq(branchItems.itemMasterId, itemMasterId),
        ),
      )
      .limit(1)
      .then((r) => r.at(0))

    if (stillOnABranch) return

    await client
      .delete(changeOrderAffectedItems)
      .where(
        and(
          eq(changeOrderAffectedItems.changeOrderId, changeOrderId),
          eq(changeOrderAffectedItems.affectedItemMasterId, itemMasterId),
        ),
      )
  }

  /**
   * Set or clear the source-system revision an unreleased item will receive
   * on its first formal release.
   *
   * Role authorization belongs to the route; this service owns the domain
   * boundary. The override is deliberately separate from targetRevision:
   * targetRevision is a prediction, while this value is approved release
   * intent and is revalidated by the merge before it is consumed.
   */
  static async setInitialRevisionOverride(
    changeOrderId: string,
    affectedItemId: string,
    requestedRevision: string | null,
  ): Promise<AffectedItem> {
    await this.assertScopeOpen(
      changeOrderId,
      'change imported baseline revisions',
    )

    const affected = await db
      .select()
      .from(changeOrderAffectedItems)
      .where(
        and(
          eq(changeOrderAffectedItems.id, affectedItemId),
          eq(changeOrderAffectedItems.changeOrderId, changeOrderId),
        ),
      )
      .limit(1)
      .then((rows) => rows.at(0))

    if (!affected) {
      throw new NotFoundError('Affected item', affectedItemId, {
        operation: 'setInitialRevisionOverride',
      })
    }

    const trimmed = requestedRevision?.trim() || null
    if (!trimmed) {
      const item = affected.affectedItemId
        ? await ItemService.findById(affected.affectedItemId)
        : null
      const target = item
        ? await LifecycleService.resolveActionTarget(
            item.itemType,
            affected.changeAction as ChangeAction,
            item.revision,
          )
        : null
      return takeFirst(
        await db
          .update(changeOrderAffectedItems)
          .set({
            initialRevisionOverride: null,
            targetRevision: target?.assignsRevision ? target.revision : null,
          })
          .where(eq(changeOrderAffectedItems.id, affected.id))
          .returning(),
      ) as AffectedItem
    }

    if (affected.changeAction !== 'release') {
      throw new ValidationError(
        'An initial revision override is valid only for the release action',
        [
          {
            field: 'initialRevisionOverride',
            message:
              'Select the release action before setting an initial revision',
          },
        ],
        { operation: 'setInitialRevisionOverride' },
      )
    }
    if (!affected.affectedItemId) {
      throw new ValidationError(
        'An initial revision override requires an existing affected item',
        undefined,
        { operation: 'setInitialRevisionOverride' },
      )
    }

    const item = await ItemService.findById(affected.affectedItemId)
    if (!item) {
      throw new NotFoundError('Item', affected.affectedItemId, {
        operation: 'setInitialRevisionOverride',
      })
    }
    if (!RevisionService.isWorkingRevision(item.revision)) {
      throw new ValidationError(
        `${item.itemNumber} already has formal revision ${item.revision}; an initial revision override can be used only before the first release`,
        undefined,
        { operation: 'setInitialRevisionOverride', itemId: item.id },
      )
    }

    const lineage = await db
      .select({ revision: items.revision })
      .from(items)
      .where(eq(items.masterId, item.masterId))
    const priorRelease = lineage.find(
      (row) => !RevisionService.isWorkingRevision(row.revision),
    )
    if (priorRelease) {
      throw new ValidationError(
        `${item.itemNumber} already has a formal release (${priorRelease.revision}); imported baseline revisions cannot replace revision history`,
        undefined,
        { operation: 'setInitialRevisionOverride', itemId: item.id },
      )
    }

    const normalized = parseBaselineReleaseRevision(
      trimmed,
      await LifecycleService.getRevisionScheme(item.itemType),
      {
        field: 'initialRevisionOverride',
        operation: 'setInitialRevisionOverride',
      },
    )
    return takeFirst(
      await db
        .update(changeOrderAffectedItems)
        .set({
          initialRevisionOverride: normalized,
          // Keep the presentation prediction honest. The merge still consumes
          // initialRevisionOverride directly and never trusts this column.
          targetRevision: normalized,
        })
        .where(eq(changeOrderAffectedItems.id, affected.id))
        .returning(),
    ) as AffectedItem
  }

  /**
   * Remove an item from a change order by logical item identity.
   *
   * Item detail pages know the item's master and the ECO that owns the
   * selected branch, not the synthetic affected-items row id. Keeping this
   * lookup in the service preserves the same change-order scoping as the
   * row-id entry point and avoids exposing a second client-side list/read
   * race merely to discover that implementation id.
   */
  static async removeAffectedItemByMasterId(
    changeOrderId: string,
    itemMasterId: string,
    userId: string,
    options?: { discardBranchChanges?: boolean },
  ): Promise<void> {
    const affected = await this.findExistingAffectedItem(
      changeOrderId,
      itemMasterId,
    )
    if (!affected?.id) {
      throw new NotFoundError('Affected item', itemMasterId, {
        operation: 'removeAffectedItemByMasterId',
      })
    }

    await this.removeAffectedItem(changeOrderId, affected.id, userId, options)
  }

  /**
   * Remove an affected item from a change order.
   *
   * Scoped to the owning change order: an affected-item row id alone is not
   * authority to delete it, and the caller must name the ECO it belongs to.
   *
   * Nor is opening the change order, which spans designs: the caller has to
   * reach the design of each branch that holds the item, or the item's own
   * design when none does. The branch's, so that whoever owns the branch can
   * take out a row that names an item of a design they cannot open.
   *
   * Removing the paperwork does not remove the change. The merge releases
   * branch content (`branch_items.changeType`), not this table, so deleting
   * the row while a working copy still carries branch changes would shrink
   * what reviewers see while the item still releases with a new revision.
   * That divergence is refused; discarding the branch change is explicit.
   */
  static async removeAffectedItem(
    changeOrderId: string,
    affectedItemId: string,
    userId: string,
    options?: { discardBranchChanges?: boolean },
  ): Promise<void> {
    const affected = await db
      .select({
        itemMasterId: changeOrderAffectedItems.affectedItemMasterId,
        designId: items.designId,
      })
      .from(changeOrderAffectedItems)
      .leftJoin(items, eq(items.id, changeOrderAffectedItems.affectedItemId))
      .where(
        and(
          eq(changeOrderAffectedItems.id, affectedItemId),
          eq(changeOrderAffectedItems.changeOrderId, changeOrderId),
        ),
      )
      .limit(1)
      .then((r) => r.at(0))

    if (!affected) {
      throw new NotFoundError('Affected item', affectedItemId, {
        operation: 'removeAffectedItem',
      })
    }

    await this.assertScopeOpen(changeOrderId, 'remove affected items')

    // Resolved before the transaction, which must not wait for a second
    // connection; asked in it, of the rows it has locked
    const mayOpen = await this.designReach(userId)

    // Branch content for this master, across every branch this ECO owns
    const branchesOfChangeOrder = await this.branchesOf(changeOrderId)

    const { itemMasterId } = affected
    await db.transaction(async (tx) => {
      if (itemMasterId) {
        await assertItemNotReleased(changeOrderId, itemMasterId, mayOpen, tx)
      }

      // The scope row and every tracking row for this master leave together.
      const held = affected.itemMasterId
        ? await this.discardBranchContent(tx, {
            branches: branchesOfChangeOrder,
            itemMasterId: affected.itemMasterId,
            userId,
            mayOpen,
            keepChanges: !options?.discardBranchChanges,
          })
        : 0
      if (held === 0 && affected.designId && !mayOpen(affected.designId)) {
        throw new PermissionDeniedError('design', 'update')
      }

      await tx
        .delete(changeOrderAffectedItems)
        .where(eq(changeOrderAffectedItems.id, affectedItemId))
    })
  }

  /**
   * Every branch a change order works on: those of the designs linked to it,
   * and one that was made for a design it was never linked to.
   */
  private static async branchesOf(
    changeOrderId: string,
  ): Promise<Array<{ id: string; designId: string }>> {
    const linked = (await this.getChangeOrderDesigns(changeOrderId)).flatMap(
      ({ branchId, designId }) =>
        branchId ? [{ id: branchId, designId }] : [],
    )
    const live = await BranchService.listByChangeOrder(changeOrderId)
    const seen = new Set(linked.map((branch) => branch.id))
    return [...linked, ...live.filter((branch) => !seen.has(branch.id))]
  }

  /** Whether a user may open a design, answered without another query. */
  private static async designReach(
    userId: string,
  ): Promise<(designId: string) => boolean> {
    const accessible = await AccessControlService.getAccessibleDesignIds(userId)
    if (accessible === null) return () => true
    const designIds = new Set(accessible)
    return (designId) => designIds.has(designId)
  }

  /**
   * Take an item off the branches of a change order: the one place its branch
   * content is discarded. Answers how many branches held it.
   *
   * Everything is decided on the rows as they are once locked, so nobody can
   * check the item out, or change it, between the answer and the delete:
   *
   * - the caller has to reach the design of every branch that holds the item;
   * - work somebody else has checked out is theirs until they let go of it;
   * - changes on a branch go only when the caller asked for that.
   *
   * A row without a change is taken off as well. It can carry the checkout
   * that the user took before leaving the page, and leaving it behind keeps
   * the ECO in the item's context picker even though the item is no longer in
   * the reviewed scope.
   */
  private static async discardBranchContent(
    tx: TransactionClient,
    {
      branches: held,
      itemMasterId,
      userId,
      mayOpen,
      keepChanges = false,
    }: {
      branches: Array<{ id: string; designId: string }>
      itemMasterId: string
      userId: string
      mayOpen: (designId: string) => boolean
      keepChanges?: boolean
    },
  ): Promise<number> {
    if (held.length === 0) return 0
    const designIdByBranch = new Map(held.map((b) => [b.id, b.designId]))
    const trackedRows = await tx
      .select()
      .from(branchItems)
      .where(
        and(
          inArray(branchItems.branchId, [...designIdByBranch.keys()]),
          eq(branchItems.itemMasterId, itemMasterId),
        ),
      )
      .orderBy(asc(branchItems.id))
      .for('update')

    for (const row of trackedRows) {
      if (!mayOpen(designIdByBranch.get(row.branchId)!)) {
        throw new PermissionDeniedError('design', 'update')
      }
    }
    if (trackedRows.some((r) => r.checkedOutBy && r.checkedOutBy !== userId)) {
      throw new ResourceLockedError(
        'Item',
        'checked out by another user. They have to check it in or cancel their checkout first; an administrator can release it for them',
      )
    }
    // The copy a checkout cut and nobody changed is no change to lose
    const untouched = keepChanges
      ? await untouchedCopies(trackedRows, { tx })
      : null
    if (
      untouched &&
      trackedRows.some((r) => r.changeType !== null && !untouched.has(r.id))
    ) {
      throw new ValidationError(
        'This item has unreleased changes on the ECO branch. Removing it from the ' +
          'affected items list alone would leave those changes to release anyway. ' +
          'Discard the branch changes explicitly to remove it.',
        undefined,
        { operation: 'removeAffectedItem', itemMasterId },
      )
    }

    // An item of another design is not this change order's to discard, whatever
    // its row says: the row goes and the item stays as it is
    const holdsForeign = new Set(
      (
        await findForeignBranchItems(
          [...designIdByBranch.keys()],
          { itemMasterId },
          tx,
        )
      ).map((row) => row.branchId),
    )
    for (const trackedRow of trackedRows) {
      const branch = {
        id: trackedRow.branchId,
        designId: designIdByBranch.get(trackedRow.branchId)!,
      }
      // An item this branch added is gone with it, and the lines that name it
      // have to name something else
      if (
        trackedRow.changeType === 'added' &&
        trackedRow.currentItemId &&
        !holdsForeign.has(branch.id)
      ) {
        const itemId = trackedRow.currentItemId
        await discardAdded({ branch, itemId, userId, tx })
        continue
      }

      // Its assembly can stay on the change order, and names this version
      if (!holdsForeign.has(branch.id)) {
        await pointLinesAtMain({ branch, copy: trackedRow, userId, tx })
      }

      // A lock on the change goes with it, recorded as a cancellation: the
      // edits it guarded are being discarded.
      await releaseBranchLocks(
        tx,
        {
          branchId: branch.id,
          designId: branch.designId,
          itemMasterIds: [trackedRow.itemMasterId],
        },
        'checkout_cancelled',
      )

      // Removing the item from an ECO means the branch no longer carries
      // it. Resetting a revised row to changeType=null used to leave a
      // baseline tracking row behind; VersionResolver then correctly saw a
      // branch row and continued offering the removed ECO on the Part.
      await removeFilesOnSharedRows(
        branch.id,
        userId,
        tx,
        trackedRow.itemMasterId,
      )
      await tx.delete(branchItems).where(eq(branchItems.id, trackedRow.id))
    }
    return trackedRows.length
  }

  /**
   * Apply the resolutions chosen in the release-conflicts dialog.
   *
   * Every arm goes through the service that already knows how to do the
   * job, one transaction per resolution, and each item reports its own
   * outcome so a caller can apply what it can and say what it could not:
   *
   * - `keep_ours` / `keep_theirs` rebase the branch's working copy onto
   *   main's current version through `ConflictDetectionService.rebaseItem`:
   *   a three-way merge under REPEATABLE READ. The two differ only where a
   *   field changed on both sides — the branch's value wins, or main's.
   *   Changes made on one side only survive either way. The item stays in
   *   scope and is still released, with main's changes underneath its own.
   *   An item the branch *added*, and main has by now from another change
   *   order, has no version in common with main's to merge from: only
   *   `keep_theirs` settles it, by using main's item in its place.
   * - Choices made one by one do the same, and are held to be complete: a
   *   file or a relationship line without one has come up since they were
   *   made, so the item is refused and the conflicts are to be read again.
   *   The item-level choice, if there is one as well, covers fields only.
   * - `skip` removes the item from the change order — the scope row and the
   *   branch content together — through `removeAffectedItem`, which refuses
   *   once the scope is locked, like any other scope change. After submit,
   *   the change order goes back to its initial state first; the rework
   *   transition reopens scope and supersedes the approvals already given.
   *
   * These used to be raw `branch_items` writes in the route. `keep_ours`
   * rewrote `baseItemId` alone, so the release then replaced main's content
   * wholesale and reverted whatever the other change order had released.
   * `keep_theirs` pointed the branch at main's row and left the item listed
   * for revision with no content, and `skip` deleted the branch row and left
   * the scope row — both of which the release read as "listed but never
   * checked out" and answered with a new revision letter carrying no change.
   */
  static async resolveConflicts(
    changeOrderId: string,
    resolutions: Array<ConflictResolutionInput>,
    userId: string,
  ): Promise<Array<ConflictResolutionOutcome>> {
    // The branches conflict detection walks, and no others. Detection passes
    // over an archived branch — finished work cannot conflict with anything —
    // so a resolution reaching one resolved a conflict nothing had reported,
    // on a branch that takes no more work: `skip` deleted its rows, and the
    // rebase arms rewrote its working copies.
    const liveBranches = await BranchService.listByChangeOrder(changeOrderId)
    const branchIds = liveBranches.map((branch) => branch.id)

    const outcomes: Array<ConflictResolutionOutcome> = []
    for (const { itemId, resolution, fieldResolutions } of resolutions) {
      try {
        if (resolution === 'skip') {
          await this.skipConflictingItem(
            changeOrderId,
            itemId,
            liveBranches,
            userId,
          )
        } else {
          await this.rebaseConflictingItem(
            itemId,
            branchIds,
            resolution,
            fieldResolutions,
            userId,
          )
        }
        outcomes.push({ itemId, resolution, success: true })
      } catch (error) {
        outcomes.push({
          itemId,
          resolution,
          success: false,
          // Shown to whoever asked. A failed statement speaks SQL, and is most
          // often two people settling one item at the same moment.
          error: safeErrorMessage(
            error,
            'The item was being changed at the same moment. Try again.',
          ),
        })
      }
    }
    return outcomes
  }

  /**
   * `skip`: the change order no longer changes this item. The scope row and
   * the branch content go together, through the path that already enforces
   * the scope lock. Branch content with no scope row — which the release
   * would refuse to merge anyway — is simply dropped from the live branches
   * it is handed, while the change order's workflow is still open.
   *
   * Refused while somebody else holds the item's checkout, as the rebase arms
   * are: all three discard or rewrite the work that checkout guards.
   */
  private static async skipConflictingItem(
    changeOrderId: string,
    itemMasterId: string,
    liveBranches: Array<{ id: string; designId: string }>,
    userId: string,
  ): Promise<void> {
    const affected = await db
      .select({ id: changeOrderAffectedItems.id })
      .from(changeOrderAffectedItems)
      .where(
        and(
          eq(changeOrderAffectedItems.changeOrderId, changeOrderId),
          eq(changeOrderAffectedItems.affectedItemMasterId, itemMasterId),
        ),
      )
      .limit(1)
      .then((rows) => rows.at(0))

    if (affected) {
      await this.removeAffectedItem(changeOrderId, affected.id, userId, {
        discardBranchChanges: true,
      })
      return
    }

    // No scope row, so none of the scope gate `removeAffectedItem` applies:
    // this dropped branch rows for any change order at all, a cancelled one
    // included. A completed change order takes no more changes.
    await this.assertEditable(changeOrderId)

    const mayOpen = await this.designReach(userId)
    await db.transaction((tx) =>
      this.discardBranchContent(tx, {
        branches: liveBranches,
        itemMasterId,
        userId,
        mayOpen,
      }),
    )
  }

  /**
   * `keep_ours` / `keep_theirs`: rebase every branch row this change order
   * holds for the master onto main's current version. `rebaseItem` is asked
   * once without resolutions — it auto-merges when nothing conflicts, and
   * otherwise names the conflicting fields — and then again with each of
   * those fields resolved the way the caller chose.
   */
  private static async rebaseConflictingItem(
    itemMasterId: string,
    branchIds: Array<string>,
    resolution: 'keep_ours' | 'keep_theirs' | undefined,
    fieldResolutions: Record<string, 'ours' | 'theirs'> = {},
    userId: string,
  ): Promise<void> {
    const branchRows =
      branchIds.length === 0
        ? []
        : await db
            .select({ branchItem: branchItems, branch: branches })
            .from(branchItems)
            .innerJoin(branches, eq(branchItems.branchId, branches.id))
            .where(
              and(
                inArray(branchItems.branchId, branchIds),
                eq(branchItems.itemMasterId, itemMasterId),
                isNotNull(branchItems.changeType),
              ),
            )
    if (branchRows.length === 0) {
      throw new ValidationError(
        'This change order holds no change to the item, so there is nothing to rebase',
      )
    }

    const itemSide =
      resolution && (resolution === 'keep_ours' ? 'ours' : 'theirs')
    const ConflictDetectionService = await getConflictDetectionService()
    for (const { branchItem, branch } of branchRows) {
      if (branchItem.changeType === 'added') {
        if (
          resolution !== 'keep_theirs' ||
          Object.values(fieldResolutions).includes('ours')
        ) {
          throw new ValidationError(
            duplicateReason(await duplicateOf(branch, itemMasterId)),
          )
        }
        await settleWithMains(branchItem.branchId, itemMasterId, userId)
        continue
      }

      const mains = await mainVersions(branch.designId, [itemMasterId])
      const onMain = mains.get(itemMasterId)
      const mainCurrentItemId = onMain?.id
      // Deleted there meanwhile. Saying it was settled would leave the change
      // order just as blocked, with nothing to show why.
      if (!mainCurrentItemId) {
        throw new ValidationError(
          'Main no longer has this item, so there is no version to merge with. Skip the item to take it out of this change order',
        )
      }
      // Main still has the row this branch started from: nothing to rebase
      // onto, unless it was changed where it stands. It can also have been
      // retired there, which no rebase changes.
      if (mainCurrentItemId === branchItem.baseItemId) {
        const changes = (
          await ConflictDetectionService.changesOnMain([branchItem], mains)
        ).get(branchItem.id)
        if (!changes) continue
        if (changes.standing) {
          throw new ValidationError(
            `Main has taken this item out of service: it is ${onMain.state} there. Skip the item to take it out of this change order`,
          )
        }
      }

      const attempt = await ConflictDetectionService.rebaseItem(
        branchItem.id,
        mainCurrentItemId,
        userId,
      )
      if (attempt.success) continue
      if (!attempt.manualResolutionRequired) {
        throw new ValidationError(attempt.error ?? 'Rebase failed')
      }

      const oneByOne = Object.keys(fieldResolutions).length > 0
      const mustBeAnswered = new Set(oneByOne ? attempt.attachedConflicts : [])
      const resolved: Record<string, unknown> = {}
      const unanswered: Array<string> = []
      for (const {
        fieldName,
        ourValue,
        theirValue,
      } of attempt.fieldConflicts) {
        const side =
          fieldResolutions[fieldName] ??
          (mustBeAnswered.has(fieldName) ? undefined : itemSide)
        if (side) resolved[fieldName] = side === 'ours' ? ourValue : theirValue
        else unanswered.push(fieldName)
      }
      if (unanswered.length > 0) {
        throw new ConflictError(
          `Nobody has chosen what to keep of ${unanswered.join(', ')}. Reload the conflicts and choose again`,
          { operation: 'resolveConflicts' },
        )
      }
      const applied = await ConflictDetectionService.rebaseItem(
        branchItem.id,
        mainCurrentItemId,
        userId,
        resolved,
      )
      if (!applied.success) {
        throw new ValidationError(applied.error ?? 'Rebase failed')
      }
    }
  }

  /**
   * Get all affected items for a change order (with item details)
   */
  static async getAffectedItems(
    changeOrderId: string,
    tx?: TransactionClient,
  ): Promise<
    Array<AffectedItem & { affectedItemDetails?: typeof items.$inferSelect }>
  > {
    const results = await (tx ?? db)
      .select({
        affectedItem: changeOrderAffectedItems,
        itemDetails: items,
      })
      .from(changeOrderAffectedItems)
      .leftJoin(items, eq(changeOrderAffectedItems.affectedItemId, items.id))
      .where(eq(changeOrderAffectedItems.changeOrderId, changeOrderId))

    return results.map(({ affectedItem, itemDetails }) => ({
      ...affectedItem,
      affectedItemDetails: itemDetails || undefined,
    })) as Array<
      AffectedItem & { affectedItemDetails?: typeof items.$inferSelect }
    >
  }

  /**
   * The affected items a given caller may see, plus whether any were withheld.
   *
   * `getAffectedItems` above is the engine's view and stays complete — the
   * merge, impact assessment and structure services all have to act on every
   * item regardless of who triggered them. This is the presentation view, and
   * it is the only one an API response should ever be built from.
   *
   * Withheld items collapse into a single anonymous flag rather than
   * surviving as redacted rows. One bucket, not N placeholders: the row count
   * would size the restricted set, and naming the design or program behind it
   * discloses something the caller may equally not be entitled to know. A
   * caller who did not expect the boundary asks their manager for access to
   * whatever else this ECO touches.
   *
   * Filtering them out silently is the one thing this must not do. A user who
   * sees three of seven items and is told nothing will submit or approve
   * believing they reviewed the change — which is exactly the decision this
   * flag exists to inform.
   *
   * Items belonging to no design stay visible: they sit outside every
   * program, so there is no boundary to place them on.
   */
  static async getAffectedItemsForViewer(
    changeOrderId: string,
    accessDesignIds: Array<string> | null,
  ): Promise<{
    affectedItems: Array<
      AffectedItem & { affectedItemDetails?: typeof items.$inferSelect }
    >
    hasRestricted: boolean
  }> {
    const all = await this.getAffectedItems(changeOrderId)
    if (accessDesignIds === null) {
      return { affectedItems: all, hasRestricted: false }
    }

    const allowed = new Set(accessDesignIds)
    const affectedItems = all.filter((a) => {
      const designId = a.affectedItemDetails?.designId
      return !designId || allowed.has(designId)
    })

    return {
      affectedItems,
      hasRestricted: affectedItems.length < all.length,
    }
  }

  /**
   * The ECO's designs as a given caller may see them.
   *
   * Redacting the affected items alone would be pointless while this endpoint
   * still returned every linked design's name and code — one request would
   * undo the other.
   */
  static async getChangeOrderDesignsForViewer(
    changeOrderId: string,
    accessDesignIds: Array<string> | null,
  ) {
    const all = await this.getChangeOrderDesigns(changeOrderId)
    if (accessDesignIds === null) {
      return { designs: all, hasRestricted: false }
    }

    const allowed = new Set(accessDesignIds)
    const visible = all.filter((d) => allowed.has(d.designId))
    return { designs: visible, hasRestricted: visible.length < all.length }
  }

  /**
   * How many items a change order affects, split by the design each belongs to.
   *
   * Pure, over rows the caller already has: `getSummary` needs every design's
   * count and the ECO structure view needs one design's, and both were working
   * it out separately — the structure view with its own `COUNT`-shaped query
   * over rows it had already loaded for other reasons.
   *
   * Counts are derived rather than read from a stored `itemsAffected` column.
   * That column was only ever incremented, so removing an affected item left
   * the "N items affected" figure permanently too high and a failed add
   * inflated it too.
   *
   * Items belonging to no design are reported separately: they still count
   * towards a change order's total, but they belong to no design's row.
   */
  static countAffectedItemsByDesign(
    affectedItems: Array<{
      affectedItemDetails?: { designId: string | null } | undefined
    }>,
  ): { byDesign: Map<string, number>; withoutDesign: number } {
    const byDesign = new Map<string, number>()
    let withoutDesign = 0

    for (const affected of affectedItems) {
      const designId = affected.affectedItemDetails?.designId
      if (designId) {
        byDesign.set(designId, (byDesign.get(designId) ?? 0) + 1)
      } else {
        withoutDesign++
      }
    }

    return { byDesign, withoutDesign }
  }

  /**
   * Get all impacted items (discovered by impact analysis)
   */
  static async getImpactedItems(changeOrderId: string, impactType?: string) {
    const conditions = [
      eq(changeOrderImpactedItems.changeOrderId, changeOrderId),
    ]

    if (impactType) {
      conditions.push(eq(changeOrderImpactedItems.impactType, impactType))
    }

    return await db
      .select()
      .from(changeOrderImpactedItems)
      .where(and(...conditions))
  }

  /**
   * Get all risks for a change order
   */
  static async getRisks(changeOrderId: string): Promise<Array<Risk>> {
    const risks = await db
      .select()
      .from(changeOrderRisks)
      .where(eq(changeOrderRisks.changeOrderId, changeOrderId))

    return risks as Array<Risk>
  }

  /**
   * Acknowledge a risk
   */
  /**
   * Acknowledge a risk. Scoped to the owning change order - a risk id alone
   * is not authority to clear it.
   */
  static async acknowledgeRiskForChangeOrder(
    changeOrderId: string,
    riskId: string,
    userId: string,
  ): Promise<void> {
    const risk = await db
      .select({ id: changeOrderRisks.id })
      .from(changeOrderRisks)
      .where(
        and(
          eq(changeOrderRisks.id, riskId),
          eq(changeOrderRisks.changeOrderId, changeOrderId),
        ),
      )
      .limit(1)
      .then((r) => r.at(0))

    if (!risk) {
      throw new NotFoundError('Risk', riskId, { operation: 'acknowledgeRisk' })
    }

    await db
      .update(changeOrderRisks)
      .set({
        acknowledgedBy: userId,
        acknowledgedAt: new Date(),
      })
      .where(eq(changeOrderRisks.id, riskId))
  }

  /**
   * The business gates that must hold before a change order releases:
   * critical risks acknowledged, and no blocking conflicts.
   *
   * These lived only in `approve()`, which nothing in production calls - the
   * live path is the workflow transition endpoint - so neither gate ran on a
   * real release. Both are enforced from `executeWorkflowTransition` now,
   * immediately before a release claim is taken.
   */
  static async assertReleaseGates(changeOrderId: string): Promise<void> {
    // Check if critical risks are acknowledged
    const risks = await this.getRisks(changeOrderId)
    const unacknowledgedCritical = risks.filter(
      (r) =>
        r.severity === 'critical' &&
        r.requiresAcknowledgement &&
        !r.acknowledgedBy,
    )

    if (unacknowledgedCritical.length > 0) {
      throw new ValidationError(
        `Cannot release: ${unacknowledgedCritical.length} critical risk(s) require acknowledgement`,
        undefined,
        {
          code: 'UNACKNOWLEDGED_CRITICAL_RISKS',
          risks: unacknowledgedCritical.map((r) => ({
            category: r.category,
            description: r.description,
          })),
        },
      )
    }

    // Check for blocking merge conflicts
    const ConflictDetectionService = await getConflictDetectionService()
    const conflicts =
      await ConflictDetectionService.detectConflictsForChangeOrder(
        changeOrderId,
      )

    if (conflicts.hasBlockingConflicts) {
      const blockingConflicts = conflicts.conflicts.filter(
        (c) => c.severity === 'error',
      )
      throw new ValidationError(
        `Cannot release: ${blockingConflicts.length} blocking conflict(s) detected. Resolve conflicts first.`,
        undefined,
        {
          code: 'BLOCKING_CONFLICTS',
          conflicts: blockingConflicts.map((c) => ({
            itemNumber: c.itemNumber,
            conflictType: c.conflictType,
            description:
              c.resolutionNotes ||
              `${c.conflictType} conflict on ${c.itemNumber}`,
          })),
        },
      )
    }
  }

  /**
   * Close/Release a change order after it has been transitioned to a final state.
   * This method handles the release logic (merge branches, assign revisions) and
   * updates the closedAt timestamp.
   *
   * IMPORTANT: The workflow transition to the final state (e.g., Approved) must happen
   * BEFORE calling this method. This method only handles the release mechanics.
   */
  static async close(changeOrderId: string, userId: string) {
    const changeOrder = await ItemService.findById(changeOrderId)
    if (!changeOrder) {
      throw new NotFoundError('Change Order', changeOrderId, {
        operation: 'close',
      })
    }

    // Merge the change order (process affected items, merge branches, etc.).
    // Safe to reach twice: `merge()` records what it has done — `mergeStatus`
    // per design, `implementedAt` once the affected-item pass commits — and
    // skips it the next time, so a release whose workflow write failed after
    // the merge retries to completion without releasing anything a second
    // time.
    const mergeResult = await ChangeOrderMergeService.merge(
      changeOrderId,
      userId,
    )

    await db.transaction(async (tx) => {
      // The merge archives what it merged. A branch it had nothing to take
      // from, or one of a design the change order was never linked to, ends
      // with the release all the same: nothing is released from it any more
      await ItemService.retireOwnedBranches(changeOrderId, userId, tx)

      // The first completion wins; a retry keeps the original timestamp
      await tx
        .update(changeOrders)
        .set({ closedAt: new Date() })
        .where(
          and(
            eq(changeOrders.itemId, changeOrderId),
            isNull(changeOrders.closedAt),
          ),
        )
    })

    return mergeResult
  }

  /**
   * Cancel a change order with full cleanup.
   * Unlike close(), this does NOT merge branches to main.
   * Releases all checkout locks, archives ECO branches, and sets closedAt.
   *
   * Called when transitioning to a cancellation final state (Cancelled/Rejected).
   */
  static async cancel(changeOrderId: string, userId: string) {
    const changeOrder = await ItemService.findById(changeOrderId)
    if (!changeOrder) {
      throw new NotFoundError('Change Order', changeOrderId, {
        operation: 'cancel',
      })
    }

    // One transaction: every branch's locks released and the branch archived,
    // and the change order closed — or none of it. The locks are released as
    // cancellations, since the edits under them are being discarded, and each
    // is recorded; they used to be cleared on the pool with nothing recorded,
    // and each branch archived in a transaction of its own.
    await db.transaction(async (tx) => {
      // Asked under the claim the transition took, so no release is running
      await assertNothingReleased(changeOrderId, 'cancel', tx)
      await ItemService.retireOwnedBranches(changeOrderId, userId, tx)

      await tx
        .update(changeOrders)
        .set({ closedAt: new Date() })
        .where(eq(changeOrders.itemId, changeOrderId))
    })
  }

  /**
   * Get impact report for a change order
   */
  static async getImpactReport(
    changeOrderId: string,
  ): Promise<ImpactReport | null> {
    const result = await db
      .select()
      .from(changeOrderImpactReports)
      .where(eq(changeOrderImpactReports.changeOrderId, changeOrderId))
      .limit(1)

    const report = result.at(0)
    return report ? (report as ImpactReport) : null
  }

  // ============================================
  // Workflow Integration Methods
  // ============================================

  /**
   * Start a change order's workflow: the instance, its history row and the
   * change order's own `state`, in one transaction.
   *
   * The state is stamped from the instance actually started, not from the
   * type's `lifecycleDefinitionId`. `ItemService.create` stamps the latter's
   * initial state, which is right for every change type whose instance runs
   * that definition and wrong for any mapped elsewhere by
   * `lifecyclesByChangeType`: a flexible (XCO) change order was created at the
   * strict definition's `Draft` while its instance sat at its own initial
   * state, and after one transition carried a state id the strict definition
   * does not contain, which nothing could render.
   *
   * Only a Driving definition can run a change order. `startInstance` does
   * not care what kind it is handed, and the manual-start route handed it
   * whatever id it was given, so a Free item lifecycle could be attached to a
   * change order.
   */
  static async startWorkflow(
    changeOrderId: string,
    workflowDefinitionId: string,
    userId: string,
    context?: Record<string, unknown>,
  ) {
    const LifecycleDefinitionService = await getLifecycleDefinitionService()
    const LifecycleInstanceService = await getLifecycleInstanceService()

    const definition =
      await LifecycleDefinitionService.getById(workflowDefinitionId)
    if (!definition) {
      throw new NotFoundError('Workflow definition', workflowDefinitionId)
    }
    if (!isDrivingDefinition(definition)) {
      throw new ValidationError(
        `"${definition.name}" is not a change-order workflow (a Driving lifecycle) and cannot run a change order`,
      )
    }

    return db.transaction(async (tx) => {
      const instance = await LifecycleInstanceService.startInstance(
        workflowDefinitionId,
        changeOrderId,
        { ...context, actorId: userId },
        tx,
      )
      const before = (
        await tx
          .select({ state: items.state })
          .from(items)
          .where(eq(items.id, changeOrderId))
      ).at(0)
      const [stamped] = await tx
        .update(items)
        .set({
          state: instance.currentState,
          modifiedAt: new Date(),
          modifiedBy: userId,
        })
        .where(eq(items.id, changeOrderId))
        .returning()

      // `item.created` announced the state `ItemService.create` stamped, and a
      // workflow run by another definition starts somewhere else. The move is
      // recorded as the edit it is — only when the state actually moved.
      if (stamped && before && before.state !== stamped.state) {
        await publishDomainEvent(tx, ITEM_UPDATED, {
          actorId: userId,
          subject: { id: stamped.id, masterId: stamped.masterId },
          context: { designId: stamped.designId ?? undefined },
          payload: {
            itemId: stamped.id,
            masterId: stamped.masterId,
            itemType: stamped.itemType,
            itemNumber: stamped.itemNumber,
            name: stamped.name,
            designId: stamped.designId,
            revision: stamped.revision,
            state: stamped.state,
            branchId: null,
            changedFields: ['state'],
            commitId: null,
          },
        })
      }
      return instance
    })
  }

  /**
   * Whether a releasing transition is available from the change order's
   * current workflow state.
   *
   * The release-readiness signal, in place of comparing the item's state to the
   * literal 'Approved'. That name belongs to the default workflow, not to
   * change orders: a workflow that calls its approval state anything else — or
   * a flexible instance with user-added states — reported "cannot release"
   * forever. `finalKind` is the same property the release path itself keys on.
   */
  static async canReachRelease(changeOrderId: string): Promise<boolean> {
    const LifecycleInstanceService = await getLifecycleInstanceService()
    const instance =
      await LifecycleInstanceService.getInstanceByItemId(changeOrderId)
    if (!instance || instance.completedAt) return false

    const structure = await LifecycleInstanceService.getEffectiveStructure(
      instance.id,
    )
    return structure.transitions.some((t) => {
      if (t.fromStateId !== instance.currentState) return false
      const target = structure.states.find((s) => s.id === t.toStateId)
      return target?.finalKind === 'release'
    })
  }

  /**
   * Whether the change order's workflow has finished, and what finishing
   * meant — from the state's `finalKind`, never from its name.
   *
   * The counterpart to `canReachRelease`, read from the same place: the
   * instance's effective structure. Asking the item type's lifecycle instead
   * would answer about a different workflow, since a flexible instance may
   * carry states the type-level definition never declared — the same reason
   * `executeWorkflowTransition` decides release-vs-cancel from the structure.
   *
   * A change order with no workflow instance is not closed: nothing has
   * finished because nothing was ever running.
   */
  static async getClosure(changeOrderId: string): Promise<{
    closed: boolean
    finalKind: FinalKind | null
  }> {
    const LifecycleInstanceService = await getLifecycleInstanceService()
    const instance =
      await LifecycleInstanceService.getInstanceByItemId(changeOrderId)
    if (!instance) return { closed: false, finalKind: null }

    const structure = await LifecycleInstanceService.getEffectiveStructure(
      instance.id,
    )
    const current = structure.states.find((s) => s.id === instance.currentState)

    return {
      closed: current?.isFinal === true || Boolean(instance.completedAt),
      finalKind: current?.isFinal === true ? (current.finalKind ?? null) : null,
    }
  }

  /**
   * Get workflow instance for a change order
   */
  static async getWorkflowInstance(changeOrderId: string) {
    const LifecycleInstanceService = await getLifecycleInstanceService()
    return LifecycleInstanceService.getInstanceByItemId(changeOrderId)
  }

  /**
   * Refuse to *advance* a change order the caller can only see part of.
   *
   * Reach on a change order is not one rule, it is three, and they widen for
   * reading and narrow for acting:
   *
   * - **Read** it: reaching *any* linked design is enough. The designs out of
   *   reach are redacted (`resolveChangeOrderDesignScope`), which is what lets a member
   *   of one program review the half that is theirs.
   * - **Vote** on it: membership with `canApproveEco` in the program of *every*
   *   design it changes (`requireChangeOrderApprovalAccess` in the change-orders
   *   route module).
   * - **Advance** it — submit, release, cancel: reach to every design it
   *   changes, which is this.
   *
   * Advancing is grouped with voting rather than with reading because of what
   * a final transition does, not what it is called. A release merges every
   * linked design's branch and stamps permanent revision letters across all of
   * them — and does so with per-item access checks deliberately disabled
   * (`skipAccessCheck` in ChangeOrderMergeService), on the strength of exactly
   * this gate. A cancel archives every linked branch, discarding in-flight
   * work in a program the caller cannot open. Neither is undoable. Submit is
   * included because it locks the ECO's scope, and because it is the cheap,
   * reversible end of the same rule — rework back to an initial state clears
   * the lock again.
   *
   * The approval vote is not a backstop for any of this: `approvalRequirement`
   * defaults to zero wherever a transition declares none, and workflows are
   * user-authored, so a releasing transition that requires no votes at all is
   * a legal configuration. This is the only gate on that path.
   *
   * "Every design" is every one the ECO changes: those it links, and those its
   * branches and affected items name (`designsChangedBy`). `hasRestricted` is
   * already false whenever the caller has cross-program authority, so that
   * bypass needs no branch here.
   */
  private static assertWholeChangeOrderReach(
    scope: { hasRestricted: boolean },
    action: 'submit' | 'advance',
  ): void {
    if (scope.hasRestricted) {
      throw new PermissionDeniedError('the whole change order', action)
    }
  }

  /**
   * Execute a change-order workflow transition with correct final-state
   * semantics. This is THE entry point for CO transitions — the API route
   * and the AI tools both funnel through here so a transition into a final
   * state always runs its release/cancel mechanics.
   *
   * Final-state semantics come from the state's explicit finalKind — never
   * from its name:
   * - 'release': merge branches / implement affected items, assign revisions
   * - 'cancel':  archive branches without merging
   *
   * Ordering guarantee: the release/cancel work runs BEFORE the workflow
   * reaches the final state, under an exclusive claim that blocks concurrent
   * transitions. If the work fails, the claim is released and the ECO stays
   * in its pre-final state, fully retryable. The workflow can only become
   * Approved/completed if the merge actually happened.
   *
   * Also stamps the change order's own milestones — `submittedAt` on the first
   * transition out of the initial state, `approvedAt`/`approvedBy` when a
   * releasing transition succeeds. Both are shown on the detail page and the
   * design's ECO list, and both used to be written only by the `submit()` and
   * `approve()` wrappers, which nothing called.
   */
  static async executeWorkflowTransition(
    changeOrderId: string,
    toStateId: string,
    userId: string,
    comments?: string,
  ): Promise<{
    result: TransitionResult
    mergeResult?: Awaited<ReturnType<typeof ChangeOrderMergeService.merge>>
    cancelled?: boolean
  }> {
    // Program-membership gate, here rather than only on the route, because the
    // doc comment above is the reason: this is THE entry point, shared by the
    // API route and the AI tools. A route-only check would leave every other
    // caller ungated — and a releasing transition is
    // the single most consequential thing a change order does.
    const requireChangeOrderAccess = await getRequireChangeOrderAccess()
    const scope = await requireChangeOrderAccess(userId, changeOrderId)

    const LifecycleInstanceService = await getLifecycleInstanceService()

    const instance =
      await LifecycleInstanceService.getInstanceByItemId(changeOrderId)
    if (!instance) {
      throw new NotFoundError('Workflow', changeOrderId, {
        detail: 'No workflow found for this change order',
      })
    }

    const structure = await LifecycleInstanceService.getEffectiveStructure(
      instance.id,
    )
    const targetState = structure.states.find((s) => s.id === toStateId)
    const leavingInitialState =
      structure.states.find((s) => s.id === instance.currentState)
        ?.isInitial === true

    // Non-final transitions need no release orchestration
    if (targetState?.isFinal !== true) {
      // …but leaving the initial state is still an advancing transition. See
      // `assertWholeChangeOrderReach` below: submit locks the ECO's scope, and the
      // scope this caller would lock is not the scope they were shown.
      if (leavingInitialState) {
        this.assertWholeChangeOrderReach(scope, 'submit')
      }
      const result = await LifecycleInstanceService.transition(
        instance.id,
        toStateId,
        userId,
        comments,
        {
          // Stamped inside the transition's own transaction, so the
          // milestone is exactly as true as the state it records
          afterFinalize: leavingInitialState
            ? (tx) => this.stampSubmitted(changeOrderId, tx)
            : undefined,
        },
      )
      return { result }
    }

    // Ending a change order — released or cancelled — reaches every design it
    // links, so the caller has to. Checked before the finalKind validation
    // below so a partial reader is refused on access rather than being told
    // about the workflow's configuration.
    this.assertWholeChangeOrderReach(scope, 'advance')

    // Fail closed: a final state without explicit semantics cannot complete
    const finalKind = targetState.finalKind
    if (finalKind !== 'release' && finalKind !== 'cancel') {
      throw new ValidationError(
        `Final state "${targetState.name}" does not declare finalKind ('release' or 'cancel'). ` +
          'Edit the workflow to set it — release-vs-cancel is never inferred from the state name.',
      )
    }

    // Business gates before anything irreversible: unacknowledged critical
    // risks and blocking conflicts stop a release. Checked before the claim
    // so a refusal leaves no claim to release. Cancelling skips them - it
    // merges nothing, and an ECO being abandoned because of its conflicts
    // must not be trapped by them.
    if (finalKind === 'release') {
      await this.assertReleaseGates(changeOrderId)
    }

    // Take the exclusive release claim (compare-and-swap) so concurrent
    // transitions and double-fired releases are impossible
    const claim = await LifecycleInstanceService.claimRelease(
      instance.id,
      instance.currentState,
    )
    if (!claim.claimed) {
      throw new ConflictError(
        claim.error || 'Could not claim workflow for release',
      )
    }

    let mergeResult:
      Awaited<ReturnType<typeof ChangeOrderMergeService.merge>> | undefined
    // Set once `beforeFinalize` has run to completion: from then on the merge
    // (or the cancel's branch archival) is committed, whatever the transition
    // itself goes on to report. Widened to `boolean` because the assignment
    // happens inside the closure, which control-flow analysis does not see.
    let finalized = false as boolean
    try {
      const result = await LifecycleInstanceService.transition(
        instance.id,
        toStateId,
        userId,
        comments,
        {
          ownedClaim: true,
          // Runs after guards/approvals/before-actions pass and before any
          // state write — the workflow only completes if this succeeded
          beforeFinalize: async () => {
            if (finalKind === 'release') {
              mergeResult = await this.close(changeOrderId, userId)
            } else {
              await this.cancel(changeOrderId, userId)
            }
            finalized = true
          },
          // Inside the transaction that writes the final state, so the
          // milestones are exactly as true as the state they describe
          afterFinalize: async (tx) => {
            if (leavingInitialState) {
              await this.stampSubmitted(changeOrderId, tx)
            }
            if (finalKind === 'release') {
              await tx
                .update(changeOrders)
                .set({ approvedAt: new Date(), approvedBy: userId })
                .where(eq(changeOrders.itemId, changeOrderId))
            }

            // The change-order-level fact, in the transaction that writes the
            // final state: the last write of a release, so every design's own
            // events are already visible below it. Every event of one release
            // carries the change order's id as correlationId.
            const changeOrderNumber =
              (
                await tx
                  .select({ itemNumber: items.itemNumber })
                  .from(items)
                  .where(eq(items.id, changeOrderId))
              ).at(0)?.itemNumber ?? ''
            const designIds = (
              await this.getChangeOrderDesigns(changeOrderId, tx)
            ).map((d) => d.designId)
            // The program, when every linked design shares one, so a
            // program-scoped subscriber hears how its own change orders end.
            const programId = await resolveChangeOrderProgram(tx, changeOrderId)
            if (finalKind === 'release') {
              // What was released, read from the release commits rather than
              // this attempt's in-memory result. That result is empty on
              // exactly the runs an operator has just recovered — a retry
              // after this transaction failed, which skips every design as
              // already merged — and never covered the branchless arms. Every
              // release pass writes one commit per design carrying the change
              // order and the revisions it assigned; the change order's other
              // commits, an adoption say, assign none.
              const releaseCommits = await tx
                .select({
                  designId: commits.designId,
                  commitId: commits.id,
                  revisionsAssigned: commits.revisionsAssigned,
                })
                .from(commits)
                .where(
                  and(
                    eq(commits.changeOrderItemId, changeOrderId),
                    isNotNull(commits.revisionsAssigned),
                  ),
                )
                .orderBy(asc(commits.createdAt), asc(commits.id))
              const releases = releaseCommits.map((release) => ({
                designId: release.designId,
                mergeCommitId: release.commitId,
                revisionsAssigned: release.revisionsAssigned ?? {},
              }))
              await publishDomainEvent(tx, CHANGE_ORDER_RELEASED, {
                actorId: userId,
                subject: { id: changeOrderId },
                context: { programId: programId ?? undefined },
                correlationId: changeOrderId,
                payload: {
                  changeOrderId,
                  changeOrderNumber,
                  designIds,
                  releases,
                  totalRevisionsAssigned: releases.reduce(
                    (total, release) =>
                      total + Object.keys(release.revisionsAssigned).length,
                    0,
                  ),
                },
              })
            } else {
              await publishDomainEvent(tx, CHANGE_ORDER_CANCELLED, {
                actorId: userId,
                subject: { id: changeOrderId },
                context: { programId: programId ?? undefined },
                correlationId: changeOrderId,
                payload: { changeOrderId, changeOrderNumber, designIds },
              })
            }
          },
        },
      )

      if (!result.success) {
        // Two different failures share this shape. Either validation refused
        // the transition before `beforeFinalize` ran — nothing was merged or
        // cancelled — or the compare-and-swap lost: `beforeFinalize` had
        // completed, so the merge (or the cancel's archival) is committed and
        // recorded, while the workflow moved elsewhere under a stale claim.
        // The second cannot be undone and must not be redone. Re-running the
        // release from wherever the workflow now sits completes it without
        // releasing twice: `close()` skips a merge already recorded, and the
        // conflict gate ignores archived branches. Either way the claim's job
        // is over.
        await LifecycleInstanceService.releaseClaim(instance.id)
        return finalized
          ? { result, mergeResult, cancelled: finalKind === 'cancel' }
          : { result }
      }

      return { result, mergeResult, cancelled: finalKind === 'cancel' }
    } catch (error) {
      // Thrown rather than returned: close()/cancel() failed part-way, or a
      // write inside the transition's transaction did and rolled the whole
      // state write back. The workflow is still pre-final either way, so
      // release the claim and let the caller retry; whatever close() had
      // committed before failing is recorded and skipped next time.
      await LifecycleInstanceService.releaseClaim(instance.id)
      throw error
    }
  }

  /**
   * Record when a change order first left its initial state. Only ever set
   * once, so a rework round-trip through Draft keeps the original date.
   * Written on the transition's transaction, never on its own: the date is
   * true exactly when the state change it marks is.
   */
  private static async stampSubmitted(
    changeOrderId: string,
    tx: TransactionClient,
  ): Promise<void> {
    await tx
      .update(changeOrders)
      .set({ submittedAt: new Date() })
      .where(
        and(
          eq(changeOrders.itemId, changeOrderId),
          isNull(changeOrders.submittedAt),
        ),
      )
  }

  // ============================================
  // BOM changes on the change order's branch
  // ============================================

  private static async requireChangeOrder(
    changeOrderId: string,
  ): Promise<void> {
    const exists = await db
      .select({ itemId: changeOrders.itemId })
      .from(changeOrders)
      .where(eq(changeOrders.itemId, changeOrderId))
      .limit(1)
      .then((r) => r.length > 0)
    if (!exists) {
      throw new NotFoundError('Change Order', changeOrderId)
    }
  }

  /**
   * A change order accepts structural edits until its workflow completes.
   *
   * Resolved from the workflow instance rather than by comparing the item's
   * state against the default workflow's state names — those names are one
   * workflow's choice, not a property of change orders, and flexible
   * instances legitimately use entirely different ones.
   */
  private static async assertEditable(changeOrderId: string): Promise<void> {
    const LifecycleInstanceService = await getLifecycleInstanceService()
    const instance =
      await LifecycleInstanceService.getInstanceByItemId(changeOrderId)
    if (instance?.completedAt) {
      throw new ValidationError(
        'Cannot modify this change order: its workflow has been completed',
      )
    }
  }

  /**
   * The affected item a BOM change's parent belongs to, matched by id or by
   * master: the tree view may pass the branch-resolved working copy's id
   * rather than the item id stored on the affected item.
   */
  private static async findBomParent(
    changeOrderId: string,
    parentItemId: string,
  ): Promise<{
    parentItem: Awaited<ReturnType<typeof ItemService.findById>>
    affected: AffectedItem | undefined
  }> {
    const affectedItems = await this.getAffectedItems(changeOrderId)
    const parentItem = await ItemService.findById(parentItemId)
    const parentMasterId = parentItem?.masterId
    const affected = affectedItems.find(
      (ai) =>
        ai.affectedItemId === parentItemId ||
        (parentMasterId && ai.affectedItemMasterId === parentMasterId),
    )
    return { parentItem, affected }
  }

  /**
   * Acquire (or verify) this user's edit lock on the parent's working copy
   * on the change order's branch: editing a BOM is checkout-to-ECO intent.
   * A lock held by another user rejects with 423.
   *
   * Answers with the row to write to: the branch's own, whichever version of
   * the parent the caller named. Null where the change order has no branch for
   * the parent's design.
   */
  private static async checkoutBomParent(
    changeOrderId: string,
    parentItem: { masterId: string; designId?: string | null },
    userId: string,
  ): Promise<string | null> {
    if (!parentItem.designId) return null
    const changeOrderDesign = await db
      .select({ branchId: changeOrderDesigns.branchId })
      .from(changeOrderDesigns)
      .where(
        and(
          eq(changeOrderDesigns.changeOrderId, changeOrderId),
          eq(changeOrderDesigns.designId, parentItem.designId),
        ),
      )
      .limit(1)
      .then((r) => r.at(0))
    if (!changeOrderDesign?.branchId) return null
    const { currentItemId } = await CheckoutService.checkout(
      {
        itemMasterId: parentItem.masterId,
        branchId: changeOrderDesign.branchId,
      },
      userId,
    )
    return currentItemId
  }

  /**
   * Add, remove or modify a BOM relationship on the ECO's working copy of an
   * affected item.
   *
   * The write goes to the ECO's working copy of the parent, which the checkout
   * answers with, never to the row on main: the parent is matched by master,
   * so the client can legitimately pass the released item's id, and writing the
   * relationship against that id edited the released baseline in place,
   * outside the branch and outside the change order entirely. The edit lock
   * is checked on the row being written, whichever id the client named.
   *
   * All three actions go through the relationship service, which records a
   * commit on the branch. `modify` used to be a raw update of the row, so
   * the branch history showed the child being added and never its quantity
   * changing.
   */
  static async applyBomChange(
    changeOrderId: string,
    input: BomChangeInput,
    userId: string,
  ): Promise<{ message: string }> {
    await this.requireChangeOrder(changeOrderId)
    await this.assertEditable(changeOrderId)

    const { parentItem, affected } = await this.findBomParent(
      changeOrderId,
      input.parentItemId,
    )
    if (!affected) {
      throw new ValidationError(
        'Parent item must be an affected item in this change order. BOM changes require a revision on the parent item.',
      )
    }
    let targetId = affected.workingCopyId ?? input.parentItemId

    const childItem = await ItemService.findById(input.childItemId)
    if (!childItem) {
      throw new NotFoundError('Item', input.childItemId)
    }

    if (parentItem?.designId) {
      targetId =
        (await this.checkoutBomParent(changeOrderId, parentItem, userId)) ??
        targetId
      const target =
        targetId === parentItem.id
          ? parentItem
          : await ItemService.findById(targetId)
      if (target) {
        await ItemService.requireContentEditable(target, userId)
      }
    }

    if (input.action === 'add') {
      await ItemService.addRelationship(
        targetId,
        input.childItemId,
        'BOM',
        userId,
        { quantity: String(input.quantity), findNumber: input.findNumber },
      )
      return { message: 'BOM relationship added.' }
    }

    const ofChild = await db
      .select({
        id: itemRelationships.id,
        targetId: itemRelationships.targetId,
      })
      .from(itemRelationships)
      .innerJoin(items, eq(items.id, itemRelationships.targetId))
      .where(
        and(
          eq(itemRelationships.sourceId, targetId),
          eq(items.masterId, childItem.masterId),
          eq(itemRelationships.relationshipType, 'BOM'),
        ),
      )
    // A line names the version its branch works with, which need not be the
    // one the caller holds
    const named = ofChild.filter((line) => line.targetId === input.childItemId)
    const existing = named.length > 0 ? named : ofChild

    if (input.action === 'remove') {
      for (const relationship of existing) {
        await ItemRelationshipService.removeRelationship(
          relationship.id,
          userId,
        )
      }
      return { message: 'BOM relationship removed.' }
    }

    for (const relationship of existing) {
      await ItemRelationshipService.updateRelationship(
        relationship.id,
        userId,
        { quantity: String(input.quantity), findNumber: input.findNumber },
      )
    }
    return { message: 'BOM relationship updated.' }
  }

  /**
   * Remove a BOM relationship by id from the ECO's working copy of an
   * affected item — the checks of `applyBomChange`, keyed by the relationship
   * rather than by parent and child.
   */
  static async removeBomRelationship(
    changeOrderId: string,
    relationshipId: string,
    userId: string,
  ): Promise<void> {
    await this.requireChangeOrder(changeOrderId)
    await this.assertEditable(changeOrderId)

    const relationship = await db
      .select()
      .from(itemRelationships)
      .where(eq(itemRelationships.id, relationshipId))
      .limit(1)
      .then((r) => r.at(0))
    if (!relationship) {
      throw new NotFoundError('Relationship', relationshipId)
    }

    const { parentItem, affected } = await this.findBomParent(
      changeOrderId,
      relationship.sourceId,
    )
    if (!affected) {
      throw new ValidationError(
        'Parent item must be an affected item in this change order to remove BOM relationships.',
      )
    }
    const parentId = parentItem?.designId
      ? await this.checkoutBomParent(changeOrderId, parentItem, userId)
      : null

    // Through the audited service, which also enforces the edit lock on the
    // source item
    await ItemRelationshipService.removeRelationship(
      parentId && parentId !== relationship.sourceId
        ? await this.sameLineOn(parentId, relationship)
        : relationshipId,
      userId,
    )
  }

  /**
   * The line of another version of the parent that says what this one says: to
   * the same child, in the same place.
   */
  private static async sameLineOn(
    parentId: string,
    relationship: typeof itemRelationships.$inferSelect,
  ): Promise<string> {
    const lines = await linesOf([relationship.sourceId, parentId])
    const named = lines
      .get(relationship.sourceId)
      ?.find(({ row }) => row.id === relationship.id)
    const same = lines
      .get(parentId)
      ?.find(
        ({ row, key }) =>
          key === named?.key &&
          row.relationshipType === relationship.relationshipType,
      )
    if (!same) {
      throw new NotFoundError('Relationship', relationship.id, {
        operation: 'removeBomRelationship',
      })
    }
    return same.row.id
  }

  /**
   * The change orders in a design's or a program's scope, newest first, one
   * page at a time — the page and its total from the same query, so they
   * agree.
   *
   * These used to be collected as unordered ids from `change_order_designs`
   * and sliced in memory, so the same offset could answer with different rows
   * from one call to the next, and every row was then fetched on its own.
   * The ordering has a tiebreak on id: two change orders created in the same
   * millisecond still page deterministically.
   */
  static async listByScope(
    scope: { designId: string } | { programId: string },
    page: { limit: number; offset: number },
  ): Promise<{
    changeOrders: Array<
      NonNullable<Awaited<ReturnType<typeof ItemService.findById>>>
    >
    total: number
  }> {
    const inScope =
      'designId' in scope
        ? eq(changeOrderDesigns.designId, scope.designId)
        : eq(designs.programId, scope.programId)
    const where = and(inScope, notDeleted())

    const rows = await db
      .selectDistinct({ id: items.id, createdAt: items.createdAt })
      .from(items)
      .innerJoin(
        changeOrderDesigns,
        eq(changeOrderDesigns.changeOrderId, items.id),
      )
      .innerJoin(designs, eq(designs.id, changeOrderDesigns.designId))
      .where(where)
      .orderBy(desc(items.createdAt), asc(items.id))
      .limit(page.limit)
      .offset(page.offset)

    const total = await db
      .select({ total: countDistinct(items.id) })
      .from(items)
      .innerJoin(
        changeOrderDesigns,
        eq(changeOrderDesigns.changeOrderId, items.id),
      )
      .innerJoin(designs, eq(designs.id, changeOrderDesigns.designId))
      .where(where)
      .then((r) => r.at(0)?.total ?? 0)

    const records = (
      await Promise.all(rows.map((row) => ItemService.findById(row.id)))
    ).filter((co) => co !== null)

    return { changeOrders: records, total }
  }

  /**
   * Dry run of transitionWorkflow(): what the transition endpoint would
   * decide, and what a release would do to the affected items, without
   * doing any of it.
   *
   * Guards are evaluated against the change order itself — the workflow
   * service loads it and the caller's roles, the way execution does. The
   * route used to hand the guard evaluator an empty item "to be populated
   * by the service", so a field guard failed here and passed on execution.
   *
   * changeActionMappings are the single mechanism for ECO-driven state
   * change, applied by the merge — so a meaningful preview exists only when
   * the target state releases (finalKind 'release'). `affectedItemErrors`
   * are those mappings refusing the release for an affected item.
   */
  static async validateTransition(
    changeOrderId: string,
    toStateId: string,
    userId: string,
  ): Promise<TransitionValidation> {
    const LifecycleInstanceService = await getLifecycleInstanceService()
    const instance =
      await LifecycleInstanceService.getInstanceByItemId(changeOrderId)
    if (!instance) {
      throw new NotFoundError('Workflow for change order', changeOrderId)
    }

    // Effective structure: flexible workflows carry instance-level overrides
    const effectiveStructure =
      await LifecycleInstanceService.getEffectiveStructure(instance.id)
    const transition = effectiveStructure.transitions.find(
      (t) =>
        t.fromStateId === instance.currentState && t.toStateId === toStateId,
    )
    if (!transition) {
      return {
        valid: false,
        error: 'No valid transition from current state to target state',
      }
    }

    const canTransitionResult = await LifecycleInstanceService.canTransition(
      instance.id,
      toStateId,
      { user: { id: userId } },
    )
    if (!canTransitionResult.allowed) {
      return {
        valid: false,
        workflowGuardErrors: canTransitionResult.reasons,
        affectedItemErrors: [],
        affectedItemsPreview: [],
      }
    }

    const targetState = effectiveStructure.states.find(
      (s) => s.id === toStateId,
    )
    const isReleaseTarget =
      targetState?.isFinal === true && targetState.finalKind === 'release'

    const affectedItems = await this.getAffectedItems(changeOrderId)
    // Masters the branch merge releases outright. The change-action mappings
    // are never consulted for these, so predicting from them reports a
    // violation for a release that will happen anyway — an item authored on
    // the ECO branch sits in its lifecycle's initial state, which is not
    // where `release` maps from for every type.
    const mastersOnBranches =
      await this.getMastersWithBranchContent(changeOrderId)
    const affectedItemErrors: Array<string> = []
    const affectedItemsPreview = await Promise.all(
      affectedItems.map(async (affected): Promise<TransitionPreviewItem> => {
        const item = affected.affectedItemDetails
        if (!item) {
          return {
            itemId: affected.affectedItemId,
            itemNumber: null,
            changeAction: affected.changeAction,
            currentState: null,
            predictedTransitions: [],
          }
        }

        const predictedTransitions: TransitionPreviewItem['predictedTransitions'] =
          []
        const releasedByBranchMerge =
          affected.affectedItemMasterId != null &&
          mastersOnBranches.has(affected.affectedItemMasterId)

        if (isReleaseTarget && !releasedByBranchMerge) {
          const validation = await LifecycleService.canApplyAction(
            item.itemType,
            item.state || '',
            affected.changeAction,
            { drivingLifecycleId: instance.workflowDefinitionId },
          )
          if (!validation.valid) {
            affectedItemErrors.push(`${item.itemNumber}: ${validation.error}`)
          } else {
            const target = await LifecycleService.getTargetState(
              item.itemType,
              affected.changeAction,
            )
            if (target && target !== item.state) {
              const lifecycle = await LifecycleService.getLifecycleForItemType(
                item.itemType,
              )
              predictedTransitions.push({
                fromState: item.state || '',
                toState: target,
                lifecycleName: lifecycle?.name || `${item.itemType} lifecycle`,
              })
            }
          }
        }

        return {
          itemId: affected.affectedItemId,
          itemNumber: item.itemNumber,
          changeAction: affected.changeAction,
          currentState: item.state,
          predictedTransitions,
        }
      }),
    )

    // Guard failures already returned above; what remains is whether the
    // mappings would accept the release — a release they would reject is not
    // a valid transition, and the preview says so up front instead of
    // discovering it at merge time
    return {
      valid: affectedItemErrors.length === 0,
      workflowGuardErrors: [],
      affectedItemErrors,
      affectedItemsPreview: affectedItemsPreview.filter(
        (p) => p.predictedTransitions.length > 0,
      ),
      transitionName: transition.name,
      fromState: instance.currentState,
      toState: toStateId,
    }
  }

  /**
   * Transition a change order's workflow.
   *
   * Thin result-object wrapper around executeWorkflowTransition() for
   * callers that expect { success, error } rather than thrown errors
   * (the AI tools and the route).
   */
  static async transitionWorkflow(
    changeOrderId: string,
    toStateId: string,
    userId: string,
    comments?: string,
  ): Promise<TransitionResult> {
    try {
      const { result } = await this.executeWorkflowTransition(
        changeOrderId,
        toStateId,
        userId,
        comments,
      )
      return result
    } catch (error) {
      // A missing workflow is a caller error, not a failed transition — and
      // neither is a refusal. Collapsing PermissionDeniedError into
      // `{ success: false }` would report "Transition failed" to a caller who
      // is actually being told they may not touch this change order, and
      // would cost the route its 403.
      if (error instanceof NotFoundError) throw error
      if (error instanceof PermissionDeniedError) throw error
      return {
        success: false,
        fromState: '',
        toState: toStateId,
        error: error instanceof Error ? error.message : 'Transition failed',
      }
    }
  }

  /**
   * Get workflow history for a change order
   */
  static async getWorkflowHistory(changeOrderId: string) {
    const LifecycleInstanceService = await getLifecycleInstanceService()

    const instance =
      await LifecycleInstanceService.getInstanceByItemId(changeOrderId)
    if (!instance) {
      return []
    }

    return LifecycleInstanceService.getHistory(instance.id)
  }

  /**
   * Design-scoped workflow policy. A design's per-change-type FK overrides the
   * ChangeOrder type default. Every design in scope must resolve to the same
   * workflow; a mixed ECO is refused rather than silently choosing one policy.
   */
  static async resolveDesignWorkflowId(
    changeType: ChangeOrderType,
    defaultWorkflowId: string,
    designIds: Array<string>,
    tx?: TransactionClient,
  ): Promise<string> {
    if (designIds.length === 0) {
      return defaultWorkflowId
    }
    const client = tx ?? db
    const rows = await client
      .select({
        code: designs.code,
        workflowDefinitionId: designWorkflowPolicies.workflowDefinitionId,
      })
      .from(designs)
      .leftJoin(
        designWorkflowPolicies,
        and(
          eq(designWorkflowPolicies.designId, designs.id),
          eq(designWorkflowPolicies.changeType, changeType),
        ),
      )
      .where(inArray(designs.id, designIds))

    const resolved = new Map<string, Array<string>>()
    for (const row of rows) {
      const workflowId = row.workflowDefinitionId ?? defaultWorkflowId
      const codes = resolved.get(workflowId) ?? []
      codes.push(row.code)
      resolved.set(workflowId, codes)
    }

    if (resolved.size > 1) {
      // Name the workflows: an admin acts on the message, and a workflow id is
      // not something they can find in the UI.
      const names = await this.workflowNames([...resolved.keys()], tx)
      const detail = [...resolved.entries()]
        .map(([id, codes]) => `${codes.join(', ')} -> ${names.get(id) ?? id}`)
        .join('; ')
      throw new ValidationError(
        `This change order spans designs with different ${changeType} workflows. Create separate change orders or align the design workflow settings: ${detail}`,
      )
    }

    return [...resolved.keys()][0] ?? defaultWorkflowId
  }

  /** Workflow definition names by id, for messages that name actionable things. */
  private static async workflowNames(
    workflowDefinitionIds: Array<string>,
    tx?: TransactionClient,
  ): Promise<Map<string, string>> {
    const names = new Map<string, string>()
    if (workflowDefinitionIds.length === 0) return names
    const rows = await (tx ?? db)
      .select({ id: lifecycleDefinitions.id, name: lifecycleDefinitions.name })
      .from(lifecycleDefinitions)
      .where(inArray(lifecycleDefinitions.id, workflowDefinitionIds))
    for (const row of rows) {
      names.set(row.id, row.name)
    }
    return names
  }

  /**
   * A design's content may only join a change order that runs the workflow
   * the design resolves to. Creation adds its designs before the workflow
   * starts, so there is nothing to compare yet; every later scope addition is
   * checked here. Without it a part from a standard-workflow design can be
   * added to a flexible-workflow change order and silently skip standard
   * review.
   *
   * Asked by each way in: `addAffectedItem`, `addDesign`,
   * `adoptWorkspaceItems`, and `assertBranchAcceptsNewItems` for content that
   * reaches the branch directly (checkout, create and delete on branch). The
   * last one matters because a revise links every design that uses the part
   * (`associateRelatedDesigns`). Those links are deliberately not checked, or
   * a library part could never take the library workflow, so the branches they
   * create must not accept those designs' own parts unasked.
   */
  static async assertScopeWorkflowCompatible(
    changeOrderId: string,
    designId: string,
    tx?: TransactionClient,
  ): Promise<void> {
    const client = tx ?? db
    const changeOrderRow = await client
      .select({ changeType: changeOrders.changeType })
      .from(changeOrders)
      .where(eq(changeOrders.itemId, changeOrderId))
      .limit(1)
      .then((rows) => rows.at(0))
    if (!changeOrderRow) return

    const instance = await client
      .select({
        workflowDefinitionId: lifecycleInstances.workflowDefinitionId,
        context: lifecycleInstances.context,
      })
      .from(lifecycleInstances)
      .where(
        and(
          eq(lifecycleInstances.itemId, changeOrderId),
          isNull(lifecycleInstances.completedAt),
        ),
      )
      .limit(1)
      .then((rows) => rows.at(0))
    if (!instance?.workflowDefinitionId) return

    const changeType = changeOrderRow.changeType as ChangeOrderType
    const explicitPolicy = await client
      .select({
        workflowDefinitionId: designWorkflowPolicies.workflowDefinitionId,
      })
      .from(designWorkflowPolicies)
      .where(
        and(
          eq(designWorkflowPolicies.designId, designId),
          eq(designWorkflowPolicies.changeType, changeType),
        ),
      )
      .limit(1)
      .then((rows) => rows.at(0)?.workflowDefinitionId ?? null)

    // A design without a policy inherits the global mapping. When a design's
    // policy moved this change order off that mapping, such a design belongs
    // on the default workflow and is refused, as creation refuses the same
    // pair. Otherwise the change order started on the mapping itself, and a
    // difference only means an admin has changed the mapping since: comparing
    // against it would refuse ordinary additions to every open change order.
    const startedByDesignPolicy =
      (instance.context as Record<string, unknown> | null)?.[
        DESIGN_POLICY_CONTEXT_KEY
      ] === true
    const expectedWorkflowId =
      explicitPolicy ??
      (startedByDesignPolicy
        ? await this.getDefaultWorkflowId(changeType)
        : null)
    if (
      !expectedWorkflowId ||
      expectedWorkflowId === instance.workflowDefinitionId
    ) {
      return
    }

    // A policy change applies to new change orders. One that already carries
    // this design's parts is reviewing them under the workflow it started
    // with, and can take more of them.
    const alreadyInScope = await client
      .select({ id: changeOrderAffectedItems.id })
      .from(changeOrderAffectedItems)
      .innerJoin(items, eq(items.id, changeOrderAffectedItems.affectedItemId))
      .where(
        and(
          eq(changeOrderAffectedItems.changeOrderId, changeOrderId),
          eq(items.designId, designId),
        ),
      )
      .limit(1)
      .then((rows) => rows.length > 0)
    if (alreadyInScope) return

    const designCode =
      (
        await client
          .select({ code: designs.code })
          .from(designs)
          .where(eq(designs.id, designId))
          .limit(1)
          .then((rows) => rows.at(0))
      )?.code ?? designId
    const names = await this.workflowNames(
      [expectedWorkflowId, instance.workflowDefinitionId],
      tx,
    )
    throw new ValidationError(
      `This change order runs the ${changeType} workflow '${names.get(instance.workflowDefinitionId) ?? instance.workflowDefinitionId}', but design ${designCode} ${explicitPolicy ? 'is set to' : 'uses the default,'} '${names.get(expectedWorkflowId) ?? expectedWorkflowId}'. Create a separate change order or align the design workflow settings.`,
    )
  }

  /**
   * Auto-start a workflow for a change order based on its changeType.
   * Looks up the default workflow from ChangeOrder's RuntimeItemTypeConfig.
   * Throws an error if no workflow is configured for the change type.
   *
   * @param changeOrderId - The ID of the change order item
   * @param changeType - The type of change order (ECO, ECN, Deviation, MCO)
   * @param userId - The ID of the user creating the change order
   * @returns The created workflow instance
   * @throws Error if no workflow is configured for the change type
   */
  static async autoStartWorkflow(
    changeOrderId: string,
    // The full set from `changeOrderTypeSchema`, which includes XCO — the
    // literal union here omitted it while the form, the admin config and the
    // runtime config all offer it
    changeType: ChangeOrderType,
    userId: string,
    designIds: Array<string> = [],
  ) {
    const defaultWorkflowId = await this.getDefaultWorkflowId(changeType)

    const workflowId = await this.resolveDesignWorkflowId(
      changeType,
      defaultWorkflowId,
      designIds,
    )

    // Start the workflow, recording when a design's policy chose it over the
    // default: `assertScopeWorkflowCompatible` needs to know later, when the
    // policy or the default may both have changed
    return this.startWorkflow(
      changeOrderId,
      workflowId,
      userId,
      workflowId === defaultWorkflowId
        ? undefined
        : { [DESIGN_POLICY_CONTEXT_KEY]: true },
    )
  }

  /**
   * The ChangeOrder type's configured default workflow for one change type.
   * Typed failures because creation depends on it: a plain Error surfaced as a
   * 500 with nothing for the admin to act on.
   */
  private static async getDefaultWorkflowId(
    changeType: ChangeOrderType,
  ): Promise<string> {
    const ItemTypeRegistry = await getItemTypeRegistry()

    // The fresh one: this mapping is runtime configuration, and on another
    // replica the cached copy could be an interval out of date.
    const config = await ItemTypeRegistry.getFreshRuntimeConfig('ChangeOrder')

    if (!config?.lifecyclesByChangeType) {
      throw new ValidationError(
        `No workflow configuration found for ChangeOrder. Configure workflows in Admin > Item Types > ChangeOrder.`,
      )
    }

    const workflowId = config.lifecyclesByChangeType[changeType]
    if (!workflowId) {
      throw new ValidationError(
        `No workflow configured for change type '${changeType}'. Configure workflows in Admin > Item Types > ChangeOrder.`,
      )
    }
    return workflowId
  }

  /**
   * Get change orders that can still accept new items (scope not locked).
   * An ECO is editable when:
   * - It has no workflow instance (newly created), OR
   * - Its workflow instance has scopeLocked = false AND completedAt IS NULL
   * Also filters by designId if provided (via changeOrderDesigns association).
   *
   * `accessDesignIds` is the caller's reach, and it is **required** rather
   * than optional for the reason `PhysicalPartService.search` makes the same
   * argument required: for as long as it was absent this method took no user
   * at all, so the ECO picker behind it answered with every editable change
   * order on the instance — id, number, name and state — to anyone holding
   * `change_orders:read`, which every built-in role carries. Its sibling
   * `ItemService.search` has been bounded since AUTH-1; this list was simply
   * missed. Requiring the argument costs the single production caller one
   * line and makes any future caller state its scope rather than inherit
   * "everything" by omitting it.
   *
   * `null` is cross-program authority, matching
   * `AccessControlService.getAccessibleDesignIds`. An empty array is **not**
   * null: it says the caller reaches no design, and the guard below is on
   * truthiness for exactly that reason — `inArray(col, [])` compiles to
   * `false`, so `[]` correctly yields nothing, while a `.length > 0` guard
   * would skip the predicate and hand the whole table to the caller with the
   * least reach of all.
   *
   * The predicate is `changeOrderAccessScopeCondition`, the same expression
   * `accessScopeCondition` scopes `GET /api/v1/items` and
   * `GET /api/v1/change-orders` on, and the one-query twin of
   * `requireChangeOrderAccess`. Reusing it is what keeps this list from answering the
   * ECO boundary question a second, drifting way — including its deliberate
   * treatment of a link-less ECO, which stays visible to cross-program
   * authority alone so the row can be repaired.
   */
  static async getEditableChangeOrders(options: {
    accessDesignIds: Array<string> | null
    designId?: string
    limit?: number
  }): Promise<
    Array<{
      id: string
      itemNumber: string
      name: string
      state: string
      changeType: string
    }>
  > {
    const conditions = [
      eq(items.itemType, 'ChangeOrder'),
      notDeleted(),
      eq(items.isCurrent, true),
      // Scope not locked and workflow not completed. The no-instance arm
      // covers change orders created before creation started the workflow;
      // nothing creates one without an instance any more.
      or(
        isNull(lifecycleInstances.id),
        and(
          eq(lifecycleInstances.scopeLocked, false),
          isNull(lifecycleInstances.completedAt),
        ),
      ),
    ]

    if (options.accessDesignIds) {
      conditions.push(changeOrderAccessScopeCondition(options.accessDesignIds))
    }

    // Build the base query with LEFT JOIN on lifecycleInstances
    let query = db
      .select({
        id: items.id,
        itemNumber: items.itemNumber,
        name: items.name,
        state: items.state,
        changeType: changeOrders.changeType,
      })
      .from(items)
      .innerJoin(changeOrders, eq(items.id, changeOrders.itemId))
      .leftJoin(lifecycleInstances, eq(items.id, lifecycleInstances.itemId))

    // If filtering by designId, join through changeOrderDesigns
    if (options.designId) {
      query = query.innerJoin(
        changeOrderDesigns,
        eq(items.id, changeOrderDesigns.changeOrderId),
      )
      conditions.push(eq(changeOrderDesigns.designId, options.designId))
    }

    const results = await query
      .where(and(...conditions))
      .limit(options.limit ?? 50)

    return results.map((r) => ({
      id: r.id,
      itemNumber: r.itemNumber,
      name: r.name ?? '',
      state: r.state,
      changeType: r.changeType,
    }))
  }

  // ============================================
  // Phase 3: ECO-as-Branch Methods
  // ============================================

  /**
   * Checkout an item to an ECO. Creates ECO branch on design if needed.
   * This is the main entry point for "I want to edit this item under this ECO"
   *
   * @throws Error if scope is locked (ECO has left initial state)
   */
  static async checkoutItem(
    changeOrderId: string,
    itemId: string,
    userId: string,
  ): Promise<{
    branchItem: typeof branchItems.$inferSelect
    branch: typeof branches.$inferSelect
  }> {
    await this.assertScopeOpen(changeOrderId, 'check out items')

    // 1. Verify the change order exists and is a ChangeOrder
    const changeOrder = await ItemService.findById(changeOrderId)
    if (!changeOrder) {
      throw new NotFoundError('Change Order', changeOrderId, {
        operation: 'checkoutItem',
      })
    }
    if (changeOrder.itemType !== 'ChangeOrder') {
      throw new ValidationError('Item is not a change order')
    }

    // 2. Get the item and validate it has a designId
    const item = await ItemService.findById(itemId)
    if (!item) {
      throw new NotFoundError('Item', itemId, {
        operation: 'checkoutItem',
      })
    }
    if (!item.designId) {
      throw new Error(
        'Item is not associated with a design. Cannot check it out to a change order.',
      )
    }
    const designId = item.designId

    // 2b. The action this checkout implies. This path used to infer from the
    // literal 'Released' and skip validation entirely, so an item in a state
    // with no configured action (Obsolete, say) was recorded as a 'release'
    // and only failed much later, at merge, after the ECO had been through
    // review. Whether the lifecycle allows the action — and whether this
    // change order's workflow may drive it — is the intake's check, below.
    const { state } = await this.versionToList(changeOrderId, item)
    const inferredAction = await this.inferChangeAction(item.itemType, state)
    if (!inferredAction) {
      throw new ValidationError(
        `Cannot add ${item.itemNumber} to this change order: no release or revise action is configured for ${item.itemType} items in "${state}" state`,
      )
    }

    // 3. Put the item in the change order's scope through the intake every
    // affected item goes through — the design linked and branched, the
    // working copy created for a revise, the scope row written — in one
    // transaction. An item already in scope is this step already done; so is
    // losing the race to another checkout of the same item, whose committed
    // row is the row this one wanted.
    const scoped = await this.findExistingAffectedItem(
      changeOrderId,
      item.masterId,
    )
    if (!scoped) {
      try {
        await this.addAffectedItem(
          changeOrderId,
          { affectedItemId: itemId, changeAction: inferredAction },
          userId,
        )
      } catch (error) {
        const raced = await this.findExistingAffectedItem(
          changeOrderId,
          item.masterId,
        )
        if (!raced) throw error
      }
    }

    // 4. The branch the design is linked to — created by the intake above,
    // or by whichever path scoped the item before
    const association = await db.transaction((tx) =>
      this.ensureDesignAssociation(changeOrderId, designId, userId, tx),
    )
    if (!association.branchId) {
      throw new InternalError(
        `Design ${designId} is linked to change order ${changeOrderId} without a branch`,
      )
    }
    const branch = await BranchService.getById(association.branchId)
    if (!branch) {
      throw new NotFoundError('Branch', association.branchId, {
        operation: 'checkoutItem',
      })
    }

    // 5. "Checkout to ECO" is an edit intent: acquire the edit lock on the
    // item's branch row — the working copy for a revise, a standard checkout
    // otherwise — so this user can modify it (throws ResourceLockedError if
    // another user already holds it). Working copies created by scope
    // management stay unlocked until someone edits.
    const branchItem = await CheckoutService.checkout(
      { itemMasterId: item.masterId, branchId: branch.id },
      userId,
    )

    return { branchItem, branch }
  }

  /**
   * Adopt a workspace branch's content into this change order.
   *
   * Workspace drafts live outside the ECO pipeline: no merge ever reads a
   * workspace branch, and an item created on one has no released version for
   * the ECO checkout path to start from — `checkoutItem` throws
   * NotFound for exactly the items a workspace exists to draft. Adoption
   * therefore moves the branch rows themselves: each workspace branch item
   * is re-homed onto the ECO branch, after which the ordinary merge
   * machinery (scope assertion, branch merge, revision assignment, main
   * bookkeeping) sees the workspace's work exactly as if it had been done
   * on the ECO branch. Content is never copied, so nothing is lost in the
   * transfer and the emptied workspace can be deleted safely. The files move
   * the same way: they keep their rows and take the ECO branch's id, without
   * which neither the ECO nor the release would see them.
   *
   * A master already on the ECO branch or in its affected-item scope is
   * skipped, not merged — reconciling two working copies of one item is
   * conflict resolution, which adoption does not attempt.
   */
  static async adoptWorkspaceItems(
    changeOrderId: string,
    workspaceBranchId: string,
    userId: string,
  ): Promise<{ itemsAdopted: number; itemsSkipped: number }> {
    // Same scope gate as checkoutItem: adoption grows the reviewed set
    await this.assertScopeOpen(changeOrderId, 'adopt workspace items')

    const changeOrder = await ItemService.findById(changeOrderId)
    if (!changeOrder) {
      throw new NotFoundError('Change Order', changeOrderId, {
        operation: 'adoptWorkspaceItems',
      })
    }
    if (changeOrder.itemType !== 'ChangeOrder') {
      throw new ValidationError('Item is not a change order')
    }

    const workspace = await BranchService.getById(workspaceBranchId)
    if (!workspace) {
      throw new NotFoundError('Workspace', workspaceBranchId, {
        operation: 'adoptWorkspaceItems',
      })
    }
    if (workspace.branchType !== 'workspace') {
      throw new ValidationError(
        'Items can only be adopted from a workspace branch',
      )
    }

    const workspaceRows = await db
      .select()
      .from(branchItems)
      .where(eq(branchItems.branchId, workspaceBranchId))

    if (workspaceRows.length === 0) {
      throw new ValidationError('Workspace has no items to adopt')
    }
    await assertBranchHoldsOwnItems([workspaceBranchId])

    // Adoption moves branch rows itself, so neither `addAffectedItem` nor the
    // branch gate asks this for it
    await this.assertScopeWorkflowCompatible(changeOrderId, workspace.designId)

    let itemsAdopted = 0
    let itemsSkipped = 0

    await db.transaction(async (tx) => {
      // The design association and its ECO branch, created the way every
      // other path creates them and inside this transaction: a failure below
      // leaves neither behind, rather than a branch and a link with nothing
      // adopted
      const association = await this.ensureDesignAssociation(
        changeOrderId,
        workspace.designId,
        userId,
        tx,
      )
      if (!association.branchId) {
        throw new InternalError(
          `Design ${workspace.designId} is linked to change order ${changeOrderId} without a branch`,
        )
      }
      const changeOrderBranchId = association.branchId

      // Masters the change order already carries, either as ECO branch content
      // or as reviewed scope — those are skipped, never overwritten
      // (branch_items is unique per (branchId, itemMasterId)).
      const changeOrderBranchMasters = new Set(
        (
          await tx
            .select({ itemMasterId: branchItems.itemMasterId })
            .from(branchItems)
            .where(eq(branchItems.branchId, changeOrderBranchId))
        ).map((r) => r.itemMasterId),
      )
      const scopeMasters = new Set(
        (
          await tx
            .select({
              affectedItemMasterId:
                changeOrderAffectedItems.affectedItemMasterId,
            })
            .from(changeOrderAffectedItems)
            .where(eq(changeOrderAffectedItems.changeOrderId, changeOrderId))
        )
          .map((r) => r.affectedItemMasterId)
          .filter((id): id is string => id !== null),
      )

      const adoptedChanges: Array<{
        itemId: string
        changeType: 'added' | 'modified' | 'deleted'
      }> = []

      for (const row of workspaceRows) {
        if (
          changeOrderBranchMasters.has(row.itemMasterId) ||
          scopeMasters.has(row.itemMasterId)
        ) {
          itemsSkipped++
          continue
        }

        const [moved] = await tx
          .update(branchItems)
          .set({ branchId: changeOrderBranchId })
          .where(eq(branchItems.id, row.id))
          .returning()

        // Every version of the item, not only the current one: a file uploaded
        // before the workspace's first save stays on main's row, and left with
        // the workspace's id it would read as main's copy at release. Old and
        // deleted versions are part of the same history.
        await tx
          .update(vaultFiles)
          .set({ branchId: changeOrderBranchId })
          .where(
            and(
              eq(vaultFiles.branchId, workspaceBranchId),
              inArray(
                vaultFiles.itemId,
                tx
                  .select({ id: items.id })
                  .from(items)
                  .where(eq(items.masterId, row.itemMasterId)),
              ),
            ),
          )

        // A held lock moves with its row: the holder keeps their claim, on
        // the change order's branch now. Read from the moved row rather than
        // the pre-read, which a check-in could have overtaken.
        if (moved) {
          await recordLockTransfer(
            tx,
            moved,
            { branchId: workspaceBranchId, designId: workspace.designId },
            { branchId: changeOrderBranchId, designId: workspace.designId },
          )
        }

        // Register on the reviewed scope the same way the organic ECO paths
        // do. For an item the workspace created, the draft itself is what is
        // under review; for a modification or deletion, the base released
        // version is (matching what a checkout would have registered).
        const registerItemId =
          row.changeType === 'added'
            ? row.currentItemId
            : (row.baseItemId ?? row.currentItemId)
        await this.registerBranchChange(
          changeOrderBranchId,
          row.itemMasterId,
          registerItemId,
          userId,
          tx,
        )

        itemsAdopted++
        if (row.changeType && row.currentItemId) {
          adoptedChanges.push({
            itemId: row.currentItemId,
            changeType: row.changeType as 'added' | 'modified' | 'deleted',
          })
        }
      }

      // Record the adoption in the ECO branch's history, so the commit graph
      // explains where this content came from.
      if (adoptedChanges.length > 0) {
        await CommitService.create(
          {
            branchId: changeOrderBranchId,
            message: `Adopted ${adoptedChanges.length} item${adoptedChanges.length === 1 ? '' : 's'} from ${workspace.name}`,
            changeOrderItemId: changeOrderId,
            itemChanges: adoptedChanges,
          },
          userId,
          tx,
        )
      }
    })

    return { itemsAdopted, itemsSkipped }
  }

  /**
   * Get ECO summary across all designs
   */
  static async getSummary(
    changeOrderId: string,
    accessDesignIds: Array<string> | null,
  ): Promise<ChangeOrderSummary> {
    const changeOrder = await ItemService.findById(changeOrderId)
    if (!changeOrder) {
      throw new NotFoundError('Change Order', changeOrderId, {
        operation: 'getSummary',
      })
    }

    // Get all designs affected by this ECO
    const allChangeOrderDesigns = await db
      .select({
        ecoDesign: changeOrderDesigns,
        design: {
          id: designs.id,
          name: designs.name,
          code: designs.code,
        },
      })
      .from(changeOrderDesigns)
      .leftJoin(designs, eq(changeOrderDesigns.designId, designs.id))
      .where(eq(changeOrderDesigns.changeOrderId, changeOrderId))

    // Designs the caller cannot read drop out entirely rather than appearing
    // as rows with their names and five counts blanked. What survives is the
    // single flag below.
    const allowed = accessDesignIds === null ? null : new Set(accessDesignIds)
    const ecoDesigns =
      allowed === null
        ? allChangeOrderDesigns
        : allChangeOrderDesigns.filter((d) => allowed.has(d.ecoDesign.designId))

    const designSummaries: Array<ChangeOrderDesignSummary> = []
    let totalItemsAffected = 0

    // Visible items only, and therefore visible totals only. Reporting the
    // true total next to a shortened list would hand back the size of the
    // restricted set by subtraction, which is the number `hasRestricted`
    // exists to withhold.
    const { affectedItems } = await this.getAffectedItemsForViewer(
      changeOrderId,
      accessDesignIds,
    )
    const {
      byDesign: affectedCountByDesign,
      withoutDesign: itemsWithNoDesign,
    } = this.countAffectedItemsByDesign(affectedItems)

    // The designs the transition itself is gated on, so that the hints below
    // and the server give the same answer
    const hasRestricted =
      allowed !== null &&
      (await designsChangedBy(changeOrderId)).all.some((id) => !allowed.has(id))

    // Branches and their contents, read once for every design rather than three
    // queries per design. The change-type tally and the checked-out check are
    // two questions about the same rows, so they read them together.
    const branchIds = ecoDesigns
      .map((d) => d.ecoDesign.branchId)
      .filter((id): id is string => id !== null)

    const branchesById = new Map(
      branchIds.length > 0
        ? (
            await db
              .select()
              .from(branches)
              .where(inArray(branches.id, branchIds))
          ).map((row) => [row.id, row])
        : [],
    )

    const branchItemRows =
      branchIds.length > 0
        ? await db
            .select({
              branchId: branchItems.branchId,
              changeType: branchItems.changeType,
              checkedOutBy: branchItems.checkedOutBy,
            })
            .from(branchItems)
            .where(inArray(branchItems.branchId, branchIds))
        : []

    const branchStats = new Map<
      string,
      {
        modified: number
        added: number
        deleted: number
        checkedOut: number
      }
    >()
    for (const row of branchItemRows) {
      const stats = branchStats.get(row.branchId) ?? {
        modified: 0,
        added: 0,
        deleted: 0,
        checkedOut: 0,
      }
      if (row.changeType === 'modified') stats.modified++
      else if (row.changeType === 'added') stats.added++
      else if (row.changeType === 'deleted') stats.deleted++
      if (row.checkedOutBy !== null) stats.checkedOut++
      branchStats.set(row.branchId, stats)
    }

    for (const { ecoDesign: changeOrderDesign, design } of ecoDesigns) {
      const itemsAffected =
        affectedCountByDesign.get(changeOrderDesign.designId) ?? 0
      totalItemsAffected += itemsAffected

      const designCode = design?.code || 'Unknown'
      const designName = design?.name || design?.code || 'Unknown'

      if (!changeOrderDesign.branchId) {
        designSummaries.push({
          designId: changeOrderDesign.designId,
          designCode,
          designName,
          branch: null,
          itemsAffected,
          itemsModified: 0,
          itemsAdded: 0,
          itemsDeleted: 0,
          hasCheckedOutItems: false,
        })
        continue
      }

      const stats = branchStats.get(changeOrderDesign.branchId) ?? {
        modified: 0,
        added: 0,
        deleted: 0,
        checkedOut: 0,
      }

      designSummaries.push({
        designId: changeOrderDesign.designId,
        designCode,
        designName,
        branch: branchesById.get(changeOrderDesign.branchId) ?? null,
        itemsAffected,
        itemsModified: stats.modified,
        itemsAdded: stats.added,
        itemsDeleted: stats.deleted,
        hasCheckedOutItems: stats.checkedOut > 0,
      })
    }

    // Items an ECO lists that belong to no design still count towards its total
    totalItemsAffected += itemsWithNoDesign

    const canRelease = await this.canReachRelease(changeOrderId)

    return {
      changeOrder: changeOrder as unknown as typeof items.$inferSelect,
      designs: designSummaries,
      totalItemsAffected,
      // Nothing this caller may act on can be submitted or released by them
      // alone while part of the ECO is outside their reach. These two are the
      // hint; `assertWholeChangeOrderReach`, called from executeWorkflowTransition, is
      // the gate that enforces it. (This used to point at a `canAdvance`
      // helper that was never written, which is how the hint and the server
      // came to disagree.)
      //
      // A held checkout does not block a submit: the submit transition never
      // checked for one and the release checks the branch's items in itself,
      // so a summary that answered false for one said "cannot submit" while
      // the server accepted it. `hasCheckedOutItems` stays on each design,
      // for display.
      canSubmit: !hasRestricted,
      canRelease: canRelease && !hasRestricted,
      hasRestricted,
    }
  }

  /**
   * Get all designs affected by this ECO
   */
  static async getChangeOrderDesigns(
    changeOrderId: string,
    tx?: TransactionClient,
  ) {
    const rows = await (tx ?? db)
      .select({
        id: changeOrderDesigns.id,
        changeOrderId: changeOrderDesigns.changeOrderId,
        designId: changeOrderDesigns.designId,
        branchId: changeOrderDesigns.branchId,
        mergeStatus: changeOrderDesigns.mergeStatus,
        designName: designs.name,
        designCode: designs.code,
        designType: designs.designType,
      })
      .from(changeOrderDesigns)
      .innerJoin(designs, eq(changeOrderDesigns.designId, designs.id))
      .where(eq(changeOrderDesigns.changeOrderId, changeOrderId))

    return rows
  }

  /**
   * The masters whose release this change order's branches own.
   *
   * The merge has two ways to change an item: merging a branch, which
   * releases whatever content the branch carries, and applying the affected
   * item's change action directly, for scope with no branch content behind
   * it. Only the second consults the lifecycle's `fromState` — so anything
   * predicting a release has to know which set an item is in, or it reports
   * a mapping violation for an item the mapping will never be asked about
   * (a requirement authored on the branch in Draft, say).
   */
  static async getMastersWithBranchContent(
    changeOrderId: string,
  ): Promise<Set<string>> {
    const branchIds = (await this.getChangeOrderDesigns(changeOrderId))
      .map((d) => d.branchId)
      .filter((id): id is string => id !== null)
    if (branchIds.length === 0) return new Set()

    const rows = await db
      .select({ itemMasterId: branchItems.itemMasterId })
      .from(branchItems)
      .where(
        and(
          inArray(branchItems.branchId, branchIds),
          isNotNull(branchItems.changeType),
        ),
      )

    return new Set(rows.map((r) => r.itemMasterId))
  }

  /**
   * Add a design to a change order and create its ECO branch at once, so it
   * shows up in branch selectors. Idempotent: an existing link is returned.
   */
  static async addDesign(
    changeOrderId: string,
    designId: string,
    userId: string,
  ): Promise<typeof changeOrderDesigns.$inferSelect> {
    // Verify change order exists
    const changeOrder = await ItemService.findById(changeOrderId)
    if (!changeOrder) {
      throw new NotFoundError('Change Order', changeOrderId, {
        operation: 'addDesign',
      })
    }

    await this.assertScopeOpen(changeOrderId, 'add designs')

    // Adding a design to an ECO that already runs a workflow is a scope change:
    // the design's own change-type policy must resolve to that same workflow.
    await this.assertScopeWorkflowCompatible(changeOrderId, designId)

    // Verify design exists
    const design = await DesignService.getById(designId)
    if (!design) {
      throw new Error('Design not found')
    }

    // The association, its branch and the registration commit, as one
    // transaction — the same path every other caller links a design through
    return db.transaction((tx) =>
      this.ensureDesignAssociation(changeOrderId, designId, userId, tx),
    )
  }
}

// ============================================
// Phase 3: ECO-as-Branch Types
// ============================================

export interface ChangeOrderDesignSummary {
  designId: string
  designCode: string
  designName: string
  branch: typeof branches.$inferSelect | null
  itemsAffected: number
  itemsModified: number
  itemsAdded: number
  itemsDeleted: number
  hasCheckedOutItems: boolean
}

export interface ChangeOrderSummary {
  changeOrder: typeof items.$inferSelect
  designs: Array<ChangeOrderDesignSummary>
  /** Visible to this caller, not the ECO's true size — see `hasRestricted`. */
  totalItemsAffected: number
  canSubmit: boolean
  canRelease: boolean
  /**
   * Part of this change order lies outside the caller's programs. Deliberately
   * a boolean: a count would size what it is withholding.
   */
  hasRestricted: boolean
}
