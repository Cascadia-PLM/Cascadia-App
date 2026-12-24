// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Cascadia PLM LLC

/**
 * A branch's own row of an item: what every place that makes one, or takes one
 * away again, has to do besides.
 *
 * On a branch that is not main nobody writes to a row main also holds, so an
 * item gets a row of its own there the moment it is checked out or brought
 * into scope. All of a branch's rows carry the branch's one working revision,
 * and an item number can carry that only once in a design. The copy itself is
 * cut by `ChangeOrderService.createRevisionWorkingCopy`.
 */

import {
  and,
  eq,
  inArray,
  isNotNull,
  isNull,
  ne,
  notExists,
  or,
} from 'drizzle-orm'
import { BRANCH_TYPES } from '@cascadia/commons/versioning/branch-types'
import { notDeleted } from '../db/filters'
import {
  branchItems,
  branches,
  designCrossReferences,
  issueAffectedItems,
  itemRelationships,
  items,
  vaultFileAnnotations,
  vaultFiles,
} from '../db/schema'
import { isBranchProtectionExempt } from '../items/branch-protection'
import { LifecycleService } from './LifecycleService'
import { RevisionService } from './RevisionService'
import { linesOf } from './item-structure'
import { planLineMerge } from './line-merge'
import { contentOf, fieldsThatDiffer } from './version-content'
import type { TransactionClient } from '../db'

type ItemRow = typeof items.$inferSelect
type FileRow = typeof vaultFiles.$inferSelect
type BranchItemRow = typeof branchItems.$inferSelect

/** The change types under which a branch row names a row of the branch's own. */
const OWN_ROW: Array<'added' | 'modified'> = ['added', 'modified']

/**
 * The state a branch's copy of this version starts in. A version the lifecycle
 * revises from starts over at the initial state, and so does one that was
 * superseded while the branch still shared it. Every other keeps its own: what
 * has not been released goes on from where it stands.
 */
export async function workingStateOf(
  item: Pick<ItemRow, 'itemType' | 'state'>,
): Promise<string> {
  const { revisableFrom, supersededState } =
    await LifecycleService.resolveActionStates(item.itemType)
  return item.state === revisableFrom || item.state === supersededState
    ? LifecycleService.getInitialStateId(item.itemType)
    : item.state
}

/**
 * Give up a row no branch works on any more: it is marked deleted, and stands
 * under a working revision of its own from then on.
 */
async function retireRow(
  itemId: string,
  userId: string,
  tx: TransactionClient,
): Promise<void> {
  await tx
    .update(items)
    .set({
      // The shape of a branch's working revision, taken from the row's own id
      revision: RevisionService.getWorkingRevision(itemId),
      isCurrent: false,
      isDeleted: true,
      deletedAt: new Date(),
      deletedBy: userId,
    })
    .where(eq(items.id, itemId))
}

/**
 * Make the branch's working revision free for this item number, before a row is
 * written under it.
 *
 * An item taken off a branch leaves its row behind, because the branch's
 * commits name it. While that row kept the branch's working revision, neither
 * the item nor a new one of the same number could come back: the insert broke
 * the unique key on number and revision. So whoever is about to write a row
 * asks here first, and a row the branch no longer tracks as a change gives the
 * revision up. Whose item it was does not matter: the left-over may be another
 * item of the same number.
 *
 * A row that went to another branch with its changes, a workspace's merged into
 * a change order, is no left-over. It gives the revision up and stays.
 *
 * Asked where the revision is needed rather than where an item is taken off,
 * which covers the rows databases already hold. A row the branch does track
 * keeps its revision, and the caller's insert is refused as a number given out.
 */
export async function freeWorkingRevision(
  branchId: string,
  item: Pick<ItemRow, 'itemNumber' | 'itemType'> & {
    designId?: string | null
  },
  userId: string,
  tx: TransactionClient,
): Promise<void> {
  if (!item.designId) return
  const found = await tx
    .select({ id: items.id, trackedBy: branchItems.branchId })
    .from(items)
    .leftJoin(
      branchItems,
      and(
        eq(branchItems.currentItemId, items.id),
        isNotNull(branchItems.changeType),
      ),
    )
    .where(
      and(
        eq(items.designId, item.designId),
        eq(items.itemNumber, item.itemNumber),
        eq(items.itemType, item.itemType),
        eq(items.revision, RevisionService.getWorkingRevision(branchId)),
      ),
    )
  for (const { id, trackedBy } of found) {
    if (trackedBy === null) await retireRow(id, userId, tx)
    else if (trackedBy !== branchId) {
      await tx
        .update(items)
        .set({ revision: RevisionService.getWorkingRevision(id) })
        .where(eq(items.id, id))
    }
  }
}

/** What a file row says, whichever version of the item it hangs under. */
const fileFacts = (file: FileRow): string =>
  JSON.stringify([
    // A copy shares its original's path, and every write of bytes gets a new one
    file.storagePath,
    file.fileVersion,
    file.originalFileName,
    file.applicability,
    file.fileCategory,
    file.categorySource,
    file.isPrimaryModel ?? false,
    file.isItemThumbnail,
  ])

/**
 * Whether the branch's copy carries the files of the version it was cut from,
 * as main shows them. One checked out on the copy is being worked on, so it
 * counts as a difference.
 */
async function carriesSameFiles(
  copyId: string,
  baseId: string,
  tx: TransactionClient,
): Promise<boolean> {
  const rows = await tx
    .select({ file: vaultFiles })
    .from(vaultFiles)
    .leftJoin(branches, eq(vaultFiles.branchId, branches.id))
    .where(
      and(
        eq(vaultFiles.isLatestVersion, true),
        isNull(vaultFiles.deletedAt),
        or(
          eq(vaultFiles.itemId, copyId),
          and(
            eq(vaultFiles.itemId, baseId),
            or(
              isNull(vaultFiles.branchId),
              eq(branches.branchType, BRANCH_TYPES.main),
            ),
          ),
        ),
      ),
    )
  const files = rows.map(({ file }) => file)
  const factsOf = (itemId: string) =>
    files
      .filter((file) => file.itemId === itemId)
      .map(fileFacts)
      .sort()
      .join('\n')
  return (
    !files.some((file) => file.itemId === copyId && file.isCheckedOut) &&
    factsOf(copyId) === factsOf(baseId)
  )
}

/**
 * Whether anything else names the copy: another item's line, an issue, another
 * design, an item made from it, or a remark on one of its files. It is not
 * taken away from under them.
 */
async function isNamedElsewhere(
  itemId: string,
  tx: TransactionClient,
): Promise<boolean> {
  const named = await Promise.all([
    tx
      .select({ id: itemRelationships.id })
      .from(itemRelationships)
      .where(eq(itemRelationships.targetId, itemId))
      .limit(1),
    tx
      .select({ id: issueAffectedItems.id })
      .from(issueAffectedItems)
      .where(eq(issueAffectedItems.affectedItemId, itemId))
      .limit(1),
    tx
      .select({ id: designCrossReferences.id })
      .from(designCrossReferences)
      .where(eq(designCrossReferences.referencedItemId, itemId))
      .limit(1),
    tx
      .select({ id: items.id })
      .from(items)
      .where(and(eq(items.usageOf, itemId), ne(items.id, itemId)))
      .limit(1),
    tx
      .select({ id: vaultFileAnnotations.id })
      .from(vaultFileAnnotations)
      .where(eq(vaultFileAnnotations.itemId, itemId))
      .limit(1),
  ])
  return named.some((rows) => rows.length > 0)
}

/**
 * Whether this is a branch's copy of an item nobody has ever released, and
 * says nothing the item on main does not say: fields, lines, links, files, and
 * a Software item's source, its uncommitted draft included.
 *
 * Compared with the functions a release compares versions with, so what counts
 * as a change here is what would be released as one. A copy of a released
 * version is never reported: it was cut to become the next revision, which
 * somebody asked for by name.
 */
export async function isUntouchedCopy(
  row: BranchItemRow,
  tx: TransactionClient,
): Promise<boolean> {
  const { currentItemId: copyId, baseItemId: baseId } = row
  if (row.changeType !== 'modified' || !copyId || !baseId || copyId === baseId)
    return false

  const versions = await tx
    .select()
    .from(items)
    .where(inArray(items.id, [copyId, baseId]))
  const copy = versions.find((version) => version.id === copyId)
  const base = versions.find((version) => version.id === baseId)
  if (!copy || !base || base.isDeleted) return false
  if (await LifecycleService.isReleasedFamilyState(base.itemType, base.state))
    return false
  if (copy.state !== (await workingStateOf(base))) return false

  const content = await contentOf(versions, tx)
  const ours = content.get(copyId)!
  const mains = content.get(baseId)!
  if (fieldsThatDiffer(mains, ours).length > 0) return false
  // Editor state that no comparison of released content looks at
  if ((ours.draftManifestId ?? null) !== (mains.draftManifestId ?? null))
    return false

  const lines = await linesOf([copyId, baseId], tx)
  const copyLines = lines.get(copyId) ?? []
  const differing = planLineMerge({
    base: copyLines,
    ours: copyLines,
    theirs: lines.get(baseId) ?? [],
  })
  if (differing.length > 0) return false

  return (
    (await carriesSameFiles(copyId, baseId, tx)) &&
    !(await isNamedElsewhere(copyId, tx))
  )
}

/**
 * Take a copy nobody changed off its branch again: the branch answers with
 * main's row from then on, and nothing holds main any more. Answers whether it
 * did; a copy somebody changed stays.
 *
 * The caller holds the branch row's lock. The copy's own row is locked before
 * it is compared, which waits for whoever is adding a line to it.
 */
export async function withdrawUntouchedCopy(
  row: BranchItemRow,
  userId: string,
  tx: TransactionClient,
): Promise<boolean> {
  if (!row.currentItemId) return false
  await tx
    .select({ id: items.id })
    .from(items)
    .where(eq(items.id, row.currentItemId))
    .for('update')
  if (!(await isUntouchedCopy(row, tx))) return false

  await removeFilesOnSharedRows(row.branchId, userId, tx, row.itemMasterId)
  await tx.delete(branchItems).where(eq(branchItems.id, row.id))
  await retireRow(row.currentItemId, userId, tx)
  return true
}

/**
 * Take away what a branch attached to rows it does not own.
 *
 * A file uploaded on a branch carries the branch's id, and belongs to the
 * branch's version of the item. Where an item had no version of its own, the
 * file sat on main's row, and stayed there when the item was given up or its
 * change order ended: listed on the item with nobody able to delete it.
 *
 * Asked whenever a branch gives an item up or ends. Files on the branch's own
 * rows stay with them, and so do those of a type edited in place, whose other
 * edits stay on main as well.
 */
export async function removeFilesOnSharedRows(
  branchId: string,
  userId: string | null,
  tx: TransactionClient,
  itemMasterId?: string,
): Promise<void> {
  const attached = await tx
    .select({ id: vaultFiles.id, itemType: items.itemType })
    .from(vaultFiles)
    .innerJoin(items, eq(items.id, vaultFiles.itemId))
    .innerJoin(branches, eq(branches.id, vaultFiles.branchId))
    .where(
      and(
        eq(vaultFiles.branchId, branchId),
        // What is attached on main is main's own
        ne(branches.branchType, BRANCH_TYPES.main),
        isNull(vaultFiles.deletedAt),
        itemMasterId ? eq(items.masterId, itemMasterId) : undefined,
        notDeleted(),
        ne(items.revision, RevisionService.getWorkingRevision(branchId)),
        notExists(
          tx
            .select({ id: branchItems.id })
            .from(branchItems)
            .where(
              and(
                eq(branchItems.branchId, branchId),
                eq(branchItems.currentItemId, items.id),
                inArray(branchItems.changeType, OWN_ROW),
              ),
            ),
        ),
      ),
    )
  const removed: Array<string> = []
  for (const { id, itemType } of attached) {
    if (!(await isBranchProtectionExempt(itemType))) removed.push(id)
  }
  if (removed.length === 0) return
  await tx
    .update(vaultFiles)
    .set({ deletedAt: new Date(), deletedBy: userId })
    .where(inArray(vaultFiles.id, removed))
}
