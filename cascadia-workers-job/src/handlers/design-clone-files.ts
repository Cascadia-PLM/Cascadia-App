// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Cascadia PLM LLC

/**
 * The files of a cloned design: which the clone gets, and what stands in it
 * for a file its source names.
 */

import { and, eq, inArray, isNull } from 'drizzle-orm'
import { currentVersionOf } from '@cascadia/commons/vault/file-provenance'
import { db } from '@cascadia/api/db'
import { items } from '@cascadia/api/db/schema/items'
import { vaultFiles } from '@cascadia/api/db/schema/vault'
import { FileService } from '@cascadia/api/vault/services/FileService'
import { fileKey } from '@cascadia/api/vault/services/file-merge'
import { copyFileStructuresForRows } from '@cascadia/api/vault/services/file-structure-copy'
import type { TransactionClient } from '@cascadia/api/db'
import type { FileProvenanceRow } from '@cascadia/commons/vault/file-provenance'

type ItemRow = typeof items.$inferSelect
type FileRow = typeof vaultFiles.$inferSelect

/** The files a clone gets. */
export interface FilePlan {
  /** What main shows on each source item: the current version of each file. */
  byItem: ReadonlyMap<string, Array<FileRow>>
  /**
   * The copy's id, by the id of its source file. Whoever names a file names one
   * version of it: an earlier one, or the one on a revision that has been
   * replaced. Those lead to the copy of the file as it is now.
   */
  copyIds: ReadonlyMap<string, string>
}

const keyOf = (file: Pick<FileRow, 'originalFileName' | 'applicability'>) =>
  fileKey(file.originalFileName, file.applicability)

export async function planFiles(
  sourceItems: ReadonlyArray<Pick<ItemRow, 'id' | 'masterId'>>,
): Promise<FilePlan> {
  // An upload on a change order can be on main's own row, and is not main's yet
  const current = await FileService.filesVisibleOn(
    await db
      .select()
      .from(vaultFiles)
      .where(
        and(
          inArray(
            vaultFiles.itemId,
            sourceItems.map((item) => item.id),
          ),
          eq(vaultFiles.isLatestVersion, true),
          isNull(vaultFiles.deletedAt),
        ),
      ),
    null,
    db,
  )
  const byItem = new Map<string, Array<FileRow>>()
  for (const file of current) {
    byItem.set(file.itemId, [...(byItem.get(file.itemId) ?? []), file])
  }
  const copyIds = new Map<string, string>(
    current.map((file) => [file.id, crypto.randomUUID()]),
  )

  const versions = await db
    .select({
      masterId: items.masterId,
      file: {
        id: vaultFiles.id,
        itemId: vaultFiles.itemId,
        fileName: vaultFiles.fileName,
        originalFileName: vaultFiles.originalFileName,
        fileVersion: vaultFiles.fileVersion,
        uploadedAt: vaultFiles.uploadedAt,
        applicability: vaultFiles.applicability,
        isLatestVersion: vaultFiles.isLatestVersion,
      },
      storagePath: vaultFiles.storagePath,
      deletedAt: vaultFiles.deletedAt,
    })
    .from(vaultFiles)
    .innerJoin(items, eq(items.id, vaultFiles.itemId))
    .where(
      inArray(
        items.masterId,
        sourceItems.map((item) => item.masterId),
      ),
    )
  const versionsOf = new Map<string, typeof versions>()
  for (const version of versions) {
    const { masterId } = version
    versionsOf.set(masterId, [...(versionsOf.get(masterId) ?? []), version])
  }
  const onMain = new Map(sourceItems.map((item) => [item.masterId, item.id]))
  for (const { masterId, file, storagePath, deletedAt } of versions) {
    const itemId = onMain.get(masterId)!
    if (deletedAt || copyIds.has(file.id)) continue
    const candidates = byItem.get(itemId) ?? []
    // Two files can be stored under one name: whatever is not ASCII in it is
    // an underscore there. The bytes tell a file a revision was given, and the
    // name it was uploaded with tells one that was checked in.
    const carriedOver = candidates.find(
      (candidate) => candidate.storagePath === storagePath,
    )
    // An upload takes the place of the file of its name, and is at version 1
    // again: when a release puts it there, or once that file was deleted
    const tookItsPlace = (other: (typeof versions)[number]['file']) =>
      other.uploadedAt > file.uploadedAt &&
      keyOf(other) === keyOf(file) &&
      (other.itemId !== file.itemId || !file.isLatestVersion)
    // What stood beside it is another file, and no later version of this one,
    // also if this one has been deleted since. And since every file starts at
    // version 1, so is one the item had by another name, or for other
    // executions, at this version. A copy of this one is none of them.
    const others = versionsOf
      .get(masterId)!
      .filter(
        ({ file: other, storagePath: path }) =>
          path !== storagePath &&
          (other.fileVersion <= file.fileVersion ||
            (file.isLatestVersion && other.itemId === file.itemId)) &&
          !tookItsPlace(other),
      )
    const later = candidates.filter(
      (candidate) =>
        // A revision starts with the files of the one before, at the same
        // version. On one item a later version has a higher number.
        (tookItsPlace(candidate) ||
          (file.itemId === itemId
            ? candidate.fileVersion > file.fileVersion
            : candidate.fileVersion >= file.fileVersion)) &&
        !others.some(
          (other) =>
            (other.storagePath === candidate.storagePath &&
              other.file.itemId === file.itemId) ||
            (keyOf(other.file) === keyOf(candidate) &&
              keyOf(other.file) !== keyOf(file)),
        ),
    )
    const named = later.filter(
      (candidate) => candidate.originalFileName === file.originalFileName,
    )
    const now =
      carriedOver ??
      currentVersionOf<FileProvenanceRow>(named.length > 0 ? named : later, {
        ...file,
        itemId,
        isLatestVersion: false,
      })
    if (now) copyIds.set(file.id, copyIds.get(now.id)!)
  }
  return { byItem, copyIds }
}

/**
 * Give a clone's item the files of its source, at version 1. The whole row
 * goes, so that a column added to it does too; what is named here is what
 * belongs to the source alone. Who uploaded a file, and when, stays: listings
 * go by it, and nobody uploaded it again. The bytes are shared.
 */
export async function copyFiles(
  tx: TransactionClient,
  { byItem, copyIds }: FilePlan,
  sourceItemId: string,
  usageId: string,
): Promise<number> {
  const sourceFiles = byItem.get(sourceItemId) ?? []
  if (sourceFiles.length === 0) return 0

  const isCurrent = new Set(sourceFiles.map((file) => file.id))
  // One statement: a model names its preview, wherever that stands in the list
  await tx.insert(vaultFiles).values(
    sourceFiles.map((file) => {
      const {
        thumbnailFileId: preview,
        derivativeSourceFileId: madeFrom,
        derivativeSourceFileVersion: madeFromVersion,
      } = file
      const madeFromCopy = madeFrom && copyIds.get(madeFrom)
      return {
        ...file,
        id: copyIds.get(file.id)!,
        itemId: usageId,
        branchId: null,
        fileVersion: 1,
        isCheckedOut: false,
        checkedOutBy: null,
        checkedOutAt: null,
        thumbnailFileId: preview && copyIds.get(preview),
        // A source that is not copied keeps its id, so that the chain still
        // reaches a row, as in `FileService.copyFilesToItem`
        derivativeSourceFileId: madeFromCopy ?? madeFrom,
        // The copy of the source is its version 1. Made from an earlier one,
        // the file was made from a version the clone does not have.
        derivativeSourceFileVersion: !madeFromCopy
          ? madeFromVersion
          : madeFrom && isCurrent.has(madeFrom)
            ? 1
            : null,
      }
    }),
  )
  await copyFileStructuresForRows({
    pairs: sourceFiles.map((file) => ({
      sourceFileId: file.id,
      targetFileId: copyIds.get(file.id)!,
    })),
    oldToNew: copyIds,
    tx,
  })
  return sourceFiles.length
}
