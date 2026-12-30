// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Cascadia PLM LLC

import { randomUUID } from 'node:crypto'
import { and, eq, ne, or } from 'drizzle-orm'
import { ZodError } from 'zod'
import { db, withTx } from '../../db'
import {
  branchItems,
  branches,
  designs,
  items,
  lifecycleInstances,
} from '../../db/schema'
import {
  ITEM_CREATED,
  ITEM_DELETED,
  ITEM_UPDATED,
  RELATIONSHIP_REMOVED,
  publishDomainEvent,
} from '../../events'
import {
  ITEM_CREATE,
  ITEM_DELETE,
  ITEM_UPDATE,
  guardOrThrow,
  hasGuardExtensions,
  isInternalMachinery,
  orNull,
} from '../../extensions'
import { itemDeleteIntent, itemUpdateIntent } from '../guard-intents'
import { holdContent, holdInOrder } from '../hold-content'
import { NumberingService } from '../numbering'
import { publishStructureEdges } from '../structure-events'
import { ItemTypeRegistry } from '../registry'
import { assertItemTypeEnabled } from '../../modules/enablement'
import { getTypeHandler } from '../type-handlers'
import { copyTypeSpecificData } from '../type-handlers/copy'
import { canEditOnMain } from '../branch-protection'
import '../type-handlers/init'
import {
  AlreadyExistsError,
  BranchProtectionError,
  ConflictError,
  InternalError,
  NotFoundError,
  PermissionDeniedError,
  ValidationError,
} from '../../errors'
import { isUniqueViolation } from '../../errors/pg'
import { CommitService } from '../../services/CommitService'
import { expandSourceFieldChanges } from '../../services/software-source-changes'
import {
  CheckoutService,
  computeFieldChanges,
  computeInitialFieldValues,
} from '../../services/CheckoutService'
import { BranchService } from '../../services/BranchService'
import { parseBaselineReleaseRevision } from '../../import/baseline-revision'
import { CrossDesignReferenceService } from '../../services/CrossDesignReferenceService'
import { releaseBranchLocks } from '../../services/checkout-locks'
import { describeUsers, usersOnDelete } from '../../services/item-users'
import { assertNothingReleased } from '../../services/released-already'
// Imported directly rather than through auth/access.ts, whose static
// FileService import would recreate the ItemService <-> FileService cycle that
// the dynamic import further down this file exists to break.
import { AccessControlService } from '../../auth/AccessControlService'
import { openableItems } from '../../auth/access'
import { RevisionService } from '../../services/RevisionService'
import { UsageService } from '../../services/UsageService'
import { accessScopeCondition, notDeleted } from '../../db/filters'
import { ItemVersioningFacade } from './ItemVersioningFacade'
import { ItemEditPolicy } from './ItemEditPolicy'
import { ItemSearchService } from './ItemSearchService'
import { ItemRelationshipService } from './ItemRelationshipService'
import type { OptionCondition } from '@cascadia/commons/types/variants'
import type { Part } from '@cascadia/commons/items/types/part'
import type { CrossDesignReferenceToItem } from '../../services/CrossDesignReferenceService'
import type { AccessScope } from '../../db/filters'
import type { JudgedContent } from '../hold-content'
import type { TypeHandlerContext } from '../type-handlers'
import type { SQL } from 'drizzle-orm'
import type { TransactionClient } from '../../db'
import type { commits, itemRelationships } from '../../db/schema'
import type {
  ItemFilters,
  VersionContext,
} from '../../services/VersionResolver'
import type { ItemHistoryEntry } from '../../services/CommitService'
import type {
  BaseItem,
  PersistedItem,
} from '@cascadia/commons/items/types/base'
import type {
  GlobalSearchCriteria,
  GlobalSearchRow,
  SearchCriteria,
  SearchResult,
} from './ItemSearchService'
import { itemLogger } from '@/logging/logger'
import { isTransactionConflict } from '@/db/retry'
import { takeFirst } from '@/db/take-first'

export type {
  GlobalSearchCriteria,
  GlobalSearchRow,
  SearchCriteria,
  SearchResult,
} from './ItemSearchService'

/**
 * How a lookup by item number is scoped.
 *
 * Item numbers repeat across designs by design — see `findMatchesByNumber` —
 * so a caller that knows which design it means says so here.
 */
export interface FindByNumberOptions {
  /** Only consider items in this design. */
  designId?: string
  /**
   * Only consider items the caller may read. `null`/omitted is unrestricted;
   * an empty scope reaches only the types that scope on nothing. Same
   * contract as `AccessControlService.getAccessScope`, whose result this
   * takes.
   *
   * This is the caller's own reach, not a narrowing the caller asked for —
   * `designId` above is that.
   */
  accessScope?: AccessScope | null
}

/** One row a by-number lookup matched, named by the design it lives in. */
export interface ItemNumberMatch {
  id: string
  masterId: string
  itemNumber: string
  name: string | null
  revision: string
  state: string
  itemType: string
  designId: string | null
  designCode: string | null
  designName: string | null
  designType: string | null
}

/**
 * Which design a colliding item number more likely means, lowest first.
 *
 * An MBOM is a copy of an EBOM that keeps the item numbers, so a bare number
 * matches both the engineering original and its manufacturing shadow. The
 * original is what a caller naming only a number means; the shadow is derived
 * from it and links back through `EBOM_SOURCE`. Library sits behind
 * Engineering because a standard part is the fallback meaning of a number a
 * program design also uses. Family designs are containers that seldom own
 * items at all, so they sort behind designs that do.
 */
const DESIGN_TYPE_PREFERENCE: Record<string, number> = {
  Engineering: 0,
  Library: 1,
  Family: 3,
  Manufacturing: 4,
}

/**
 * Where rows outside any design sort. Change orders, tasks and issues live
 * here; so does any design type not named above.
 */
const NO_DESIGN_PREFERENCE = 2

/**
 * Service layer for item operations
 * Provides CRUD operations and business logic for all item types
 */
export class ItemService {
  /**
   * The state ID a brand-new item (or revision) starts in: the assigned
   * lifecycle's initial state ID when one exists, else the caller's
   * fallback. State identity is IDs everywhere (WI-5.1) — display names
   * are resolved at the display layer only.
   */
  private static async resolveInitialStateId(
    itemType: string,
  ): Promise<string> {
    const { LifecycleService } = await import('../../services/LifecycleService')
    return LifecycleService.getInitialStateId(itemType)
  }

  /**
   * The revision a brand-new item starts at when the caller names none.
   *
   * An ECO-controlled (Driven) type is given its revision by the change order
   * that releases it, so it starts at the unreleased marker and is released as
   * A. Anything else - a Free or Driving lifecycle - has no release that would
   * ever assign one, so the marker would be permanent; those start at the
   * scheme's initial revision, which is what every such create site already
   * wrote by hand.
   *
   * The distinction is the lifecycle's, not a type list's, so a custom type
   * follows its assigned lifecycle with no change here - the same reasoning as
   * `isBranchProtectionExempt`, which asks the same question of the same
   * configuration.
   */
  private static async resolveInitialRevision(
    itemType: string,
  ): Promise<string> {
    const { LifecycleService } = await import('../../services/LifecycleService')
    if ((await LifecycleService.getLifecycleType(itemType)) === 'Driven') {
      return RevisionService.getUnreleasedRevision()
    }
    return RevisionService.getInitialRevision(
      await LifecycleService.getRevisionScheme(itemType),
    )
  }

  /**
   * Create a new item
   *
   * Directly on main when `canEditOnMain` allows a new item of this type in
   * the state it will start in: always before anything in the design is
   * released, and afterwards for exempt types and — under the
   * `released-items` scope — for any item that does not start released.
   * Otherwise create it on a workspace or ECO branch with createOnBranch().
   *
   * @param options.bypassBranchProtection - Skip branch protection check (for ECO operations or tests)
   */
  static async create<T extends BaseItem>(
    type: string,
    data: T,
    userId: string,
    options?: {
      bypassBranchProtection?: boolean
      /**
       * Import a source system's existing formal release directly onto main.
       * HTTP callers reach this only through the Administrator-gated import
       * routes; normal create and ECO flows must never set it.
       */
      importAsReleased?: boolean
    },
  ): Promise<T> {
    const typeConfig = ItemTypeRegistry.getType(type)
    if (!typeConfig) {
      throw new NotFoundError('Item type', type, { operation: 'create' })
    }
    // Every creation path ends here — the typed routers, the generic item
    // route, imports, AI tools — so this is the one place that keeps a
    // switched-off module's types from being created by a side door.
    assertItemTypeEnabled(type)

    // Merge itemType into data before validation
    const dataWithType = { ...data, itemType: type }

    // Validate data against schema
    let validatedData: T
    try {
      validatedData = typeConfig.schema.parse(dataWithType) as T
    } catch (error) {
      if (error instanceof ZodError) {
        throw ValidationError.fromZodError(error, {
          operation: 'create',
          resource: type,
        })
      }
      throw error
    }

    // The `item.create` guard, and the one placement it can have.
    //
    // After the type schema's parse, so the intent is the validated shape
    // rather than whatever arrived; and **before** `NumberingService.generate`
    // below, which commits on `autonomousDb` — a refusal after it would burn a
    // number nothing reclaims. That is also why the intent's `itemNumber` is
    // nullable: at this point there may not be one yet, by construction.
    if (!isInternalMachinery(options)) {
      await guardOrThrow(
        ITEM_CREATE,
        {
          itemType: type,
          designId: orNull(validatedData.designId),
          itemNumber: orNull(validatedData.itemNumber),
          name: orNull(validatedData.name),
          data: validatedData as unknown as Record<string, unknown>,
        },
        { db, actorId: userId },
      )
    }

    // Handle item number generation
    if (!validatedData.itemNumber) {
      // Auto-generate item number
      let designCode: string | null = null
      if (validatedData.designId) {
        const design = await db.query.designs.findFirst({
          where: eq(designs.id, validatedData.designId),
          columns: { code: true },
        })
        designCode = design?.code ?? null
      }

      validatedData.itemNumber = await NumberingService.generate(type, {
        designId: validatedData.designId,
        designCode,
        fields: validatedData as unknown as Record<string, unknown>,
      })
    } else {
      // Manual entry - validate if allowed
      if (!NumberingService.allowsManualEntry(type)) {
        throw new ValidationError(
          `Manual item numbers are not allowed for ${type}`,
          undefined,
          { operation: 'create', resource: type },
        )
      }
      if (
        !NumberingService.validateManualNumber(type, validatedData.itemNumber)
      ) {
        throw new ValidationError(
          `Item number '${validatedData.itemNumber}' does not match the required format`,
          undefined,
          { operation: 'create', resource: type },
        )
      }
    }

    // A baseline import is the one controlled exception to assigning formal
    // revisions through an ECO: the release happened in the source system and
    // Cascadia is recording that existing fact. Resolve both fields from the
    // lifecycle so R4 cannot be stored as a Draft-shaped row.
    let revision: string
    let initialState: string
    if (options?.importAsReleased) {
      const { LifecycleService } =
        await import('../../services/LifecycleService')
      const lifecycle = await LifecycleService.getLifecycleForItemType(type)
      const releaseState = await LifecycleService.getTargetState(
        type,
        'release',
      )
      if (!lifecycle || !releaseState) {
        throw new ValidationError(
          `${type} does not define a formal release action and cannot be imported as a released baseline`,
          undefined,
          { operation: 'importBaselineRelease', resource: type },
        )
      }
      revision = parseBaselineReleaseRevision(
        validatedData.revision,
        LifecycleService.getRevisionSchemeForState(lifecycle, releaseState),
      )
      initialState = releaseState
      validatedData.revision = revision
      validatedData.state = releaseState
    } else {
      // The revision is the lifecycle's to assign, not the caller's. A client
      // that names one is honoured (imports may carry source metadata); one
      // that omits it gets the value its lifecycle implies.
      revision =
        validatedData.revision ?? (await this.resolveInitialRevision(type))
      validatedData.revision = revision
      initialState = await this.resolveInitialStateId(type)
    }

    const isChangeOrder = type === 'ChangeOrder'

    // Branch protection, unless the caller is ECO machinery or a test
    // (`bypassBranchProtection`). The state asked about is the one the row
    // will actually be written with — a caller-supplied state included — so
    // a released row cannot be planted on a protected main by naming it.
    if (validatedData.designId && !options?.bypassBranchProtection) {
      const onMain = await canEditOnMain({
        designId: validatedData.designId,
        itemType: type,
        state: validatedData.state || initialState,
      })
      if (!onMain.allowed) {
        throw new BranchProtectionError(
          `Cannot create ${type} directly on main branch: ${onMain.reason}`,
          {
            operation: 'create',
            designId: validatedData.designId,
            refusal: onMain.refusal,
          },
        )
      }
    }

    // Generate master ID for first revision
    const masterId = randomUUID()

    // Initial state comes from the assigned lifecycle (its initial state
    // ID — state identity is IDs everywhere, WI-5.1). A caller-supplied
    // state must be one the lifecycle defines: the schema types `state` as a
    // plain string because the state universe is runtime configuration, so
    // this is where the boundary holds.
    if (validatedData.state) {
      const { LifecycleService } =
        await import('../../services/LifecycleService')
      await LifecycleService.validateStateForType(type, validatedData.state)
    }
    // Auto-assign sysmlType based on whether this is a usage or definition
    // If usageOf is set, this is a usage; otherwise it's a definition
    const isUsage = !!(validatedData as unknown as { usageOf?: string }).usageOf
    const sysmlType = UsageService.getSysmlType(type, isUsage)

    // Wrap all database operations in a transaction for atomicity
    try {
      return await db.transaction(async (tx) => {
        // Insert base item
        const item = takeFirst(
          await tx
            .insert(items)
            .values({
              masterId,
              designId: validatedData.designId,
              itemNumber: validatedData.itemNumber!,
              revision,
              itemType: type,
              name: validatedData.name,
              state: validatedData.state || initialState,
              attributes: validatedData.attributes,
              isCurrent: true,
              sysmlType: sysmlType,
              usageOf: (validatedData as unknown as { usageOf?: string })
                .usageOf,
              // A part created in a design starts as a top-level part of its
              // structure. Nesting it under a parent later clears this — see
              // ItemRelationshipService.clearDesignationOfNestedTargets — so
              // a removed child does not come back as a root.
              inDesignStructure:
                type === 'Part' && Boolean(validatedData.designId),
              createdBy: userId,
              modifiedBy: userId,
            })
            .returning(),
        )

        // Insert type-specific data
        await this.insertTypeSpecificData(type, item.id, validatedData, tx, {
          userId,
        })

        // Create commit for history tracking if item has a designId
        // (items without designId are not tracked in version history)
        // Note: ChangeOrders are created WITHOUT designId - they're design-agnostic.
        if (item.designId && !isChangeOrder) {
          try {
            const fieldChanges = computeInitialFieldValues(
              { ...validatedData, state: item.state } as unknown as Record<
                string,
                unknown
              >,
              type,
            )

            // On a savepoint: a query the database refuses undoes this part
            // and no more, where on `tx` itself it would refuse the item too.
            const { designId } = item
            await tx.transaction(async (savepoint) => {
              const mainBranch = await BranchService.getMainBranch(
                designId,
                savepoint,
              )
              if (!mainBranch) return

              const commit = await CommitService.create(
                {
                  branchId: mainBranch.id,
                  message: options?.importAsReleased
                    ? `${type} ${validatedData.itemNumber || 'item'} imported as released revision ${revision}`
                    : `${type} ${validatedData.itemNumber || 'item'} created`,
                  itemChanges: [
                    {
                      itemId: item.id,
                      changeType: 'added',
                      fieldChanges,
                    },
                  ],
                },
                userId,
                savepoint,
              )

              await savepoint
                .update(items)
                .set({ commitId: commit.id })
                .where(eq(items.id, item.id))
            })
          } catch (error) {
            if (isTransactionConflict(error)) throw error
            // Log but don't fail - commit tracking is optional during pre-release
            itemLogger.warn(
              { err: error, itemId: item.id },
              'Failed to create commit for item',
            )
          }
        }

        // An imported release is main's current version of this master, and
        // main has to say so the way every merge-released version does: a
        // `branch_items` row. The merge reads that row to find the revision a
        // change order builds on; without it an item imported at C released
        // its first ECO at B. Inside the transaction and outside the
        // best-effort commit block above — an import that cannot be tracked
        // must not land as a release main does not know about.
        if (options?.importAsReleased && item.designId) {
          const mainBranch = await BranchService.getMainBranch(
            item.designId,
            tx,
          )
          if (!mainBranch) {
            throw new NotFoundError('Main branch', item.designId, {
              operation: 'importBaselineRelease',
            })
          }
          await tx.insert(branchItems).values({
            branchId: mainBranch.id,
            itemMasterId: item.masterId,
            currentItemId: item.id,
            baseItemId: item.id,
            changeType: null,
          })
        }

        // Record the fact on the domain event log, atomically with the insert.
        // Publishing takes no lock: `seq` is assigned when this transaction
        // commits.
        await publishDomainEvent(tx, ITEM_CREATED, {
          actorId: userId,
          subject: { id: item.id, masterId: item.masterId },
          context: { designId: item.designId ?? undefined },
          payload: {
            itemId: item.id,
            masterId: item.masterId,
            itemType: type,
            itemNumber: item.itemNumber,
            name: item.name,
            designId: item.designId,
            state: item.state,
            revision: item.revision,
          },
        })

        return {
          ...validatedData,
          id: item.id,
          masterId: item.masterId,
          designId: item.designId,
          state: item.state,
          createdAt: item.createdAt,
          createdBy: item.createdBy,
          modifiedAt: item.modifiedAt,
          modifiedBy: item.modifiedBy,
        }
      })
    } catch (error) {
      // (itemNumber, revision, designId, itemType) is unique. Nothing checks
      // it before the insert, so the commonest mistake in a spreadsheet import
      // — the same item number on two rows — arrived as a driver exception
      // whose message is the INSERT statement and every bound parameter, and
      // bulk importers copy that message straight into their per-row result.
      if (isUniqueViolation(error, { table: 'items' })) {
        throw new AlreadyExistsError(
          `${type} number`,
          validatedData.itemNumber,
          {
            operation: 'create',
            resource: type,
            revision: validatedData.revision,
            designId: validatedData.designId,
          },
        )
      }
      throw error
    }
  }

  /**
   * Refuse a write to an item whose design the caller cannot reach.
   *
   * Type-level RBAC ("may this user update parts?") is checked at the route;
   * it says nothing about *which* parts. Program membership is what scopes
   * that, and it was enforced only on the paths that happened to route through
   * a branch — so PUT and DELETE on every by-id type route wrote across the
   * program boundary. Putting it here covers all of them at once, including
   * batch update, and it runs before the lifecycle and designId validation so
   * a caller who may not touch the item learns that rather than which of its
   * fields are immutable.
   *
   * Items with no design (tools, physical parts) fall through: there is no
   * design to check. A change order has several. Whoever may open it, which
   * every route asks first, reaches one of them, and that is enough to update
   * its header; deleting it archives the branch on every one, so it asks for
   * all it changes, as a cancel does.
   */
  private static async requireDesignAccess(
    item: BaseItem,
    userId: string,
    action: 'update' | 'delete',
  ): Promise<void> {
    if (item.itemType === 'ChangeOrder' && item.id && action === 'delete') {
      // Imported here: `auth/access` imports the services that import this one
      const { resolveChangeOrderDesignScope } =
        await import('../../auth/access')
      const { hasRestricted } = await resolveChangeOrderDesignScope(
        userId,
        item.id,
      )
      if (hasRestricted) {
        throw new PermissionDeniedError('the whole change order', action)
      }
    }
    if (!item.designId) return
    if (await AccessControlService.canAccessDesign(userId, item.designId)) {
      return
    }
    throw new PermissionDeniedError(item.itemType, action, {
      userId,
      itemId: item.id,
      designId: item.designId,
    })
  }

  /**
   * Update an existing item
   *
   * In pre-release phase: Items can be updated directly
   * In post-release phase: Items on protected main branch cannot be updated directly
   *   - Must checkout to ECO/workspace branch first using CheckoutService
   *   - Exception: ECO release operations can bypass this with bypassBranchProtection option
   *
   * @param options.skipCommit - Skip creating a commit for this update (for bulk operations)
   * @param options.commitMessage - Override the auto-generated commit message
   */
  static async update<T extends BaseItem>(
    id: string,
    data: Partial<T>,
    userId: string,
    options?: {
      bypassBranchProtection?: boolean
      skipCommit?: boolean
      commitMessage?: string
      /**
       * Permit writing lifecycle-controlled fields (state/revision/isCurrent).
       * Reserved for the change-order release machinery — never set this from
       * routes, AI tools, or UI-facing services. Grep usages when auditing.
       */
      allowLifecycleFields?: boolean
      /**
       * Run inside the caller's transaction rather than opening one. The
       * change-order release needs every item it touches to commit or roll back
       * with the rest of the design's merge.
       */
      tx?: TransactionClient
      /**
       * Skip the caller's design-access check. Reserved for the change-order
       * release machinery — never set this from routes, AI tools, or
       * UI-facing services. Grep usages when auditing.
       *
       * The release needs it because a legitimate releaser may reach only a
       * subset of a multi-design ECO's designs (see resolveChangeOrderDesignScope):
       * authorization for the release is decided once, on the ECO, and
       * re-checking it per item would fail releases that are entirely valid.
       */
      skipAccessCheck?: boolean
    },
  ): Promise<T> {
    // Get current item with type-specific data (for computing field changes)
    const oldItem = await this.findById(id, options?.tx)

    if (!oldItem) {
      throw new NotFoundError('Item', id, { operation: 'update' })
    }

    if (!options?.skipAccessCheck) {
      await this.requireDesignAccess(oldItem, userId, 'update')
    }

    // Lifecycle-controlled fields never change through the generic update
    // path (remediation WI-2.1): Free-lifecycle items transition via
    // POST /items/:id/transition, Driven items change state at ECO release,
    // and revisions are assigned by the merge. Identical echoed values
    // (whole-object form saves) are tolerated and stripped; attempts to
    // CHANGE a value are rejected.
    if (!options?.allowLifecycleFields) {
      const lifecycleFields = ['state', 'revision', 'isCurrent'] as const
      const record = data as Record<string, unknown>
      const oldRecord = oldItem as unknown as Record<string, unknown>
      const attempted = lifecycleFields.filter(
        (field) =>
          record[field] !== undefined && record[field] !== oldRecord[field],
      )
      if (attempted.length > 0) {
        throw new ValidationError(
          `Field(s) ${attempted.join(', ')} cannot be changed through item update. ` +
            'Item state transitions go through the lifecycle: Free-lifecycle items via POST /api/v1/items/:id/transition, ECO-controlled items at change-order release.',
        )
      }
      if (lifecycleFields.some((field) => record[field] !== undefined)) {
        data = { ...data }
        for (const field of lifecycleFields) {
          delete (data as Record<string, unknown>)[field]
        }
      }
    }

    // An item's design is not a field it carries — it is what owns the item's
    // branches, commits and BOM structure, none of which move with the row.
    // Clearing it (`designId: null`) strands the item outside versioning while
    // its history stays behind, and reassigning it lands the item in a design
    // whose branches never tracked it. Neither is recoverable through this
    // path, and no caller passes designId here, so both are rejected. Echoed
    // identical values (whole-object form saves) are tolerated and stripped,
    // as with the lifecycle fields above.
    //
    // Assigning a design to an item that has none stays allowed: it is the
    // only direction that adds history rather than orphaning it, and it is how
    // a design-less legacy item gets adopted into a design.
    if (data.designId !== undefined && oldItem.designId) {
      if (data.designId !== oldItem.designId) {
        throw new ValidationError(
          "designId cannot be changed through item update: an item's design " +
            'owns its version history, branches and BOM structure, which do ' +
            'not move with it. Create the item in the target design instead.',
          undefined,
          { operation: 'update', itemId: id },
        )
      }
      data = { ...data }
      delete (data as Record<string, unknown>).designId
    }

    // Product variants: an option model or make change must leave every
    // conditioned BOM line and every make resolvable. Checked against the
    // version being edited, whose lines are the ones the model governs.
    if (oldItem.itemType === 'Part') {
      const record = data as Record<string, unknown>
      if (
        record.productFamilyCode !== undefined ||
        record.variantCode !== undefined
      ) {
        const current = oldItem as unknown as Part
        const nextFamily =
          record.productFamilyCode === undefined
            ? current.productFamilyCode
            : record.productFamilyCode
        const nextVariant =
          record.variantCode === undefined
            ? current.variantCode
            : record.variantCode
        if (Boolean(nextFamily) !== Boolean(nextVariant)) {
          throw new ValidationError(
            'Product family code and variant code must be provided together',
            [
              {
                field: nextFamily ? 'variantCode' : 'productFamilyCode',
                message:
                  'Product family code and variant code must be provided together',
                code: 'PRODUCT_FAMILY_PAIR_REQUIRED',
              },
            ],
          )
        }
      }
      if (record.optionModel !== undefined || record.makes !== undefined) {
        const { VariantService } = await import('@/services/VariantService')
        const normalized = await VariantService.assertPartVariantWrite(
          id,
          oldItem as unknown as Pick<Part, 'optionModel' | 'makes'>,
          record,
          options?.tx,
        )
        data = { ...data, ...normalized }
      }
    }

    // Enforce branch protection and the edit-lock (checkout) policy.
    // Skip if:
    // - bypassBranchProtection is true (for ECO releases or tests)
    // - Item is a ChangeOrder (workflow control objects are exempt)
    // requireContentEditable throws BranchProtectionError (locked branch or
    // protected main), ItemCheckoutRequiredError (branch working copy without
    // a held checkout), or ResourceLockedError (checked out by someone else).
    const isChangeOrder = oldItem.itemType === 'ChangeOrder'
    let branchInfo: {
      branchId: string
      branchName: string
      isLocked: boolean
      changeType: string | null
    } | null = null
    const isJudged =
      oldItem.designId && !options?.bypassBranchProtection && !isChangeOrder

    if (isJudged) {
      branchInfo = await ItemEditPolicy.requireContentEditable(
        oldItem,
        userId,
        // A shared base row is fine here: the changeType-null delegation
        // below reroutes the edit through saveChanges (working-copy path)
        { allowSharedBase: true },
      )

      // The branch row still points at the shared base version (checked out,
      // but no branch-local copy yet). An in-place update here would mutate
      // the released/main row and leak the edit outside the branch, so route
      // the change through saveChanges, which creates the working copy.
      if (branchInfo && branchInfo.changeType === null) {
        // `saveChanges` dispatches the `item.update` guard itself — this
        // reroute returns before the guard below, and it is the most common
        // edit on a change-order branch — so pass this call's verdict on
        // whether it is core's own machinery through.
        const result = await CheckoutService.saveChanges(
          {
            branchId: branchInfo.branchId,
            itemId: id,
            changes: data,
            commitMessage:
              options?.commitMessage ??
              `${oldItem.itemType} ${oldItem.itemNumber || 'item'} updated`,
          },
          userId,
          { dispatchGuards: !isInternalMachinery(options) },
        )

        const workingCopy = await this.findById(result.item.id)
        if (!workingCopy) {
          throw new InternalError('Failed to fetch updated item', undefined, {
            operation: 'update',
            itemId: result.item.id,
          })
        }
        return workingCopy as T
      }
    }

    const typeConfig = ItemTypeRegistry.getType(oldItem.itemType)
    if (!typeConfig) {
      throw new NotFoundError('Item type', oldItem.itemType, {
        operation: 'update',
      })
    }

    // The `item.update` guard: after the access and editability checks, before
    // the transaction opens. The working-copy edit above never reaches here —
    // it returned through `saveChanges`, which dispatches the same guard.
    //
    // `db` is `options?.tx ?? db` and not simply `db`: a caller composing this
    // update into a transaction of its own — and not flagged as internal
    // machinery, which dispatches no guards at all — hands the guard that
    // transaction, because a guard given the pool would read a connection that
    // cannot see the work it is about to refuse. So a guard does not always run
    // outside a transaction; the contract is "before this operation's own
    // writes".
    if (!isInternalMachinery(options) && hasGuardExtensions(ITEM_UPDATE)) {
      await guardOrThrow(
        ITEM_UPDATE,
        await itemUpdateIntent(oldItem, data as Record<string, unknown>),
        { db: options?.tx ?? db, actorId: userId },
      )
    }

    // Wrap all database operations in a transaction for atomicity — the
    // caller's, when it has one
    return withTx(options?.tx, async (tx) => {
      if (isJudged) {
        await holdContent(tx, [{ item: oldItem, branch: branchInfo }])
      }

      // Update base item - only update fields that are provided
      const updateData: any = {
        modifiedBy: userId,
        modifiedAt: new Date(),
      }

      if (data.name !== undefined) updateData.name = data.name
      if (data.state !== undefined) updateData.state = data.state
      if (data.designId !== undefined) updateData.designId = data.designId
      if ((data as any).revision !== undefined)
        updateData.revision = (data as any).revision
      if ((data as any).isCurrent !== undefined)
        updateData.isCurrent = (data as any).isCurrent
      if (data.attributes !== undefined) {
        updateData.attributes = data.attributes
      }

      await tx.update(items).set(updateData).where(eq(items.id, id))

      // Update type-specific data
      await this.updateTypeSpecificData(oldItem.itemType, id, data, tx)

      // Fetch complete item with type-specific data
      // Must use tx to see uncommitted changes within this transaction
      const completeItem = await this.findById(id, tx)

      // It was there when this began, so somebody has taken it away since: the
      // branch's copy goes with a cancelled checkout, for one. The write above
      // waited for that, and is undone.
      if (!completeItem) {
        throw new ConflictError(
          `Item '${oldItem.itemNumber || id}' was taken away while it was being saved. Reload and try again.`,
          { operation: 'update', itemId: id },
        )
      }

      // What changed, by field: the commit's content below and the event's
      // changedFields. Computed for every update, not only committed ones,
      // so an item outside any design still reports its edits. Software
      // manifest changes become per-file 'source' rows.
      const fieldChanges = await expandSourceFieldChanges(
        oldItem.itemType,
        computeFieldChanges(
          oldItem as unknown as Record<string, unknown>,
          completeItem as unknown as Record<string, unknown>,
          oldItem.itemType,
        ),
        tx,
      )
      let commitId: string | null = null
      // Widened, because it is assigned inside the closure below, which
      // control-flow analysis does not see.
      let branchId = null as string | null

      // Create commit for history tracking if item has a designId and skipCommit
      // is not set. On a savepoint, as in `create`: what fails here is undone
      // here and does not refuse the edit.
      const { designId: homeDesignId } = oldItem
      if (homeDesignId && !options?.skipCommit) {
        try {
          if (fieldChanges.length > 0) {
            commitId = await tx.transaction(async (savepoint) => {
              const targetBranchId = branchInfo
                ? branchInfo.branchId
                : (await BranchService.getMainBranch(homeDesignId, savepoint))
                    ?.id
              branchId = targetBranchId ?? null
              if (!targetBranchId) return null

              const commit = await CommitService.create(
                {
                  branchId: targetBranchId,
                  message:
                    options?.commitMessage ??
                    `${oldItem.itemType} ${oldItem.itemNumber || 'item'} updated`,
                  itemChanges: [
                    {
                      itemId: id,
                      changeType: 'modified',
                      fieldChanges,
                    },
                  ],
                },
                userId,
                savepoint,
              )

              await savepoint
                .update(items)
                .set({ commitId: commit.id })
                .where(eq(items.id, id))
              return commit.id
            })
          }
        } catch (error) {
          // Not a failure to record history: the transaction is lost, and
          // whoever owns it has to see why in order to run it again.
          if (isTransactionConflict(error)) throw error
          itemLogger.warn(
            { err: error, itemId: id },
            'Failed to create commit for item update',
          )
        }
      }

      // The fact of the edit, in the same transaction. Outside the commit's
      // try/catch on purpose: a commit that fails to record is a warning; an
      // event that fails to validate is a bug that must roll the edit back.
      if (fieldChanges.length > 0) {
        await publishDomainEvent(tx, ITEM_UPDATED, {
          actorId: userId,
          subject: { id, masterId: completeItem.masterId },
          context: {
            designId: completeItem.designId ?? undefined,
            branchId: branchId ?? undefined,
          },
          payload: {
            itemId: id,
            masterId: completeItem.masterId,
            itemType: oldItem.itemType,
            itemNumber: completeItem.itemNumber,
            name: completeItem.name ?? null,
            designId: completeItem.designId ?? null,
            branchId,
            revision: completeItem.revision,
            state: completeItem.state,
            changedFields: fieldChanges.map(
              (change) => change.fieldPath ?? change.fieldName,
            ),
            commitId,
          },
        })
      }

      return completeItem as T
    })
  }

  /**
   * Refuse a hard delete of a row whose state says it carries evidence meant
   * to outlive it. Expressed in lifecycle configuration, never in state names:
   *
   * - a released-family state is immutable lineage everywhere else in the
   *   codebase; this was the one place it was not;
   * - a final state whose `finalKind` is 'release' or 'complete' is the record
   *   that the release or the build happened. Against the shipped lifecycles
   *   that is an approved change order and a completed work order and nothing
   *   else — 'cancel' finals, and the finals that declare no kind (a retired
   *   tool, a scrapped physical part, a closed issue), stay deletable;
   * - an item governed by a Driving definition — a change order — may only be
   *   deleted while still in the state `create` gave it. Past that it holds
   *   votes, a locked branch and its affected-item list. Bounding it here is
   *   what keeps ChangeOrderService.create's cleanup of a change order it just
   *   failed to link working, and nothing wider.
   *   Nor once one of its designs has merged, whatever its state: a release
   *   that stopped half way can be moved back to that initial state.
   *
   * A change order's state mirrors its workflow instance rather than an item
   * lifecycle, so the flags are read from the *governing* definition:
   * `getLifecycleForItemType` deliberately never resolves a Driving workflow
   * as an item lifecycle, and would report every change order stateless.
   */
  private static async requireNoRetainedEvidence(
    item: BaseItem,
    id: string,
  ): Promise<void> {
    const { LifecycleService } = await import('../../services/LifecycleService')
    const label = item.itemNumber || id

    // First, because the refusals below advise to cancel it instead
    if (item.itemType === 'ChangeOrder') {
      await assertNothingReleased(id, 'delete')
    }

    if (
      await LifecycleService.isReleasedFamilyState(item.itemType, item.state)
    ) {
      throw new ValidationError(
        `'${label}' is released. Released versions are never destroyed — obsolete it through a change order instead.`,
      )
    }

    // The item's own definition: a change order's instance may run a
    // definition other than the type's, or carry per-instance states
    const governing = await LifecycleService.getGoverningDefinitionForItem({
      id,
      itemType: item.itemType,
    })
    if (!governing) return

    const state = governing.states.find((s) => s.id === item.state)

    if (
      state?.isFinal === true &&
      (state.finalKind === 'release' || state.finalKind === 'complete')
    ) {
      throw new ValidationError(
        `'${label}' is the record of ${
          state.finalKind === 'release' ? 'a release' : 'completed work'
        } and cannot be deleted — its approvals, history and the work recorded against it would go with it.`,
      )
    }

    if (governing.lifecycleType === 'Driving' && state?.isInitial !== true) {
      throw new ValidationError(
        `'${label}' has left its initial state and cannot be deleted — deleting it would destroy its approval trail, workflow history and affected-item list. Cancel it through the workflow instead.`,
      )
    }
  }

  /**
   * Refuse a hard delete while another design still references the item.
   *
   * `design_cross_references.referenced_item_id` carries no foreign key, so
   * nothing cascades from the item, and a reference left behind names
   * nothing: the referencing design's structure resolves no node for it and
   * silently loses that root, and with no node there is nothing to offer
   * Remove Reference on, so its owners cannot clear it either.
   *
   * Refused rather than removed, because the reference belongs to the other
   * design. Its main may be protected, where structure changes only through a
   * change order; it may sit in a program the deleting user cannot read; and
   * a reference removed on main records nothing. Its owners take the
   * reference out, or the item is retired through its lifecycle instead.
   *
   * Checked here, before the transaction, so this refusal comes ahead of the
   * guard as the evidence check's does — and again inside the transaction
   * under a row lock, which is what makes it hold. See
   * `CrossDesignReferenceService.releaseReferencesToDeletedItems`.
   */
  private static async requireNoCrossDesignReferences(
    item: BaseItem,
    id: string,
    userId: string,
  ): Promise<void> {
    const referenced = (
      await CrossDesignReferenceService.referencesToItems([id])
    ).filter((row) => CrossDesignReferenceService.isLive(row))
    if (referenced.length > 0) {
      throw await this.crossDesignReferenceRefusal(item, id, userId, referenced)
    }
  }

  /**
   * The refusal for an item other designs still reference, naming the
   * referencing designs the caller can read and counting the rest — see
   * `CrossDesignReferenceService.describeReferencingDesigns`.
   */
  private static async crossDesignReferenceRefusal(
    item: BaseItem,
    id: string,
    userId: string,
    references: Array<CrossDesignReferenceToItem>,
  ): Promise<ValidationError> {
    const { designs: referencing, designCount } =
      await CrossDesignReferenceService.describeReferencingDesigns(
        references,
        userId,
      )
    const several = designCount > 1
    return new ValidationError(
      `'${item.itemNumber || id}' is referenced by ${referencing}, so it cannot be deleted — it would silently drop out of ${several ? "those designs' structures" : "that design's structure"}. Remove the ${several ? 'references' : 'reference'} there first.`,
    )
  }

  /**
   * Delete an item
   *
   * Idempotent for missing items (no error). Enforces the same edit-lock
   * policy as update(): protected main and other users' checkouts block the
   * delete. A working copy on a live ECO/workspace branch must go through
   * deleteOnBranch instead, so the deletion is recorded on the branch; the
   * tracking rows that are not a live claim (main's, and an archived
   * branch's) are repointed or dropped alongside the item — see
   * `releaseBranchTracking`. A change order's branches are archived, and
   * their locks released, in the same transaction — see
   * `retireOwnedBranches`.
   *
   * This is a hard delete, and the schema cascades from `items.id`: the
   * item_versions and item_field_changes rows go with it (the items row IS
   * the version content), and so do the workflow instance, its history and
   * approvals, a change order's affected and impacted lists, and a work
   * order's traveler lines and their executions. None of that is recoverable,
   * so the operation is bounded to rows that do not yet carry evidence meant
   * to outlive them — see `requireNoRetainedEvidence` and
   * docs/features/versioning.md — and to rows no other design still
   * references, see `requireNoCrossDesignReferences`. Anything past that
   * point is retired through its lifecycle, or deleted on a branch where the
   * deletion is itself history.
   */
  static async delete(
    id: string,
    userId: string,
    options?: {
      /**
       * Skip the caller's design-access check. Reserved for internal machinery
       * cleaning up an item it just created — never set this from routes, AI
       * tools, or UI-facing services. Grep usages when auditing.
       */
      skipAccessCheck?: boolean
    },
  ): Promise<void> {
    const item = await this.findById(id)
    if (!item) {
      return // preserve idempotent delete semantics
    }

    if (!options?.skipAccessCheck) {
      await this.requireDesignAccess(item, userId, 'delete')
    }

    const branchInfo = await ItemEditPolicy.requireContentEditable(
      item,
      userId,
      // Refused below for being on the branch at all
      { allowSharedBase: true },
    )
    if (branchInfo) {
      throw new ValidationError(
        `Item '${item.itemNumber || id}' is tracked on branch "${branchInfo.branchName}". Use the branch delete operation (deleteOnBranch) so the change is recorded on the branch.`,
      )
    }

    await this.requireNoRetainedEvidence(item, id)
    await this.requireNoCrossDesignReferences(item, id, userId)
    const usedBy = (await usersOnDelete(id)).users
    if (usedBy.length > 0) throw await this.usedRefusal(item, usedBy, userId)

    // The `item.delete` guard: after the evidence and reference checks, before
    // the transaction. A refusal here leaves no row of any kind — nothing has
    // been written yet.
    if (!isInternalMachinery(options) && hasGuardExtensions(ITEM_DELETE)) {
      await guardOrThrow(ITEM_DELETE, await itemDeleteIntent(item), {
        db,
        actorId: userId,
      })
    }

    const meanwhile = await db.transaction(
      async (
        tx,
      ): Promise<{
        references: Array<CrossDesignReferenceToItem>
        users: Array<typeof items.$inferSelect>
      }> => {
        if (item.itemType === 'ChangeOrder') {
          // It goes with the change order, by its foreign key and last of all.
          // A checkout holds it from the start and then asks for the branch,
          // so it is taken first here as well
          await tx
            .select({ id: lifecycleInstances.id })
            .from(lifecycleInstances)
            .where(eq(lifecycleInstances.itemId, id))
            .for('update')
        }
        await holdInOrder(tx, {
          tracking: or(
            eq(branchItems.currentItemId, id),
            eq(branchItems.baseItemId, id),
          ),
          items: [id],
        })
        // Another delete of it came first: the same end, reported once
        const left = await tx
          .select({ id: items.id })
          .from(items)
          .where(eq(items.id, id))
        if (left.length === 0) return { references: [], users: [] }
        await holdContent(tx, [{ item, branch: null }])

        // First, and before anything else writes: a refusal here returns and
        // the transaction commits, so nothing may have been written by then —
        // retiring the branches below included.
        const references =
          await CrossDesignReferenceService.releaseReferencesToDeletedItems(
            [id],
            tx,
          )
        const { users, lines } = await usersOnDelete(id, tx)
        if (references.length > 0 || users.length > 0) {
          return { references, users }
        }
        // The lines of unreleased items go with the row they name
        await publishStructureEdges(
          tx,
          RELATIONSHIP_REMOVED,
          lines.map((edge) => ({ edge, actorId: userId })),
        )

        await this.retireOwnedBranches(id, userId, tx)
        await this.releaseBranchTracking(item, id, tx)
        // Again, now that a release of its branches would have to wait
        if (item.itemType === 'ChangeOrder') {
          await assertNothingReleased(id, 'delete', tx)
        }
        await tx.delete(items).where(eq(items.id, id))
        await publishDomainEvent(tx, ITEM_DELETED, {
          actorId: userId,
          subject: { id, masterId: item.masterId },
          context: { designId: item.designId ?? undefined },
          payload: {
            itemId: id,
            masterId: item.masterId,
            itemType: item.itemType,
            itemNumber: item.itemNumber,
            name: item.name ?? null,
            designId: item.designId ?? null,
            revision: item.revision,
            state: item.state,
          },
        })
        return { references: [], users: [] }
      },
    )

    // A reference or a line committed after the checks above, and the
    // transaction wrote nothing. The refusal is raised out here because naming
    // the designs reads the caller's access scope on the pool, which must not
    // wait for a connection while the transaction still holds one.
    if (meanwhile.references.length > 0) {
      throw await this.crossDesignReferenceRefusal(
        item,
        id,
        userId,
        meanwhile.references,
      )
    }
    if (meanwhile.users.length > 0) {
      throw await this.usedRefusal(item, meanwhile.users, userId)
    }
  }

  /**
   * The refusal for an item that released items, or copies on an open change
   * order or workspace, have a line or link to. See `item-users.ts`.
   */
  private static async usedRefusal(
    item: BaseItem,
    users: Array<typeof items.$inferSelect>,
    userId: string,
  ): Promise<ValidationError> {
    const openable = await openableItems(userId, users)
    return new ValidationError(
      `'${item.itemNumber || item.id}' is used by ${describeUsers(users, (user) => openable.has(user.id))}, so it cannot be deleted. Take it out there first; on a released item that takes a change order. What only an earlier revision names can be deleted on a change order, which keeps its record.`,
    )
  }

  /**
   * Archive the branches this item owns as a change order, and release the
   * checkout locks held on them, in the deleting transaction.
   *
   * `branches.change_order_item_id` is SET NULL on delete, which is what lets
   * a draft change order be deleted at all — but it meant the row going took
   * none of its branches with it. Every branch a deleted change order had
   * opened stayed live with no owner: still offered in the version picker of
   * each item it touched, still holding its locks, with no change order left
   * to cancel.
   *
   * Cancelling a change order ends its branches here as well, and so does
   * releasing one, for those the release had nothing to merge from. Each lock
   * is released as a cancellation, since the edits under it are discarded, and
   * recorded; then the branch is archived. The working copies stay behind on
   * the archived branch, inert. Keyed on the column the delete clears rather
   * than on the item's type or its design links, so nothing that column links
   * can be orphaned by it.
   */
  static async retireOwnedBranches(
    id: string,
    userId: string,
    tx: TransactionClient,
  ): Promise<void> {
    const owned = await tx
      .select({ id: branches.id, designId: branches.designId })
      .from(branches)
      .where(
        and(eq(branches.changeOrderItemId, id), eq(branches.isArchived, false)),
      )

    for (const branch of owned) {
      await releaseBranchLocks(
        tx,
        { branchId: branch.id, designId: branch.designId },
        'checkout_cancelled',
      )
      await BranchService.archiveBranch(branch.id, tx, userId)
    }
  }

  /**
   * Repoint or drop the `branch_items` rows that point at the row about to be
   * hard-deleted, in the deleting transaction.
   *
   * `branch_items.current_item_id` / `.base_item_id` are NO ACTION by design
   * (see the schema): a live branch that still tracks an item must not lose it
   * silently. `requireContentEditable` is what enforces that — but it only
   * looks for a *working copy* on an unarchived ECO/workspace branch. Two
   * kinds of row it never sees still reference the item and still hold the
   * FK, so the delete reached Postgres and came back as a raw
   * `branch_items_current_item_id_items_id_fk` violation surfaced as
   * DB_CONSTRAINT_VIOLATION:
   *
   * - the **main** branch's tracking row, which `ItemService.createOnBranch`
   *   writes for every item created on unprotected main (the ordinary
   *   pre-release "create a part under a design" path), and which
   *   `UsageService` writes for a usage copied into a design's structure;
   * - a row on an **archived** branch, left behind by a workspace that was
   *   archived while tracking the item.
   *
   * Neither is a live claim on the item, so neither should block the delete.
   * The row is repointed at whatever version of the same master survives, and
   * dropped when nothing does — the "tracking row first, then the row it
   * points at" order `BranchService.removeWorkspaceItem` already keeps.
   *
   * A live ECO/workspace row that references the item only as its *base* is
   * not a working copy either, so `requireContentEditable` lets it through;
   * that one is a real claim, and is refused here rather than silently
   * rewritten.
   */
  private static async releaseBranchTracking(
    item: BaseItem,
    id: string,
    tx: TransactionClient,
  ): Promise<void> {
    const tracking = await tx
      .select({
        rowId: branchItems.id,
        currentItemId: branchItems.currentItemId,
        baseItemId: branchItems.baseItemId,
        branchName: branches.name,
        branchType: branches.branchType,
        isArchived: branches.isArchived,
      })
      .from(branchItems)
      .innerJoin(branches, eq(branchItems.branchId, branches.id))
      .where(
        or(eq(branchItems.currentItemId, id), eq(branchItems.baseItemId, id)),
      )

    if (tracking.length === 0) return

    const live = tracking.find(
      (row) => row.branchType !== 'main' && row.isArchived !== true,
    )
    if (live) {
      throw new ValidationError(
        `Item '${item.itemNumber || id}' is tracked on branch "${live.branchName}". Use the branch delete operation (deleteOnBranch) so the change is recorded on the branch.`,
      )
    }

    // The master's surviving version, if the item being deleted is one of
    // several revisions. `isCurrent` is the same pointer every other reader
    // of a master uses, so the tracking row lands where they would look.
    const masterId = item.masterId
    const survivor = masterId
      ? (
          await tx
            .select({ id: items.id })
            .from(items)
            .where(
              and(
                eq(items.masterId, masterId),
                ne(items.id, id),
                eq(items.isCurrent, true),
              ),
            )
            .limit(1)
        ).at(0)
      : undefined

    for (const row of tracking) {
      if (row.currentItemId === id && !survivor) {
        // Nothing left of this master on the branch — the row tracks nothing.
        await tx.delete(branchItems).where(eq(branchItems.id, row.rowId))
        continue
      }

      await tx
        .update(branchItems)
        .set({
          currentItemId:
            row.currentItemId === id
              ? (survivor?.id ?? null)
              : row.currentItemId,
          baseItemId:
            row.baseItemId === id ? (survivor?.id ?? null) : row.baseItemId,
        })
        .where(eq(branchItems.id, row.rowId))
    }
  }

  /**
   * Create a new revision of an item
   */
  static async revise(
    id: string,
    newRevision: string,
    userId: string,
    outerTx?: TransactionClient,
  ): Promise<BaseItem> {
    // Wrap all revision operations in a transaction for atomicity — the
    // caller's, when it has one
    return withTx(outerTx, async (tx) => {
      // Get current item
      const result = await tx
        .select()
        .from(items)
        .where(eq(items.id, id))
        .limit(1)
      const currentItem = result.at(0)

      if (!currentItem) {
        throw new NotFoundError('Item', id, { operation: 'revise' })
      }

      // Mark current item as not current
      await tx
        .update(items)
        .set({ isCurrent: false })
        .where(eq(items.masterId, currentItem.masterId))

      // Create new revision, starting at the lifecycle's initial state
      const revisionInitialState = await this.resolveInitialStateId(
        currentItem.itemType,
      )
      const newItem = takeFirst(
        await tx
          .insert(items)
          .values({
            masterId: currentItem.masterId,
            itemNumber: currentItem.itemNumber,
            revision: newRevision,
            itemType: currentItem.itemType,
            name: currentItem.name,
            state: revisionInitialState,
            isCurrent: true,
            attributes: currentItem.attributes || {},
            sysmlType: currentItem.sysmlType,
            metamodel: currentItem.metamodel,
            usageOf: currentItem.usageOf,
            // Carrying the design forward is what keeps the new revision in
            // its design: without it the row landed with a null designId,
            // dropping out of the design's structure and slipping past the
            // (itemNumber, revision, designId, itemType) uniqueness check
            // that is supposed to catch revision collisions.
            designId: currentItem.designId,
            inDesignStructure: currentItem.inDesignStructure,
            createdBy: userId,
            modifiedBy: userId,
          })
          .returning(),
      )

      // Copy type-specific data.
      //
      // Through `copyTypeSpecificData`, not a read-then-insert of the
      // extension row: the shared copy also runs the handler's `copyChildren`
      // for types whose content spills into child tables, and drops the
      // columns in NEVER_COPIED. Reading and re-inserting did neither, so a
      // revision of a type with child tables would be minted with them empty.
      // No shipped type reaches it today — WorkInstruction is the only one
      // with children and its lifecycle is Free, so a change order never
      // revises it — but lifecycle assignment is runtime configuration, and
      // the merge path (ChangeOrderMergeService) already calls this.
      // The read also ran outside `tx`.
      await copyTypeSpecificData(currentItem.itemType, id, newItem.id, tx)

      // Carry the item's files onto the new revision. File rows point at one
      // item *version*, so the revision would otherwise be born with no CAD and
      // no attachments - and this runs during ECO release, where that ships to
      // main. Loaded dynamically because FileService imports this module.
      const { FileService } = await import('../../vault/services/FileService')
      await FileService.copyFilesToItem({
        sourceItemId: currentItem.id,
        targetItemId: newItem.id,
        visibleOn: { branchId: null },
        branchId: null,
        tx,
      })

      // And its relationship lines, which hang off the version row the same
      // way: an assembly revised without them ships with an empty BOM.
      await ItemRelationshipService.copyRelationshipsToItem({
        sourceItemId: currentItem.id,
        targetItemId: newItem.id,
        userId,
        tx,
      })

      return {
        ...newItem,
        name: newItem.name,
        isCurrent: newItem.isCurrent ?? undefined,
        lockedBy: newItem.lockedBy ?? undefined,
        lockedAt: newItem.lockedAt ?? undefined,
      } as BaseItem
    })
  }

  /**
   * Find an item by ID
   */
  static async findById(
    id: string,
    tx?: TransactionClient,
  ): Promise<PersistedItem | null> {
    const run = tx ?? db
    const result = await run
      .select()
      .from(items)
      .where(and(eq(items.id, id), notDeleted()))
      .limit(1)
    const item = result.at(0)

    if (!item) {
      return null
    }

    const typeSpecificData = await this.getTypeSpecificData(
      item.itemType,
      id,
      tx,
    )

    return {
      ...item,
      ...typeSpecificData,
    }
  }

  /**
   * Every item matching `itemNumber`, best match first.
   *
   * Item numbers are not unique. `MbomService` copies an EBOM into a
   * Manufacturing design with the numbers unchanged, and a usage repeats its
   * definition's number in every design that uses it — so a bare number
   * routinely matches several rows. Callers that know which design they mean
   * pass `designId`; the rest get the ranking in `rankedRowsByNumber`, and
   * can show the runner-up rows rather than pretend the answer was unique.
   */
  static async findMatchesByNumber(
    itemNumber: string,
    revision?: string,
    options?: FindByNumberOptions,
  ): Promise<Array<ItemNumberMatch>> {
    const rows = await this.rankedRowsByNumber(itemNumber, revision, options)

    return rows.map(({ item, design }) => ({
      id: item.id,
      masterId: item.masterId,
      itemNumber: item.itemNumber,
      name: item.name,
      revision: item.revision,
      state: item.state,
      itemType: item.itemType,
      designId: item.designId,
      designCode: design?.code ?? null,
      designName: design?.name ?? null,
      designType: design?.designType ?? null,
    }))
  }

  /**
   * Rows matching `itemNumber`, in a total order so the same database always
   * yields the same winner.
   *
   * This used to be an unordered `LIMIT 1`, which handed the caller whichever
   * row the planner reached first — in practice the newest master, i.e. the
   * MBOM shadow rather than the engineering original it was copied from.
   *
   * The order is: design (`DESIGN_TYPE_PREFERENCE`), then released lineage
   * before drafts, then newest first, then id. Only the first two carry
   * meaning; the last two exist so ties resolve the same way every time.
   */
  private static async rankedRowsByNumber(
    itemNumber: string,
    revision?: string,
    options?: FindByNumberOptions,
  ): Promise<
    Array<{
      item: typeof items.$inferSelect
      design: typeof designs.$inferSelect | null
    }>
  > {
    const conditions: Array<SQL<unknown>> = [
      eq(items.itemNumber, itemNumber),
      notDeleted(),
      // Without a revision, "the item" is the current version of each master.
      revision ? eq(items.revision, revision) : eq(items.isCurrent, true),
    ]

    if (options?.designId) {
      conditions.push(eq(items.designId, options.designId))
    }

    const scope = accessScopeCondition(options?.accessScope)
    if (scope) {
      conditions.push(scope)
    }

    const rows = await db
      .select({ item: items, design: designs })
      .from(items)
      .leftJoin(designs, eq(items.designId, designs.id))
      .where(and(...conditions))

    if (rows.length < 2) {
      return rows
    }

    // One lifecycle resolution per distinct item type, not per row.
    const { LifecycleService } = await import('../../services/LifecycleService')
    const releasedStates = new Map<string, Array<string>>()
    for (const itemType of new Set(rows.map((row) => row.item.itemType))) {
      releasedStates.set(
        itemType,
        await LifecycleService.getReleasedFamilyStates(itemType),
      )
    }

    const designRank = (design: typeof designs.$inferSelect | null): number =>
      design
        ? (DESIGN_TYPE_PREFERENCE[design.designType] ?? NO_DESIGN_PREFERENCE)
        : NO_DESIGN_PREFERENCE

    const isReleased = (item: typeof items.$inferSelect): boolean =>
      releasedStates.get(item.itemType)?.includes(item.state) ?? false

    return rows.sort(
      (a, b) =>
        designRank(a.design) - designRank(b.design) ||
        Number(isReleased(b.item)) - Number(isReleased(a.item)) ||
        b.item.createdAt.getTime() - a.item.createdAt.getTime() ||
        a.item.id.localeCompare(b.item.id),
    )
  }

  /**
   * Find an item by number and optionally revision.
   *
   * Returns the best match — see `findMatchesByNumber` for why there can be
   * more than one, and `rankedRowsByNumber` for which one wins.
   */
  static async findByNumber(
    itemNumber: string,
    revision?: string,
    options?: FindByNumberOptions,
  ): Promise<PersistedItem | null> {
    const best = (
      await this.rankedRowsByNumber(itemNumber, revision, options)
    ).at(0)

    if (!best) {
      return null
    }

    const typeSpecificData = await this.getTypeSpecificData(
      best.item.itemType,
      best.item.id,
    )

    return {
      ...best.item,
      ...typeSpecificData,
    }
  }

  /**
   * Search items
   *
   * By default, only returns current items (isCurrent=true) to avoid showing
   * both master items and working copies. Set currentOnly=false to include all.
   *
   * Use definitionsOnly=true for global pages (/parts, /documents) to show only
   * definitions (canonical items) and exclude usages. Combine with includeUsageCount=true
   * to show how many designs use each definition.
   *
   * Supports server-side sorting, column filters, and global search for efficient
   * pagination over large datasets.
   */
  static async search<T = any>(
    type: string,
    criteria: SearchCriteria,
  ): Promise<SearchResult<T>> {
    return ItemSearchService.search<T>(type, criteria)
  }

  /**
   * Search for items by item number or name
   * @delegate ItemSearchService.searchByItemNumber
   */
  static async searchByItemNumber(
    query: string,
    options?: {
      limit?: number
      offset?: number
      itemTypes?: Array<string>
      currentOnly?: boolean
      draftsOf?: ReadonlySet<string>
      designIds?: Array<string>
      accessScope?: AccessScope | null
    },
  ): Promise<Array<BaseItem>> {
    return ItemSearchService.searchByItemNumber(query, options)
  }

  /**
   * Cross-type search for the enterprise search results page
   * @delegate ItemSearchService.searchGlobal
   */
  static async searchGlobal(
    criteria: GlobalSearchCriteria,
  ): Promise<SearchResult<GlobalSearchRow>> {
    return ItemSearchService.searchGlobal(criteria)
  }

  /**
   * Get items related to a specific item
   * @delegate ItemRelationshipService.getRelated
   */
  static async getRelated(
    id: string,
    relationshipType?: string,
  ): Promise<Array<PersistedItem>> {
    return ItemRelationshipService.getRelated(id, relationshipType)
  }

  /**
   * Get relationships with full details (including relationship metadata)
   * @delegate ItemRelationshipService.getRelationshipsWithDetails
   */
  static async getRelationshipsWithDetails(
    id: string,
    relationshipType?: string,
  ) {
    return ItemRelationshipService.getRelationshipsWithDetails(
      id,
      relationshipType,
    )
  }

  /**
   * Add a relationship between items
   * @delegate ItemRelationshipService.addRelationship
   */
  static async addRelationship(
    sourceId: string,
    targetId: string,
    relationshipType: string,
    userId: string,
    data?: {
      quantity?: string
      referenceDesignator?: string
      findNumber?: number
      metadata?: Record<string, unknown> | null
      option?: OptionCondition | null
      targetMakeCode?: string | null
    },
    options?: {
      bypassEditGuard?: boolean
      bypassBranchProtection?: boolean
      created?: JudgedContent
    },
  ): Promise<typeof itemRelationships.$inferSelect> {
    return ItemRelationshipService.addRelationship(
      sourceId,
      targetId,
      relationshipType,
      userId,
      data,
      options,
    )
  }

  /**
   * Remove a relationship between items
   * @delegate ItemRelationshipService.removeRelationship
   */
  static async removeRelationship(
    relationshipId: string,
    userId: string,
    options?: { bypassEditGuard?: boolean },
  ): Promise<void> {
    return ItemRelationshipService.removeRelationship(
      relationshipId,
      userId,
      options,
    )
  }

  /**
   * Update a relationship's properties (quantity, referenceDesignator,
   * findNumber, metadata, option, targetMakeCode)
   * @delegate ItemRelationshipService.updateRelationship
   */
  static async updateRelationship(
    relationshipId: string,
    userId: string,
    data: {
      quantity?: string | null
      referenceDesignator?: string | null
      findNumber?: number | null
      metadata?: Record<string, unknown> | null
      option?: OptionCondition | null
      targetMakeCode?: string | null
    },
    options?: { bypassEditGuard?: boolean },
  ): Promise<typeof itemRelationships.$inferSelect> {
    return ItemRelationshipService.updateRelationship(
      relationshipId,
      userId,
      data,
      options,
    )
  }

  /**
   * Get unique relationship types for an item
   * @delegate ItemRelationshipService.getRelationshipTypes
   */
  static async getRelationshipTypes(id: string): Promise<Array<string>> {
    return ItemRelationshipService.getRelationshipTypes(id)
  }

  // Private helper methods

  /** @internal Used by ItemVersioningFacade */
  static async insertTypeSpecificData(
    type: string,
    itemId: string,
    data: any,
    tx?: TransactionClient,
    ctx?: TypeHandlerContext,
  ): Promise<void> {
    const handler = getTypeHandler(type)
    if (!handler) {
      throw new InternalError(`No type handler registered for "${type}"`)
    }
    await handler.insert(itemId, data, tx, ctx)
  }

  /** @internal Used by ItemVersioningFacade */
  static async getTypeSpecificData(
    type: string,
    itemId: string,
    tx?: TransactionClient,
  ): Promise<any> {
    const handler = getTypeHandler(type)
    if (!handler) return null
    return handler.get(itemId, tx)
  }

  private static async updateTypeSpecificData(
    type: string,
    itemId: string,
    data: any,
    tx?: TransactionClient,
  ): Promise<void> {
    const handler = getTypeHandler(type)
    if (!handler) return
    await handler.update(itemId, data, tx)
  }

  // ============================================================================
  // Versioning Methods — delegated to ItemVersioningFacade
  //
  // These one-line delegates are the reason `ItemVersioningFacade` can stay a
  // private split of this class rather than a second service callers must know
  // about. Deleting them would push a facade import into every calling file.
  //
  // Only operations with logic of their own are delegated. `getHistory` and
  // `deleteOnBranch` forward straight to `CommitService`/`CheckoutService`
  // instead — routing a pure forward through the facade bought nothing but a
  // second hop.
  // ============================================================================

  /** @see ItemVersioningFacade.getAtContext */
  static async getAtContext(
    itemMasterId: string,
    designId: string,
    context: VersionContext,
  ): Promise<BaseItem | null> {
    return ItemVersioningFacade.getAtContext(itemMasterId, designId, context)
  }

  /** @see ItemVersioningFacade.listAtContext */
  static async listAtContext(
    designId: string,
    context: VersionContext,
    filters?: ItemFilters,
  ): Promise<{ items: Array<BaseItem>; total: number }> {
    return ItemVersioningFacade.listAtContext(designId, context, filters)
  }

  /**
   * Get version history for an item.
   *
   * @param itemMasterId - The master ID of the item
   * @param designId - The design ID
   * @param options.untilCommitId - Optional commit ID to limit history to (for viewing at a specific version)
   * @param options.branchId - Optional branch ID to filter commits by (only show commits on this branch)
   */
  static async getHistory(
    itemMasterId: string,
    designId: string,
    options?: {
      untilCommitId?: string
      branchId?: string
    },
  ): Promise<Array<ItemHistoryEntry>> {
    return CommitService.getItemCommits(itemMasterId, designId, options)
  }

  /** @see ItemVersioningFacade.diff */
  static async diff(
    itemId1: string,
    itemId2: string,
  ): Promise<{
    fields: Array<{
      field: string
      oldValue: unknown
      newValue: unknown
    }>
  }> {
    return ItemVersioningFacade.diff(itemId1, itemId2)
  }

  /** @see ItemVersioningFacade.createOnBranch */
  static async createOnBranch(
    type: string,
    data: BaseItem,
    branchId: string,
    commitMessage: string,
    userId: string,
  ): Promise<{ item: BaseItem; commit: typeof commits.$inferSelect }> {
    return ItemVersioningFacade.createOnBranch(
      type,
      data,
      branchId,
      commitMessage,
      userId,
    )
  }

  /** Delete an item on a branch (soft delete, recorded as a commit). */
  static async deleteOnBranch(
    itemMasterId: string,
    branchId: string,
    commitMessage: string,
    userId: string,
  ): Promise<typeof commits.$inferSelect> {
    return CheckoutService.deleteOnBranch(
      itemMasterId,
      branchId,
      commitMessage,
      userId,
    )
  }

  // ============================================================================
  // Edit-lock policy — delegated to ItemEditPolicy
  //
  // Same reasoning as the versioning delegates above: `ItemEditPolicy` is a
  // private split of this class, and these keep it that way.
  // ============================================================================

  /** @see ItemEditPolicy.getItemBranchInfo */
  static async getItemBranchInfo(
    itemId: string,
    reader?: { branchId?: string | null; userId?: string },
  ): Promise<{
    branchId: string
    branchName: string
    branchType: string
    isLocked: boolean
    checkedOutBy: string | null
    changeType: string | null
  } | null> {
    return ItemEditPolicy.getItemBranchInfo(itemId, reader)
  }

  /** @see ItemEditPolicy.requireContentEditable */
  static async requireContentEditable(
    item: {
      id: string
      masterId: string
      designId?: string | null
      itemType: string
      itemNumber?: string | null
      state?: string | null
    },
    userId: string,
    options?: {
      allowSharedBase?: boolean
      bypassBranchProtection?: boolean
      branchId?: string | null
    },
  ) {
    return ItemEditPolicy.requireContentEditable(item, userId, options)
  }
}
