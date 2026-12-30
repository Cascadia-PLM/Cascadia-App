// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Cascadia PLM LLC

import { and, eq, getTableColumns, inArray, isNotNull } from 'drizzle-orm'
import { z } from 'zod'
import { BRANCH_TYPES } from '@cascadia/commons/versioning/branch-types'
import { db } from '../db'
import { withSerializableRetry } from '../db/retry'
import {
  ITEM_CHECKED_IN,
  ITEM_CHECKED_OUT,
  ITEM_CHECKOUT_CANCELLED,
  ITEM_CREATED,
  ITEM_UPDATED,
  publishDomainEvent,
} from '../events'
import { branchItems, branches, items, users } from '../db/schema'
import { takeFirst } from '../db/take-first'
import { getTypeHandler } from '../items/type-handlers'
import { copyTypeSpecificData } from '../items/type-handlers/copy'
import '../items/type-handlers/init'
import {
  canEditOnMain,
  isBranchProtectionExempt,
} from '../items/branch-protection'
import {
  ConflictError,
  NotFoundError,
  ResourceLockedError,
  ValidationError,
} from '../errors'
import { guardOrThrow, hasGuardExtensions } from '../extensions/dispatch'
import { ITEM_UPDATE } from '../extensions/operations'
import { itemUpdateIntent } from '../items/guard-intents'
import { holdContent, holdWorkflow } from '../items/hold-content'
import { BranchService } from './BranchService'
import { CommitService } from './CommitService'
import { LifecycleService } from './LifecycleService'
import { RevisionService } from './RevisionService'
import { ThreadCacheService } from './ThreadCacheService'
import { VersionResolver } from './VersionResolver'
import { expandSourceFieldChanges } from './software-source-changes'
import {
  assertBranchHoldsOwnItems,
  assertItemOfBranchDesign,
} from './design-boundary'
import { publishCheckoutEvent } from './checkout-locks'
import { discardAdded } from './duplicate-usages'
import { mergeLinesFromMain } from './item-structure'
import { mainVersions, trackedByMain } from './main-version'
import {
  freeWorkingRevision,
  removeFilesOnSharedRows,
  withdrawUntouchedCopy,
  workingStateOf,
} from './working-copy'
import type { TransactionClient } from '../db'
import type { commits } from '../db/schema'
import type { FieldChange } from './CommitService'
import type { CheckoutStatus as CheckoutStatusWire } from '@cascadia/commons/services/types/checkout'

// Core fields that exist on all items
const coreFields = ['name', 'state', 'revision', 'itemNumber']

// Type-specific fields, read off each type's extension table rather than
// restated here.
//
// The extension table's columns ARE the fields the type handler stores, so
// deriving makes the two ways a hand-written list drifts structurally
// impossible: a name that stores nothing can no longer be categorised 'type'
// (the old map carried 'documentType', 'content', 'requirementType',
// 'taskType' and 'proposedSolution', none of which are columns anywhere), and
// a column the handler writes can no longer be filed as an 'attribute' change
// because the list forgot it. It also covers the seven types that had no entry
// at all - TestPlan, TestCase, WorkInstruction, Issue, Tool, WorkOrder and
// PhysicalPart, whose own columns were every one of them mis-filed.
//
// `itemId` and `draftManifestId` are columns but never user-visible field
// changes; both stay excluded by `ignoreFields`, which is consulted first.
const typeFieldCache = new Map<string, ReadonlySet<string>>()

function typeFieldsFor(itemType: string): ReadonlySet<string> {
  const cached = typeFieldCache.get(itemType)
  if (cached) return cached
  const handler = getTypeHandler(itemType)
  const fields: ReadonlySet<string> = new Set(
    handler ? Object.keys(getTableColumns(handler.table)) : [],
  )
  typeFieldCache.set(itemType, fields)
  return fields
}

// Fields to ignore (metadata)
const ignoreFields = [
  'id',
  'masterId',
  'designId',
  'commitId',
  'itemType',
  // The extension row's foreign key to the item version it hangs off. Diffs
  // that read both sides from the database carry it, and it differs by
  // construction whenever the new side is a freshly minted working copy -
  // never a user-visible field change.
  'itemId',
  // Uncommitted editor state on Software working copies - never part of the
  // committed history (the commit records the manifestId change instead)
  'draftManifestId',
  'createdAt',
  'createdBy',
  'modifiedAt',
  'modifiedBy',
  'isCurrent',
  'lockedBy',
  'lockedAt',
  'isDeleted',
  'deletedAt',
  'deletedBy',
]

/**
 * Compute initial field values for a newly created item.
 * Returns FieldChange[] with oldValue=null for all non-empty fields.
 * Used to track what values were set when an item is first created.
 */
export function computeInitialFieldValues(
  newItem: Record<string, unknown>,
  itemType: string,
): Array<FieldChange> {
  const changes: Array<FieldChange> = []

  for (const [field, value] of Object.entries(newItem)) {
    if (ignoreFields.includes(field)) continue

    // Skip null/undefined/empty values
    if (value === null || value === undefined || value === '') continue

    // Handle nested attributes separately
    if (field === 'attributes' && typeof value === 'object') {
      for (const [attrKey, attrValue] of Object.entries(
        value as Record<string, unknown>,
      )) {
        if (attrValue !== null && attrValue !== undefined && attrValue !== '') {
          changes.push({
            fieldName: attrKey,
            fieldPath: `attributes.${attrKey}`,
            oldValue: null,
            newValue: attrValue,
            fieldCategory: 'attribute',
          })
        }
      }
      continue
    }

    // Determine category
    let category: 'core' | 'type' | 'attribute' | 'relationship' = 'attribute'
    if (coreFields.includes(field)) {
      category = 'core'
    } else if (typeFieldsFor(itemType).has(field)) {
      category = 'type'
    }

    changes.push({
      fieldName: field,
      oldValue: null,
      newValue: value,
      fieldCategory: category,
    })
  }

  return changes
}

/**
 * Compute field-level differences between two item versions
 */
export function computeFieldChanges(
  oldItem: Record<string, unknown> | null,
  newItem: Record<string, unknown>,
  itemType: string,
): Array<FieldChange> {
  const changes: Array<FieldChange> = []

  // If no old item (new item), return empty - use computeInitialFieldValues instead
  if (!oldItem) {
    return changes
  }

  // Check all fields
  const allFields = new Set([...Object.keys(oldItem), ...Object.keys(newItem)])

  for (const field of allFields) {
    if (ignoreFields.includes(field)) continue

    const oldVal = oldItem[field]
    const newVal = newItem[field]

    // Skip if unchanged
    if (JSON.stringify(oldVal) === JSON.stringify(newVal)) continue

    // Handle nested attributes separately
    if (field === 'attributes') {
      if (
        oldVal !== null &&
        typeof oldVal === 'object' &&
        newVal !== null &&
        typeof newVal === 'object'
      ) {
        const attrChanges = computeAttributeChanges(
          oldVal as Record<string, unknown>,
          newVal as Record<string, unknown>,
        )
        changes.push(...attrChanges)
        continue
      }
    }

    // Determine category
    let category: 'core' | 'type' | 'attribute' | 'relationship' = 'attribute'
    if (coreFields.includes(field)) {
      category = 'core'
    } else if (typeFieldsFor(itemType).has(field)) {
      category = 'type'
    }

    changes.push({
      fieldName: field,
      oldValue: oldVal,
      newValue: newVal,
      fieldCategory: category,
    })
  }

  return changes
}

/**
 * Compute changes within the attributes object
 */
function computeAttributeChanges(
  oldAttrs: Record<string, unknown>,
  newAttrs: Record<string, unknown>,
): Array<FieldChange> {
  const changes: Array<FieldChange> = []

  const allKeys = new Set([...Object.keys(oldAttrs), ...Object.keys(newAttrs)])

  for (const key of allKeys) {
    const oldVal = oldAttrs[key]
    const newVal = newAttrs[key]

    if (JSON.stringify(oldVal) !== JSON.stringify(newVal)) {
      changes.push({
        fieldName: key,
        fieldPath: `attributes.${key}`,
        oldValue: oldVal,
        newValue: newVal,
        fieldCategory: 'attribute',
      })
    }
  }

  return changes
}

// Zod schemas for validation
export const checkoutSchema = z.object({
  itemMasterId: z.string().uuid(),
  branchId: z.string().uuid(),
})

export const saveChangesSchema = z.object({
  branchId: z.string().uuid(),
  itemId: z.string().uuid(),
  changes: z.record(z.string(), z.unknown()),
  commitMessage: z.string().min(1, 'Commit message is required'),
})

export type CheckoutInput = z.infer<typeof checkoutSchema>
export type SaveChangesInput = z.infer<typeof saveChangesSchema>

/** Of several saves on one branch that wait together, one gets through a time. */
const SAVE_RETRIES = 6

// The wire shape lives in commons so the web can name it; the row type is
// bound here, where the schema is.
export type CheckoutStatus = CheckoutStatusWire<typeof branchItems.$inferSelect>

export interface CheckedOutItem {
  branchItem: typeof branchItems.$inferSelect
  item: typeof items.$inferSelect
  branch: typeof branches.$inferSelect
}

// Lazy to break the cycle: ChangeOrderService imports CheckoutService
async function getChangeOrderService() {
  const { ChangeOrderService } =
    await import('../items/services/ChangeOrderService')
  return ChangeOrderService
}

/**
 * Refuse to put a NEW item onto an ECO branch whose scope is locked, or whose
 * change order runs a different workflow than the branch's design requires.
 *
 * Scope locking is enforced on the change-order service methods, but the
 * branch itself is reachable directly (POST /items/:id/checkout, batch
 * checkout, create-on-branch, the checkout dialog, the AI tools). Content
 * added that way merges and releases, so without this an item could be
 * added to an ECO after reviewers had locked its scope and would ship
 * without ever appearing in the affected items list.
 *
 * Deliberately narrow: this blocks NEW items only. Editing working copies
 * that are already in scope stays open during review, which is the whole
 * point of separating scope from content.
 *
 * Nor is it the archived-branch check, which every caller has already made
 * (`BranchService.assertNotArchived`). It could not be: it asks the owning
 * change order's workflow, and a workspace, or a branch whose change order
 * was deleted, has no workflow to ask.
 *
 * On a transaction it also holds the workflow, shared, until that ends: a
 * submit or a release arriving meanwhile waits, and then covers what the
 * transaction wrote.
 */
export async function assertBranchAcceptsNewItems(
  branch: typeof branches.$inferSelect,
  tx?: TransactionClient,
): Promise<void> {
  if (
    branch.branchType !== BRANCH_TYPES.changeOrder ||
    !branch.changeOrderItemId
  )
    return

  if (tx) await holdWorkflow(tx, branch.id)
  const { LifecycleInstanceService } =
    await import('../lifecycles/LifecycleInstanceService')
  const instance = await LifecycleInstanceService.getInstanceByItemId(
    branch.changeOrderItemId,
    tx,
  )

  if (instance?.scopeLocked) {
    throw new ValidationError(
      'Cannot add items to this change-order branch: its scope is locked. ' +
        'Existing working copies can still be edited.',
    )
  }
  if (instance?.completedAt) {
    throw new ValidationError(
      'Cannot add items to this ECO branch: the change order workflow has been completed.',
    )
  }
  // One that goes straight from its initial state to its end is never locked:
  // the claim is what says that its branches are being merged or archived.
  if (instance && LifecycleInstanceService.isBeingCompleted(instance)) {
    throw new ValidationError(
      'Cannot add items to this change-order branch: the change order is being released or cancelled.',
    )
  }

  // An ECO branch exists on every design that uses a revised part, including
  // designs whose own parts belong on another workflow
  const ChangeOrderService = await getChangeOrderService()
  await ChangeOrderService.assertScopeWorkflowCompatible(
    branch.changeOrderItemId,
    branch.designId,
    tx,
  )
}

/**
 * Service for managing item checkout/checkin on branches
 */
export class CheckoutService {
  /**
   * Name the holder of an exclusive checkout, and refuse.
   *
   * Every caller that loses a checkout ends here, so the message does not
   * depend on where it lost.
   */
  private static async refuseLockedByAnother(
    holderId: string,
    itemMasterId: string,
    client: TransactionClient | typeof db = db,
  ): Promise<never> {
    const holder = await client
      .select({ name: users.name, email: users.email })
      .from(users)
      .where(eq(users.id, holderId))
      .limit(1)

    throw new ResourceLockedError(
      'Item',
      `already checked out by ${holder.at(0)?.name || holder.at(0)?.email || 'another user'}`,
      { operation: 'checkout', itemMasterId },
    )
  }

  /**
   * Win the exclusive checkout, on the row the branch tracks the item by or on
   * a new one that names the version main holds.
   *
   * The database decides who wins, never a read taken moments earlier. A row
   * that is there is locked before it is looked at, and a new one is inserted
   * with `onConflictDoNothing`, which waits for whoever is writing the same
   * row. The loop is for the caller who lost that insert: the row exists now,
   * so the second pass finds and locks it.
   *
   * `claimed` is false where the caller held the checkout already: a
   * double-click is not a conflict, and not a second checkout either.
   */
  private static async claimCheckout(
    branch: typeof branches.$inferSelect,
    itemMasterId: string,
    userId: string,
    tx: TransactionClient,
  ): Promise<{ row: typeof branchItems.$inferSelect; claimed: boolean }> {
    for (let attempt = 0; attempt < 2; attempt++) {
      const row = await tx
        .select()
        .from(branchItems)
        .where(
          and(
            eq(branchItems.branchId, branch.id),
            eq(branchItems.itemMasterId, itemMasterId),
          ),
        )
        .limit(1)
        .for('update')
        .then((rows) => rows.at(0))

      if (row) {
        await assertBranchHoldsOwnItems([branch.id], { itemMasterId }, tx)
        if (row.changeType === 'deleted') {
          throw new ValidationError(
            `This item is marked for deletion on this branch. Take it off the ${branch.branchType === BRANCH_TYPES.workspace ? 'workspace' : 'change order'} to undo the deletion; after that it can be edited.`,
            undefined,
            { operation: 'checkout', itemMasterId },
          )
        }
        if (row.checkedOutBy === userId) return { row, claimed: false }
        if (row.checkedOutBy) {
          await this.refuseLockedByAnother(row.checkedOutBy, itemMasterId, tx)
        }
        const [won] = await tx
          .update(branchItems)
          .set({ checkedOutBy: userId, checkedOutAt: new Date() })
          .where(eq(branchItems.id, row.id))
          .returning()
        if (!won) {
          throw new NotFoundError('Item', itemMasterId, {
            operation: 'checkout',
          })
        }
        return { row: won, claimed: true }
      }

      // Bringing a new item onto the branch - scope has to still be open
      await assertBranchAcceptsNewItems(branch, tx)
      const source = await this.versionOnMain(branch, itemMasterId, tx)
      const [created] = await tx
        .insert(branchItems)
        .values({
          branchId: branch.id,
          itemMasterId,
          currentItemId: source.id, // Start with main's version
          baseItemId: source.id, // Base for diff calculation
          changeType: null, // No changes yet
          checkedOutBy: userId,
          checkedOutAt: new Date(),
        })
        .onConflictDoNothing({
          target: [branchItems.branchId, branchItems.itemMasterId],
        })
        .returning()
      if (created) return { row: created, claimed: true }
    }
    throw new ResourceLockedError(
      'Item',
      'contended by concurrent checkouts; try again',
      { operation: 'checkout', itemMasterId },
    )
  }

  /**
   * The version of an item main holds, which is what a branch starts from.
   *
   * @throws NotFoundError when main does not hold the item: it was deleted
   * there, belongs to another design now, or exists only on another branch
   */
  private static async versionOnMain(
    branch: { designId: string },
    itemMasterId: string,
    tx: TransactionClient,
  ): Promise<typeof items.$inferSelect> {
    const source = (
      await mainVersions(branch.designId, [itemMasterId], tx)
    ).get(itemMasterId)
    if (!source) {
      const [elsewhere] = await tx
        .select({ designId: items.designId })
        .from(items)
        .where(eq(items.masterId, itemMasterId))
        .limit(1)
      if (elsewhere) assertItemOfBranchDesign(branch, elsewhere.designId)
      throw new NotFoundError('Item', itemMasterId, { operation: 'checkout' })
    }
    return source
  }

  /**
   * Give the item a row of its own on the branch, where it has none.
   *
   * On a branch that is not main nobody writes to a row main also holds, a
   * Draft's no more than a released item's: what is changed there is not on
   * main until the change order releases it, and is gone when that is
   * cancelled. So the copy is cut here, with the checkout, and every edit that
   * follows (fields, lines, files, source) finds it.
   *
   * It is cut from the version the branch shares, which is main's. Only a
   * branch that shares one from before its checkouts did this can be behind,
   * and then the release in between is reported as the conflict it is, with
   * the files the branch attached to that version on the copy.
   *
   * A type outside branch protection (a Free or Driving lifecycle) is edited in
   * place wherever it is checked out, so it keeps the shared row.
   *
   * Registering the item with the owning change order belongs to the same
   * transaction: what merges and what reviewers see stay the same set.
   */
  private static async ensureOwnRow(
    branch: typeof branches.$inferSelect,
    row: typeof branchItems.$inferSelect,
    userId: string,
    tx: TransactionClient,
  ): Promise<typeof branchItems.$inferSelect> {
    if (
      branch.branchType === BRANCH_TYPES.main ||
      row.changeType === 'deleted' ||
      (await this.hasOwnContent(row, tx))
    ) {
      return row
    }
    const [shared] = row.currentItemId
      ? await tx.select().from(items).where(eq(items.id, row.currentItemId))
      : []
    const source =
      shared && !shared.isDeleted
        ? shared
        : await this.versionOnMain(branch, row.itemMasterId, tx)

    const ChangeOrderService = await getChangeOrderService()
    let own = row
    if (!(await isBranchProtectionExempt(source.itemType))) {
      const isCopy =
        source.revision === RevisionService.getWorkingRevision(branch.id)
      own = isCopy
        ? await this.trackAsCopy(branch, row, source, userId, tx)
        : (
            await ChangeOrderService.createRevisionWorkingCopy(
              source,
              branch.id,
              userId,
              tx,
            )
          ).branchItem
    }
    await ChangeOrderService.registerBranchChange(
      branch.id,
      row.itemMasterId,
      source.id,
      userId,
      tx,
    )
    return own
  }

  /**
   * An earlier version's rebase could give an item a row of its own on the
   * branch and leave it tracked as unchanged, so nobody could edit it. It is
   * the branch's copy, and is tracked as one from here on.
   *
   * That rebase took main's fields and not main's lines. An unchanged item had
   * none taken out, so the ones the copy lacks are brought over; what was put
   * on it stays.
   */
  private static async trackAsCopy(
    branch: { id: string; designId: string },
    row: typeof branchItems.$inferSelect,
    copy: typeof items.$inferSelect,
    userId: string,
    tx: TransactionClient,
  ): Promise<typeof branchItems.$inferSelect> {
    const baseItemId =
      row.baseItemId && row.baseItemId !== copy.id
        ? row.baseItemId
        : (await this.versionOnMain(branch, row.itemMasterId, tx)).id
    await mergeLinesFromMain({
      baseItemId: null,
      workingCopy: copy,
      theirItemId: baseItemId,
      branchId: branch.id,
      userId,
      sideOf: () => 'theirs',
      tx,
    })
    const [tracked] = await tx
      .update(branchItems)
      .set({ changeType: 'modified', baseItemId })
      .where(eq(branchItems.id, row.id))
      .returning()
    return tracked ?? row
  }

  /**
   * The item type of a master.
   *
   * All versions of one master share an item type, so any row answers for
   * all of them — this reads the type and nothing else; what the item *is* on
   * main (its state, its place in the structure) is `canEditOnMain`'s to
   * resolve. Null for a master with no rows, which the policy treats as not
   * exempt: it fails closed.
   */
  private static async masterItemType(
    itemMasterId: string,
  ): Promise<string | null> {
    const row = await db
      .select({ itemType: items.itemType })
      .from(items)
      .where(eq(items.masterId, itemMasterId))
      .limit(1)
      .then((rows) => rows.at(0))
    return row?.itemType ?? null
  }

  /**
   * Check an item out on a branch: take its exclusive edit lock and, on a
   * branch that is not main, give the branch a row of its own to edit.
   *
   * Answers with the branch's row for the item. Its `currentItemId` is the row
   * to edit from then on, which is not the one the caller asked with when this
   * checkout made the copy.
   *
   * One transaction: a caller who does not get the lock leaves nothing behind,
   * and one who gets it has the copy and the scope row with it. The same
   * holder may ask again. That is also how a checkout taken before the branch
   * had a row of its own comes by one.
   */
  static async checkout(
    data: CheckoutInput,
    userId: string,
  ): Promise<typeof branchItems.$inferSelect> {
    const validated = checkoutSchema.parse(data)

    // Get the branch
    const branch = await BranchService.getById(validated.branchId)
    if (!branch) {
      throw new NotFoundError('Branch', validated.branchId, {
        operation: 'checkout',
      })
    }

    // Nothing is checked out on an archived branch, whether or not it already
    // tracks the item: the claim path below writes a lock and commits nothing
    BranchService.assertNotArchived(branch, 'checkout')

    // Checkout on main is the edit lock behind the UI's Edit button, so it is
    // offered exactly where a direct edit is: `canEditOnMain`, the same policy
    // `ItemEditPolicy.requireContentEditable` applies to the write itself.
    // Before anything is released that is every item; afterwards, exempt types
    // (a Free or Driving lifecycle: work instructions, test cases, the change
    // order itself) and — under the `released-items` scope — items that are
    // neither released nor beneath a released item in main's BOM. Refusing
    // the lock where the write is allowed protects nothing and removes the
    // mutual exclusion the lock exists to provide; granting it where the
    // write is refused hands out a lock on an item nobody may edit.
    if (branch.branchType === 'main') {
      const onMain = await canEditOnMain({
        designId: branch.designId,
        itemType: await this.masterItemType(validated.itemMasterId),
        masterId: validated.itemMasterId,
      })
      if (!onMain.allowed) {
        throw new ValidationError(
          onMain.refusal === 'design-protected'
            ? 'Cannot checkout items on the protected main branch. Use an ECO or workspace branch.'
            : `Cannot checkout this item on the main branch: ${onMain.reason}`,
        )
      }
    }

    // Check if branch is locked
    if (branch.isLocked) {
      throw new ValidationError('Cannot checkout items on a locked branch')
    }

    // Cutting a copy commits to the branch, and one that had to wait for
    // another writer of it starts over (`CommitService.create`)
    return withSerializableRetry(
      () =>
        db.transaction(async (tx) => {
          const { row, claimed } = await this.claimCheckout(
            branch,
            validated.itemMasterId,
            userId,
            tx,
          )
          const own = await this.ensureOwnRow(branch, row, userId, tx)
          if (claimed) {
            await publishCheckoutEvent(
              tx,
              ITEM_CHECKED_OUT,
              own,
              branch.id,
              branch.designId,
              userId,
            )
          }
          return own
        }),
      SAVE_RETRIES,
      ['40001', '40P01'],
    )
  }

  /**
   * Whether a branch has content of its own for an item: it recorded a change,
   * and the row it did so on is not the one main tracks. What main tracks is
   * main's, and a branch that edits it takes a copy first.
   */
  private static async hasOwnContent(
    row: Pick<typeof branchItems.$inferSelect, 'changeType' | 'currentItemId'>,
    client?: TransactionClient,
  ): Promise<boolean> {
    if (row.changeType === null) return false
    if (!row.currentItemId) return true
    return (await trackedByMain([row.currentItemId], client)).size === 0
  }

  /**
   * Get checkout status for an item on a branch
   */
  static async getCheckoutStatus(
    itemMasterId: string,
    branchId: string,
  ): Promise<CheckoutStatus> {
    const branchItem = await db
      .select()
      .from(branchItems)
      .where(
        and(
          eq(branchItems.branchId, branchId),
          eq(branchItems.itemMasterId, itemMasterId),
        ),
      )
      .limit(1)

    const bi = branchItem[0]
    if (!bi?.checkedOutBy) {
      return { isCheckedOut: false }
    }

    const user = await db
      .select({ id: users.id, name: users.name, email: users.email })
      .from(users)
      .where(eq(users.id, bi.checkedOutBy))
      .limit(1)

    return {
      isCheckedOut: true,
      checkedOutBy: user.at(0),
      checkedOutAt: bi.checkedOutAt || undefined,
      branchItem: bi,
    }
  }

  /**
   * Cancel checkout (release without saving changes)
   *
   * What was saved on the branch stays. Where nothing was, no trace of the
   * checkout does: the row that only held the lock goes, and so does the copy
   * of an item never released that nobody changed (`withdrawUntouchedCopy`),
   * so main is not held by it.
   *
   * Decided on the row as it is once locked. A save that got there first is
   * seen and kept, and one that comes second finds the checkout gone.
   *
   * `options.ofAnyHolder` releases somebody else's checkout, which is an
   * administrator's to do (the routes ask for `system:manage`). The event
   * names the holder either way, as every checkout fact does.
   *
   * Answers with the row the branch shows for the item from then on.
   *
   * Allowed on an archived branch, deliberately: it writes no content and no
   * commit, and a lock can outlive its branch. See
   * `BranchService.assertNotArchived`.
   */
  static async cancelCheckout(
    itemMasterId: string,
    branchId: string,
    userId: string,
    options: { ofAnyHolder?: boolean } = {},
  ): Promise<{ currentItemId: string | null }> {
    const branch = await BranchService.getById(branchId)
    if (!branch) {
      throw new NotFoundError('Branch', branchId, {
        operation: 'cancelCheckout',
      })
    }

    return withSerializableRetry(
      () =>
        db.transaction(async (tx) => {
          const row = await tx
            .select()
            .from(branchItems)
            .where(
              and(
                eq(branchItems.branchId, branchId),
                eq(branchItems.itemMasterId, itemMasterId),
              ),
            )
            .limit(1)
            .for('update')
            .then((rows) => rows.at(0))
          if (!row) {
            throw new NotFoundError(
              'BranchItem',
              `${branchId}/${itemMasterId}`,
              { operation: 'cancelCheckout' },
            )
          }
          if (!row.checkedOutBy) {
            throw new ValidationError('This item is not checked out')
          }
          if (row.checkedOutBy !== userId && !options.ofAnyHolder) {
            throw new ValidationError('You do not have this item checked out')
          }

          let tracked = true
          if (!row.changeType) {
            await removeFilesOnSharedRows(branchId, userId, tx, itemMasterId)
            await tx.delete(branchItems).where(eq(branchItems.id, row.id))
            tracked = false
          } else if (
            // What is on an archived branch is history, and what is on main is
            // the item itself and no copy
            !branch.isArchived &&
            branch.branchType !== BRANCH_TYPES.main &&
            (await withdrawUntouchedCopy(row, branch.designId, userId, tx))
          ) {
            tracked = false
          } else {
            await tx
              .update(branchItems)
              .set({ checkedOutBy: null, checkedOutAt: null })
              .where(eq(branchItems.id, row.id))
          }
          await publishCheckoutEvent(
            tx,
            ITEM_CHECKOUT_CANCELLED,
            row,
            branchId,
            branch.designId,
            row.checkedOutBy,
          )
          if (tracked) return { currentItemId: row.currentItemId }
          // Another change order may have released the item since
          const onMain = await mainVersions(branch.designId, [itemMasterId], tx)
          return { currentItemId: onMain.get(itemMasterId)?.id ?? null }
        }),
      SAVE_RETRIES,
      ['40001', '40P01'],
    )
  }

  /**
   * Hold the caller's checkout to the end of a save: nobody can cancel it, or
   * take the item off the branch, between the check and the write.
   *
   * Under the save's snapshot a row changed since it began ends the attempt,
   * and `saveChanges` starts it over. One changed before that, but after the
   * attempt read it, is caught by the comparison.
   */
  private static async holdOwnCheckout(
    seen: typeof branchItems.$inferSelect,
    userId: string,
    tx: TransactionClient,
  ): Promise<void> {
    const row = await tx
      .select()
      .from(branchItems)
      .where(eq(branchItems.id, seen.id))
      .limit(1)
      .for('update')
      .then((rows) => rows.at(0))
    if (row?.checkedOutBy !== userId) {
      throw new ValidationError('You do not have this item checked out')
    }
    if (
      row.currentItemId !== seen.currentItemId ||
      row.changeType !== seen.changeType
    ) {
      throw new ConflictError(
        'The item changed on this branch while it was being saved. Reload and try again.',
        { operation: 'saveChanges' },
      )
    }
  }

  /**
   * The item rows for a set of ids, keyed by id, skipping nulls.
   *
   * Both checkout listings walked their rows fetching one item each, which is
   * a query per checked-out item on a page that exists to show all of them.
   */
  private static async loadItemsById(
    ids: Array<string | null>,
  ): Promise<Map<string, typeof items.$inferSelect>> {
    const present = [...new Set(ids.filter((id): id is string => Boolean(id)))]
    if (present.length === 0) return new Map()

    const rows = await db.select().from(items).where(inArray(items.id, present))
    return new Map(rows.map((row) => [row.id, row]))
  }

  /**
   * List all checked out items for a user
   */
  static async listUserCheckouts(
    userId: string,
  ): Promise<Array<CheckedOutItem>> {
    const branchItemsList = await db
      .select({
        branchItem: branchItems,
        branch: branches,
      })
      .from(branchItems)
      .innerJoin(branches, eq(branchItems.branchId, branches.id))
      .where(eq(branchItems.checkedOutBy, userId))

    const itemsById = await this.loadItemsById(
      branchItemsList.map((row) => row.branchItem.currentItemId),
    )

    const result: Array<CheckedOutItem> = []
    for (const { branchItem, branch } of branchItemsList) {
      const found = branchItem.currentItemId
        ? itemsById.get(branchItem.currentItemId)
        : undefined
      if (found) {
        result.push({ branchItem, item: found, branch })
      }
    }

    return result
  }

  /**
   * List all checked out items on a branch
   */
  static async listBranchCheckouts(
    branchId: string,
  ): Promise<Array<CheckedOutItem>> {
    const branch = await BranchService.getById(branchId)
    if (!branch) {
      throw new NotFoundError('Branch', branchId, {
        operation: 'listBranchCheckouts',
      })
    }

    const branchItemsList = await db
      .select()
      .from(branchItems)
      .where(
        and(
          eq(branchItems.branchId, branchId),
          isNotNull(branchItems.checkedOutBy),
        ),
      )

    const itemsById = await this.loadItemsById(
      branchItemsList.map((bi) => bi.currentItemId),
    )

    const result: Array<CheckedOutItem> = []
    for (const branchItem of branchItemsList) {
      const found = branchItem.currentItemId
        ? itemsById.get(branchItem.currentItemId)
        : undefined
      if (found) {
        result.push({ branchItem, item: found, branch })
      }
    }

    return result
  }

  /**
   * Save changes to a checked out item
   * Creates a new item record and a commit
   */
  static async saveChanges(
    data: SaveChangesInput,
    userId: string,
    options: {
      /**
       * Dispatch the `item.update` guard. Off only for core's own machinery:
       * `ItemService.update` passes its internal-machinery verdict through
       * when it reroutes a working-copy edit here.
       */
      dispatchGuards?: boolean
    } = {},
  ): Promise<{
    item: typeof items.$inferSelect
    commit: typeof commits.$inferSelect
  }> {
    // The save commits to the branch, and so does everybody else's save on it.
    // One that had to wait for another cannot go on in the same transaction
    // (`CommitService.create`), so it is made again, from its first check on.
    return withSerializableRetry(
      () => this.saveChangesOnce(data, userId, options),
      SAVE_RETRIES,
      ['40001', '40P01'],
    )
  }

  private static async saveChangesOnce(
    data: SaveChangesInput,
    userId: string,
    options: { dispatchGuards?: boolean },
  ): Promise<{
    item: typeof items.$inferSelect
    commit: typeof commits.$inferSelect
  }> {
    const validated = saveChangesSchema.parse(data)

    // Get the branch
    const branch = await BranchService.getById(validated.branchId)
    if (!branch) {
      throw new NotFoundError('Branch', validated.branchId, {
        operation: 'saveChanges',
      })
    }

    // Before the checkout checks below: a lock left on an archived branch is
    // no licence to save to it
    BranchService.assertNotArchived(branch, 'saveChanges')

    // Check if branch is locked
    if (branch.isLocked) {
      throw new ValidationError('Cannot save changes to a locked branch')
    }

    // Get the current item being edited
    const currentItem = await db
      .select()
      .from(items)
      .where(eq(items.id, validated.itemId))
      .limit(1)

    let item = currentItem[0]
    if (!item) {
      throw new NotFoundError('Item', validated.itemId, {
        operation: 'saveChanges',
      })
    }

    // Check if item is checked out by this user
    const branchItem = await db
      .select()
      .from(branchItems)
      .where(
        and(
          eq(branchItems.branchId, validated.branchId),
          eq(branchItems.itemMasterId, item.masterId),
        ),
      )
      .limit(1)

    let bi = branchItem[0]
    if (!bi) {
      throw new ValidationError('Item is not checked out on this branch')
    }

    if (bi.checkedOutBy !== userId) {
      throw new ValidationError('You do not have this item checked out')
    }
    if (bi.changeType === 'deleted') {
      throw new ValidationError(
        'This item is marked for deletion on this branch, and cannot be edited there',
      )
    }

    // The caller's id picks the master; the branch row picks the row to edit.
    // A detail page addresses the save by the row it checked out from (still
    // in its URL) while the branch may already track a working copy — a
    // revise-checkout mints one up front — and applying the changes to the
    // addressed row would mutate the shared released version that every other
    // context reads.
    if (bi.currentItemId && bi.currentItemId !== item.id) {
      const branchRow = await db
        .select()
        .from(items)
        .where(eq(items.id, bi.currentItemId))
        .limit(1)
      const branchCurrent = branchRow[0]
      if (!branchCurrent) {
        throw new NotFoundError('Item', bi.currentItemId, {
          operation: 'saveChanges',
        })
      }
      item = branchCurrent
    }

    // An earlier version's rebase left this copy tracked as unchanged. Asking
    // for the checkout again is what puts that right (`trackAsCopy`).
    if (
      bi.changeType === null &&
      item.revision === RevisionService.getWorkingRevision(branch.id)
    ) {
      bi = await this.checkout(
        { branchId: branch.id, itemMasterId: item.masterId },
        userId,
      )
    }
    assertItemOfBranchDesign(branch, item.designId)

    // Extension-table data of the version being edited - the items row alone
    // is not the item (weight, manifestId, ... live in the extension table).
    const typeHandler = getTypeHandler(item.itemType)
    const extData = (await typeHandler?.get(item.id)) as
      Record<string, unknown> | undefined

    // Metadata, identity, and lifecycle-controlled fields never change through
    // a save - forms echo the whole item back, so strip rather than reject.
    const sanitizedChanges: Record<string, unknown> = {}
    const excludedFields = new Set([
      ...ignoreFields,
      'revision',
      'state',
      'itemNumber',
    ])
    for (const [key, value] of Object.entries(validated.changes)) {
      if (!excludedFields.has(key)) {
        sanitizedChanges[key] = value
      }
    }

    // The `item.update` guard, for both arms below. The first save of a
    // checked-out item mints its working copy here, and `ItemService.update`
    // reroutes exactly that edit to this method before its own guard runs — so
    // until this dispatched, a rule on `item.update` never saw the most common
    // edit on a change-order branch, nor any save through the branch-edit
    // route. After the checkout check and the sanitising above, before any
    // write.
    if (options.dispatchGuards !== false && hasGuardExtensions(ITEM_UPDATE)) {
      await guardOrThrow(
        ITEM_UPDATE,
        await itemUpdateIntent(item, sanitizedChanges),
        { db, actorId: userId },
      )
    }

    // Main has one row of an item nobody has released, the one everybody reads.
    // A save there edits it, by the rules and in the place of any other edit on
    // main: the checkout may be older than a release that protects the item now.
    const onMain = branch.branchType === BRANCH_TYPES.main
    if (onMain) {
      const { ItemEditPolicy } =
        await import('../items/services/ItemEditPolicy')
      await ItemEditPolicy.requireContentEditable(item, userId)
    }

    const ownContent = onMain || (await this.hasOwnContent(bi))
    const changeType =
      ownContent && bi.changeType === 'added' ? 'added' : 'modified'

    // The branch has a row of its own (the checkout made one, or the item was
    // added on this branch): update it in place. Inserting another row per
    // save would collide with the (itemNumber, revision, designId, itemType)
    // unique constraint.
    if (ownContent) {
      return db.transaction(
        async (tx) => {
          await this.holdOwnCheckout(bi, userId, tx)
          if (onMain) await holdContent(tx, [{ item, branch: null }])

          // The baseline for the history diff, read inside the transaction:
          // `item`/`extData` above were read before it opened and can be
          // stale, and the diff must compare two snapshots of the same row.
          const before = takeFirst(
            await tx.select().from(items).where(eq(items.id, item.id)).limit(1),
            'item',
          )
          const beforeExt = (await typeHandler?.get(item.id, tx)) as
            Record<string, unknown> | undefined

          // Deliberately narrow, and matching `ItemService.update`'s own
          // updateData: a generic field save writes name and attributes, and
          // nothing else on the items row. The structural columns (sysmlType,
          // metamodel, usageOf, inDesignStructure) are set at create/clone/
          // usage time and by their own endpoints - do not widen this to
          // "everything the caller sent".
          const coreUpdate: Record<string, unknown> = {
            modifiedAt: new Date(),
            modifiedBy: userId,
          }
          if (sanitizedChanges.name !== undefined)
            coreUpdate.name = sanitizedChanges.name
          if (sanitizedChanges.attributes !== undefined)
            coreUpdate.attributes = sanitizedChanges.attributes

          await tx.update(items).set(coreUpdate).where(eq(items.id, item.id))

          if (typeHandler) {
            await typeHandler.update(item.id, sanitizedChanges, tx)
          }

          // History is a diff of what was STORED, never of what was asked
          // for. `sanitizedChanges` is the input to the writes above and is
          // deliberately not an input here: a key neither `coreUpdate` nor
          // the type handler writes (the update schemas admit several with no
          // column behind them) would otherwise be recorded as an edit no
          // reader can find on the item. `ItemService.update` re-reads the
          // item for the same reason.
          const after = takeFirst(
            await tx.select().from(items).where(eq(items.id, item.id)).limit(1),
            'item',
          )
          const afterExt = (await typeHandler?.get(item.id, tx)) as
            Record<string, unknown> | undefined

          const fieldChanges = await expandSourceFieldChanges(
            item.itemType,
            computeFieldChanges(
              { ...before, ...beforeExt },
              { ...after, ...afterExt },
              item.itemType,
            ),
            tx,
          )

          const commit = await CommitService.create(
            {
              branchId: validated.branchId,
              message: validated.commitMessage,
              itemChanges: [
                {
                  itemId: item.id,
                  changeType,
                  fieldChanges,
                },
              ],
            },
            userId,
            tx,
          )

          // An UPDATE with a WHERE can legitimately match nothing, so this is
          // a guard-and-throw rather than `takeFirst` (which is for
          // statements that provably return a row).
          const updated = (
            await tx
              .update(items)
              .set({ commitId: commit.id })
              .where(eq(items.id, item.id))
              .returning()
          ).at(0)
          if (!updated) {
            throw new NotFoundError('Item', item.id, {
              operation: 'saveChanges',
            })
          }

          if (fieldChanges.length > 0) {
            await publishDomainEvent(tx, ITEM_UPDATED, {
              actorId: userId,
              subject: { id: updated.id, masterId: updated.masterId },
              context: {
                designId: updated.designId ?? undefined,
                branchId: validated.branchId,
              },
              payload: {
                itemId: updated.id,
                masterId: updated.masterId,
                itemType: updated.itemType,
                itemNumber: updated.itemNumber,
                name: updated.name,
                designId: updated.designId,
                branchId: validated.branchId,
                revision: updated.revision,
                state: updated.state,
                changedFields: fieldChanges.map(
                  (change) => change.fieldPath ?? change.fieldName,
                ),
                commitId: commit.id,
              },
            })
          }

          return { item: updated, commit }
        },
        { isolationLevel: 'repeatable read' },
      )
    }

    // The branch still tracks main's row. The checkout gives an item a row of
    // its own, so two are left that get here: one of a type outside branch
    // protection, and one checked out before the checkout did so. The save cuts
    // the copy from the row the caller was looking at, so the shared version
    // (still visible on main) is never mutated in place, and a release of main
    // since then is reported as the conflict it is.
    // The branch-specific placeholder revision (same scheme as ECO working
    // copies) keeps concurrent branches from colliding on the unique
    // constraint; the real revision letter is assigned at merge.
    const placeholderRevision = RevisionService.getWorkingRevision(
      validated.branchId,
    )
    const workingState = await workingStateOf(item)
    const isReleased = await LifecycleService.isReleasedFamilyState(
      item.itemType,
      item.state,
    )

    // Loaded dynamically, and before the transaction opens: ItemService imports
    // this module, so importing FileService statically here would close the
    // cycle CheckoutService -> FileService -> ItemService -> CheckoutService.
    const { FileService } = await import('../vault/services/FileService')
    const { ItemRelationshipService } =
      await import('../items/services/ItemRelationshipService')

    const saved = await db.transaction(
      async (tx) => {
        await this.holdOwnCheckout(bi, userId, tx)
        await freeWorkingRevision(validated.branchId, item, userId, tx)

        // 1. Create new item record with changes. Working copies are never
        // the released-current version (the source row keeps its isCurrent);
        // the merge flips isCurrent when the branch releases.
        const newItemData = {
          ...item,
          ...sanitizedChanges,
          id: undefined, // Let it generate a new ID
          revision: placeholderRevision,
          state: workingState,
          isCurrent: false,
          modifiedAt: new Date(),
          modifiedBy: userId,
          commitId: undefined, // Will be set after commit
        }

        // Remove undefined fields
        delete (newItemData as { id?: string }).id
        delete (newItemData as { commitId?: string }).commitId

        const newItem = takeFirst(
          await tx
            .insert(items)
            .values(newItemData as typeof items.$inferInsert)
            .returning(),
          'item',
        )

        // 1b. Carry the extension row onto the new version, then apply any
        // extension-field changes - otherwise the new version silently loses
        // all type-specific data. Copied by row rather than read back through
        // the handler's insert: that insert takes only what a caller may set,
        // so a column the service layer owns - a requirement's derived
        // verification status and its waiver - would start the working copy
        // over, and the release would then copy the loss onto main.
        await copyTypeSpecificData(item.itemType, item.id, newItem.id, tx, {
          isSameDraft: !isReleased,
        })
        if (typeHandler && Object.keys(sanitizedChanges).length > 0) {
          await typeHandler.update(newItem.id, sanitizedChanges, tx)
        }

        // 1c. Carry the base version's files onto the working copy. Files hang
        // off an item version, so without this the first save on a branch
        // silently strips the item of its CAD and attachments - and the merge
        // releases that copy in place, making the loss permanent.
        await FileService.copyFilesToItem({
          sourceItemId: item.id,
          targetItemId: newItem.id,
          visibleOn: { branchId: validated.branchId },
          branchId: validated.branchId,
          tx,
        })

        // 1d. Carry the base version's outgoing relationships for the same
        // reason: the working copy's edges ARE the structure the merge
        // releases, so a copy minted by a field edit must not release an
        // assembly with an empty BOM.
        await ItemRelationshipService.copyRelationshipsToItem({
          sourceItemId: item.id,
          targetItemId: newItem.id,
          userId,
          tx,
        })

        // 2. Compute field-level changes
        // Include extension fields on both sides so type-category changes
        // (weight, manifestId, ...) are recorded in the commit. Software
        // manifest changes expand into per-file 'source' rows.
        //
        // The new side is read back from the rows just written, not built
        // from `sanitizedChanges`: the handler's insert whitelists its own
        // columns, so a key it drops must not be recorded as an edit. Same
        // rule as the in-place path above and as `ItemService.update`.
        const newExtData = (await typeHandler?.get(newItem.id, tx)) as
          Record<string, unknown> | undefined
        const fieldChanges = await expandSourceFieldChanges(
          item.itemType,
          computeFieldChanges(
            { ...item, ...extData },
            { ...newItem, ...newExtData },
            item.itemType,
          ),
          tx,
        )

        // 3. Update branchItem to point at the working copy
        await tx
          .update(branchItems)
          .set({
            currentItemId: newItem.id,
            changeType: changeType,
            // A row that said 'added' has no base until now
            ...(bi.changeType !== null && { baseItemId: item.id }),
            // Keep checkout - user may continue editing
          })
          .where(eq(branchItems.id, bi.id))

        // 4. Create commit with field changes (uses savepoint via outerTx)
        const commit = await CommitService.create(
          {
            branchId: validated.branchId,
            message: validated.commitMessage,
            itemChanges: [
              {
                itemId: newItem.id,
                changeType: changeType,
                previousItemId: bi.currentItemId || undefined,
                fieldChanges: fieldChanges,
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
          .where(eq(items.id, newItem.id))

        // The first content save of an item on a branch is an edit, and it
        // emitted nothing — while the *second* edit of the same field fired,
        // because only the in-place arm above published. `ItemService.update`
        // early-returns into this arm, so an ordinary field edit on a freshly
        // checked-out item was silent.
        //
        // `revision` and `state` are stripped from `changedFields`, and that
        // filter is the whole point rather than a detail. Neither column is in
        // the service's ignore list, so the field-change computation always
        // reports the base-to-placeholder revision change and often a
        // revise-reset state change — while the in-place arm never reports
        // them, because it strips those columns from the sanitised changes
        // before writing. Without the filter the two arms describe the same
        // user action differently.
        //
        // The commit's own field changes are deliberately *not* filtered:
        // history keeps the full version diff, and the event and the commit
        // differ here on purpose.
        const reportableFields = fieldChanges
          .map((change) => change.fieldPath ?? change.fieldName)
          .filter((field) => field !== 'revision' && field !== 'state')
        if (reportableFields.length > 0) {
          await publishDomainEvent(tx, ITEM_UPDATED, {
            actorId: userId,
            subject: { id: newItem.id, masterId: newItem.masterId },
            context: {
              designId: newItem.designId ?? undefined,
              branchId: validated.branchId,
            },
            payload: {
              itemId: newItem.id,
              masterId: newItem.masterId,
              itemType: newItem.itemType,
              itemNumber: newItem.itemNumber,
              name: newItem.name,
              designId: newItem.designId,
              branchId: validated.branchId,
              revision: newItem.revision,
              state: newItem.state,
              changedFields: reportableFields,
              commitId: commit.id,
            },
          })
        }

        return { item: { ...newItem, commitId: commit.id }, commit }
      },
      { isolationLevel: 'repeatable read' },
    )

    // The branch answers for this master with a new row now; a thread cached
    // at the branch's context resolved the old one.
    ThreadCacheService.invalidateForItemsSoon([item.id, saved.item.id])

    return saved
  }

  /**
   * Create a new item on a branch
   *
   * `insertTypeData` is how a caller gets the type-specific extension row
   * (`parts`, `documents`, …) written inside the same transaction as the
   * `items` row it extends. It is a callback rather than a payload so this
   * service stays ignorant of every type's data shape — the caller keeps the
   * validated data and the type-handler context and only lends the write.
   */
  static async createOnBranch(
    data: {
      designId: string
      itemNumber: string
      itemType: string
      name?: string
      state?: string
      attributes?: Record<string, unknown>
      // SysML metadata
      sysmlType?: string | null
      metamodel?: string | null
      usageOf?: string | null
    },
    branchId: string,
    commitMessage: string,
    userId: string,
    insertTypeData?: (tx: TransactionClient, itemId: string) => Promise<void>,
  ): Promise<{
    item: typeof items.$inferSelect
    commit: typeof commits.$inferSelect
  }> {
    const branch = await BranchService.getById(branchId)
    if (!branch) {
      throw new NotFoundError('Branch', branchId, {
        operation: 'createOnBranch',
      })
    }

    BranchService.assertNotArchived(branch, 'createOnBranch')
    assertItemOfBranchDesign(branch, data.designId)

    // The lifecycle decides where a new item starts; 'Draft' is only the
    // fallback for a type with no lifecycle assigned
    const initialState =
      data.state ?? (await LifecycleService.getInitialStateId(data.itemType))

    // On main, the same question `ItemService.create` asks: may a new item of
    // this type, in the state it will be written with, go straight onto main?
    if (branch.branchType === 'main') {
      const onMain = await canEditOnMain({
        designId: branch.designId,
        itemType: data.itemType,
        state: initialState,
      })
      if (!onMain.allowed) {
        throw new ValidationError(
          onMain.refusal === 'design-protected'
            ? 'Cannot create items directly on the main branch'
            : `Cannot create items directly on the main branch: ${onMain.reason}`,
        )
      }
    }

    if (branch.isLocked) {
      throw new ValidationError('Cannot create items on a locked branch')
    }

    // A new item on an ECO branch is new scope
    await assertBranchAcceptsNewItems(branch)

    // Resolved before the transaction: a dynamic import inside one buys
    // nothing and the module is needed on every path.
    const ChangeOrderService = await getChangeOrderService()

    const created = await db.transaction(async (tx) => {
      // The number may have been on this branch before, and been taken off
      if (branch.branchType !== BRANCH_TYPES.main) {
        await freeWorkingRevision(branchId, data, userId, tx)
      }

      // 1. Generate a new masterId for this item
      const masterId = crypto.randomUUID()

      // 2. Create the item
      const newItemRows = await tx
        .insert(items)
        .values({
          masterId,
          designId: data.designId,
          itemNumber: data.itemNumber,
          // Branch-scoped working revision, so the same item number can be
          // drafted on two branches and so later saves edit this row in
          // place rather than colliding with it
          revision: RevisionService.getWorkingRevision(branchId),
          itemType: data.itemType,
          name: data.name,
          state: initialState,
          isCurrent: true,
          attributes: data.attributes || {},
          // SysML metadata - preserve from input data if provided
          sysmlType: data.sysmlType,
          metamodel: data.metamodel,
          usageOf: data.usageOf,
          // Same rule as ItemService.create: a part created in a design is a
          // top-level part of its structure until something nests it.
          inDesignStructure: data.itemType === 'Part' && Boolean(data.designId),
          createdBy: userId,
          modifiedBy: userId,
        })
        .returning()
      const newItem = takeFirst(newItemRows, 'item')

      // 3. Write the type-specific extension row — in this transaction, not
      // after it. Run on the pool once the base row had committed, a throwing
      // handler (a bad `outputPartId`, a `parentRequirementId` naming
      // nothing) left an `items` row with no extension row behind it, and
      // nothing reports that: `findById` spreads the missing type data, so
      // `{ ...item, ...undefined }` resolves everywhere as a fieldless item
      // with no error and no rollback to reach for. Ahead of the branch row
      // and the registration below, so `registerBranchChange` — which reads
      // the item back — sees a complete one.
      await insertTypeData?.(tx, newItem.id)

      // 4. Create branchItem entry
      await tx.insert(branchItems).values({
        branchId,
        itemMasterId: masterId,
        currentItemId: newItem.id,
        baseItemId: null, // No base - this is a new item
        changeType: 'added',
        checkedOutBy: null,
        checkedOutAt: null,
      })

      // 5. Create commit (uses savepoint via outerTx)
      const commit = await CommitService.create(
        {
          branchId,
          message: commitMessage,
          itemChanges: [
            {
              itemId: newItem.id,
              changeType: 'added',
            },
          ],
        },
        userId,
        tx,
      )

      // 5. Update item with commitId
      await tx
        .update(items)
        .set({ commitId: commit.id })
        .where(eq(items.id, newItem.id))

      // 7. Record the new item on the owning change order — inside this
      // transaction, not after it. Registering on the pool once the item and
      // its branch row had already committed left a window where a crash
      // produced branch content no affected-items row lists: the exact shape
      // `findUnlistedBranchContent` reports and the release refuses, with
      // nothing left for the user but to re-add the item by hand. Now a
      // registration failure rolls the creation back whole.
      await ChangeOrderService.registerBranchChange(
        branchId,
        masterId,
        newItem.id,
        userId,
        tx,
      )

      // 8. The birth of a master, on the log.
      //
      // This is precisely what `ITEM_CREATED`'s own docstring calls "a new item
      // master came into existence", and it recorded nothing — so whether the
      // fact existed was decided by whether the caller passed a `branchId`. The
      // same spreadsheet imported through the bulk import route's branch arm
      // was silent and through its non-branch arm emitted. One fix closes that
      // for the AI item-creation ECO arm, design-engine materialisation and
      // `ItemVersioningFacade` too, all of which funnel here.
      //
      // `context.branchId` is set so a consumer can tell a branch-born master
      // from a main-born one, which is a real distinction rather than an
      // accident of the call site.
      await publishDomainEvent(tx, ITEM_CREATED, {
        actorId: userId,
        subject: { id: newItem.id, masterId },
        context: { designId: newItem.designId ?? undefined, branchId },
        payload: {
          itemId: newItem.id,
          masterId,
          itemType: newItem.itemType,
          itemNumber: newItem.itemNumber,
          name: newItem.name,
          designId: newItem.designId,
          state: newItem.state,
          revision: newItem.revision,
        },
      })

      return { item: newItem, commit, masterId }
    })

    return { item: created.item, commit: created.commit }
  }

  /**
   * Delete an item on a branch (soft delete)
   *
   * A delete is a write to the branch working copy, so it answers to the same
   * three rules every other writer here does, and used to answer to none of
   * them: it cleared whoever held the exclusive checkout instead of refusing
   * them, it minted branch tracking for a master the branch did not track
   * without asking whether the change order still accepts new scope, and it
   * never recorded the deletion on the owning change order — so a late delete
   * produced branch content the affected-items list did not show, which the
   * release refuses with no in-app way out.
   */
  static async deleteOnBranch(
    itemMasterId: string,
    branchId: string,
    commitMessage: string,
    userId: string,
  ): Promise<typeof commits.$inferSelect> {
    const branch = await BranchService.getById(branchId)
    if (!branch) {
      throw new NotFoundError('Branch', branchId, {
        operation: 'deleteOnBranch',
      })
    }

    // Before the checkout guard inside the transaction: an archived branch is
    // refused as such, whoever holds a lock the archive left on the item
    BranchService.assertNotArchived(branch, 'deleteOnBranch')

    if (branch.branchType === 'main') {
      throw new ValidationError(
        'Cannot delete items directly on the main branch',
      )
    }

    if (branch.isLocked) {
      throw new ValidationError('Cannot delete items on a locked branch')
    }

    await assertBranchHoldsOwnItems([branchId], { itemMasterId })

    // A hint, not a decision. Everything below re-reads the row under a lock
    // inside the transaction; this read only answers the two questions that
    // have to be settled on the pool, because neither collaborator is
    // tx-aware.
    const hint = await db
      .select({ changeType: branchItems.changeType })
      .from(branchItems)
      .where(
        and(
          eq(branchItems.branchId, branchId),
          eq(branchItems.itemMasterId, itemMasterId),
        ),
      )
      .limit(1)
      .then((rows) => rows.at(0))

    // Deleting a master the branch does not track yet mints branch content
    // for it, which is new scope — the same gate `checkout` and
    // `createOnBranch` run before bringing a new item onto the branch.
    // Without it, a delete after reviewers locked the scope left content the
    // change order could not list and the release could not accept.
    if (!hint) {
      await assertBranchAcceptsNewItems(branch)
    }

    const ChangeOrderService = await getChangeOrderService()

    // `VersionResolver.getWorkingVersion` is pool-bound and takes no tx, so
    // it resolves here. It returns null once the branch already records this
    // master as deleted, which is what turns a second concurrent delete into
    // a clean NotFoundError rather than a unique-constraint 500. Skipped for
    // a master the branch added: that path retires the branch row outright
    // and reads the item off the row itself.
    const workingItem =
      hint?.changeType === 'added'
        ? null
        : await VersionResolver.getWorkingVersion(itemMasterId, branchId)

    return db.transaction(async (tx) => {
      // One transaction, one row lock, both paths. The read above is stale by
      // the time this runs — another caller can take the checkout, mint the
      // row, or delete it in between — so the branch is taken from a row read
      // FOR UPDATE and every writer for a given master queues behind it.
      const locked = await tx
        .select()
        .from(branchItems)
        .where(
          and(
            eq(branchItems.branchId, branchId),
            eq(branchItems.itemMasterId, itemMasterId),
          ),
        )
        .limit(1)
        .for('update')
        .then((rows) => rows.at(0))

      // The checkout is an exclusive lock, and this used to be the one writer
      // that ignored it: the update below sets `checkedOutBy: null`, so a
      // delete by anyone silently discarded the holder's claim on their
      // in-progress working copy. `cancelCheckout`, `saveChanges` and
      // `checkin` all refuse a non-holder; so does this now, with the same
      // named-holder error `checkout` gives a loser. There is no bypass flag —
      // the holder cancels their own checkout, or an administrator does it
      // for them.
      if (locked?.checkedOutBy && locked.checkedOutBy !== userId) {
        await this.refuseLockedByAnother(locked.checkedOutBy, itemMasterId, tx)
      }

      // If item was added on this branch, we can actually remove the branchItem
      if (locked?.changeType === 'added') {
        if (!locked.currentItemId) {
          throw new NotFoundError('Item', itemMasterId, {
            operation: 'deleteOnBranch',
          })
        }
        const commit = await discardAdded({
          branch,
          itemId: locked.currentItemId,
          message: commitMessage,
          userId,
          tx,
        })

        // The item existed only on this branch, so the change order has
        // nothing left to release for it — leave the scope row behind and the
        // branchless merge path would release a draft the user just deleted.
        await ChangeOrderService.unregisterBranchChange(
          branchId,
          itemMasterId,
          tx,
        )

        return commit
      }

      if (!workingItem) {
        throw new NotFoundError('Item', itemMasterId, {
          operation: 'deleteOnBranch',
        })
      }

      if (locked) {
        const heldALock = locked.checkedOutBy !== null
        await tx
          .update(branchItems)
          .set({
            changeType: 'deleted',
            checkedOutBy: null,
            checkedOutAt: null,
          })
          .where(eq(branchItems.id, locked.id))

        // The write above releases a checkout without saying so, and a
        // consumer maintaining a "who has what checked out" projection from
        // the three checkout events accumulates a permanently stuck lock for
        // every delete of a checked-out item. `cancelled` rather than
        // `checked_in`, because the edits are being discarded rather than
        // kept.
        if (heldALock) {
          await publishCheckoutEvent(
            tx,
            ITEM_CHECKOUT_CANCELLED,
            locked,
            branchId,
            branch.designId,
            userId,
          )
        }
      } else {
        // Create branchItem with deleted status. `onConflictDoNothing` rather
        // than a bare insert: FOR UPDATE locks no row when there is none to
        // lock, so two callers can both find nothing here and both insert
        // into `branch_items_unique` — and the loser got a raw 23505 back,
        // the same 500-with-a-constraint-name `checkout` was fixed for.
        const inserted = await tx
          .insert(branchItems)
          .values({
            branchId,
            itemMasterId,
            currentItemId: workingItem.id,
            baseItemId: workingItem.id,
            changeType: 'deleted',
          })
          .onConflictDoNothing({
            target: [branchItems.branchId, branchItems.itemMasterId],
          })
          .returning()

        if (!inserted.at(0)) {
          // Lost the insert. The row now exists and is whoever won it: take
          // it under the same lock, re-run the ownership guard against what
          // is actually there, and mark it deleted rather than erroring.
          const won = await tx
            .select()
            .from(branchItems)
            .where(
              and(
                eq(branchItems.branchId, branchId),
                eq(branchItems.itemMasterId, itemMasterId),
              ),
            )
            .limit(1)
            .for('update')
            .then((rows) => rows.at(0))

          if (!won) {
            throw new NotFoundError('Item', itemMasterId, {
              operation: 'deleteOnBranch',
            })
          }
          if (won.checkedOutBy && won.checkedOutBy !== userId) {
            await this.refuseLockedByAnother(won.checkedOutBy, itemMasterId, tx)
          }
          await tx
            .update(branchItems)
            .set({
              changeType: 'deleted',
              checkedOutBy: null,
              checkedOutAt: null,
            })
            .where(eq(branchItems.id, won.id))
        }
      }

      // Record the deletion on the owning change order, so what merges and
      // what reviewers approved stay the same set. Order matters: the branch
      // row already says 'deleted' by now, and that is what
      // `registerBranchChange` reads to record the master as `obsolete`.
      // Idempotent, and a no-op on branches no change order owns.
      await ChangeOrderService.registerBranchChange(
        branchId,
        itemMasterId,
        workingItem.id,
        userId,
        tx,
      )

      // Create commit (uses savepoint via outerTx)
      return CommitService.create(
        {
          branchId,
          message: commitMessage,
          itemChanges: [
            {
              itemId: workingItem.id,
              changeType: 'deleted',
            },
          ],
        },
        userId,
        tx,
      )
    })
  }

  /**
   * Check in an item (release checkout but keep changes)
   *
   * Allowed on an archived branch for the reason `cancelCheckout` gives.
   */
  static async checkin(
    itemMasterId: string,
    branchId: string,
    userId: string,
  ): Promise<void> {
    const branchItem = await db
      .select()
      .from(branchItems)
      .where(
        and(
          eq(branchItems.branchId, branchId),
          eq(branchItems.itemMasterId, itemMasterId),
        ),
      )
      .limit(1)

    const bi = branchItem[0]
    if (!bi) {
      throw new NotFoundError('BranchItem', `${branchId}/${itemMasterId}`, {
        operation: 'checkin',
      })
    }

    if (bi.checkedOutBy !== userId) {
      throw new ValidationError('You do not have this item checked out')
    }

    const branch = await BranchService.getById(branchId)
    if (!branch) {
      throw new NotFoundError('Branch', branchId, { operation: 'checkin' })
    }

    await db.transaction(async (tx) => {
      const [released] = await tx
        .update(branchItems)
        .set({
          checkedOutBy: null,
          checkedOutAt: null,
        })
        .where(
          // Somebody else may have it by now
          and(eq(branchItems.id, bi.id), eq(branchItems.checkedOutBy, userId)),
        )
        .returning()
      if (!released) {
        throw new ValidationError('You do not have this item checked out')
      }
      await publishCheckoutEvent(
        tx,
        ITEM_CHECKED_IN,
        bi,
        branchId,
        branch.designId,
        userId,
      )
    })
  }
}
