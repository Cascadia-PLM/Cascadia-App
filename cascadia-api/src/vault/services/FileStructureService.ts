// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Cascadia PLM LLC

import { and, eq, inArray, isNull, or, sql } from 'drizzle-orm'
import { BRANCH_TYPES } from '@cascadia/commons/versioning/branch-types'
import { isNativeCadFile } from '@cascadia/commons/vault/native-cad-formats'
import { validateCadFileStructure } from '@cascadia/commons/vault/file-structure'
import { db } from '../../db'
import { branches, cadFileStructures, items, vaultFiles } from '../../db/schema'
import {
  ConflictError,
  NotFoundError,
  PermissionDeniedError,
  ResourceForbiddenError,
  ValidationError,
} from '../../errors'
import { requireItemAccess } from '../../auth/access'
import { holdContent } from '../../items/hold-content'
import { VersionResolver } from '../../services/VersionResolver'
import type { TransactionClient } from '../../db'
import type { JudgedContent } from '../../items/hold-content'
import type {
  CadFileStructure,
  CadFileStructureIssue,
  ResolvedCadFileStructureReference,
} from '@cascadia/commons/vault/file-structure'

interface FileContextRow {
  id: string
  itemId: string
  branchId: string | null
  originalFileName: string
  isLatestVersion: boolean
  deletedAt: Date | null
}

interface SourceContext {
  file: FileContextRow
  designId: string | null
  /** Type of the snapshot file's branch; null for a branchless row. */
  branchType: string | null
}

interface ReferenceFileRow {
  id: string
  itemId: string
  itemMasterId: string | null
  fileVersion: number
  originalFileName: string
  deletedAt: Date | null
  branchId: string | null
  branchType: string | null
  itemNumber: string | null
  itemName: string | null
}

const REF_VISIBLE_MSG =
  'The referenced file must be on main, branchless, or on the same branch as the snapshot file'

/**
 * A file row's branch visibility, from the reader's branch context.
 *
 * Mirrors `FileService.resolveDerivativeSource` / `filesVisibleOn`: branchless
 * rows and main-branch rows are visible everywhere; a branch row is visible
 * only from that branch. A snapshot's context is the branch of the file row it
 * describes (so a CO working copy may reference main and its own branch rows,
 * and never another open change order's file).
 */
function isVisibleInContext(
  row: { branchId: string | null; branchType: string | null },
  contextBranchId: string | null,
): boolean {
  if (row.branchId === null) return true
  if (row.branchId === contextBranchId) return true
  return row.branchType === BRANCH_TYPES.main
}

function visibilityCondition(contextBranchId: string | null) {
  const conditions = [
    isNull(vaultFiles.branchId),
    eq(branches.branchType, BRANCH_TYPES.main),
  ]
  if (contextBranchId !== null) {
    conditions.push(eq(vaultFiles.branchId, contextBranchId))
  }
  return or(...conditions)!
}

function referenceField(index: number): string {
  return `references[${index}].fileId`
}

/**
 * The ids, among `itemIds`, of the items `userId` may read.
 *
 * Each item goes through `requireItemAccess`, so the types whose reach is not
 * their design (ChangeOrder, Issue, module types) keep their own rules. A
 * refusal is an answer here, not an error: callers report such a file exactly
 * as they report one that does not exist, so naming a UUID can neither reach
 * across a program boundary nor confirm that the file is there.
 */
async function readableItemIds(
  userId: string,
  itemIds: Iterable<string>,
): Promise<Set<string>> {
  const ids = [...new Set(itemIds)]
  const readable = new Set<string>()
  if (ids.length === 0) return readable
  const rows = await db.select().from(items).where(inArray(items.id, ids))
  for (const row of rows) {
    try {
      await requireItemAccess(userId, row)
      readable.add(row.id)
    } catch (error) {
      if (
        error instanceof PermissionDeniedError ||
        error instanceof ResourceForbiddenError ||
        error instanceof NotFoundError
      ) {
        continue
      }
      throw error
    }
  }
  return readable
}

/**
 * Structure snapshots: one per native-file version, bound to the file row.
 *
 * Reads return the stored snapshot verbatim; writes validate the shared
 * contract (`@cascadia/commons/vault/file-structure`), lock the file row so a
 * check-in cannot slip between the "current version" check and the upsert,
 * and enforce the same editability policy as checking in new content (the
 * route's `requireFileMutation(..., { requireEditable: true })` does the
 * RBAC/release/branch half; this service re-checks the row state).
 *
 * Reference resolution is the contract the DWG worker consumes: explicit
 * `fileId`s name an exact vault row (any version, any item, visible in the
 * snapshot's branch context, and readable by the caller); path-only references
 * match the file of that name on the item version current in the snapshot's
 * context, and anything missing or ambiguous stays unresolved.
 */
export class FileStructureService {
  /** The stored snapshot for one file version, or null when none was sent. */
  static async getStructure(fileId: string): Promise<CadFileStructure | null> {
    const row = (
      await db
        .select({ snapshot: cadFileStructures.snapshot })
        .from(cadFileStructures)
        .where(eq(cadFileStructures.vaultFileId, fileId))
        .limit(1)
    ).at(0)
    return row?.snapshot ?? null
  }

  /**
   * The stored snapshot plus every reference resolved against the current
   * database, for `GET ?resolve=true` and for conversion jobs (slice 4).
   * Nothing resolved is persisted: the stored snapshot keeps only what the
   * connector sent. `viewerId` as for {@link resolveReferences}.
   */
  static async getResolvedStructure(
    fileId: string,
    viewerId: string | null,
  ): Promise<{
    snapshot: CadFileStructure | null
    resolvedReferences: Array<ResolvedCadFileStructureReference>
  }> {
    const snapshot = await this.getStructure(fileId)
    if (!snapshot) return { snapshot: null, resolvedReferences: [] }
    return {
      snapshot,
      resolvedReferences: await this.resolveReferences(
        fileId,
        snapshot,
        viewerId,
      ),
    }
  }

  /**
   * Replace the snapshot for the current version of a native CAD file.
   *
   * Preconditions (beyond the route's access gate): the row must still be the
   * current, undeleted version (`409` when a newer version exists) and a
   * native CAD authoring document (`400` otherwise). Every explicit reference
   * `fileId` must exist, be readable by the writer, be undeleted and be
   * visible in the snapshot file's branch context. A file the writer may not
   * read is reported as not found.
   */
  static async putStructure(args: {
    fileId: string
    snapshot: CadFileStructure
    userId: string
    /** What the caller's edit gate judged; see `holdContent`. */
    judged?: JudgedContent
  }): Promise<CadFileStructure> {
    const { fileId, snapshot, userId } = args

    const issues = validateCadFileStructure(snapshot)
    if (issues.length > 0) {
      throw new ValidationError('Invalid CAD structure snapshot', issues)
    }

    // Settled before the transaction opens: the access rules read the database
    // through services that take no transaction. A file row never moves to
    // another item, so the answer holds for the rows read inside.
    const readable = await this.readableReferenceItemIds(snapshot, userId)

    return db.transaction(async (tx) => {
      await holdContent(tx, [args.judged])
      // Lock the file row: a concurrent check-in updates this same row when it
      // demotes the old version, so the latest/native checks and the upsert
      // are serialised against it. If this transaction wins, the snapshot
      // describes the version that was current when it was written; if the
      // check-in wins, the row is no longer latest and the write is a 409.
      const file = (
        await tx
          .select({
            id: vaultFiles.id,
            itemId: vaultFiles.itemId,
            branchId: vaultFiles.branchId,
            originalFileName: vaultFiles.originalFileName,
            isLatestVersion: vaultFiles.isLatestVersion,
            deletedAt: vaultFiles.deletedAt,
          })
          .from(vaultFiles)
          .where(eq(vaultFiles.id, fileId))
          .limit(1)
          .for('update')
      ).at(0)

      if (!file) throw new NotFoundError('File', fileId)
      if (file.deletedAt) throw new ValidationError('File has been deleted')

      if (!file.isLatestVersion) {
        throw new ConflictError(
          'Only the current version of a file can carry a structure snapshot; this version is superseded',
          { operation: 'FileStructureService.putStructure', fileId },
        )
      }

      if (!isNativeCadFile(file.originalFileName)) {
        throw new ValidationError(
          'A structure snapshot can only describe a native CAD file',
          [
            {
              field: 'fileId',
              message:
                'Structure snapshots belong to native CAD authoring documents only',
              code: 'STRUCTURE_FILE_NOT_NATIVE',
            },
          ],
        )
      }

      const referenceIssues = await this.validateReferenceFileIds(
        tx,
        snapshot,
        file.branchId,
        readable,
      )
      if (referenceIssues.length > 0) {
        throw new ValidationError(
          'Structure snapshot references could not be validated',
          referenceIssues,
        )
      }

      await tx
        .insert(cadFileStructures)
        .values({
          vaultFileId: fileId,
          snapshot,
          createdBy: userId,
          updatedBy: userId,
        })
        .onConflictDoUpdate({
          target: cadFileStructures.vaultFileId,
          set: {
            snapshot,
            updatedBy: userId,
            updatedAt: new Date(),
          },
        })

      return snapshot
    })
  }

  /**
   * Resolve every reference of a stored snapshot to an exact file version.
   *
   * - explicit `fileId`: that exact row, any version and any item, visible in
   *   the snapshot's branch context and not deleted. No path fallback — the
   *   connector named a version, and guessing another is worse than
   *   unresolved.
   * - path-only: `fileName` matched case-insensitively against the current,
   *   undeleted files of the item versions current in the snapshot's context
   *   (main's released version, or on a change-order branch its working copy
   *   where it has one), in the same design (or the same item for a
   *   design-less item). Exactly one → resolved; none or more than one →
   *   unresolved. An earlier revision, or main's row while the branch has its
   *   own copy, is not a second candidate.
   *
   * `viewerId` is the reader: a reference to a file whose item they may not
   * read comes back as `file-not-found`, with no identity. `null` is only for
   * system callers (conversion jobs) that act with no user.
   *
   * Pure read; the stored snapshot is never rewritten.
   */
  static async resolveReferences(
    fileId: string,
    snapshot: CadFileStructure,
    viewerId: string | null,
  ): Promise<Array<ResolvedCadFileStructureReference>> {
    const context = await this.sourceContext(db, fileId)
    if (!context) throw new NotFoundError('File', fileId)
    return this.resolveReferencesWithContext(context, snapshot, viewerId)
  }

  /**
   * The ids of the item versions current in the snapshot's context, for the
   * given masters of its design. Asked of `VersionResolver`, the one answer to
   * "which version of this item does this context see", rather than read off
   * `isCurrent` or `vault_files.isLatestVersion`: a revision keeps the earlier
   * version's file rows current on that version, and a change-order working
   * copy is never `isCurrent`.
   */
  private static async currentItemIdsInContext(
    context: SourceContext,
    masterIds: ReadonlyArray<string>,
  ): Promise<Set<string>> {
    const current = new Set<string>()
    const designId = context.designId
    if (!designId) return current
    const branchId =
      context.file.branchId !== null && context.branchType !== BRANCH_TYPES.main
        ? context.file.branchId
        : null
    for (const masterId of masterIds) {
      const item = branchId
        ? await VersionResolver.getWorkingVersion(masterId, branchId)
        : await VersionResolver.getReleasedVersion(masterId, designId)
      if (item) current.add(item.id)
    }
    return current
  }

  private static async resolveReferencesWithContext(
    context: SourceContext,
    snapshot: CadFileStructure,
    viewerId: string | null,
  ): Promise<Array<ResolvedCadFileStructureReference>> {
    const referenceColumns = {
      id: vaultFiles.id,
      itemId: vaultFiles.itemId,
      itemMasterId: items.masterId,
      fileVersion: vaultFiles.fileVersion,
      originalFileName: vaultFiles.originalFileName,
      deletedAt: vaultFiles.deletedAt,
      branchId: vaultFiles.branchId,
      branchType: branches.branchType,
      itemNumber: items.itemNumber,
      itemName: items.name,
    }

    const explicitIds = [
      ...new Set(
        snapshot.references
          .map((reference) => reference.fileId)
          .filter((id): id is string => Boolean(id)),
      ),
    ]
    const explicitById = new Map<string, ReferenceFileRow>()
    if (explicitIds.length > 0) {
      const rows = await db
        .select(referenceColumns)
        .from(vaultFiles)
        .leftJoin(branches, eq(branches.id, vaultFiles.branchId))
        .leftJoin(items, eq(items.id, vaultFiles.itemId))
        .where(inArray(vaultFiles.id, explicitIds))
      // Before any reason is chosen: a file the reader may not see is not
      // found, not deleted or on another branch, which would confirm it.
      const readable =
        viewerId === null
          ? null
          : await readableItemIds(
              viewerId,
              rows.map((row) => row.itemId),
            )
      for (const row of rows) {
        if (readable && !readable.has(row.itemId)) continue
        explicitById.set(row.id, row)
      }
    }

    // Path-only references: one query for every distinct file name, scoped to
    // the same design (or item when design-less) and the source's branch
    // context, then narrowed to the item versions that context sees.
    // `fileName` is the match key; any directory part of `path` is opaque to
    // core and ignored.
    const pathOnlyKeys = [
      ...new Set(
        snapshot.references
          .filter((reference) => !reference.fileId)
          .map((reference) => reference.fileName.toLowerCase()),
      ),
    ]
    const pathRowsByKey = new Map<string, Array<ReferenceFileRow>>()
    if (pathOnlyKeys.length > 0) {
      const scope = context.designId
        ? eq(items.designId, context.designId)
        : eq(vaultFiles.itemId, context.file.itemId)
      const candidates = await db
        .select(referenceColumns)
        .from(vaultFiles)
        .leftJoin(branches, eq(branches.id, vaultFiles.branchId))
        .leftJoin(items, eq(items.id, vaultFiles.itemId))
        .where(
          and(
            eq(vaultFiles.isLatestVersion, true),
            isNull(vaultFiles.deletedAt),
            visibilityCondition(context.file.branchId),
            scope,
            inArray(sql`lower(${vaultFiles.originalFileName})`, pathOnlyKeys),
          ),
        )
      // A design-less snapshot is scoped to its own item, which has no
      // versions to choose between.
      const currentItemIds = context.designId
        ? await this.currentItemIdsInContext(context, [
            ...new Set(
              candidates.flatMap((row) =>
                row.itemMasterId ? [row.itemMasterId] : [],
              ),
            ),
          ])
        : null
      const versioned = currentItemIds
        ? candidates.filter((row) => currentItemIds.has(row.itemId))
        : candidates
      // Same design as the snapshot, which the reader can already see; the
      // check still runs for item types whose reach is their own rule.
      const readable =
        viewerId === null
          ? null
          : await readableItemIds(
              viewerId,
              versioned.map((row) => row.itemId),
            )
      for (const row of versioned) {
        if (readable && !readable.has(row.itemId)) continue
        const key = row.originalFileName.toLowerCase()
        const list = pathRowsByKey.get(key)
        if (list) list.push(row)
        else pathRowsByKey.set(key, [row])
      }
    }

    return snapshot.references.map((reference) => {
      const base = {
        path: reference.path,
        fileName: reference.fileName,
        occurrencePaths: reference.occurrencePaths,
        requestedFileId: reference.fileId ?? null,
      }
      const unresolved = (
        reason: ResolvedCadFileStructureReference['reason'],
      ): ResolvedCadFileStructureReference => ({
        ...base,
        resolved: false,
        resolvedFileId: null,
        itemId: null,
        itemNumber: null,
        itemName: null,
        fileVersion: null,
        reason,
      })
      const resolved = (
        row: ReferenceFileRow,
      ): ResolvedCadFileStructureReference => ({
        ...base,
        resolved: true,
        resolvedFileId: row.id,
        itemId: row.itemId,
        itemNumber: row.itemNumber,
        itemName: row.itemName,
        fileVersion: row.fileVersion,
      })

      if (reference.fileId) {
        const row = explicitById.get(reference.fileId)
        if (!row) return unresolved('file-not-found')
        if (row.deletedAt) return unresolved('file-deleted')
        if (!isVisibleInContext(row, context.file.branchId)) {
          return unresolved('file-other-branch')
        }
        return resolved(row)
      }

      const rows = pathRowsByKey.get(reference.fileName.toLowerCase()) ?? []
      if (rows.length === 0) return unresolved('reference-not-found')
      if (rows.length > 1) return unresolved('reference-ambiguous')
      return resolved(rows[0]!)
    })
  }

  /** The items behind a snapshot's explicit references that `userId` may read. */
  private static async readableReferenceItemIds(
    snapshot: CadFileStructure,
    userId: string,
  ): Promise<ReadonlySet<string>> {
    const ids = [
      ...new Set(
        snapshot.references.flatMap((reference) => reference.fileId || []),
      ),
    ]
    if (ids.length === 0) return new Set()
    const rows = await db
      .select({ itemId: vaultFiles.itemId })
      .from(vaultFiles)
      .where(inArray(vaultFiles.id, ids))
    return readableItemIds(
      userId,
      rows.map((row) => row.itemId),
    )
  }

  /**
   * State the write path must check for every explicit reference `fileId`.
   * The writer must be able to read the referenced file's item — it must be
   * among `readable`: one they may not read is `REFERENCE_FILE_NOT_FOUND`,
   * checked before deletion and branch, so the codes cannot confirm that a
   * file outside their reach exists.
   */
  private static async validateReferenceFileIds(
    tx: TransactionClient,
    snapshot: CadFileStructure,
    contextBranchId: string | null,
    readable: ReadonlySet<string>,
  ): Promise<Array<CadFileStructureIssue>> {
    const entries = snapshot.references
      .map((reference, index) => ({ reference, index }))
      .filter((entry) => Boolean(entry.reference.fileId))
    if (entries.length === 0) return []

    const ids = [
      ...new Set(entries.map((entry) => entry.reference.fileId as string)),
    ]
    const rows = await tx
      .select({
        id: vaultFiles.id,
        itemId: vaultFiles.itemId,
        deletedAt: vaultFiles.deletedAt,
        branchId: vaultFiles.branchId,
        branchType: branches.branchType,
      })
      .from(vaultFiles)
      .leftJoin(branches, eq(branches.id, vaultFiles.branchId))
      .where(inArray(vaultFiles.id, ids))
    const byId = new Map(
      rows
        .filter((row) => readable.has(row.itemId))
        .map((row) => [row.id, row]),
    )

    const issues: Array<CadFileStructureIssue> = []
    for (const { reference, index } of entries) {
      const id = reference.fileId as string
      const row = byId.get(id)
      if (!row) {
        issues.push({
          field: referenceField(index),
          message: `Referenced file '${reference.fileName}' does not resolve to a known file version`,
          code: 'REFERENCE_FILE_NOT_FOUND',
        })
        continue
      }
      if (row.deletedAt) {
        issues.push({
          field: referenceField(index),
          message: `Referenced file '${reference.fileName}' is deleted`,
          code: 'REFERENCE_FILE_DELETED',
        })
        continue
      }
      if (!isVisibleInContext(row, contextBranchId)) {
        issues.push({
          field: referenceField(index),
          message: `Referenced file '${reference.fileName}' is only on another branch. ${REF_VISIBLE_MSG}`,
          code: 'REFERENCE_FILE_OTHER_BRANCH',
        })
      }
    }
    return issues
  }

  private static async sourceContext(
    client: TransactionClient | typeof db,
    fileId: string,
  ): Promise<SourceContext | null> {
    const row = (
      await client
        .select({
          id: vaultFiles.id,
          itemId: vaultFiles.itemId,
          branchId: vaultFiles.branchId,
          originalFileName: vaultFiles.originalFileName,
          isLatestVersion: vaultFiles.isLatestVersion,
          deletedAt: vaultFiles.deletedAt,
          designId: items.designId,
          branchType: branches.branchType,
        })
        .from(vaultFiles)
        .leftJoin(items, eq(items.id, vaultFiles.itemId))
        .leftJoin(branches, eq(branches.id, vaultFiles.branchId))
        .where(eq(vaultFiles.id, fileId))
        .limit(1)
    ).at(0)
    if (!row) return null
    return {
      file: {
        id: row.id,
        itemId: row.itemId,
        branchId: row.branchId,
        originalFileName: row.originalFileName,
        isLatestVersion: row.isLatestVersion,
        deletedAt: row.deletedAt,
      },
      designId: row.designId ?? null,
      branchType: row.branchType ?? null,
    }
  }
}
