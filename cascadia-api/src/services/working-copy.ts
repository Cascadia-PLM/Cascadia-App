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
  asc,
  eq,
  inArray,
  isNotNull,
  isNull,
  ne,
  not,
  notExists,
  or,
} from 'drizzle-orm'
import { alias } from 'drizzle-orm/pg-core'
import { THUMBNAIL_FILE_CATEGORY } from '@cascadia/commons/vault/file-categories'
import { BRANCH_TYPES } from '@cascadia/commons/versioning/branch-types'
import { db } from '../db'
import { notDeleted, notWorkingRevision } from '../db/filters'
import { withSerializableRetry } from '../db/retry'
import {
  branchItems,
  branches,
  changeOrderAffectedItems,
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
import { releaseBranchLocks } from './checkout-locks'
import { followDrafts } from './first-release'
import { linesOf } from './item-structure'
import { planLineMerge } from './line-merge'
import { pointLinesAtMain } from './line-targets'
import { mainVersions } from './main-version'
import { contentOf, fieldsThatDiffer } from './version-content'
import type { TransactionClient } from '../db'

type ItemRow = typeof items.$inferSelect
type FileRow = typeof vaultFiles.$inferSelect
type AnnotationRow = typeof vaultFileAnnotations.$inferSelect
type BranchItemRow = typeof branchItems.$inferSelect

/** Values per query, well under Postgres's 65,535 bind parameters. */
const LOOKUP_CHUNK = 10_000

/** The change types under which a branch row names a row of the branch's own. */
const OWN_ROW: Array<'added' | 'modified'> = ['added', 'modified']

const ownRow = alias(branchItems, 'own_row')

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

/**
 * What a file row says, the marks people put on it included, whichever version
 * of the item it hangs under.
 */
const fileFacts = (file: FileRow, marks: Array<AnnotationRow>): string =>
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
    marks
      .filter((mark) => mark.fileId === file.id)
      // A copy is cut with its original's dates, and an edit moves them
      .map(({ id: _id, fileId: _fileId, itemId: _itemId, ...mark }) =>
        JSON.stringify(mark),
      )
      .sort(),
  ])

/**
 * Whether the branch's copy carries the files of the version it was cut from,
 * as main shows them. One checked out on the copy is being worked on, so it
 * counts as a difference.
 */
async function carriesSameFiles(
  copyId: string,
  baseId: string,
  tx?: TransactionClient,
): Promise<boolean> {
  const rows = await (tx ?? db)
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
  if (files.length === 0) return true
  const marks = await (tx ?? db)
    .select()
    .from(vaultFileAnnotations)
    .where(
      inArray(
        vaultFileAnnotations.fileId,
        files.map((file) => file.id),
      ),
    )
  const factsOf = (itemId: string) =>
    files
      .filter((file) => file.itemId === itemId)
      .map((file) => fileFacts(file, marks))
      .sort()
      .join('\n')
  return (
    !files.some((file) => file.itemId === copyId && file.isCheckedOut) &&
    factsOf(copyId) === factsOf(baseId)
  )
}

/**
 * Whether anything else names the copy: a change order's scope, an issue,
 * another design, an item made from it, or a line of an item that is not the
 * branch's own. It is not taken away from under them. The branch's own lines
 * name main's version instead (`pointLinesAtMain`).
 */
async function isNamedElsewhere(
  itemId: string,
  branchId: string,
  tx?: TransactionClient,
): Promise<boolean> {
  const client = tx ?? db
  const named = await Promise.all([
    client
      .select({ id: itemRelationships.id })
      .from(itemRelationships)
      .leftJoin(
        branchItems,
        and(
          eq(branchItems.currentItemId, itemRelationships.sourceId),
          eq(branchItems.branchId, branchId),
        ),
      )
      .where(
        and(eq(itemRelationships.targetId, itemId), isNull(branchItems.id)),
      )
      .limit(1),
    client
      .select({ id: changeOrderAffectedItems.id })
      .from(changeOrderAffectedItems)
      .where(eq(changeOrderAffectedItems.affectedItemId, itemId))
      .limit(1),
    client
      .select({ id: issueAffectedItems.id })
      .from(issueAffectedItems)
      .where(eq(issueAffectedItems.affectedItemId, itemId))
      .limit(1),
    client
      .select({ id: designCrossReferences.id })
      .from(designCrossReferences)
      .where(eq(designCrossReferences.referencedItemId, itemId))
      .limit(1),
    client
      .select({ id: items.id })
      .from(items)
      .where(and(eq(items.usageOf, itemId), ne(items.id, itemId)))
      .limit(1),
  ])
  return named.some((rows) => rows.length > 0)
}

/**
 * Which of these branch rows hold a copy cut for an item's first release: the
 * version it was cut from has no revision. Another change order may have given
 * it one since, on that very row, and then the scope of this one still says
 * what was asked for.
 *
 * `needed` says whether a release has a use for the copy: the change order
 * lists the item, and main still holds the draft it was cut from.
 */
async function copiesForFirstRelease(
  rows: Array<BranchItemRow>,
  tx?: TransactionClient,
): Promise<Map<string, { needed: boolean }>> {
  const found = new Map<string, { needed: boolean }>()
  const copies = rows.filter(
    ({ changeType, currentItemId, baseItemId }) =>
      changeType === 'modified' && currentItemId !== baseItemId,
  )
  for (let i = 0; i < copies.length; i += LOOKUP_CHUNK) {
    const chunk = copies.slice(i, i + LOOKUP_CHUNK)
    const cut = await (tx ?? db)
      .select({
        id: branchItems.id,
        scopeRow: changeOrderAffectedItems.id,
        revision: items.revision,
        isCurrent: items.isCurrent,
      })
      .from(branchItems)
      .innerJoin(branches, eq(branches.id, branchItems.branchId))
      .innerJoin(items, eq(items.id, branchItems.baseItemId))
      .leftJoin(
        changeOrderAffectedItems,
        and(
          eq(
            changeOrderAffectedItems.changeOrderId,
            branches.changeOrderItemId,
          ),
          eq(
            changeOrderAffectedItems.affectedItemMasterId,
            branchItems.itemMasterId,
          ),
        ),
      )
      .where(
        and(
          inArray(
            branchItems.id,
            chunk.map((row) => row.id),
          ),
          notDeleted(),
          or(
            not(notWorkingRevision()),
            eq(changeOrderAffectedItems.changeAction, 'release'),
          ),
        ),
      )
    for (const { id, scopeRow, revision, isCurrent } of cut) {
      found.set(id, {
        needed:
          scopeRow !== null &&
          isCurrent === true &&
          RevisionService.isWorkingRevision(revision),
      })
    }
  }
  return found
}

/**
 * Which of these branch rows hold a copy cut for an item's first release that
 * says nothing the version it was cut from does not say: fields, lines, links,
 * files, and a Software item's source, its uncommitted draft included.
 *
 * Compared with the functions a release compares versions with, so what counts
 * as a change here is what would be released as one. A copy of a released
 * version is never reported: it was cut to become the next revision, which
 * somebody asked for by name.
 *
 * `unneeded` narrows it to those a release would only stumble over: nobody put
 * the item in scope, or main has released it meanwhile. Opening an item is no
 * change to it, so the release takes them off first
 * (`withdrawUnneededCopies`), and what tells of a release beforehand leaves
 * them out.
 */
export async function untouchedCopies(
  rows: Array<BranchItemRow>,
  { tx, unneeded }: { tx?: TransactionClient; unneeded?: boolean } = {},
): Promise<Set<string>> {
  const candidates = await copiesForFirstRelease(rows, tx)
  const untouched = new Set<string>()
  for (const { id, branchId, currentItemId, baseItemId } of rows) {
    const candidate = candidates.get(id)
    if (!candidate || (unneeded && candidate.needed)) continue
    if (
      currentItemId &&
      baseItemId &&
      (await saysTheSame(currentItemId, baseItemId, tx)) &&
      !(await isNamedElsewhere(currentItemId, branchId, tx))
    ) {
      untouched.add(id)
    }
  }
  return untouched
}

async function saysTheSame(
  copyId: string,
  baseId: string,
  tx?: TransactionClient,
): Promise<boolean> {
  const versions = await (tx ?? db)
    .select()
    .from(items)
    .where(inArray(items.id, [copyId, baseId]))
  const copy = versions.find((version) => version.id === copyId)
  const base = versions.find((version) => version.id === baseId)
  if (!copy || !base || copy.state !== (await workingStateOf(base)))
    return false

  const content = await contentOf(versions, tx)
  const ours = content.get(copyId)!
  const mains = content.get(baseId)!
  if (fieldsThatDiffer(mains, ours).length > 0) return false
  // Nor does a comparison look at what was recorded about the version. Where
  // only the copy holds such a record, it would go with the copy.
  if (
    fieldsThatDiffer(mains, ours, { withDerived: true }).some(
      (field) =>
        (ours[field] ?? null) !== null && (mains[field] ?? null) === null,
    )
  )
    return false
  // Nor at source somebody saved and did not commit. Main's own is still there
  // when the copy goes.
  if (ours.draftManifestId && ours.draftManifestId !== mains.draftManifestId)
    return false

  const lines = await linesOf([copyId, baseId], tx)
  const copyLines = lines.get(copyId) ?? []
  const differing = planLineMerge({
    base: copyLines,
    ours: copyLines,
    theirs: lines.get(baseId) ?? [],
  })
  if (differing.length > 0) return false

  return carriesSameFiles(copyId, baseId, tx)
}

/**
 * Take a copy nobody changed off its branch again: the branch answers with
 * main's row from then on, and nothing holds main any more. Answers whether it
 * did; a copy somebody changed stays. The caller holds the branch row's lock.
 */
export async function withdrawUntouchedCopy(
  row: BranchItemRow,
  designId: string,
  userId: string,
  tx: TransactionClient,
): Promise<boolean> {
  const successors = new Map<string, string>()
  if (!(await takeOffBranch(row, designId, userId, successors, tx)))
    return false
  await followDrafts(tx, { successors, userId })
  return true
}

/**
 * The part of a withdrawal that is done copy by copy. Whatever else came to
 * name the copy while it stood, a work order for one, names main's version
 * with the lines: `successors` collects which that is, for the caller to have
 * them all followed at once.
 *
 * The copy's own row is locked before it is compared, which waits for whoever
 * is adding a line to it.
 */
async function takeOffBranch(
  row: BranchItemRow,
  designId: string,
  userId: string,
  successors: Map<string, string>,
  tx: TransactionClient,
): Promise<boolean> {
  if (!row.currentItemId) return false
  await tx
    .select({ id: items.id })
    .from(items)
    .where(eq(items.id, row.currentItemId))
    .for('update')
  if (!(await untouchedCopies([row], { tx })).has(row.id)) return false

  const branch = { id: row.branchId, designId }
  await pointLinesAtMain({ branch, copy: row, sameContent: true, userId, tx })
  const { itemMasterId, currentItemId, baseItemId } = row
  const onMain = await mainVersions(designId, [itemMasterId], tx)
  const successor = onMain.get(itemMasterId)?.id ?? baseItemId
  if (successor) successors.set(currentItemId, successor)
  await removeFilesOnSharedRows(row.branchId, userId, tx, row.itemMasterId)
  await tx.delete(branchItems).where(eq(branchItems.id, row.id))
  await retireRow(row.currentItemId, userId, tx)
  return true
}

/**
 * Take the copies a release has no use for off a branch, before it begins
 * (`untouchedCopies`). A checkout of one is checked in, as the release does
 * with the others.
 */
export async function withdrawUnneededCopies(
  branch: { branchId: string; designId: string },
  userId: string,
): Promise<void> {
  await withSerializableRetry(
    () =>
      db.transaction(async (tx) => {
        const rows = await tx
          .select()
          .from(branchItems)
          .where(
            and(
              eq(branchItems.branchId, branch.branchId),
              eq(branchItems.changeType, 'modified'),
            ),
          )
          .orderBy(asc(branchItems.id))
          .for('update')
        const unneeded = await untouchedCopies(rows, { tx, unneeded: true })
        const successors = new Map<string, string>()
        for (const row of rows) {
          if (!unneeded.has(row.id)) continue
          const { itemMasterId } = row
          await releaseBranchLocks(
            tx,
            { ...branch, itemMasterIds: [itemMasterId] },
            'checked_in',
          )
          await takeOffBranch(row, branch.designId, userId, successors, tx)
        }
        await followDrafts(tx, { successors, userId })
      }),
    3,
    ['40001', '40P01'],
  )
}

/** A file a branch attached to a row it does not own. */
export interface FileOnSharedRow {
  id: string
  fileName: string
  /** The row it is on. */
  item: Pick<ItemRow, 'id' | 'masterId' | 'itemNumber' | 'designId'>
  /** Neither an older version of a file nor a preview made from one. */
  isShown: boolean
  /** The branch has a version of the item as well, or deletes the item. */
  isSuperseded: boolean
}

/**
 * What a branch attached to rows it does not own.
 *
 * A file uploaded on a branch carries the branch's id, and belongs to the
 * branch's version of the item. Where an item had no version of its own, the
 * file sat on main's row. It is there until the same change order releases that
 * row; a version cut for the branch later has a copy of it.
 *
 * Files on the branch's own rows are not among them, and neither are those of a
 * type edited in place, whose other edits are on main as well.
 */
export async function filesOnSharedRows(
  branchId: string,
  tx?: TransactionClient,
  itemMasterId?: string,
): Promise<Array<FileOnSharedRow>> {
  const client = tx ?? db
  const attached = await client
    .select({
      id: vaultFiles.id,
      fileName: vaultFiles.originalFileName,
      fileCategory: vaultFiles.fileCategory,
      isLatestVersion: vaultFiles.isLatestVersion,
      changeType: branchItems.changeType,
      itemType: items.itemType,
      item: {
        id: items.id,
        masterId: items.masterId,
        itemNumber: items.itemNumber,
        designId: items.designId,
      },
    })
    .from(vaultFiles)
    .innerJoin(items, eq(items.id, vaultFiles.itemId))
    .innerJoin(branches, eq(branches.id, vaultFiles.branchId))
    .leftJoin(
      branchItems,
      and(
        eq(branchItems.branchId, vaultFiles.branchId),
        eq(branchItems.itemMasterId, items.masterId),
      ),
    )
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
          client
            .select({ id: ownRow.id })
            .from(ownRow)
            .where(
              and(
                eq(ownRow.branchId, branchId),
                eq(ownRow.currentItemId, items.id),
                inArray(ownRow.changeType, OWN_ROW),
              ),
            ),
        ),
      ),
    )
    .orderBy(asc(items.itemNumber), asc(vaultFiles.originalFileName))
  const found: Array<FileOnSharedRow> = []
  for (const { id, fileName, item, ...row } of attached) {
    if (await isBranchProtectionExempt(row.itemType)) continue
    found.push({
      id,
      fileName,
      item,
      isShown:
        row.isLatestVersion && row.fileCategory !== THUMBNAIL_FILE_CATEGORY,
      isSuperseded: row.changeType !== null,
    })
  }
  return found
}

/**
 * What there is to say of files a release would neither publish nor find on a
 * version of the branch's own, a sentence for each item. An older version or a
 * preview goes where its file goes, and is not named.
 */
export function describeFilesLeftBehind(
  files: Array<FileOnSharedRow>,
): Array<{ message: string; designIds: Array<string | null> }> {
  const byItem = new Map<string, Array<FileOnSharedRow>>()
  for (const file of files) {
    if (!file.isShown || file.isSuperseded) continue
    byItem.set(file.item.id, [...(byItem.get(file.item.id) ?? []), file])
  }
  return [...byItem.values()].map((ofItem) => {
    const { itemNumber, designId } = ofItem[0]!.item
    const names = ofItem.map(({ fileName }) => `"${fileName}"`).join(', ')
    const it = ofItem.length > 1 ? 'them' : 'it'
    return {
      message:
        `${names} ${ofItem.length > 1 ? 'were' : 'was'} attached to ${itemNumber} on this change order, which does not release that version of the item. ` +
        `Check the item out here again to keep ${it}, or to delete ${it} there. Taking the item off the change order drops ${it} as well`,
      designIds: [designId],
    }
  })
}

/**
 * Take away what a branch attached to rows it does not own.
 *
 * Asked whenever a branch gives an item up or ends. The files would stay listed
 * on main's row, with nobody able to delete them.
 */
export async function removeFilesOnSharedRows(
  branchId: string,
  userId: string | null,
  tx: TransactionClient,
  itemMasterId?: string,
): Promise<void> {
  const attached = await filesOnSharedRows(branchId, tx, itemMasterId)
  await removeFiles(attached, userId, tx)
}

/**
 * The same at the end of a release, for the items the branch had a version of:
 * that version took the files along, and what is still on main's row is left
 * over from before. A release removes no other file (`assertNoFileLeftBehind`).
 */
export async function removeSupersededFiles(
  branchId: string,
  userId: string,
  tx: TransactionClient,
): Promise<void> {
  const attached = await filesOnSharedRows(branchId, tx)
  await removeFiles(
    attached.filter((file) => file.isSuperseded),
    userId,
    tx,
  )
}

async function removeFiles(
  files: Array<FileOnSharedRow>,
  userId: string | null,
  tx: TransactionClient,
): Promise<void> {
  if (files.length === 0) return
  await tx
    .update(vaultFiles)
    .set({ deletedAt: new Date(), deletedBy: userId })
    .where(
      inArray(
        vaultFiles.id,
        files.map((file) => file.id),
      ),
    )
}
