// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Cascadia PLM LLC

import { and, desc, eq, inArray } from 'drizzle-orm'
import { z } from 'zod'
import { BRANCH_TYPES } from '@cascadia/commons/versioning/branch-types'
import { branchProtectionScopeOf } from '@cascadia/commons/types/program'
import { db, withTx } from '../db'
import {
  BRANCH_ARCHIVED,
  BRANCH_CREATED,
  ITEM_DELETED,
  publishDomainEvent,
} from '../events'
import { notDeleted } from '../db/filters'
import {
  branchItems,
  branches,
  changeOrderAffectedItems,
  designs,
  items,
  programs,
  tags,
} from '../db/schema'
import {
  NotFoundError,
  PermissionDeniedError,
  ValidationError,
} from '../errors'
import { getMainProtectionSummary } from '../items/branch-protection'
import { holdInOrder } from '../items/hold-content'
import { CrossDesignReferenceService } from './CrossDesignReferenceService'
import { DesignService } from './DesignService'
import { releaseBranchLocks } from './checkout-locks'
import { findForeignBranchItems } from './design-boundary'
import { pointLinesAtMain } from './line-targets'
import { removeFilesOnSharedRows } from './working-copy'
import { describeUsers, usersOutside } from './item-users'
import { trackedByMain } from './main-version'
import type { CrossDesignReferenceToItem } from './CrossDesignReferenceService'
import type { TransactionClient } from '../db'
import type { BranchType } from '@cascadia/commons/versioning/branch-types'
import type { BranchProtectionScope } from '@cascadia/commons/types/program'
import { takeFirst } from '@/db/take-first'

// Zod schemas for validation
export const branchCreateSchema = z.object({
  designId: z.string().uuid(),
  branchType: z.enum([
    BRANCH_TYPES.changeOrder,
    BRANCH_TYPES.workspace,
    BRANCH_TYPES.release,
  ]),
  changeOrderItemId: z.string().uuid().optional(),
  sourceTagId: z.string().uuid().optional(),
  name: z.string().min(1).max(100).optional(), // Only for release branches
})

export type CreateBranchInput = z.infer<typeof branchCreateSchema>

export interface BranchFilters {
  branchType?: 'main' | 'eco' | 'workspace' | 'release'
  includeArchived?: boolean
  limit?: number
  offset?: number
}

/** What keeps a workspace's drafts from being discarded; nothing, mostly. */
interface DraftUses {
  references: Array<CrossDesignReferenceToItem>
  /** Items outside the workspace with a line to one of them. */
  users: Array<typeof items.$inferSelect>
}

/**
 * Service for managing Branches within Designs
 */
export class BranchService {
  /**
   * Get branch by ID
   */
  static async getById(id: string, tx?: TransactionClient) {
    const result = await (tx ?? db)
      .select()
      .from(branches)
      .where(eq(branches.id, id))
      .limit(1)

    return result.at(0) || null
  }

  /**
   * Get branch by ID, holding a row lock on it for the rest of the transaction.
   *
   * `getById` above is what almost every caller wants. This one exists for the
   * writers that read a branch and then write it back, where the read's answer
   * has to still be true when the write lands. `CommitService.create` is the
   * case that forced it: it reads `headCommitId`, parents the new commit on it,
   * and writes the new head — a check-then-act that two concurrent commits on
   * one branch both perform against the same head, the second silently
   * orphaning the first.
   *
   * `tx` is required, not optional: a row lock taken on the pooled handle is
   * released the moment the statement's implicit transaction ends, which would
   * make this an ordinary read wearing lock syntax.
   *
   * `'no key update'` lets others go on adding rows that point at the branch;
   * `'update'` waits for those too, for as long as colleagues go on doing so.
   * A commit needs the weaker one as well: most of its callers have added such
   * a row themselves, and two of them would otherwise each wait for the
   * other's. Which rows a transaction holds before the branch's is said in
   * `items/hold-content.ts`.
   */
  static async getByIdForUpdate(
    id: string,
    tx: TransactionClient,
    strength: 'update' | 'no key update' = 'no key update',
  ) {
    const result = await tx
      .select()
      .from(branches)
      .where(eq(branches.id, id))
      .limit(1)
      .for(strength)

    return result.at(0) || null
  }

  /**
   * Get branch by name within a design
   */
  static async getByName(
    designId: string,
    name: string,
    tx?: TransactionClient,
  ) {
    const result = await (tx ?? db)
      .select()
      .from(branches)
      .where(and(eq(branches.designId, designId), eq(branches.name, name)))
      .limit(1)

    return result.at(0) || null
  }

  /**
   * What a change order's branch is called on any design: eco/{its number}.
   * Only a change order has one, so any other item is answered as missing.
   */
  private static async changeOrderBranchName(
    changeOrderItemId: string,
    operation: string,
    tx?: TransactionClient,
  ): Promise<string> {
    const changeOrder = await (tx ?? db)
      .select({ itemNumber: items.itemNumber })
      .from(items)
      .where(
        and(
          eq(items.id, changeOrderItemId),
          eq(items.itemType, 'ChangeOrder'),
          notDeleted(),
        ),
      )
      .limit(1)
      .then((rows) => rows.at(0))
    if (!changeOrder) {
      throw new NotFoundError('Change Order', changeOrderItemId, { operation })
    }
    return `eco/${changeOrder.itemNumber}`
  }

  /**
   * Create an ECO branch for a design
   * Branch naming: eco/{changeOrderItemNumber}
   */
  static async createChangeOrderBranch(
    designId: string,
    changeOrderItemId: string,
    userId: string,
    tx?: TransactionClient,
  ) {
    const branchName = await this.changeOrderBranchName(
      changeOrderItemId,
      'createChangeOrderBranch',
      tx,
    )

    // Check if branch already exists
    const existing = await this.getByName(designId, branchName, tx)
    if (existing) {
      throw new ValidationError(
        'ECO branch already exists for this change order on this design',
        [
          {
            field: 'changeOrderItemId',
            message: 'An ECO branch for this change order already exists',
          },
        ],
      )
    }

    return this.createBranch(
      {
        designId,
        name: branchName,
        branchType: BRANCH_TYPES.changeOrder,
        changeOrderItemId,
        userId,
      },
      tx,
    )
  }

  /**
   * Create a workspace branch for a user
   * Users can have multiple named workspace branches per design.
   * Branch naming: workspace/{name}
   */
  static async createWorkspaceBranch(
    designId: string,
    userId: string,
    name: string,
  ) {
    // Validate name
    if (!name || name.trim().length === 0) {
      throw new ValidationError('Workspace name is required', [
        { field: 'name', message: 'Workspace name is required' },
      ])
    }

    const sanitizedName = name
      .trim()
      .toLowerCase()
      .replace(/[^a-z0-9-_]/g, '-')
    const branchName = `workspace/${sanitizedName}`

    // Check if branch with this name already exists
    const existing = await this.getByName(designId, branchName)
    if (existing) {
      throw new ValidationError(
        'A workspace with this name already exists on this design',
        [
          {
            field: 'name',
            message: 'A workspace with this name already exists',
          },
        ],
      )
    }

    return this.createBranch({
      designId,
      name: branchName,
      branchType: 'workspace',
      ownerId: userId,
      userId,
    })
  }

  /**
   * Create a release branch from a tag.
   * Branch naming: release/{name}
   *
   * Release branches are **read-only baselines**. They capture the exact state of
   * the design at a specific tag and are not intended for further modification.
   *
   * Only ECO branches can be merged to main (enforced by ChangeOrderMergeService).
   * Since all item modifications in Cascadia require an ECO branch, release branches
   * are effectively immutable after creation.
   *
   * Typical use cases:
   * - Regulatory snapshots (e.g., "FDA-510k-v2.1")
   * - Customer delivery baselines
   * - Audit trail reference points
   */
  static async createReleaseBranch(
    designId: string,
    name: string,
    tagId: string,
    userId: string,
  ) {
    const branchName = `release/${name}`

    // Check if branch already exists
    const existing = await this.getByName(designId, branchName)
    if (existing) {
      throw new ValidationError(
        'Release branch with this name already exists',
        [
          {
            field: 'name',
            message: 'A release branch with this name already exists',
          },
        ],
      )
    }

    // Get the tag to find its commit: one of this design, whose content the
    // branch then holds
    const tag = await db
      .select({ commitId: tags.commitId })
      .from(tags)
      .where(and(eq(tags.id, tagId), eq(tags.designId, designId)))
      .limit(1)

    const sourceTag = tag[0]
    if (!sourceTag) {
      throw new NotFoundError('Tag', tagId, {
        operation: 'createReleaseBranch',
      })
    }

    return this.createBranch({
      designId,
      name: branchName,
      branchType: 'release',
      sourceTagId: tagId,
      baseCommitId: sourceTag.commitId,
      userId,
    })
  }

  /**
   * Get or create an ECO branch
   * Useful when checking out items - creates branch on first checkout
   * Returns the branch and whether it was newly created
   *
   * Idempotent under concurrency, which the read-then-create below is not on
   * its own: two callers checking the same item out of the same design both
   * find no branch and both try to make one. `created` is the answer to "did
   * *this* call make it", and callers act on it — `ensureDesignAssociation`
   * and `addDesign` write the "ChangeOrder created" commit only when it
   * is true — so exactly one of two racers may come back with `true`.
   */
  static async getOrCreateChangeOrderBranch(
    designId: string,
    changeOrderItemId: string,
    userId: string,
    tx?: TransactionClient,
  ): Promise<{ branch: typeof branches.$inferSelect; created: boolean }> {
    const branchName = await this.changeOrderBranchName(
      changeOrderItemId,
      'getOrCreateChangeOrderBranch',
      tx,
    )

    // Check if branch already exists
    const existing = await this.getByName(designId, branchName, tx)
    if (existing) {
      return { branch: existing, created: false }
    }

    // Create new ECO branch. Nothing holds a lock across the read above and
    // this write, so the loser of a race arrives here with the winner's
    // branch already committed and fails — either on `createChangeOrderBranch`'s own
    // existence check, or, having got past it, on
    // `branches_design_name_unique`, which reaches the client as a raw
    // RESOURCE_ALREADY_EXISTS. "Get or create" owes that caller the branch.
    //
    // The attempt runs in a savepoint when it is on a caller's transaction:
    // `withTx` threads an outer transaction straight through, so a failed
    // statement would abort the caller's whole transaction and leave nothing
    // to re-resolve on. `createChangeOrderBranch` itself is untouched — a direct
    // caller asking to create a branch that exists is still told so, which is
    // the right answer for the user-named workspace and release branches that
    // share `createBranch`.
    try {
      const branch =
        tx === undefined
          ? await this.createChangeOrderBranch(
              designId,
              changeOrderItemId,
              userId,
            )
          : await tx.transaction((savepoint) =>
              this.createChangeOrderBranch(
                designId,
                changeOrderItemId,
                userId,
                savepoint,
              ),
            )
      return { branch, created: true }
    } catch (error) {
      // Only a lost race is absorbed. If no branch of this name is there now,
      // the failure was something else — a missing design, a design with no
      // main branch — and belongs to the caller.
      const winner = await this.getByName(designId, branchName, tx)
      if (!winner) throw error
      return { branch: winner, created: false }
    }
  }

  /**
   * Delete a workspace branch
   * Only the owner can delete their workspace branches.
   * Also deletes all items that exist only on this workspace (changeType: 'added').
   *
   * An 'added' item whose master a change order references is spared: a
   * converted or merged workspace hands its drafts to the ECO, and deleting
   * the workspace afterwards must not gut the ECO's affected items. (Adoption
   * moves the branch rows off the workspace, so this guard matters only for
   * data that referenced workspace content before adoption existed — and as
   * a backstop against any future path that references first, moves later.)
   *
   * A draft another design still references is not deleted, and neither is
   * the workspace: the delete is refused with nothing written, naming the
   * referencing designs the owner can read. `design_cross_references` has no
   * foreign key to the item, so the reference would be left naming nothing.
   * The rows that only record branch bookkeeping about a draft go with it —
   * see `CrossDesignReferenceService.releaseReferencesToDeletedItems`.
   *
   * An item of another design is not the workspace's to discard, whatever its
   * row says. The row goes and the item stays as it is.
   *
   * Everything it does is recorded, in its one transaction: a
   * `branch.archived` with the owner as actor, an `item.deleted` per draft it
   * discards, and an `item.checkout_cancelled` per lock it releases.
   */
  static async deleteWorkspaceBranch(branchId: string, userId: string) {
    const branch = await this.getById(branchId)
    if (!branch) {
      throw new NotFoundError('Branch', branchId, {
        operation: 'deleteWorkspaceBranch',
      })
    }

    if (branch.branchType !== 'workspace') {
      throw new ValidationError('Can only delete workspace branches', [
        {
          field: 'branchType',
          message: 'Only workspace branches can be deleted',
        },
      ])
    }

    if (branch.ownerId !== userId) {
      throw new PermissionDeniedError('workspace', 'delete')
    }

    const { references: referencesToDrafts, users: outside } =
      await db.transaction(async (tx): Promise<DraftUses> => {
        // Find all items that were created on this workspace (changeType: 'added')
        // These items exist only on this branch and should be deleted. Locked,
        // ahead of the items below as `CheckoutService.deleteOnBranch` takes
        // them, and so adoption cannot move a row off the workspace between
        // the reference check and the delete.
        const workspaceOnlyItems = await tx
          .select({
            currentItemId: branchItems.currentItemId,
            itemMasterId: branchItems.itemMasterId,
          })
          .from(branchItems)
          .where(
            and(
              eq(branchItems.branchId, branchId),
              eq(branchItems.changeType, 'added'),
            ),
          )
          .for('update')

        // Masters some change order has adopted as affected items — their item
        // rows must survive the workspace
        const masterIds = workspaceOnlyItems.map((bi) => bi.itemMasterId)
        const referencedMasters = new Set(
          masterIds.length > 0
            ? (
                await tx
                  .select({
                    masterId: changeOrderAffectedItems.affectedItemMasterId,
                  })
                  .from(changeOrderAffectedItems)
                  .where(
                    inArray(
                      changeOrderAffectedItems.affectedItemMasterId,
                      masterIds,
                    ),
                  )
              ).map((r) => r.masterId)
            : [],
        )
        const foreignMasters = new Set(
          (await findForeignBranchItems([branchId], {}, tx)).map(
            (row) => row.itemMasterId,
          ),
        )

        const created = workspaceOnlyItems
          .filter(
            (bi) =>
              !referencedMasters.has(bi.itemMasterId) &&
              !foreignMasters.has(bi.itemMasterId),
          )
          .map((bi) => bi.currentItemId)
          .filter((id): id is string => id !== null)
        const mainsOwn = await trackedByMain(created, tx)
        const itemIds = created.filter((id) => !mainsOwn.has(id))

        // Before anything writes: a refusal returns and the transaction
        // commits, so nothing may have been written by then — releasing the
        // locks below included.
        const references =
          await CrossDesignReferenceService.releaseReferencesToDeletedItems(
            itemIds,
            tx,
          )
        const users = await usersOutside(branchId, itemIds, tx)
        if (references.length > 0 || users.length > 0) {
          return { references, users }
        }

        // Every lock on the workspace goes with it, recorded as a cancellation:
        // the workspace's edits are being discarded.
        await releaseBranchLocks(
          tx,
          { branchId, designId: branch.designId },
          'checkout_cancelled',
        )

        if (foreignMasters.size > 0) {
          await tx
            .delete(branchItems)
            .where(
              and(
                eq(branchItems.branchId, branchId),
                inArray(branchItems.itemMasterId, [...foreignMasters]),
              ),
            )
        }

        // Delete the actual items — tracking rows first, then the rows they
        // point at, the order removeWorkspaceItem already keeps. Deleting the
        // items first left branch_items rows on the archived branch pointing
        // at nothing (the danglers DBI-6's FKs now reject outright).
        if (itemIds.length > 0) {
          await tx
            .delete(branchItems)
            .where(
              and(
                eq(branchItems.branchId, branchId),
                inArray(branchItems.currentItemId, itemIds),
              ),
            )
          const discarded = await tx
            .delete(items)
            .where(inArray(items.id, itemIds))
            .returning()
          for (const draft of discarded) {
            await this.recordDraftDeleted(tx, draft, userId, branchId)
          }
        }

        // Archived through `archiveBranch`, so the archive records its own fact
        // with the owner as its actor. A raw update used to archive it silently.
        await this.archiveBranch(branchId, tx, userId)
        return { references: [], users: [] }
      })

    if (referencesToDrafts.length > 0) {
      throw await this.draftReferenceRefusal(
        referencesToDrafts,
        userId,
        'workspace',
      )
    }
    if (outside.length > 0) {
      throw await this.draftUsedRefusal(outside, userId, 'workspace')
    }
  }

  /**
   * Get count of items that exist only on this workspace branch.
   * These are items with changeType: 'added' that would be deleted with the workspace.
   */
  static async getWorkspaceOnlyItemCount(branchId: string): Promise<number> {
    const result = await db
      .select({ currentItemId: branchItems.currentItemId })
      .from(branchItems)
      .where(
        and(
          eq(branchItems.branchId, branchId),
          eq(branchItems.changeType, 'added'),
        ),
      )

    return result.length
  }

  /**
   * Both item counts a workspace's UI needs, in one read: every item on the
   * branch (checkouts included — what convert/merge would carry), and the
   * subset created here (what deleting the workspace would destroy).
   */
  static async getWorkspaceItemCounts(
    branchId: string,
  ): Promise<{ total: number; workspaceOnly: number }> {
    const rows = await db
      .select({ changeType: branchItems.changeType })
      .from(branchItems)
      .where(eq(branchItems.branchId, branchId))

    return {
      total: rows.length,
      workspaceOnly: rows.filter((r) => r.changeType === 'added').length,
    }
  }

  /**
   * Remove one item from a workspace branch.
   *
   * An 'added' row is a draft that exists nowhere else: removing it deletes
   * the draft item itself — unless a change order has since adopted the
   * master, in which case only the branch row goes and the item survives for
   * the ECO, or it belongs to another design, whose item it is to keep. For
   * every other row only the branch row is removed: the workspace stops
   * overriding the item and it resolves to its released version again. A
   * modified row's working copy is left behind unreferenced, exactly as
   * deleteWorkspaceBranch leaves it; working revisions never resolve outside
   * their branch, so it is inert.
   *
   * A draft another design still references is not removed: the removal is
   * refused with nothing written, as deleteWorkspaceBranch refuses, and the
   * rows that only record branch bookkeeping about a removed draft go with it.
   */
  static async removeWorkspaceItem(
    branchId: string,
    itemMasterId: string,
    userId: string,
  ) {
    const branch = await this.getById(branchId)
    if (!branch) {
      throw new NotFoundError('Workspace', branchId, {
        operation: 'removeWorkspaceItem',
      })
    }

    if (branch.branchType !== 'workspace') {
      throw new ValidationError('Can only remove items from workspace branches')
    }

    if (branch.ownerId !== userId) {
      throw new PermissionDeniedError('workspace', 'modify')
    }

    const { references: referencesToDraft, users: outside } =
      await db.transaction(async (tx): Promise<DraftUses> => {
        // Read under a lock in the transaction that removes it, and ahead of
        // the draft's own row — the order `CheckoutService.deleteOnBranch`
        // takes the two in.
        const row = (
          await tx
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
        ).at(0)

        if (!row) {
          throw new NotFoundError('Workspace item', itemMasterId, {
            operation: 'removeWorkspaceItem',
          })
        }

        const adopted =
          row.changeType === 'added' &&
          (
            await tx
              .select({ id: changeOrderAffectedItems.id })
              .from(changeOrderAffectedItems)
              .where(
                eq(changeOrderAffectedItems.affectedItemMasterId, itemMasterId),
              )
              .limit(1)
          ).length > 0
        const foreign =
          (await findForeignBranchItems([branchId], { itemMasterId }, tx))
            .length > 0
        const draftId =
          row.changeType === 'added' &&
          !adopted &&
          !foreign &&
          row.currentItemId &&
          (await trackedByMain([row.currentItemId], tx)).size === 0
            ? row.currentItemId
            : null

        // Before anything writes: a refusal returns and the transaction
        // commits, so nothing may have been written by then.
        if (draftId) {
          const references =
            await CrossDesignReferenceService.releaseReferencesToDeletedItems(
              [draftId],
              tx,
            )
          const users = await usersOutside(branchId, [draftId], tx)
          if (references.length > 0 || users.length > 0) {
            return { references, users }
          }
        }

        // The holder's claim goes with the row, recorded as a cancellation: the
        // workspace's edits to this item are being discarded.
        await releaseBranchLocks(
          tx,
          {
            branchId,
            designId: branch.designId,
            itemMasterIds: [itemMasterId],
          },
          'checkout_cancelled',
        )
        await removeFilesOnSharedRows(branchId, userId, tx, itemMasterId)
        if (!foreign) await pointLinesAtMain({ branch, copy: row, userId, tx })
        await tx.delete(branchItems).where(eq(branchItems.id, row.id))

        if (draftId) {
          const [draft] = await tx
            .delete(items)
            .where(eq(items.id, draftId))
            .returning()
          if (draft) {
            await this.recordDraftDeleted(tx, draft, userId, branchId)
          }
        }
        return { references: [], users: [] }
      })

    if (referencesToDraft.length > 0) {
      throw await this.draftReferenceRefusal(referencesToDraft, userId, 'draft')
    }
    if (outside.length > 0) {
      throw await this.draftUsedRefusal(outside, userId, 'draft')
    }
  }

  /**
   * The refusal for discarding drafts that items outside the workspace have a
   * line to, raised like `draftReferenceRefusal` once the transaction is over.
   */
  private static async draftUsedRefusal(
    users: Array<typeof items.$inferSelect>,
    userId: string,
    discarding: 'workspace' | 'draft',
  ): Promise<ValidationError> {
    // Loaded here: the access checks import this module
    const { openableItems } = await import('../auth/access')
    const openable = await openableItems(userId, users)
    const usedBy = describeUsers(users, (user) => openable.has(user.id))
    return new ValidationError(
      (discarding === 'workspace'
        ? `This workspace cannot be deleted: a draft in it is used by ${usedBy}`
        : `This draft cannot be removed from the workspace: it is used by ${usedBy}`) +
        '. Take it out there first, or keep it by merging the workspace into a change order.',
    )
  }

  /**
   * The refusal for discarding drafts other designs still reference, raised
   * once the transaction that found the references is over. That transaction
   * wrote nothing, and naming the designs reads the caller's access scope on
   * the pool, which must not wait for a connection while a transaction still
   * holds one.
   *
   * `createReference` refuses a draft, so the reference was made before it
   * did, and no design's structure has shown it: a structure resolves a
   * reference on the source design's main, where a draft never was. So the
   * message does not send the owner to a Structure tab to remove it, and
   * names the way to keep the draft instead.
   */
  private static async draftReferenceRefusal(
    references: Array<CrossDesignReferenceToItem>,
    userId: string,
    discarding: 'workspace' | 'draft',
  ): Promise<ValidationError> {
    const drafts = await db
      .select({ itemNumber: items.itemNumber })
      .from(items)
      .where(
        inArray(
          items.id,
          references.map((row) => row.referencedItemId),
        ),
      )
      .orderBy(items.itemNumber)
    const list = new Intl.ListFormat('en', { type: 'conjunction' })
    const numbers = list.format(drafts.map((draft) => `'${draft.itemNumber}'`))
    const { designs: referencing } =
      await CrossDesignReferenceService.describeReferencingDesigns(
        references,
        userId,
      )

    const severalDrafts = drafts.length > 1
    const severalReferences = references.length > 1
    const consequence = `leave ${severalReferences ? 'those references' : 'that reference'} naming nothing`
    const remedy = `A reference to a draft is not shown in the referencing design's structure, so remove ${severalReferences ? 'them' : 'it'} through the cross-design references API — or keep the ${severalDrafts ? 'drafts' : 'draft'} by converting the workspace to a change order.`

    return new ValidationError(
      discarding === 'workspace'
        ? `This workspace cannot be deleted: ${severalDrafts ? `its drafts ${numbers} are` : `its draft ${numbers} is`} referenced by ${referencing}, and deleting the workspace would discard ${severalDrafts ? 'them' : 'it'} and ${consequence}. ${remedy}`
        : `${numbers} cannot be removed from this workspace: it is referenced by ${referencing}, and removing it would discard the draft and ${consequence}. ${remedy}`,
    )
  }

  /**
   * The end of a workspace-born draft, recorded in the transaction that
   * deletes it. Its birth was on the bus — `createOnBranch` emits
   * `item.created` — so without this a draft created and discarded on a
   * workspace would stay in every consumer's projection for good.
   */
  private static async recordDraftDeleted(
    tx: TransactionClient,
    draft: typeof items.$inferSelect,
    actorId: string,
    branchId: string,
  ): Promise<void> {
    await publishDomainEvent(tx, ITEM_DELETED, {
      actorId,
      subject: { id: draft.id, masterId: draft.masterId },
      context: { designId: draft.designId ?? undefined, branchId },
      payload: {
        itemId: draft.id,
        masterId: draft.masterId,
        itemType: draft.itemType,
        itemNumber: draft.itemNumber,
        name: draft.name,
        designId: draft.designId,
        revision: draft.revision,
        state: draft.state,
      },
    })
  }

  /**
   * Lock a branch (prevents further commits)
   * Used when ECO is submitted for approval
   */
  static async lockBranch(branchId: string) {
    const branch = await this.getById(branchId)
    if (!branch) {
      throw new NotFoundError('Branch', branchId, { operation: 'lock' })
    }

    if (branch.branchType === 'main') {
      throw new ValidationError('Cannot lock main branch')
    }

    await db
      .update(branches)
      .set({ isLocked: true })
      .where(eq(branches.id, branchId))
  }

  /**
   * Unlock a branch (allows commits again)
   * Used when ECO is rejected and needs rework
   */
  static async unlockBranch(branchId: string) {
    const branch = await this.getById(branchId)
    if (!branch) {
      throw new NotFoundError('Branch', branchId, { operation: 'unlock' })
    }

    await db
      .update(branches)
      .set({ isLocked: false })
      .where(eq(branches.id, branchId))
  }

  /**
   * Archive a branch on its own: the branch update route's `isArchived`.
   *
   * Every other archive ends a branch as part of ending what it belongs to —
   * a release, a cancellation, a deleted change order or workspace — and
   * releases the checkout locks still held on the branch in the transaction
   * that archives it, recording each release. The route called
   * `archiveBranch` alone, so every lock outlived its branch, still recorded
   * as held. They are released here as cancellations: nothing on a branch
   * archived this way is merged anywhere.
   *
   * A branch an open change order owns is refused. Archiving one left the
   * change order open on a branch that takes no more work, while its affected
   * items still listed the content there and its release still merged it. Its
   * branches end with the change order: cancelling it archives every one and
   * releases their locks. Open means its workflow has not completed, and a
   * change order with no workflow instance counts as open, as it does to the
   * scope gate.
   *
   * A branch already archived keeps its `archivedAt` and records no second
   * `branch.archived`; only the locks an earlier archive left on it are
   * released.
   */
  static async retireBranch(branchId: string, userId: string): Promise<void> {
    const branch = await this.getById(branchId)
    if (!branch) {
      throw new NotFoundError('Branch', branchId, { operation: 'retireBranch' })
    }
    if (branch.branchType === BRANCH_TYPES.main) {
      throw new ValidationError('Cannot archive main branch')
    }

    // On the pool, before the transaction opens: a workflow that completes
    // meanwhile only makes the archive allowable, and a completed one never
    // reopens.
    if (branch.changeOrderItemId) {
      const { LifecycleInstanceService } =
        await import('../lifecycles/LifecycleInstanceService')
      const instance = await LifecycleInstanceService.getInstanceByItemId(
        branch.changeOrderItemId,
      )
      if (!instance?.completedAt) {
        throw new ValidationError(
          `Cannot archive branch "${branch.name}": its change order is still open. Cancel the change order to archive its branches.`,
          undefined,
          {
            operation: 'retireBranch',
            branchId: branch.id,
            changeOrderItemId: branch.changeOrderItemId,
          },
        )
      }
    }

    await db.transaction(async (tx) => {
      // Held to the end, so a second retire racing this one waits and then
      // finds the branch archived rather than archiving it again
      await holdInOrder(tx, { tracking: eq(branchItems.branchId, branchId) })
      const current = await this.getByIdForUpdate(branchId, tx)
      if (!current) {
        throw new NotFoundError('Branch', branchId, {
          operation: 'retireBranch',
        })
      }

      await releaseBranchLocks(
        tx,
        { branchId, designId: current.designId },
        'checkout_cancelled',
      )
      if (!current.isArchived) {
        await this.archiveBranch(branchId, tx, userId)
      }
    })
  }

  /**
   * Archive a branch
   * Used after ECO is merged or workspace is abandoned
   */
  static async archiveBranch(
    branchId: string,
    tx?: TransactionClient,
    /**
     * Who archived it. Optional because the test call sites do not care, and
     * threaded from every caller that does: without it every archive — a user
     * cancelling their own change order, a user deleting their own workspace —
     * was attributed to the system, which is both wrong and unfalsifiable
     * after the fact.
     */
    actorId?: string,
    options: {
      /**
       * The branch ends by being released, and the release still has rows to
       * act on that the branch attached files to: it settles them itself.
       */
      keepFilesOnSharedRows?: boolean
    } = {},
  ) {
    // The archive and its event commit together — in the caller's
    // transaction when there is one (the release), otherwise in their own.
    await withTx(tx, async (client) => {
      const branch = (
        await client
          .select()
          .from(branches)
          .where(eq(branches.id, branchId))
          .limit(1)
      ).at(0)
      if (!branch) {
        throw new NotFoundError('Branch', branchId, { operation: 'archive' })
      }

      if (branch.branchType === 'main') {
        throw new ValidationError('Cannot archive main branch')
      }

      await client
        .update(branches)
        .set({
          isArchived: true,
          archivedAt: new Date(),
        })
        .where(eq(branches.id, branchId))
      if (!options.keepFilesOnSharedRows) {
        await removeFilesOnSharedRows(branchId, actorId ?? null, client)
      }

      await publishDomainEvent(client, BRANCH_ARCHIVED, {
        actorId: actorId ?? null,
        subject: { id: branch.id },
        context: { designId: branch.designId, branchId: branch.id },
        payload: {
          branchId: branch.id,
          designId: branch.designId,
          name: branch.name,
          branchType: branch.branchType,
          changeOrderItemId: branch.changeOrderItemId ?? null,
          baseCommitId: branch.baseCommitId ?? null,
        },
      })
    })
  }

  /**
   * Refuse a write to an archived branch.
   *
   * Archiving is how a branch ends — its change order released, was cancelled
   * or was deleted, its workspace was deleted, or someone archived it by hand
   * — and what is on it from then on is history: the record of what a release
   * merged, or of what a cancellation abandoned. `getBranchStatus` has always
   * called an archived branch uneditable; this is where the writers are held
   * to it, so the refusal is the same whichever of them asks. The checkout,
   * save, create, delete and working-copy writers ask before they read
   * anything else; `CommitService.create` asks again under the branch row
   * lock, which an archive landing in between has to wait for; the conflict
   * and structure writers that neither commit nor check out ask for
   * themselves; and `ItemEditPolicy` asks for an edit addressed to a row the
   * branch made rather than to the branch.
   *
   * It comes before a change order's scope gate, which cannot stand in for it:
   * that gate reads the owning change order's workflow, and a workspace, or a
   * branch whose change order was deleted, has none to read.
   *
   * Releasing a lock is deliberately not held to it. `checkin` and
   * `cancelCheckout` change no content and record no commit, and a lock can
   * outlive its branch — the branch update route archived without releasing
   * any until `retireBranch` — so refusing them would leave a holder's lock
   * on the item for good.
   */
  static assertNotArchived(
    branch: Pick<typeof branches.$inferSelect, 'id' | 'name' | 'isArchived'>,
    operation: string,
  ): void {
    if (branch.isArchived) {
      throw new ValidationError(
        `Branch "${branch.name}" is archived and accepts no further changes`,
        undefined,
        { operation, branchId: branch.id },
      )
    }
  }

  /**
   * List branches by design
   */
  static async listByDesign(designId: string, filters?: BranchFilters) {
    const conditions = [eq(branches.designId, designId)]

    if (filters?.branchType) {
      conditions.push(eq(branches.branchType, filters.branchType))
    }
    if (!filters?.includeArchived) {
      conditions.push(eq(branches.isArchived, false))
    }

    const result = await db
      .select()
      .from(branches)
      .where(and(...conditions))
      .orderBy(desc(branches.createdAt))

    // Apply pagination
    const offset = filters?.offset || 0
    const limit = filters?.limit || 100
    return result.slice(offset, offset + limit)
  }

  /**
   * List workspace branches by user (with design info)
   */
  static async listByUser(userId: string) {
    return db
      .select({
        id: branches.id,
        name: branches.name,
        branchType: branches.branchType,
        designId: branches.designId,
        designName: designs.name,
        createdAt: branches.createdAt,
        isLocked: branches.isLocked,
        isArchived: branches.isArchived,
        ownerId: branches.ownerId,
      })
      .from(branches)
      .innerJoin(designs, eq(branches.designId, designs.id))
      .where(
        and(
          eq(branches.ownerId, userId),
          eq(branches.branchType, 'workspace'),
          eq(branches.isArchived, false),
        ),
      )
      .orderBy(desc(branches.createdAt))
  }

  /**
   * List workspace branches for a user on a specific design
   */
  static async listUserWorkspacesForDesign(designId: string, userId: string) {
    return db
      .select()
      .from(branches)
      .where(
        and(
          eq(branches.designId, designId),
          eq(branches.ownerId, userId),
          eq(branches.branchType, 'workspace'),
          eq(branches.isArchived, false),
        ),
      )
      .orderBy(desc(branches.createdAt))
  }

  /**
   * List all ECO branches for a change order (across products)
   */
  static async listByChangeOrder(changeOrderItemId: string) {
    return db
      .select()
      .from(branches)
      .where(
        and(
          eq(branches.changeOrderItemId, changeOrderItemId),
          eq(branches.branchType, 'eco'),
          eq(branches.isArchived, false),
        ),
      )
      .orderBy(desc(branches.createdAt))
  }

  /**
   * Internal: Create a branch with all options
   */
  private static async createBranch(
    data: {
      designId: string
      name: string
      branchType: Exclude<BranchType, typeof BRANCH_TYPES.main>
      changeOrderItemId?: string
      sourceTagId?: string
      ownerId?: string
      baseCommitId?: string
      userId: string
    },
    outerTx?: TransactionClient,
  ) {
    // Get the design to verify it exists and get default branch
    const design = await DesignService.getById(data.designId, outerTx)
    if (!design) {
      throw new NotFoundError('Design', data.designId, {
        operation: 'createBranch',
      })
    }

    // Get the main branch to use its HEAD as base commit
    const mainBranch = await DesignService.getDefaultBranch(
      data.designId,
      outerTx,
    )
    if (!mainBranch) {
      throw new ValidationError('Design has no main branch')
    }

    const baseCommitId = data.baseCommitId || mainBranch.headCommitId

    // Repeatable read applies only when this opens the transaction itself;
    // inside a caller's transaction it becomes a savepoint at the caller's
    // isolation level, which is the best a nested write can get.
    return withTx(
      outerTx,
      async (tx) => {
        // 1. Create the branch
        const branch = takeFirst(
          await tx
            .insert(branches)
            .values({
              designId: data.designId,
              name: data.name,
              branchType: data.branchType,
              headCommitId: baseCommitId,
              baseCommitId: baseCommitId,
              changeOrderItemId: data.changeOrderItemId,
              ownerId: data.ownerId,
              sourceTagId: data.sourceTagId,
              createdBy: data.userId,
            })
            .returning(),
        )

        await publishDomainEvent(tx, BRANCH_CREATED, {
          actorId: data.userId,
          subject: { id: branch.id },
          context: { designId: branch.designId, branchId: branch.id },
          payload: {
            branchId: branch.id,
            designId: branch.designId,
            name: branch.name,
            branchType: branch.branchType,
            changeOrderItemId: branch.changeOrderItemId ?? null,
            baseCommitId: branch.baseCommitId ?? null,
          },
        })

        // 2. Note: branchItems are created lazily when items are first checked out
        // This avoids copying all items upfront for large designs

        return branch
      },
      { isolationLevel: 'repeatable read' },
    )
  }

  /**
   * Update branch HEAD commit
   * Called after creating a new commit
   */
  static async updateHead(branchId: string, commitId: string) {
    const branch = await this.getById(branchId)
    if (!branch) {
      throw new NotFoundError('Branch', branchId, { operation: 'updateHead' })
    }

    if (branch.isLocked) {
      throw new ValidationError('Cannot update HEAD of a locked branch')
    }

    await db
      .update(branches)
      .set({ headCommitId: commitId })
      .where(eq(branches.id, branchId))
  }

  /**
   * Check if a branch is locked
   */
  static async isLocked(branchId: string): Promise<boolean> {
    const branch = await this.getById(branchId)
    return branch?.isLocked ?? false
  }

  // ============================================================================
  // Branch Protection Methods
  // ============================================================================

  /**
   * Check if main branch is protected (has any released items).
   * Main branch becomes protected after the first release.
   * This determines whether the design is in pre-release or post-release phase.
   *
   * "Released" is resolved from each item type's lifecycle — the states a
   * `release` or `revise` action produces — rather than from the literal string
   * 'Released'. This is the one-way gate the whole ECO-as-branch model rests
   * on, and keying it to one lifecycle's choice of display name meant a design
   * whose parts used a lifecycle with a differently-named released state never
   * became protected: released items stayed directly editable on main forever.
   */
  static async isMainBranchProtected(
    designId: string,
    tx?: TransactionClient,
  ): Promise<boolean> {
    const releasedStates = await this.getReleasedStateIds(designId, tx)
    if (releasedStates.length === 0) return false

    const releasedItems = await (tx ?? db)
      .select({ id: items.id })
      .from(items)
      .where(
        and(
          eq(items.designId, designId),
          inArray(items.state, releasedStates),
          notDeleted(),
        ),
      )
      .limit(1)

    return releasedItems.length > 0
  }

  /**
   * Which writes a protected main refuses for this design: its program's
   * `branchProtectionScope` setting.
   *
   * `design` — the default, and the only behaviour before the setting
   * existed — for a design outside any program, a program that never chose,
   * or a stored value this build does not recognise. The per-item verdict
   * built on it is `canEditOnMain` (`items/branch-protection.ts`).
   */
  static async getBranchProtectionScope(
    designId: string,
    tx?: TransactionClient,
  ): Promise<BranchProtectionScope> {
    const row = await (tx ?? db)
      .select({ settings: programs.settings })
      .from(designs)
      .innerJoin(programs, eq(designs.programId, programs.id))
      .where(eq(designs.id, designId))
      .limit(1)
      .then((rows) => rows.at(0))
    return branchProtectionScopeOf(row?.settings)
  }

  /**
   * The state IDs that count as "released" for the item types present in a
   * design: whatever each type's lifecycle produces for `release` and for a
   * `revise`'s new version.
   *
   * A type whose lifecycle defines neither action (Free lifecycles)
   * contributes nothing: its items never count as released, so they never
   * protect main. Every item type has a lifecycle, so there is no literal
   * fallback left.
   */
  private static async getReleasedStateIds(
    designId: string,
    tx?: TransactionClient,
  ): Promise<Array<string>> {
    const { LifecycleService } = await import('./LifecycleService')

    const presentTypes = await (tx ?? db)
      .selectDistinct({ itemType: items.itemType })
      .from(items)
      .where(and(eq(items.designId, designId), notDeleted()))

    // The whole released FAMILY, not just the release targets: a design whose
    // released items have all been obsoleted or superseded has released
    // history to protect, but no current row left in a release-target state —
    // keying on the targets alone silently unprotected main for it.
    const states = new Set<string>()
    for (const { itemType } of presentTypes) {
      for (const state of await LifecycleService.getReleasedFamilyStates(
        itemType,
      )) {
        states.add(state)
      }
    }

    return [...states]
  }

  /**
   * Get branch protection status with detailed information.
   * Returns whether the branch is protected, why, and if it's editable.
   *
   * For main, `isProtected` / `isEditable` keep their v1 meaning under either
   * scope: main is under change control, so not *everything* on it is
   * editable. `branchProtectionScope` (additive) says what that means — under
   * `released-items` the answer is per item, from
   * `GET /items/:id/edit-context`, and new items may be created on main.
   */
  static async getBranchStatus(branchId: string): Promise<{
    branchId: string
    branchType: string
    isProtected: boolean
    protectionReason: 'has-released-items' | 'locked' | 'archived' | null
    isEditable: boolean
    branchProtectionScope: BranchProtectionScope
  }> {
    const branch = await this.getById(branchId)
    if (!branch) {
      throw new NotFoundError('Branch', branchId, {
        operation: 'getBranchStatus',
      })
    }

    const branchProtectionScope = await this.getBranchProtectionScope(
      branch.designId,
    )

    // Archived branches are never editable
    if (branch.isArchived) {
      return {
        branchId,
        branchType: branch.branchType,
        isProtected: true,
        protectionReason: 'archived',
        isEditable: false,
        branchProtectionScope,
      }
    }

    // Locked branches are protected
    if (branch.isLocked) {
      return {
        branchId,
        branchType: branch.branchType,
        isProtected: true,
        protectionReason: 'locked',
        isEditable: false,
        branchProtectionScope,
      }
    }

    // Main branch protection depends on released items
    if (branch.branchType === 'main') {
      const summary = await getMainProtectionSummary(branch.designId)
      return {
        branchId,
        branchType: branch.branchType,
        isProtected: summary.isProtected,
        protectionReason: summary.isProtected ? 'has-released-items' : null,
        isEditable: summary.everyItemEditable,
        branchProtectionScope,
      }
    }

    // ECO and workspace branches are always editable (unless locked/archived)
    return {
      branchId,
      branchType: branch.branchType,
      isProtected: false,
      protectionReason: null,
      isEditable: true,
      branchProtectionScope,
    }
  }

  /**
   * Get available branch types for a design based on protection status.
   * Workspace branches are available in both phases for private development.
   * ECO branches are always available for formal change management.
   * Release branches are only available post-release (to tag baselines).
   *
   * `canEditMainDirectly` keeps its v1 meaning — every item on main may be
   * edited directly — so it is false once main is protected, under either
   * scope. What a `released-items` design allows on main is carried by the
   * additive fields: `canCreateOnMain` for new items, and per item the
   * edit-context's `isMainProtected`.
   */
  static async getAvailableBranchTypes(designId: string): Promise<{
    phase: 'pre-release' | 'post-release'
    canEditMainDirectly: boolean
    canCreateOnMain: boolean
    branchProtectionScope: BranchProtectionScope
    availableBranchTypes: Array<'eco' | 'workspace' | 'release'>
  }> {
    const summary = await getMainProtectionSummary(designId)
    const isProtected = summary.isProtected

    return {
      phase: isProtected ? 'post-release' : 'pre-release',
      canEditMainDirectly: summary.everyItemEditable,
      canCreateOnMain: summary.canCreateOnMain,
      branchProtectionScope: summary.scope,
      availableBranchTypes: isProtected
        ? [
            BRANCH_TYPES.changeOrder,
            BRANCH_TYPES.workspace,
            BRANCH_TYPES.release,
          ]
        : [BRANCH_TYPES.changeOrder, BRANCH_TYPES.workspace], // Pre-release: workspace for private work, ECO for formal changes
    }
  }

  /**
   * Get the main branch for a design
   */
  static async getMainBranch(designId: string, tx?: TransactionClient) {
    return DesignService.getDefaultBranch(designId, tx)
  }
}
