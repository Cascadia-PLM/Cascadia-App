// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Cascadia PLM LLC

/**
 * Which of an item's generated meshes a new conversion replaces.
 *
 * Every conversion writes new rows, so the meshes of the one before have to
 * stop being current or the item collects one GLB and one STL per check-in.
 * They are demoted, never deleted, and the new row continues their version
 * number so that `FileService.listFileVersions` reads as one history.
 *
 * **A mesh is matched by provenance, never by its name alone.** It has to name
 * a converter (`derivativeConverter`: no upload and no check-in writes one, so
 * a mesh a person supplied never matches) and a source that is a version of
 * the file being converted. Nothing ties the versions of a file together but
 * their item and name, so where that is ambiguous, two current files of one
 * name for instance, the mesh is left alone.
 *
 * **Only within the version context the conversion writes to.** Before a change
 * order has its own version of an item, its files sit on main's row, told
 * apart by `branchId` alone. Main keeps its mesh there. The change order's
 * first one starts at version 1, which is also how a release recognises an
 * upload that takes over the name of a file main has
 * (`FileService.promoteFilesToMain`).
 */

import { and, eq, inArray } from 'drizzle-orm'
import { branches, items, jobs, vaultFiles } from '@cascadia/api/db/schema'
import type { TransactionClient } from '@cascadia/api/db'

const fileColumns = {
  id: vaultFiles.id,
  itemId: vaultFiles.itemId,
  masterId: items.masterId,
  branchId: vaultFiles.branchId,
  branchType: branches.branchType,
  fileName: vaultFiles.fileName,
  fileVersion: vaultFiles.fileVersion,
  isLatestVersion: vaultFiles.isLatestVersion,
  isPrimaryModel: vaultFiles.isPrimaryModel,
  applicability: vaultFiles.applicability,
  storagePath: vaultFiles.storagePath,
  uploadedAt: vaultFiles.uploadedAt,
  deletedAt: vaultFiles.deletedAt,
  derivativeSourceFileId: vaultFiles.derivativeSourceFileId,
  derivativeSourceFileVersion: vaultFiles.derivativeSourceFileVersion,
  derivativeConverter: vaultFiles.derivativeConverter,
}

type FileRow = Awaited<ReturnType<typeof filesOf>>[number]

/** Every file row of these items, history and deleted ones included. */
function filesOf(tx: TransactionClient, itemIds: Array<string>) {
  return tx
    .select(fileColumns)
    .from(vaultFiles)
    .innerJoin(items, eq(items.id, vaultFiles.itemId))
    .leftJoin(branches, eq(branches.id, vaultFiles.branchId))
    .where(inArray(vaultFiles.itemId, itemIds))
}

/** The version context of a row; null is main, whether tagged or not. */
const contextOf = (row: {
  branchId: string | null
  branchType: string | null
}) => (row.branchType === 'main' ? null : row.branchId)

const scopeKey = (applicability: unknown) =>
  JSON.stringify(applicability ?? null)

/** The current version of the file a row is a version of; null if unclear. */
function headOf(files: Array<FileRow>, row: FileRow): FileRow | null {
  if (row.isLatestVersion) return row
  const heads = files.filter(
    (file) =>
      file.isLatestVersion &&
      file.itemId === row.itemId &&
      contextOf(file) === contextOf(row) &&
      file.fileName.toLowerCase() === row.fileName.toLowerCase(),
  )
  const live = heads.filter((file) => file.deletedAt === null)
  const candidates = live.length > 0 ? live : heads
  const sameScope = candidates.filter(
    (file) => scopeKey(file.applicability) === scopeKey(row.applicability),
  )
  const [head, ...others] = sameScope.length > 0 ? sameScope : candidates
  return head && others.length === 0 ? head : null
}

/** The job a converter's output belongs to, from `cad-output/<jobId>/…`. */
function jobIdOf(storagePath: string): string | null {
  return (
    /^cad-output[\\/]([0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12})[\\/]/i.exec(
      storagePath,
    )?.[1] ?? null
  )
}

/** What a mesh was made from, seen from the file now being converted. */
type SourceRelation = 'unrelated' | 'earlier' | 'same-version' | 'later'

function relateSource(
  mesh: FileRow,
  source: FileRow,
  files: Array<FileRow>,
): SourceRelation {
  const recorded = files.find((file) => file.id === mesh.derivativeSourceFileId)
  if (!recorded) return 'unrelated'

  let made: FileRow | undefined = recorded
  if (recorded.itemId !== source.itemId) {
    // Output kept on another item still names the source's row on an earlier
    // version of its item. A copy shares its `storagePath` with its original,
    // and a new item version is given a copy of each file's current version.
    const ownCopy = (row: FileRow | null) =>
      files.find(
        (file) =>
          file.itemId === source.itemId &&
          file.storagePath === row?.storagePath,
      )
    made = ownCopy(recorded) ?? ownCopy(headOf(files, recorded))
    if (!made) return 'unrelated'
  }

  if (made.id === source.id) {
    // A copied mesh is linked to the copy of the source's current version,
    // while the recorded version still says which one it was made from.
    return mesh.derivativeSourceFileVersion === source.fileVersion
      ? 'same-version'
      : 'earlier'
  }
  if (contextOf(made) !== contextOf(source)) return 'unrelated'
  const head = headOf(files, source)
  if (!head || headOf(files, made)?.id !== head.id) return 'unrelated'

  // Not by version number alone: a file that replaced another at a release
  // started again at 1.
  if (source.isLatestVersion || made.deletedAt) return 'earlier'
  if (made.isLatestVersion) return 'later'
  const uploaded = made.uploadedAt.getTime() - source.uploadedAt.getTime()
  return (uploaded || made.fileVersion - source.fileVersion) > 0
    ? 'later'
    : 'earlier'
}

/** Where a generated mesh goes in its item's history. */
export interface MeshPlacement {
  fileVersion: number
  /** False when a newer conversion has finished already. */
  isCurrent: boolean
  /** The meshes that stopped being current. */
  supersededIds: Array<string>
  /** Whether the new mesh is to be its item's primary model. */
  isPrimaryModel: boolean
}

/**
 * Make room for a mesh about to be inserted: demote the ones it replaces and
 * say what its own row is to be.
 *
 * It replaces every mesh made from an earlier version of its source, in any
 * format, because all of those show a shape the part no longer has. Of its
 * source's own version it replaces only the same output of an earlier job, so
 * the GLB and the STL of one conversion stand side by side.
 *
 * A mesh somebody has checked out stays as it is, and both are current until
 * it is checked in.
 *
 * The caller holds the item's row lock, and inserts in the same transaction.
 */
export async function supersedeEarlierMeshes(
  tx: TransactionClient,
  mesh: {
    itemId: string
    branchId: string | null
    fileName: string
    storagePath: string
    sourceFileId: string
    applicability: unknown
    /** Take over as primary model whatever is primary now. */
    makePrimary: boolean
  },
): Promise<MeshPlacement> {
  const branch = mesh.branchId
    ? (
        await tx
          .select({ branchId: branches.id, branchType: branches.branchType })
          .from(branches)
          .where(eq(branches.id, mesh.branchId))
      ).at(0)
    : undefined
  const context = branch ? contextOf(branch) : mesh.branchId

  const source = (
    await tx
      .select({ itemId: vaultFiles.itemId, masterId: items.masterId })
      .from(vaultFiles)
      .innerJoin(items, eq(items.id, vaultFiles.itemId))
      .where(eq(vaultFiles.id, mesh.sourceFileId))
  ).at(0)
  const files = await filesOf(tx, [
    ...new Set([mesh.itemId, ...(source ? [source.itemId] : [])]),
  ])
  const here = files.filter(
    (file) =>
      file.itemId === mesh.itemId &&
      file.deletedAt === null &&
      contextOf(file) === context,
  )
  const generated = here.filter((file) => file.derivativeConverter !== null)

  // Sources on other versions of the source's item, for output kept elsewhere.
  const known = new Set(files.map((file) => file.id))
  const elsewhere = generated.flatMap(({ derivativeSourceFileId: id }) =>
    id && !known.has(id) ? [id] : [],
  )
  if (source && elsewhere.length > 0) {
    const otherVersions = await tx
      .selectDistinct({ itemId: vaultFiles.itemId })
      .from(vaultFiles)
      .innerJoin(items, eq(items.id, vaultFiles.itemId))
      .where(
        and(
          inArray(vaultFiles.id, elsewhere),
          eq(items.masterId, source.masterId),
        ),
      )
    if (otherVersions.length > 0) {
      files.push(
        ...(await filesOf(
          tx,
          otherVersions.map((row) => row.itemId),
        )),
      )
    }
  }

  const sourceRow = files.find((file) => file.id === mesh.sourceFileId)
  const related = sourceRow
    ? generated.map((file) => ({
        file,
        relation: relateSource(file, sourceRow, files),
      }))
    : []
  const repeats = related.filter(
    ({ file, relation }) =>
      relation === 'same-version' && file.fileName === mesh.fileName,
  )
  const requestedLater = await jobsRequestedAfter(
    tx,
    mesh.storagePath,
    repeats.map(({ file }) => file.storagePath),
  )

  const isCurrent = !(
    related.some(({ relation }) => relation === 'later') ||
    repeats.some(({ file }) => requestedLater.has(file.storagePath))
  )
  const fileVersion =
    1 +
    Math.max(
      0,
      ...here
        .filter((file) => file.fileName === mesh.fileName)
        .map((file) => file.fileVersion),
    )
  if (!isCurrent) {
    return {
      fileVersion,
      isCurrent,
      supersededIds: [],
      isPrimaryModel: false,
    }
  }

  const replaced = [
    ...related.filter(({ relation }) => relation === 'earlier'),
    ...repeats,
  ]
    .map(({ file }) => file.id)
    .sort()
  const superseded =
    replaced.length > 0
      ? await tx
          .update(vaultFiles)
          .set({ isLatestVersion: false })
          .where(
            and(
              inArray(vaultFiles.id, replaced),
              eq(vaultFiles.isLatestVersion, true),
              // Here and not only in the read above: a checkout does not wait
              // for the item's lock.
              eq(vaultFiles.isCheckedOut, false),
            ),
          )
          .returning({
            id: vaultFiles.id,
            isPrimaryModel: vaultFiles.isPrimaryModel,
          })
      : []

  const isPrimaryModel =
    mesh.makePrimary || superseded.some((file) => file.isPrimaryModel)
  if (isPrimaryModel) {
    // As `FileService.setPrimaryModel` does, but in this context only: main
    // keeps its primary model while a change order converts its own.
    const primary = here.filter(
      (file) =>
        file.isPrimaryModel &&
        scopeKey(file.applicability) === scopeKey(mesh.applicability),
    )
    if (primary.length > 0) {
      await tx
        .update(vaultFiles)
        .set({ isPrimaryModel: false })
        .where(
          inArray(
            vaultFiles.id,
            primary.map((file) => file.id),
          ),
        )
    }
  }

  return {
    fileVersion,
    isCurrent,
    supersededIds: superseded.map((file) => file.id),
    isPrimaryModel,
  }
}

/**
 * Those of these outputs whose conversion was requested after this one's. By
 * request and not by finish: an attempt that failed is retried after the
 * conversions behind it. A job that has been pruned is an old one.
 */
async function jobsRequestedAfter(
  tx: TransactionClient,
  storagePath: string,
  others: Array<string>,
): Promise<ReadonlySet<string>> {
  const ownId = jobIdOf(storagePath)
  const ids = others.flatMap((path) => jobIdOf(path) ?? [])
  if (!ownId || ids.length === 0) return new Set()
  const requested = new Map(
    (
      await tx
        .select({ id: jobs.id, createdAt: jobs.createdAt })
        .from(jobs)
        .where(inArray(jobs.id, [ownId, ...ids]))
    ).map((job) => [job.id, job.createdAt]),
  )
  const own = requested.get(ownId)
  if (!own) return new Set()
  return new Set(
    others.filter((path) => {
      const other = requested.get(jobIdOf(path) ?? '')
      return other !== undefined && other > own
    }),
  )
}
