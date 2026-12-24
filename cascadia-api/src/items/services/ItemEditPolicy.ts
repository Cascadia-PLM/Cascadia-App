// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Cascadia PLM LLC

import { and, asc, eq, inArray, isNotNull } from 'drizzle-orm'
import { BRANCH_TYPES } from '@cascadia/commons/versioning/branch-types'
import { db } from '../../db'
import { branchItems, branches, items, users } from '../../db/schema'
import {
  BranchProtectionError,
  ItemCheckoutRequiredError,
  ResourceLockedError,
  ValidationError,
} from '../../errors'
import { BranchService } from '../../services/BranchService'
import { trackedByMain } from '../../services/main-version'
import { RevisionService } from '../../services/RevisionService'
import { canEditOnMain, isBranchProtectionExempt } from '../branch-protection'
import type { MainEditRefusal } from '../branch-protection'

/** The refusals that are main's protection, which an administrator may waive. */
const MAIN_PROTECTION: ReadonlySet<MainEditRefusal> = new Set([
  'design-protected',
  'item-released',
  'beneath-released-item',
])

/**
 * Who may edit an item's content right now.
 *
 * This is authorization and concurrency control, not versioning: it answers
 * "is this caller allowed to mutate this item at this moment", from branch
 * protection (may this item on main be edited directly? — `canEditOnMain`),
 * branch state (is the ECO locked for approval?), and the checkout recorded in
 * `branch_items.checkedOutBy` (does this caller hold the lock?).
 *
 * It lived in `ItemVersioningFacade` until the two concerns were separated —
 * the versioning half is about resolving an item at a point in history, this
 * half is about permission to change it. They share only the branch tables.
 *
 * **Internal to `ItemService`.** Nothing else references this class and it is
 * not re-exported from any barrel — `ItemService` re-exports the same public
 * API, and every call site in the codebase goes through it, which is what
 * `docs/architecture` and CLAUDE.md's service table both point callers at.
 * Keep it that way: importing this directly would give the same operations two
 * entry points and turn a private split into a public one.
 *
 * Invariants are covered in `CheckoutService.test.ts` ("edit-lock enforcement"),
 * driven through `ItemService.update` / `.addRelationship` rather than against
 * this class, so the tests survive moves like this one.
 */
export class ItemEditPolicy {
  /**
   * Get branch information for an item if it's tracked on a non-main branch.
   * Returns null if the item is not on any ECO/workspace branch.
   *
   * Several branches can track one row: main's, for a type that is edited in
   * place, or for an item checked out before a checkout made a copy. A caller
   * that knows the branch it works on names it, and that branch's row answers.
   * Otherwise the reader's own checkout comes first, then somebody else's: a
   * colleague's checkout on another change order is no answer to whether the
   * reader may go on with their own.
   *
   * `changeType` is null while the branch has nothing of its own: its row is
   * main's. A row main tracks is main's whatever the branch recorded, so it
   * reads as null as well.
   *
   * @param itemId - The item ID to check
   * @param reader - Who asks, and on which branch, as far as it is known
   * @returns Branch info or null if not on a branch
   */
  static async getItemBranchInfo(
    itemId: string,
    reader: { branchId?: string | null; userId?: string } = {},
  ): Promise<{
    branchId: string
    branchName: string
    branchType: string
    isLocked: boolean
    checkedOutBy: string | null
    changeType: string | null
  } | null> {
    // After a merge the released item is referenced by BOTH the main branch's
    // tracking row and the ECO branch it came from, so `limit(1)` on its own
    // returned whichever the planner happened to pick. When that was the ECO
    // row, the caller treated a released item on main as an editable working
    // copy and updated it in place - no new version, no change tracking, and
    // invisible to the merge. Filtering to non-main branches makes the answer
    // deterministic and, for a released item, correctly nothing to edit.
    const result = await db
      .select({
        branchId: branches.id,
        branchName: branches.name,
        branchType: branches.branchType,
        isLocked: branches.isLocked,
        checkedOutBy: branchItems.checkedOutBy,
        changeType: branchItems.changeType,
      })
      .from(branchItems)
      .innerJoin(branches, eq(branchItems.branchId, branches.id))
      .where(
        and(
          eq(branchItems.currentItemId, itemId),
          inArray(branches.branchType, [
            BRANCH_TYPES.changeOrder,
            BRANCH_TYPES.workspace,
          ]),
          eq(branches.isArchived, false),
        ),
      )
      .orderBy(asc(branches.id))

    const branchInfo =
      result.find((row) => row.branchId === reader.branchId) ??
      result.find(
        (row) => reader.userId && row.checkedOutBy === reader.userId,
      ) ??
      result.find((row) => row.checkedOutBy) ??
      result.at(0)
    if (!branchInfo) {
      return null
    }
    const isMains =
      (branchInfo.changeType === 'added' ||
        branchInfo.changeType === 'modified') &&
      (await trackedByMain([itemId])).size > 0

    return {
      branchId: branchInfo.branchId,
      branchName: branchInfo.branchName,
      branchType: branchInfo.branchType,
      isLocked: branchInfo.isLocked ?? false,
      checkedOutBy: branchInfo.checkedOutBy,
      changeType: isMains ? null : branchInfo.changeType,
    }
  }

  /**
   * The archived branch a row is unmerged content of, if any.
   *
   * `getItemBranchInfo` ignores archived branches, and has to: a release
   * promotes its working copies onto main in place, and the merged branch
   * still tracks the rows it promoted. So a tracking row on an archived branch
   * proves nothing on its own — a plain checkout, and a delete of an item the
   * branch did not track, point at main's own row too. The row is the
   * branch's only when the branch changed it (added it, or cut it from some
   * other base) and it still carries a working revision, which only a merge
   * replaces.
   */
  private static async findArchivedOwner(itemId: string): Promise<{
    id: string
    name: string
    isArchived: boolean | null
  } | null> {
    const tracking = await db
      .select({
        id: branches.id,
        name: branches.name,
        isArchived: branches.isArchived,
        changeType: branchItems.changeType,
        baseItemId: branchItems.baseItemId,
        revision: items.revision,
      })
      .from(branchItems)
      .innerJoin(branches, eq(branchItems.branchId, branches.id))
      .innerJoin(items, eq(branchItems.currentItemId, items.id))
      .where(
        and(
          eq(branchItems.currentItemId, itemId),
          inArray(branches.branchType, [
            BRANCH_TYPES.changeOrder,
            BRANCH_TYPES.workspace,
          ]),
          eq(branches.isArchived, true),
          isNotNull(branchItems.changeType),
        ),
      )

    const owner = tracking.find(
      (row) =>
        RevisionService.isWorkingRevision(row.revision) &&
        (row.changeType === 'added' || row.baseItemId !== itemId),
    )
    return owner
      ? { id: owner.id, name: owner.name, isArchived: owner.isArchived }
      : null
  }

  /**
   * Enforce the edit-lock policy on an item content mutation (field updates,
   * relationship changes, work-instruction content). The checkout recorded in
   * branch_items.checkedOutBy is the server-side counterpart of the UI's Edit
   * button — mutations are rejected unless the caller may edit right now:
   *
   * - Working copy on an ECO/workspace branch: the branch must be unlocked and
   *   the caller must HOLD the checkout (exclusive lock, traditional PLM).
   * - Main's row, tracked by such a branch as unchanged: never written there,
   *   whatever its state, because what a branch changes is not on main until it
   *   is released. A checkout gives the branch a row of its own, so only one
   *   taken before it did so is refused, and checking the item out again makes
   *   the row. Types outside branch protection are edited in place.
   * - An item the branch deletes: not editable there.
   * - Main context: `canEditOnMain` must allow the item (the design is
   *   unreleased, the type is exempt, or — under the `released-items` scope —
   *   the item is neither released nor beneath a released item in main's
   *   BOM), and nobody else may hold a checkout on the item's main-branch
   *   row. Holding no lock is allowed here so programmatic flows keep
   *   working; a lock taken via the Edit button still excludes other users.
   * - Working copy an archived branch left behind: never editable, whoever
   *   asks — the branch is history (ValidationError).
   * - ChangeOrders and design-less items (Tool-pattern types) are exempt.
   *
   * Returns the branch info (as from getItemBranchInfo) so callers can reuse
   * it without a second lookup.
   */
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
      /**
       * Allow edits while the branch row still points at the shared base
       * version (changeType null). Set by ItemService.update, which reroutes
       * such edits through saveChanges, where the working copy is made, and
       * by ItemService.delete, which refuses them for a reason of its own.
       * Structural edits (relationships, files, WI content) cannot reroute,
       * so for them a shared base is rejected outright.
       */
      allowSharedBase?: boolean
      /** The branch the caller works on, where it knows. */
      branchId?: string | null
      /**
       * An administrator said to write on a protected main. It waives that
       * protection and nothing else: a branch's own rules, and a checkout
       * somebody else holds, refuse as ever.
       */
      bypassBranchProtection?: boolean
    },
  ): Promise<{
    branchId: string
    branchName: string
    branchType: string
    isLocked: boolean
    checkedOutBy: string | null
    changeType: string | null
  } | null> {
    if (!item.designId || item.itemType === 'ChangeOrder') {
      return null
    }

    const identifier = item.itemNumber || item.id
    const branchInfo = await this.getItemBranchInfo(item.id, {
      branchId: options?.branchId,
      userId,
    })

    if (branchInfo) {
      if (branchInfo.isLocked) {
        throw new BranchProtectionError(
          `Cannot modify item: Branch "${branchInfo.branchName}" is locked (ECO submitted for approval)`,
          { operation: 'requireContentEditable', itemId: item.id },
        )
      }
      if (branchInfo.changeType === 'deleted') {
        throw new ValidationError(
          `Item '${identifier}' is marked for deletion on "${branchInfo.branchName}", and cannot be edited there. Take it off that branch to undo the deletion.`,
        )
      }
      if (branchInfo.checkedOutBy === userId) {
        if (
          !options?.allowSharedBase &&
          branchInfo.changeType === null &&
          !(await isBranchProtectionExempt(item.itemType))
        ) {
          throw new ValidationError(
            `Item '${identifier}' has no version of its own on "${branchInfo.branchName}" yet. Check it out there again, then make the change.`,
          )
        }
        return branchInfo
      }
      if (branchInfo.checkedOutBy) {
        throw new ResourceLockedError(
          identifier,
          `checked out by ${await this.lookupUserLabel(branchInfo.checkedOutBy)}`,
          { operation: 'requireContentEditable', itemId: item.id },
        )
      }
      throw new ItemCheckoutRequiredError(identifier, {
        operation: 'requireContentEditable',
        itemId: item.id,
        branchId: branchInfo.branchId,
        branchName: branchInfo.branchName,
      })
    }

    // No live branch claims the row, but that does not make it main's. A row
    // an archived branch made and never merged — a cancelled change order's
    // working copy, a draft left on a deleted workspace — is on no branch
    // anyone may still edit, and not on main at all. Main's rules let an
    // exempt type, or anything in a design with nothing released yet, edit it
    // in place, and recorded the edit as a commit on main.
    const archivedOwner = await this.findArchivedOwner(item.id)
    if (archivedOwner) {
      BranchService.assertNotArchived(archivedOwner, 'requireContentEditable')
    }

    // Main context — respects branch protection, then mutual exclusion.
    // Exempt types (work instructions) pass the protection gate but still
    // honour another user's checkout below. The row's own state is checked as
    // well as main's resolution of its master: a stale released row is no
    // more editable than the current one.
    const onMain = await canEditOnMain({
      designId: item.designId,
      itemType: item.itemType,
      masterId: item.masterId,
      state: item.state ?? null,
    })
    const waived =
      options?.bypassBranchProtection &&
      onMain.refusal &&
      MAIN_PROTECTION.has(onMain.refusal)
    if (!onMain.allowed && !waived) {
      throw new BranchProtectionError(
        `Cannot modify item directly: ${onMain.reason}`,
        {
          operation: 'requireContentEditable',
          itemId: item.id,
          refusal: onMain.refusal,
        },
      )
    }

    const mainBranch = await BranchService.getMainBranch(item.designId)
    if (mainBranch) {
      const [mainRow] = await db
        .select({ checkedOutBy: branchItems.checkedOutBy })
        .from(branchItems)
        .where(
          and(
            eq(branchItems.branchId, mainBranch.id),
            eq(branchItems.itemMasterId, item.masterId),
          ),
        )
        .limit(1)

      if (mainRow?.checkedOutBy && mainRow.checkedOutBy !== userId) {
        throw new ResourceLockedError(
          identifier,
          `checked out by ${await this.lookupUserLabel(mainRow.checkedOutBy)}`,
          { operation: 'requireContentEditable', itemId: item.id },
        )
      }
    }

    return null
  }

  private static async lookupUserLabel(userId: string): Promise<string> {
    const [holder] = await db
      .select({ name: users.name, email: users.email })
      .from(users)
      .where(eq(users.id, userId))
      .limit(1)
    return holder?.name || holder?.email || 'another user'
  }
}
