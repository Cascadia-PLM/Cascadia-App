// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Cascadia PLM LLC

import {
  and,
  desc,
  eq,
  inArray,
  isNotNull,
  isNull,
  lt,
  ne,
  or,
  sql,
} from 'drizzle-orm'
import {
  FILE_CATEGORY_VALUES,
  THUMBNAIL_FILE_CATEGORY,
  isFileCategory,
} from '@cascadia/commons/vault/file-categories'
import {
  applicabilityMatches,
  findUndeclared,
  optionApplicabilitySchema,
} from '@cascadia/commons/types/variants'
import { currentVersionOf } from '@cascadia/commons/vault/file-provenance'
import { BRANCH_TYPES } from '@cascadia/commons/versioning/branch-types'
import { db } from '../../db'
import {
  FILE_CHECKED_IN,
  FILE_DELETED,
  FILE_RESTORED,
  FILE_UPLOADED,
  publishDomainEvent,
} from '../../events'
import {
  branchItems,
  branches,
  designs,
  items,
  parts,
  users,
  vaultFileHistory,
  vaultFiles,
} from '../../db/schema'
import { StorageFactory } from '../storage'
import {
  canonicalizeItemFileName,
  detectFileCategory,
  extractFileMetadata,
  generateFileHash,
  generateStoragePath,
  getAllowedExtensions,
  getFileExtension,
  getThumbnailImageExtensions,
  isFileTypeAllowed,
  isThumbnailableImage,
  nativeCadNamingMode,
  sanitizeFilename,
  validateFileSize,
} from '../utils'
import { CommitService } from '../../services/CommitService'
import { BranchService } from '../../services/BranchService'
import { ItemService } from '../../items/services/ItemService'
import { holdContent } from '../../items/hold-content'
import { changesInPlace } from '../../services/version-taken'
import { copyAnnotationsForRows } from './file-annotation-copy'
import { copyFileStructuresForRows } from './file-structure-copy'
import {
  fileKey,
  fileMergeActions,
  filesAsTaken,
  planFileMerge,
} from './file-merge'
import type {
  CategorySource,
  FileCategory,
} from '@cascadia/commons/vault/file-categories'
import type { SQL } from 'drizzle-orm'
import type { TransactionClient } from '../../db'
import type { JudgedContent } from '../../items/hold-content'
import type { ChangesInPlace } from '../../services/version-taken'
import type { FileUploadMetadata, VaultStorage } from '../storage'
import type { FileChange, FileMergeSide, VaultFileRow } from './file-merge'
import type { AccessScope } from '@/db/filters'
import type {
  FileRecord,
  FileRecordWithItem,
} from '@cascadia/commons/vault/types'
import type { OptionApplicability } from '@cascadia/commons/types/variants'
import { vaultLogger } from '@/logging/logger'
import { accessScopeCondition, notDeleted } from '@/db/filters'
import { takeFirst } from '@/db/take-first'
import { asPostgresError, constraintOf, isUniqueViolation } from '@/errors/pg'
import {
  AlreadyExistsError,
  ConflictError,
  FileTooLargeError,
  FileTypeNotAllowedError,
  InternalError,
  NotFoundError,
  PermissionDeniedError,
  ResourceLockedError,
  ValidationError,
} from '@/errors'

/** Values per query, well under Postgres's 65,535 bind parameters. */
const LOOKUP_CHUNK = 10_000

/** The files of some items, dead ones included, and which branches are main's. */
interface FilesOfItems {
  byItem: ReadonlyMap<string, Array<VaultFileRow>>
  mainBranchIds: ReadonlySet<string>
}

/**
 * How a file's bytes were read, as recorded in `vault_file_history`.
 *
 * `view` is the in-app viewer rendering a file; `download` is a copy leaving
 * the system. Auditors care about the distinction, so the two never collapse
 * into one another.
 */
export type FileAccessAction = 'download' | 'view'
// Wire types live in commons so the web can name them; re-exported so
// server callers keep importing them from here.
export type {
  CadMetadata,
  FileRecord,
  FileRecordWithItem,
} from '@cascadia/commons/vault/types'

export interface UploadFileOptions {
  itemId: string
  branchId?: string
  file: Buffer
  metadata: FileUploadMetadata
  uploadedBy: string
  maxSizeBytes?: number
  allowDuplicates?: boolean
  /** Designate this upload as the item's thumbnail (image files only) */
  isItemThumbnail?: boolean
  /** Null/omitted means common to every execution of the owning Part. */
  applicability?: OptionApplicability | null
  /**
   * The file this upload was derived from, when the uploader knows.
   *
   * A converter records this when it writes a GLB; an upload lets a connector
   * record it for a file it exported without a converter in the middle (a STEP
   * exported from the native DWG, say), so the provenance chain reaches the
   * source instead of starting at the export. The source's version is recorded
   * with it. See `resolveDerivativeSource` for which files it may name.
   */
  derivativeSourceFileId?: string
  /**
   * What the caller's edit gate judged, held until the file is recorded (see
   * `holdContent`). Every write below takes it. Omitted only by a system
   * writer, which no gate was asked for.
   */
  judged?: JudgedContent
}

export interface CheckoutInfo {
  fileId: string
  userId: string
}

/**
 * The version context an item's files are listed in. A vault file is visible
 * everywhere when its `branchId` is null (legacy and promoted files), on main
 * and every branch when it is the main branch's, and only on its own branch
 * when it is a change-order or workspace branch's.
 *
 * Naming neither branch is no context at all, and every file shows — the
 * listing's behaviour for a caller that sends no version context.
 */
export interface FileVisibilityContext {
  branchId?: string
  mainBranchId?: string
}

/**
 * What `fileSummary` reports for one item: the files its listing shows,
 * counted once each.
 *
 * `total` is the number of files `GET /items/:id/files` shows in the same
 * context, counting each file at its latest version: the listing also returns
 * a file's earlier versions as rows of their own, and a PDF checked in three
 * times is still one PDF. `byCategory` carries every category in the vocabulary, zero when
 * absent; `byExtension` only the extensions present, lowercased and without
 * the dot. A file with no category in the vocabulary, or no extension, counts
 * toward `total` alone, so either breakdown can sum to less than it.
 */
export interface ItemFileSummary {
  total: number
  byCategory: Record<FileCategory, number>
  byExtension: Record<string, number>
}

/**
 * Item ids per query: well under Postgres's 65,535 bind parameters. The item
 * list's `limit` is uncapped and so is what a release publishes, so neither is
 * bounded by anything smaller.
 */
const ITEM_ID_CHUNK = 10_000

/**
 * The conditions, beside the item's own, that decide which of its files a
 * listing shows in a version context.
 *
 * The one statement of the rule. `listItemFilesAtContext` lists with it and
 * `summarizeItemFiles` counts with it, because the summary's promise is to
 * count the files the listing would show — and a second copy of this rule is
 * how that promise would quietly stop being kept.
 */
function listedFileConditions(
  context: FileVisibilityContext,
  includeDeleted: boolean,
): Array<SQL | undefined> {
  const conditions: Array<SQL | undefined> = [
    // Generated thumbnails are system-managed and never listed.
    or(
      isNull(vaultFiles.fileCategory),
      ne(vaultFiles.fileCategory, THUMBNAIL_FILE_CATEGORY),
    ),
  ]

  if (!includeDeleted) {
    conditions.push(isNull(vaultFiles.deletedAt))
  }

  if (context.branchId || context.mainBranchId) {
    const visible = [isNull(vaultFiles.branchId)]
    if (context.mainBranchId) {
      visible.push(eq(vaultFiles.branchId, context.mainBranchId))
    }
    if (context.branchId && context.branchId !== context.mainBranchId) {
      visible.push(eq(vaultFiles.branchId, context.branchId))
    }
    conditions.push(or(...visible))
  }

  return conditions
}

function emptyFileSummary(): {
  total: number
  byCategory: Record<FileCategory, number>
  byExtension: Map<string, number>
} {
  return {
    total: 0,
    byCategory: Object.fromEntries(
      FILE_CATEGORY_VALUES.map((category) => [category, 0]),
    ) as Record<FileCategory, number>,
    // A Map rather than an object while counting: an extension is whatever
    // follows the last dot of a stored name, and `constructor` or `__proto__`
    // would read an inherited member out of a plain object.
    byExtension: new Map(),
  }
}

/**
 * Service layer for vault file operations
 * Handles file upload, download, versioning, check-out/check-in
 */
const MAX_FILE_CHECKOUT_HOURS = parseInt(
  process.env.MAX_FILE_CHECKOUT_HOURS || '24',
  10,
)

export class FileService {
  /**
   * Get storage instance from database settings (with fallback to env)
   */
  private static async getStorage(): Promise<VaultStorage> {
    return StorageFactory.createFromSettings()
  }

  /**
   * The name an uploaded or checked-in file is stored under, plus the name it
   * was submitted as (`sourceFileName`) when the two differ.
   *
   * Under the default `VAULT_NATIVE_CAD_NAMING=preserve` this is the submitted
   * name, always. Under `itemNumber`, a native CAD authoring file is stored as
   * `<itemNumber>.<ext>` (`canonicalizeItemFileName`); the submitted name is
   * kept in the file's metadata, where `GET /items/by-filename` still finds
   * it. Neutral, mesh and non-CAD files are never renamed.
   *
   * The item-number name is only taken while it is free. When another current
   * file on the item, visible in the same branch context, already has it —
   * compared case-insensitively, as the Windows and macOS filesystems CAD
   * workspaces live on do — the file keeps its submitted name rather than
   * becoming a second attachment no workspace could hold beside the first.
   * `replacingFileId` is the version chain a check-in extends; a new version
   * of the canonical file is never a clash with itself.
   */
  private static async resolveStoredFileName(args: {
    item: { id: string; itemNumber: string }
    submittedFileName: string
    branchId: string | null
    replacingFileId?: string
  }): Promise<{ originalFileName: string; sourceFileName?: string }> {
    const { item, submittedFileName, branchId, replacingFileId } = args
    const submitted = { originalFileName: submittedFileName }

    if (nativeCadNamingMode() !== 'itemNumber') return submitted

    const canonical = canonicalizeItemFileName(
      item.itemNumber,
      submittedFileName,
    )
    if (canonical === submittedFileName) return submitted

    const clash = await db
      .select({ id: vaultFiles.id })
      .from(vaultFiles)
      .where(
        and(
          eq(vaultFiles.itemId, item.id),
          eq(vaultFiles.isLatestVersion, true),
          isNull(vaultFiles.deletedAt),
          eq(
            sql`lower(${vaultFiles.originalFileName})`,
            canonical.toLowerCase(),
          ),
          replacingFileId ? ne(vaultFiles.id, replacingFileId) : undefined,
          await this.sharesBranchContextWith(branchId),
        ),
      )
      .limit(1)
    if (clash.length > 0) return submitted

    return { originalFileName: canonical, sourceFileName: submittedFileName }
  }

  /**
   * Files that some branch context lists together with a file on `branchId`,
   * by the visibility rule `listItemFilesAtContext` applies: a file on no
   * branch is visible everywhere, a file on the design's main branch is
   * visible on every branch, and a file on any other branch only there.
   * `undefined` when that is every file.
   */
  private static async sharesBranchContextWith(
    branchId: string | null,
  ): Promise<SQL | undefined> {
    if (!branchId) return undefined

    const branch = (
      await db
        .select({ mainBranchId: designs.defaultBranchId })
        .from(branches)
        .innerJoin(designs, eq(designs.id, branches.designId))
        .where(eq(branches.id, branchId))
        .limit(1)
    ).at(0)
    const mainBranchId = branch?.mainBranchId ?? null
    if (branchId === mainBranchId) return undefined

    return or(
      isNull(vaultFiles.branchId),
      eq(vaultFiles.branchId, branchId),
      mainBranchId ? eq(vaultFiles.branchId, mainBranchId) : undefined,
    )
  }

  /**
   * Upload a file to the vault
   */
  static async uploadFile(options: UploadFileOptions): Promise<FileRecord> {
    const {
      itemId,
      branchId,
      file,
      metadata: submitted,
      uploadedBy,
      maxSizeBytes = 100 * 1024 * 1024, // 100MB default
      allowDuplicates = true, // Opt-in: set false to reject files with duplicate SHA-256 hashes per item
      isItemThumbnail = false,
      applicability = null,
      derivativeSourceFileId,
      judged,
    } = options

    // Validate file size
    if (!validateFileSize(file.length, maxSizeBytes)) {
      throw new FileTooLargeError(maxSizeBytes, file.length)
    }

    // Validate file type
    if (!isFileTypeAllowed(submitted.originalFileName, submitted.mimeType)) {
      const ext = getFileExtension(submitted.originalFileName)
      throw new FileTypeNotAllowedError(
        ext || submitted.mimeType,
        getAllowedExtensions(),
      )
    }

    // Reject a non-image thumbnail request before storing any bytes
    if (
      isItemThumbnail &&
      !isThumbnailableImage(submitted.originalFileName, submitted.mimeType)
    ) {
      throw new ValidationError(
        `Only image files can be used as an item thumbnail (${getThumbnailImageExtensions().join(', ')})`,
      )
    }

    // Get item to validate it exists and get masterId
    const result = await db
      .select()
      .from(items)
      .where(eq(items.id, itemId))
      .limit(1)

    const item = result.at(0)

    if (!item) {
      throw new NotFoundError('Item', itemId)
    }

    // Provenance the uploader supplied. Read before the bytes are stored, so a
    // bad source fails the request instead of leaving an unlinked row behind.
    const derivativeSource = derivativeSourceFileId
      ? await this.resolveDerivativeSource({
          sourceFileId: derivativeSourceFileId,
          itemId,
          branchId: branchId ?? null,
        })
      : null

    // The submitted name, unless this deployment names native CAD files
    // after their item (VAULT_NATIVE_CAD_NAMING=itemNumber).
    const metadata: FileUploadMetadata = {
      ...submitted,
      ...(await this.resolveStoredFileName({
        item,
        submittedFileName: submitted.originalFileName,
        branchId: branchId ?? null,
      })),
    }

    const normalizedApplicability = await this.normalizeApplicability(
      itemId,
      applicability,
    )

    if (isItemThumbnail && normalizedApplicability) {
      throw new ValidationError(
        'The item thumbnail must be common to every execution',
        [
          {
            field: 'applicability',
            message:
              'A configuration-specific file cannot be the item thumbnail',
            code: 'THUMBNAIL_NOT_COMMON',
          },
        ],
      )
    }

    // Generate file hash
    const fileHash = await generateFileHash(file)

    // Check for duplicates if not allowed
    if (!allowDuplicates) {
      const existing = await db
        .select()
        .from(vaultFiles)
        .where(
          and(
            eq(vaultFiles.itemId, itemId),
            eq(vaultFiles.fileHash, fileHash),
            isNull(vaultFiles.deletedAt),
          ),
        )
        .limit(1)

      if (existing.length > 0) {
        throw new AlreadyExistsError('File', metadata.originalFileName)
      }
    }

    // Generate unique file ID
    const fileId = crypto.randomUUID()

    // Sanitize filename
    const sanitized = sanitizeFilename(metadata.originalFileName)

    // Generate storage path
    const storagePath = generateStoragePath(
      item.masterId,
      item.revision,
      fileId,
      1, // Initial version
      sanitized,
    )

    // Store file in vault
    const storage = await this.getStorage()
    await storage.store(storagePath, file)

    // Verify file was stored correctly
    const storedSize = await storage.getSize(storagePath)
    if (storedSize !== file.length) {
      // Rollback - delete the file
      await storage.delete(storagePath)
      throw new InternalError(
        'File storage verification failed: stored size does not match upload size',
      )
    }

    // Everything from here through the row insert can throw: metadata
    // extraction reads the buffer, and the thumbnail clear and the insert both
    // touch the database. The bytes are already in the vault by then, so a
    // failure past this point would leave a blob no row names — drop it before
    // letting the error out.
    let fileRecord: typeof vaultFiles.$inferSelect
    try {
      // Extract additional metadata
      const extractedMetadata = await extractFileMetadata(
        metadata.originalFileName,
        metadata.mimeType,
        file,
      )

      const combinedMetadata = {
        ...extractedMetadata,
        description: metadata.description,
        ...metadata,
      }

      // Detect file category
      const fileCategory = detectFileCategory(
        metadata.originalFileName,
        metadata.mimeType,
      )

      // Check if this is the first CAD model for this item (auto-mark as primary)
      let isPrimaryModel = false
      if (fileCategory === 'cad_model') {
        const existingCadFiles = await db
          .select()
          .from(vaultFiles)
          .where(
            and(
              eq(vaultFiles.itemId, itemId),
              eq(vaultFiles.fileCategory, 'cad_model'),
              normalizedApplicability
                ? eq(vaultFiles.applicability, normalizedApplicability)
                : isNull(vaultFiles.applicability),
              isNull(vaultFiles.deletedAt),
            ),
          )
          .limit(1)

        // If no existing CAD files, mark this as primary
        isPrimaryModel = existingCadFiles.length === 0
      }

      // Insert file record
      fileRecord = await db.transaction(async (tx) => {
        await holdContent(tx, [judged])

        // A newly designated thumbnail replaces any previous one for this item
        if (isItemThumbnail) {
          await this.clearItemThumbnailFlag(itemId, tx)
        }

        return recordFileEvent(
          tx,
          FILE_UPLOADED,
          uploadedBy,
          null,
          takeFirst(
            await tx
              .insert(vaultFiles)
              .values({
                id: fileId,
                itemId,
                branchId: branchId ?? null,
                fileName: sanitized,
                originalFileName: metadata.originalFileName,
                fileSize: file.length,
                mimeType: metadata.mimeType,
                fileHash,
                storageType: (process.env.VAULT_TYPE as string) || 'local',
                storagePath,
                fileVersion: 1,
                isLatestVersion: true,
                isCheckedOut: false,
                uploadedBy,
                metadata: combinedMetadata,
                applicability: normalizedApplicability,
                fileCategory,
                isPrimaryModel,
                isItemThumbnail,
                derivativeSourceFileId: derivativeSource?.id ?? null,
                derivativeSourceFileVersion:
                  derivativeSource?.fileVersion ?? null,
              })
              .returning(),
          ),
        )
      })
    } catch (error) {
      await this.discardOrphanedBlob(storagePath)
      throw error
    }

    // Log upload action
    await this.logAction({
      fileId,
      action: 'upload',
      performedBy: uploadedBy,
      details: {
        originalFileName: metadata.originalFileName,
        fileSize: file.length,
        mimeType: metadata.mimeType,
        isItemThumbnail,
        applicability: normalizedApplicability,
        derivativeSourceFileId: derivativeSource?.id ?? null,
        derivativeSourceFileVersion: derivativeSource?.fileVersion ?? null,
      },
    })

    if (isItemThumbnail) {
      await this.logAction({
        fileId,
        action: 'set_thumbnail',
        performedBy: uploadedBy,
        details: { itemId, fileName: metadata.originalFileName },
      })
    }

    // Track file attachment in commit history
    if (item.designId) {
      try {
        // Determine which branch to commit to
        const branchInfo = await ItemService.getItemBranchInfo(itemId, {
          userId: uploadedBy,
        })
        let targetBranchId: string | null = branchId ?? null

        if (!targetBranchId) {
          if (branchInfo) {
            targetBranchId = branchInfo.branchId
          } else {
            const mainBranch = await BranchService.getMainBranch(item.designId)
            targetBranchId = mainBranch?.id || null
          }
        }

        if (targetBranchId) {
          await CommitService.create(
            {
              branchId: targetBranchId,
              message: `File attached to ${item.itemNumber || 'item'}: ${metadata.originalFileName}`,
              itemChanges: [
                {
                  itemId,
                  changeType: 'modified',
                  fieldChanges: [
                    {
                      fieldName: 'file_attached',
                      fieldPath: 'files',
                      oldValue: null,
                      newValue: {
                        fileId,
                        fileName: metadata.originalFileName,
                        fileSize: file.length,
                        mimeType: metadata.mimeType,
                        applicability: normalizedApplicability,
                      },
                      fieldCategory: 'attribute',
                    },
                  ],
                },
              ],
            },
            uploadedBy,
          )
        }
      } catch (error) {
        vaultLogger.warn(
          { err: error },
          'Failed to create commit for file upload',
        )
      }
    }

    return fileRecord as FileRecord
  }

  /**
   * Upload multiple files at once
   */
  static async uploadFiles(
    itemId: string,
    files: Array<{ data: Buffer; metadata: FileUploadMetadata }>,
    uploadedBy: string,
  ): Promise<Array<FileRecord>> {
    const results: Array<FileRecord> = []

    for (const file of files) {
      const result = await this.uploadFile({
        itemId,
        file: file.data,
        metadata: file.metadata,
        uploadedBy,
      })
      results.push(result)
    }

    return results
  }

  /**
   * Download a file from the vault
   *
   * `access` records why the bytes were read. Reading a controlled document in
   * the in-app viewer is a different event from taking a copy of it, and the
   * audit trail has to be able to tell them apart.
   */
  static async downloadFile(
    fileId: string,
    userId: string,
    access: FileAccessAction = 'download',
  ): Promise<Buffer> {
    const file = await this.getFileMetadata(fileId)

    if (!file) {
      throw new NotFoundError('File', fileId)
    }

    if (file.deletedAt) {
      throw new ValidationError('File has been deleted')
    }

    // Get file from storage
    const storage = await this.getStorage()
    const data = await storage.retrieve(file.storagePath)

    // Log the access
    await this.logAction({
      fileId,
      action: access,
      performedBy: userId,
      details: {
        fileSize: data.length,
      },
    })

    return data
  }

  /**
   * Create a read stream for a file (for large file downloads)
   */
  static async createFileStream(
    fileId: string,
    userId: string,
    access: FileAccessAction = 'download',
  ): Promise<ReadableStream> {
    const file = await this.getFileMetadata(fileId)

    if (!file) {
      throw new NotFoundError('File', fileId)
    }

    if (file.deletedAt) {
      throw new ValidationError('File has been deleted')
    }

    // Get stream from storage
    const storage = await this.getStorage()
    const stream = await storage.createReadStream(file.storagePath)

    // Log the access
    await this.logStreamedAction(stream, {
      fileId,
      action: access,
      performedBy: userId,
      details: {
        fileSize: file.fileSize,
        streaming: true,
      },
    })

    return stream
  }

  /**
   * Get file metadata without downloading
   */
  static async getFileMetadata(fileId: string): Promise<FileRecord | null> {
    const [file] = await db
      .select()
      .from(vaultFiles)
      .where(eq(vaultFiles.id, fileId))
      .limit(1)

    return file as FileRecord | null
  }

  /**
   * Canonicalise file applicability and prove every referenced option belongs
   * to the owning Part version. Non-Part items deliberately have no variant
   * vocabulary and may only keep common files.
   */
  static async normalizeApplicability(
    itemId: string,
    applicability: OptionApplicability | null | undefined,
    tx?: TransactionClient,
  ): Promise<OptionApplicability | null> {
    if (!applicability) return null

    const parsed = optionApplicabilitySchema.safeParse(applicability)
    if (!parsed.success) {
      throw new ValidationError('Invalid file applicability', [
        {
          field: 'applicability',
          message:
            parsed.error.issues[0]?.message ?? 'Invalid file applicability',
          code: 'APPLICABILITY_INVALID',
        },
      ])
    }

    const [part] = await (tx ?? db)
      .select({ optionModel: parts.optionModel })
      .from(parts)
      .where(eq(parts.itemId, itemId))
      .limit(1)

    if (!part?.optionModel) {
      throw new ValidationError(
        'Only a Part with an option model can have configuration-specific files',
        [
          {
            field: 'applicability',
            message: 'The owning Part has no option model',
            code: 'NO_OPTION_MODEL',
          },
        ],
      )
    }

    const fieldErrors = parsed.data.any.flatMap((condition, index) => {
      const problem = findUndeclared(part.optionModel!, condition)
      return problem
        ? [
            {
              field: `applicability.any.${index}`,
              message: problem,
              code: 'OPTION_NOT_DECLARED',
            },
          ]
        : []
    })
    if (fieldErrors.length > 0) {
      throw new ValidationError(fieldErrors[0]!.message, fieldErrors)
    }

    return parsed.data
  }

  /** Change which configurations use a file without changing its bytes. */
  static async setFileApplicability(
    fileId: string,
    applicability: OptionApplicability | null,
    userId: string,
    judged?: JudgedContent,
  ): Promise<FileRecord> {
    const file = await this.getFileMetadata(fileId)
    if (!file) throw new NotFoundError('File', fileId)
    if (file.deletedAt) {
      throw new ValidationError('Cannot change applicability of a deleted file')
    }
    if (!file.isLatestVersion) {
      throw new ValidationError(
        'Cannot change applicability of a historical file version',
      )
    }
    if (file.fileCategory === THUMBNAIL_FILE_CATEGORY) {
      throw new ValidationError(
        'Generated thumbnails inherit applicability from their source file',
      )
    }

    const normalized = await this.normalizeApplicability(
      file.itemId,
      applicability,
    )
    if (file.isItemThumbnail && normalized) {
      throw new ValidationError(
        'The item thumbnail must be common to every execution',
      )
    }

    const updated = await db.transaction(async (tx) => {
      await holdContent(tx, [judged])
      // A Part may have one primary CAD model in each applicability scope.
      // Moving a primary file into a scope therefore replaces that scope's
      // existing primary without disturbing primaries for other executions.
      if (file.isPrimaryModel) {
        await tx
          .update(vaultFiles)
          .set({ isPrimaryModel: false })
          .where(
            and(
              eq(vaultFiles.itemId, file.itemId),
              ne(vaultFiles.id, fileId),
              eq(vaultFiles.isPrimaryModel, true),
              normalized
                ? eq(vaultFiles.applicability, normalized)
                : isNull(vaultFiles.applicability),
            ),
          )
      }

      const [row] = await tx
        .update(vaultFiles)
        .set({ applicability: normalized })
        .where(eq(vaultFiles.id, fileId))
        .returning()

      // The generated thumbnail is an implementation detail of this model,
      // so it follows the same configuration automatically.
      if (file.thumbnailFileId) {
        await tx
          .update(vaultFiles)
          .set({ applicability: normalized })
          .where(eq(vaultFiles.id, file.thumbnailFileId))
      }
      return row
    })

    if (!updated) throw new NotFoundError('File', fileId)

    await this.logAction({
      fileId,
      action: 'set_applicability',
      performedBy: userId,
      details: {
        itemId: file.itemId,
        fileName: file.originalFileName,
        from: file.applicability,
        to: normalized,
      },
    })

    try {
      const [item] = await db
        .select({
          designId: items.designId,
          itemNumber: items.itemNumber,
        })
        .from(items)
        .where(eq(items.id, file.itemId))
        .limit(1)
      if (item?.designId) {
        const branchInfo = await ItemService.getItemBranchInfo(file.itemId, {
          userId,
        })
        const targetBranchId = file.branchId ?? branchInfo?.branchId ?? null
        if (targetBranchId) {
          await CommitService.create(
            {
              branchId: targetBranchId,
              message: `File applicability changed on ${item.itemNumber || 'item'}: ${file.originalFileName}`,
              itemChanges: [
                {
                  itemId: file.itemId,
                  changeType: 'modified',
                  fieldChanges: [
                    {
                      fieldName: 'file_applicability',
                      fieldPath: `files.${fileId}.applicability`,
                      oldValue: file.applicability,
                      newValue: normalized,
                      fieldCategory: 'attribute',
                    },
                  ],
                },
              ],
            },
            userId,
          )
        }
      }
    } catch (error) {
      vaultLogger.warn(
        { err: error, fileId },
        'Failed to create commit for file applicability change',
      )
    }

    return updated as FileRecord
  }

  /**
   * List all files for an item
   */
  static async listItemFiles(
    itemId: string,
    includeDeleted: boolean = false,
    /**
     * Read on the caller's transaction rather than the pool. The superseded
     * watermark extension needs it: a consumer run *is* a transaction, and a
     * read outside it answers from a different snapshot than the cursor the
     * run is about to advance.
     */
    tx?: TransactionClient,
  ): Promise<Array<FileRecord>> {
    const files = await (tx ?? db)
      .select()
      .from(vaultFiles)
      .where(
        and(
          eq(vaultFiles.itemId, itemId),
          ...listedFileConditions({}, includeDeleted),
        ),
      )
      .orderBy(desc(vaultFiles.uploadedAt))

    return files as Array<FileRecord>
  }

  /**
   * List files for an item filtered by version context (branch)
   * - Files with branchId = null are visible everywhere (legacy files)
   * - Files with branchId = mainBranchId are visible on main and all branches
   * - Files with branchId = branchId are visible on that specific branch
   * - With neither branch given, every file is listed
   */
  static async listItemFilesAtContext(
    itemId: string,
    context: FileVisibilityContext & {
      selections?: Record<string, string>
    },
    includeDeleted: boolean = false,
  ): Promise<Array<FileRecord>> {
    const files = await db
      .select()
      .from(vaultFiles)
      .where(
        and(
          eq(vaultFiles.itemId, itemId),
          ...listedFileConditions(context, includeDeleted),
        ),
      )
      .orderBy(desc(vaultFiles.uploadedAt))

    const records = files as Array<FileRecord>
    return context.selections
      ? records.filter((file) =>
          applicabilityMatches(file.applicability, context.selections!),
        )
      : records
  }

  /**
   * Count each listed item's files, for a whole page of items at once.
   *
   * Each item's files are the ones `listItemFilesAtContext` would list in the
   * context its detail page reads it in, each counted once at its latest
   * version (a check-in keeps the file's branch, so the latest version is on
   * the same branch as the rest of its chain): against its own design's main
   * branch, plus `context.branchId` when the page was read on a branch. That
   * is what keeps a file uploaded on an open change-order branch out of the
   * item's summary on main. Item ids alone cannot: an unreleased item checked
   * out to a branch is still main's row there until its first save, so an
   * upload on the branch lands on the very row main lists.
   *
   * An item with no design is read with no context, as its listing is.
   *
   * One query for the designs' main branches and one for the files, per
   * `ITEM_ID_CHUNK` items — never one per item. Every item given has an
   * entry in the result, zeroed when it has no files.
   */
  static async summarizeItemFiles(
    rows: ReadonlyArray<{ id?: string; designId?: string | null }>,
    context: { branchId?: string } = {},
  ): Promise<Record<string, ItemFileSummary>> {
    const summaries = new Map<string, ReturnType<typeof emptyFileSummary>>()
    const designOf = new Map<string, string | null>()
    for (const row of rows) {
      if (!row.id) continue
      summaries.set(row.id, emptyFileSummary())
      designOf.set(row.id, row.designId ?? null)
    }

    const itemIds = [...summaries.keys()]
    for (let i = 0; i < itemIds.length; i += ITEM_ID_CHUNK) {
      const chunk = itemIds.slice(i, i + ITEM_ID_CHUNK)

      const designIds = [
        ...new Set(
          chunk
            .map((id) => designOf.get(id))
            .filter((id): id is string => Boolean(id)),
        ),
      ]
      const mainBranchOf = new Map(
        designIds.length === 0
          ? []
          : (
              await db
                .select({
                  designId: designs.id,
                  mainBranchId: designs.defaultBranchId,
                })
                .from(designs)
                .where(inArray(designs.id, designIds))
            ).map((d) => [d.designId, d.mainBranchId ?? undefined]),
      )

      // Items that share a main branch share a visibility rule, so a page of
      // one design is one group and a cross-design page one per design.
      const groups = new Map<string | undefined, Array<string>>()
      for (const id of chunk) {
        const designId = designOf.get(id)
        const mainBranchId = designId ? mainBranchOf.get(designId) : undefined
        const group = groups.get(mainBranchId)
        if (group) group.push(id)
        else groups.set(mainBranchId, [id])
      }

      const files = await db
        .select({
          itemId: vaultFiles.itemId,
          fileCategory: vaultFiles.fileCategory,
          originalFileName: vaultFiles.originalFileName,
        })
        .from(vaultFiles)
        .where(
          or(
            ...[...groups].map(([mainBranchId, ids]) =>
              and(
                inArray(vaultFiles.itemId, ids),
                eq(vaultFiles.isLatestVersion, true),
                ...listedFileConditions(
                  { branchId: context.branchId, mainBranchId },
                  false,
                ),
              ),
            ),
          ),
        )

      for (const file of files) {
        const summary = summaries.get(file.itemId)
        if (!summary) continue
        summary.total += 1
        if (isFileCategory(file.fileCategory)) {
          summary.byCategory[file.fileCategory] += 1
        }
        // The vault's own notion of an extension — the one the upload
        // allowlist and category detection read — without its dot.
        const extension = getFileExtension(file.originalFileName).slice(1)
        if (extension) {
          summary.byExtension.set(
            extension,
            (summary.byExtension.get(extension) ?? 0) + 1,
          )
        }
      }
    }

    return Object.fromEntries(
      [...summaries].map(([itemId, summary]) => [
        itemId,
        {
          total: summary.total,
          byCategory: summary.byCategory,
          byExtension: Object.fromEntries(
            [...summary.byExtension].sort(([a], [b]) => a.localeCompare(b)),
          ),
        },
      ]),
    )
  }

  /**
   * The CAD model files each of several items shows on its own design's main
   * branch, newest first, each file once at its latest version.
   *
   * The batch form of what the part page reads one item at a time: the same
   * visibility rule (`listedFileConditions`), against each item's own main
   * branch, for the `cad_model` category the 3D viewer lists. Grouped by main
   * branch the way `summarizeItemFiles` is, so a hundred parts of one design
   * are two queries, not a hundred. Every item given has an entry, empty when
   * it has no such file.
   */
  static async listCadModelFilesOnMain(
    rows: ReadonlyArray<{ id: string; designId?: string | null }>,
  ): Promise<Map<string, Array<FileRecord>>> {
    const byItem = new Map<string, Array<FileRecord>>()
    for (const row of rows) byItem.set(row.id, [])
    if (byItem.size === 0) return byItem

    const designIds = [
      ...new Set(
        rows.map((row) => row.designId).filter((id): id is string => !!id),
      ),
    ]
    const mainBranchOf = new Map(
      designIds.length === 0
        ? []
        : (
            await db
              .select({
                designId: designs.id,
                mainBranchId: designs.defaultBranchId,
              })
              .from(designs)
              .where(inArray(designs.id, designIds))
          ).map((d) => [d.designId, d.mainBranchId ?? undefined]),
    )

    const groups = new Map<string | undefined, Array<string>>()
    for (const row of rows) {
      const mainBranchId = row.designId
        ? mainBranchOf.get(row.designId)
        : undefined
      const group = groups.get(mainBranchId)
      if (group) group.push(row.id)
      else groups.set(mainBranchId, [row.id])
    }

    const files = await db
      .select()
      .from(vaultFiles)
      .where(
        and(
          eq(vaultFiles.fileCategory, 'cad_model'),
          eq(vaultFiles.isLatestVersion, true),
          or(
            ...[...groups].map(([mainBranchId, ids]) =>
              and(
                inArray(vaultFiles.itemId, ids),
                ...listedFileConditions({ mainBranchId }, false),
              ),
            ),
          ),
        ),
      )
      .orderBy(desc(vaultFiles.uploadedAt))

    for (const file of files as Array<FileRecord>) {
      byItem.get(file.itemId)?.push(file)
    }
    return byItem
  }

  /**
   * Publish a branch's files on the item rows its release puts on main, by
   * setting their branchId to null.
   *
   * Only on those rows. A branch can have attached a file to a row it does not
   * release: one main shares with it, one somebody else has released since.
   * What it says there is not part of this release.
   *
   * A file uploaded on the branch under the name of one the item already had
   * replaces it: the older file becomes history and the new one takes over its
   * primary-model and thumbnail designations. Every other file is released as
   * it stands. See `findBranchReplacements` for what counts as which.
   */
  static async promoteFilesToMain(
    branchId: string,
    itemIds: Array<string>,
    tx?: TransactionClient,
  ): Promise<number> {
    if (itemIds.length === 0) return 0
    const client = tx ?? db
    const replacements = await this.findBranchReplacements(
      branchId,
      itemIds,
      client,
    )

    const replacedIds = replacements.flatMap((r) => r.replacedIds)
    if (replacedIds.length > 0) {
      await client
        .update(vaultFiles)
        .set({
          isLatestVersion: false,
          isPrimaryModel: false,
          isItemThumbnail: false,
          isCheckedOut: false,
          checkedOutBy: null,
          checkedOutAt: null,
        })
        .where(inArray(vaultFiles.id, replacedIds))
    }

    let published = 0
    for (let i = 0; i < itemIds.length; i += ITEM_ID_CHUNK) {
      const rows = await client
        .update(vaultFiles)
        .set({ branchId: null })
        .where(
          and(
            eq(vaultFiles.branchId, branchId),
            inArray(vaultFiles.itemId, itemIds.slice(i, i + ITEM_ID_CHUNK)),
          ),
        )
        .returning({ id: vaultFiles.id })
      published += rows.length
    }

    // After the demote, never before: `uq_vault_files_item_thumbnail` allows an
    // item one designated thumbnail at a time.
    for (const { fileId, isPrimaryModel, isItemThumbnail } of replacements) {
      if (!isPrimaryModel && !isItemThumbnail) continue
      await client
        .update(vaultFiles)
        .set({
          ...(isPrimaryModel ? { isPrimaryModel } : {}),
          ...(isItemThumbnail ? { isItemThumbnail } : {}),
        })
        .where(eq(vaultFiles.id, fileId))
    }

    return published
  }

  /**
   * The files uploaded on a branch that replace one their item already had,
   * with the files each replaces and the designations it takes over.
   *
   * **An upload is told from a copy by its bytes' path, not by its date.** The
   * first save on a branch mints a new item row and copies the item's files
   * onto it, so most rows on a branch were never uploaded there. A copy shares
   * its `storagePath` with the row it came from, and every upload writes a
   * fresh one. `uploadedAt` cannot answer this: a copy keeps the original's,
   * which is later than the branch for a file that reached main after the
   * change order was opened.
   *
   * **A check-in alone replaces nothing here.** It already demoted the version
   * it was checked in over, and an item may hold two separate files of one
   * name, so a second one is not its predecessor. Only a file that started as
   * an upload on the branch (its first version is there) takes a name over.
   *
   * **Only the rows the branch releases are considered** (`itemIds`). A file
   * uploaded before the item had a working copy sits on main's own row, which
   * is the prior revision from then on, and its files stay its own.
   *
   * Generated previews are left out: the converter names every one of them
   * `thumbnail.png`, so a shared name says nothing about what they show.
   */
  private static async findBranchReplacements(
    branchId: string,
    itemIds: Array<string>,
    client: TransactionClient | typeof db,
  ): Promise<
    Array<{
      fileId: string
      replacedIds: Array<string>
      isPrimaryModel: boolean
      isItemThumbnail: boolean
    }>
  > {
    const columns = {
      id: vaultFiles.id,
      itemId: vaultFiles.itemId,
      masterId: items.masterId,
      originalFileName: vaultFiles.originalFileName,
      applicability: vaultFiles.applicability,
      storagePath: vaultFiles.storagePath,
      fileVersion: vaultFiles.fileVersion,
      isLatestVersion: vaultFiles.isLatestVersion,
      uploadedAt: vaultFiles.uploadedAt,
      isPrimaryModel: vaultFiles.isPrimaryModel,
      isItemThumbnail: vaultFiles.isItemThumbnail,
    }
    const replaceable = and(
      isNull(vaultFiles.deletedAt),
      or(
        isNull(vaultFiles.fileCategory),
        ne(vaultFiles.fileCategory, THUMBNAIL_FILE_CATEGORY),
      ),
    )

    const branchFiles = await client
      .select({ ...columns, releasedItemId: branchItems.currentItemId })
      .from(vaultFiles)
      .innerJoin(items, eq(items.id, vaultFiles.itemId))
      .leftJoin(
        branchItems,
        and(
          eq(branchItems.branchId, branchId),
          eq(branchItems.itemMasterId, items.masterId),
        ),
      )
      .where(and(eq(vaultFiles.branchId, branchId), replaceable))
    if (branchFiles.length === 0) return []

    // Reached through the items' own versions rather than by path alone: the
    // release runs SERIALIZABLE, and a scan of every file in the vault would
    // make it conflict with any upload anywhere.
    const copiedPaths = new Set(
      (
        await client
          .select({ storagePath: vaultFiles.storagePath })
          .from(vaultFiles)
          .innerJoin(items, eq(items.id, vaultFiles.itemId))
          .where(
            and(
              inArray(items.masterId, [
                ...new Set(branchFiles.map((file) => file.masterId)),
              ]),
              sql`${vaultFiles.branchId} IS DISTINCT FROM ${branchId}`,
            ),
          )
      ).map((row) => row.storagePath),
    )
    const uploads = branchFiles.filter(
      (file) => !copiedPaths.has(file.storagePath),
    )
    if (uploads.length === 0) return []

    const nameOf = (file: {
      originalFileName: string
      applicability: OptionApplicability | null
    }) => fileKey(file.originalFileName, file.applicability)

    // By master, not by item row: a rebase or a first save carries only an
    // upload's latest version onto the new row and leaves its first behind.
    const startedOnBranch = new Set(
      uploads
        .filter((file) => file.fileVersion === 1)
        .map((file) => `${file.masterId}\u0000${nameOf(file)}`),
    )

    const released = new Set(itemIds)
    const newestUploads = new Map<string, (typeof uploads)[number]>()
    for (const file of uploads) {
      if (!file.isLatestVersion || !released.has(file.itemId)) continue
      if (file.releasedItemId && file.releasedItemId !== file.itemId) continue
      if (!startedOnBranch.has(`${file.masterId}\u0000${nameOf(file)}`)) {
        continue
      }
      const key = `${file.itemId}\u0000${nameOf(file)}`
      const newest = newestUploads.get(key)
      if (!newest || file.uploadedAt > newest.uploadedAt) {
        newestUploads.set(key, file)
      }
    }
    if (newestUploads.size === 0) return []

    // An item released where it stands is main's own row, so what an upload
    // replaces there is main's own file: one on no branch, or one
    // uploaded in the main branch's context.
    const mainFiles = await client
      .select(columns)
      .from(vaultFiles)
      .innerJoin(items, eq(items.id, vaultFiles.itemId))
      .where(
        and(
          inArray(vaultFiles.itemId, [
            ...new Set([...newestUploads.values()].map((file) => file.itemId)),
          ]),
          or(
            isNull(vaultFiles.branchId),
            inArray(
              vaultFiles.branchId,
              client
                .select({ id: designs.defaultBranchId })
                .from(branches)
                .innerJoin(designs, eq(designs.id, branches.designId))
                .where(eq(branches.id, branchId)),
            ),
          ),
          replaceable,
        ),
      )

    const replaced = new Map<string, Array<(typeof mainFiles)[number]>>()
    for (const file of [...branchFiles, ...mainFiles]) {
      const key = `${file.itemId}\u0000${nameOf(file)}`
      const upload = newestUploads.get(key)
      if (!upload || !file.isLatestVersion || file.id === upload.id) continue
      // Something that arrived after the upload is not what it replaced.
      if (file.uploadedAt > upload.uploadedAt) continue
      replaced.set(key, [...(replaced.get(key) ?? []), file])
    }

    return [...replaced].map(([key, files]) => ({
      fileId: newestUploads.get(key)!.id,
      replacedIds: files.map((file) => file.id),
      isPrimaryModel: files.some((file) => file.isPrimaryModel === true),
      isItemThumbnail: files.some((file) => file.isItemThumbnail),
    }))
  }

  /**
   * Carry an item version's files onto another version of that item.
   *
   * A file row belongs to one item *version*, so every place that mints a new
   * version - a working copy on an ECO branch, the released revision at merge -
   * starts with no files unless they are brought across. Left alone, a part's
   * CAD and attachments vanish the moment the new row becomes the one listings
   * resolve to.
   *
   * The rows are copied, not moved: the version being superseded keeps owning
   * its own attachments, which is what lets the SUPERSEDED watermark stamp the
   * old revision's PDFs without touching the new one. Copies reference the same
   * `storagePath` rather than duplicating bytes - safe because a rewrite
   * (`replaceContent`) always writes a fresh path and never mutates a blob in
   * place, so the two versions can never scribble on each other.
   *
   * Only the latest non-deleted version of each file comes across. Superseded
   * file versions stay with the row they happened on; the new item version
   * starts from the file as it stands, not its editing history.
   *
   * And only files the new version may have. Until an item is first saved on
   * a branch, that branch works on main's own row, so an unreleased upload
   * from any open change order or workspace can be on the source row, told
   * apart only by its `branchId`. Copied, it would become the new version's
   * file and be released with it. `visibleOn` is required so that every
   * caller says whose files it means.
   */
  static async copyFilesToItem(args: {
    sourceItemId: string
    targetItemId: string
    /**
     * The branch the source row is read from: its own files and main's come
     * across, and those of any other branch stay behind. A null `branchId`
     * takes main's alone. 'every-branch' is only for a row that a single
     * branch has ever worked on.
     */
    visibleOn: { branchId: string | null } | 'every-branch'
    /** Where the copies are visible; null means everywhere (i.e. released). */
    branchId?: string | null
    /**
     * Copy these files and their previews alone, onto a version that has
     * files already. Its primary model and thumbnail are then decided by the
     * caller, so the copies come without those marks.
     */
    only?: ReadonlySet<string>
    tx?: TransactionClient
  }): Promise<number> {
    const {
      sourceItemId,
      targetItemId,
      visibleOn,
      branchId = null,
      only,
      tx,
    } = args

    // Promotion in place - the files already hang off the target.
    if (sourceItemId === targetItemId) return 0

    const client = tx ?? db

    const currentFiles = await client
      .select()
      .from(vaultFiles)
      .where(
        and(
          eq(vaultFiles.itemId, sourceItemId),
          eq(vaultFiles.isLatestVersion, true),
          isNull(vaultFiles.deletedAt),
        ),
      )
    const visibleFiles =
      visibleOn === 'every-branch'
        ? currentFiles
        : await this.filesVisibleOn(currentFiles, visibleOn.branchId, client)
    const previews = new Set(
      visibleFiles.flatMap((file) =>
        only?.has(file.id) && file.thumbnailFileId
          ? [file.thumbnailFileId]
          : [],
      ),
    )
    const sourceFiles = only
      ? visibleFiles.filter(
          (file) => only.has(file.id) || previews.has(file.id),
        )
      : visibleFiles

    if (sourceFiles.length === 0) return 0

    // Ids are minted up front so a CAD file's generated thumbnail can be
    // re-pointed at the copied thumbnail rather than the old version's.
    const newIds = new Map<string, string>()
    for (const file of sourceFiles) {
      newIds.set(file.id, crypto.randomUUID())
    }

    // A link names one version, and only current versions are copied. One to an
    // older version goes to the copy of that file's current version instead,
    // which is the only row of it the target has. `derivativeSourceFileVersion`
    // still says which version it really was.
    const olderSourceIds = sourceFiles
      .map((file) => file.derivativeSourceFileId)
      .filter((id): id is string => id !== null && !newIds.has(id))
    const copyOfSource = new Map(newIds)
    if (olderSourceIds.length > 0) {
      const olderSources = await client
        .select()
        .from(vaultFiles)
        .where(
          and(
            inArray(vaultFiles.id, olderSourceIds),
            eq(vaultFiles.itemId, sourceItemId),
          ),
        )
      for (const older of olderSources) {
        const current = currentVersionOf(sourceFiles, older)
        if (current) copyOfSource.set(older.id, newIds.get(current.id)!)
      }
    }

    await client.insert(vaultFiles).values(
      sourceFiles.map((file) => ({
        id: newIds.get(file.id)!,
        itemId: targetItemId,
        branchId,
        fileName: file.fileName,
        originalFileName: file.originalFileName,
        fileSize: file.fileSize,
        mimeType: file.mimeType,
        fileHash: file.fileHash,
        storageType: file.storageType,
        storagePath: file.storagePath,
        fileVersion: file.fileVersion,
        isLatestVersion: true,
        // A held edit lock belongs to the version it was taken on.
        isCheckedOut: false,
        // Provenance is the upload, not this copy: the file was not re-uploaded
        // by whoever released the change, and listings order on uploadedAt.
        uploadedBy: file.uploadedBy,
        uploadedAt: file.uploadedAt,
        metadata: file.metadata,
        applicability: file.applicability,
        fileCategory: file.fileCategory,
        categorySource: file.categorySource,
        isPrimaryModel: only ? false : file.isPrimaryModel,
        isItemThumbnail: only ? false : file.isItemThumbnail,
        cadMetadata: file.cadMetadata,
        thumbnailFileId: file.thumbnailFileId
          ? (newIds.get(file.thumbnailFileId) ?? null)
          : null,
        // Provenance follows the copy: a derivative checked out onto a branch
        // must point at the branch's copy of its source, not back at the old
        // item version's row. A source that is not part of this copy set keeps
        // its recorded id, so the chain still reaches a row that exists.
        derivativeSourceFileId: file.derivativeSourceFileId
          ? (copyOfSource.get(file.derivativeSourceFileId) ??
            file.derivativeSourceFileId)
          : null,
        derivativeSourceFileVersion: file.derivativeSourceFileVersion,
        derivativeConverter: file.derivativeConverter,
        derivativeConverterVersion: file.derivativeConverterVersion,
      })),
    )

    // A CAD structure snapshot belongs to the file version it describes, so a
    // copied file row carries its snapshot too — otherwise the snapshot would
    // disappear on the first save on a change order or on a part revision.
    // References inside the snapshot follow the copy set the same way source
    // links do above.
    await copyFileStructuresForRows({
      pairs: sourceFiles.map((file) => ({
        sourceFileId: file.id,
        targetFileId: newIds.get(file.id)!,
      })),
      oldToNew: copyOfSource,
      tx: client,
    })

    await copyAnnotationsForRows({ copies: newIds, targetItemId, tx: client })

    return sourceFiles.length
  }

  /**
   * The files of one item row that a reader of the given branch may see: those
   * on no branch, on a main branch, or on that branch itself.
   *
   * A generated preview goes with the file it depicts, whatever its own tag.
   * Converting main's model from a change order tags the preview with that
   * change order but links it from main's file, which would otherwise lose it.
   */
  private static async filesVisibleOn(
    files: Array<typeof vaultFiles.$inferSelect>,
    branchId: string | null,
    client: TransactionClient | typeof db,
  ): Promise<Array<typeof vaultFiles.$inferSelect>> {
    const elsewhere = files.filter((file) => file.branchId !== branchId)
    return this.visibleOf(
      files,
      branchId,
      await this.mainBranchesOf(elsewhere, client),
    )
  }

  /** Those of the branches these files are on that are a design's main. */
  private static async mainBranchesOf(
    files: Array<typeof vaultFiles.$inferSelect>,
    client: TransactionClient | typeof db,
  ): Promise<ReadonlySet<string>> {
    const branchIds = [...new Set(files.flatMap((file) => file.branchId ?? []))]
    if (branchIds.length === 0) return new Set()
    const mains = await client
      .select({ id: branches.id })
      .from(branches)
      .where(
        and(inArray(branches.id, branchIds), eq(branches.branchType, 'main')),
      )
    return new Set(mains.map((row) => row.id))
  }

  private static visibleOf(
    files: Array<typeof vaultFiles.$inferSelect>,
    branchId: string | null,
    mainBranchIds: ReadonlySet<string>,
  ): Array<typeof vaultFiles.$inferSelect> {
    const visible = files.filter(
      (file) =>
        file.branchId === null ||
        file.branchId === branchId ||
        mainBranchIds.has(file.branchId),
    )
    const kept = new Set(
      visible.flatMap((file) =>
        file.thumbnailFileId ? [file.id, file.thumbnailFileId] : [file.id],
      ),
    )
    return files.filter((file) => kept.has(file.id))
  }

  /**
   * What a branch's working copy has to take in because main released other
   * files meanwhile; empty when there is nothing. Conflict detection and the
   * release ask, `mergeFilesFromMain` acts.
   */
  static async planMergeFromMain(args: {
    baseItemId: string | null
    /** The branch's version: its working copy, or still main's own row. */
    ourItemId: string
    theirItemId: string
    branchId: string
    tx?: TransactionClient
  }): Promise<Array<FileChange>> {
    return planFileMerge(await this.filesToMerge(args))
  }

  /**
   * Those of these copies that `planMergeFromMain` has nothing for, any number
   * of them with the same few queries. Main still holds the row each was taken
   * from, and nobody is known to have changed it since (`leftInPlace`).
   */
  static async withoutFilesFromMain<
    T extends { baseItemId: string; ourItemId: string; branchId: string },
  >(copies: Array<T>, tx?: TransactionClient): Promise<Array<T>> {
    const files = await this.filesOfItems(
      copies.flatMap(({ baseItemId, ourItemId }) => [baseItemId, ourItemId]),
      tx,
    )
    return copies.filter((copy) => {
      const { baseItemId, ourItemId, branchId } = copy
      const args = { baseItemId, ourItemId, theirItemId: baseItemId, branchId }
      return planFileMerge(this.versionsToMerge(args, files, null)).length === 0
    })
  }

  /**
   * Bring the files main released onto a branch's working copy, as a rebase
   * brings the fields.
   *
   * A file only one side changed is settled by that change, deletions included.
   * One that both changed needs a side, and without it nothing is written: the
   * callers put the question before they open their transaction, so reaching
   * here without an answer means main moved in between.
   *
   * `targetItemId` is the row to write. It differs from `ourItemId` when the
   * rebase has just minted the working copy from main's old row.
   */
  static async mergeFilesFromMain(args: {
    baseItemId: string | null
    ourItemId: string
    theirItemId: string
    targetItemId: string
    branchId: string
    userId: string
    sideOf: (change: FileChange) => FileMergeSide | null
    tx: TransactionClient
  }): Promise<void> {
    const { theirItemId, targetItemId, branchId, userId, sideOf, tx } = args
    const versions = await this.filesToMerge(args)
    const changes = planFileMerge(versions)

    const unanswered = changes.find(
      (change) => change.conflict && !sideOf(change),
    )
    if (unanswered) {
      throw new ConflictError(
        `${unanswered.display.fieldName} was changed on main and on the branch; choose which one to keep`,
        { operation: 'FileService.mergeFilesFromMain' },
      )
    }
    const { take, keepAsHistory, demote, remove } = fileMergeActions(
      changes,
      sideOf,
    )

    // Rows are found by path, because the target's are not always `ours`.
    const currentAt = (files: Array<VaultFileRow>) =>
      and(
        eq(vaultFiles.itemId, targetItemId),
        inArray(
          vaultFiles.storagePath,
          files.map((file) => file.storagePath),
        ),
        eq(vaultFiles.isLatestVersion, true),
        isNull(vaultFiles.deletedAt),
      )

    const dropped = [...demote, ...remove]
    if (dropped.length > 0) {
      const locked = (
        await tx
          .select({ name: vaultFiles.originalFileName })
          .from(vaultFiles)
          .where(and(currentAt(dropped), eq(vaultFiles.isCheckedOut, true)))
          .limit(1)
      ).at(0)
      if (locked) {
        throw new ResourceLockedError(
          locked.name,
          'checked out for editing, and main has changed it; check it in or cancel the checkout first',
          { operation: 'FileService.mergeFilesFromMain' },
        )
      }
    }
    if (demote.length > 0) {
      await tx
        .update(vaultFiles)
        .set({ isLatestVersion: false, isItemThumbnail: false })
        .where(currentAt(demote))
    }
    if (remove.length > 0) {
      await tx
        .update(vaultFiles)
        .set({
          deletedAt: new Date(),
          deletedBy: userId,
          isItemThumbnail: false,
        })
        .where(currentAt(remove))
    }

    const copy = (files: Array<VaultFileRow>) =>
      this.copyFilesToItem({
        sourceItemId: theirItemId,
        targetItemId,
        visibleOn: { branchId: null },
        branchId,
        only: new Set(files.map((file) => file.id)),
        tx,
      })
    if (keepAsHistory.length > 0) {
      await copy(keepAsHistory)
      await tx
        .update(vaultFiles)
        .set({ isLatestVersion: false })
        .where(currentAt(keepAsHistory))
    }
    if (take.length > 0) await copy(take)

    await this.relinkDerivatives(theirItemId, targetItemId, tx)
    await this.mergeDesignations({ ...versions, targetItemId, tx })
  }

  /**
   * Point the source links that name a file of one item version at the other's
   * own row for it.
   *
   * A file taken over alone arrives naming its source on main's version,
   * because the source was not copied with it: the branch had it already. The
   * same content is the same file. Failing that, when both sides uploaded the
   * source, it is the one of that name. A link to another item's file, as a
   * converter writes when it splits an assembly, is right as it is.
   */
  private static async relinkDerivatives(
    fromItemId: string,
    itemId: string,
    tx: TransactionClient,
  ): Promise<void> {
    const files = await tx
      .select()
      .from(vaultFiles)
      .where(eq(vaultFiles.itemId, itemId))
    const own = new Set(files.map((file) => file.id))
    const strays = files.flatMap((file) =>
      file.derivativeSourceFileId && !own.has(file.derivativeSourceFileId)
        ? [{ id: file.id, sourceId: file.derivativeSourceFileId }]
        : [],
    )
    if (strays.length === 0) return

    const sources = await tx
      .select()
      .from(vaultFiles)
      .where(
        and(
          eq(vaultFiles.itemId, fromItemId),
          inArray(
            vaultFiles.id,
            strays.map((stray) => stray.sourceId),
          ),
        ),
      )
    const present = files.filter((file) => file.deletedAt === null)
    for (const { id, sourceId } of strays) {
      const source = sources.find((file) => file.id === sourceId)
      if (!source) continue
      const ownSource =
        files.find((file) => file.storagePath === source.storagePath) ??
        currentVersionOf(present, { ...source, itemId, isLatestVersion: false })
      if (!ownSource) continue
      await tx
        .update(vaultFiles)
        .set({ derivativeSourceFileId: ownSource.id })
        .where(eq(vaultFiles.id, id))
    }
  }

  /**
   * The primary model and the item thumbnail after a merge: main's choice if
   * the branch made none of its own, or if the file it chose is gone.
   *
   * A choice is a path, like the files themselves. A dead row counts, because
   * a check-in leaves the primary mark on the version it replaced.
   */
  private static async mergeDesignations(args: {
    base: Array<VaultFileRow>
    ours: Array<VaultFileRow>
    theirs: Array<VaultFileRow>
    targetItemId: string
    tx: TransactionClient
  }): Promise<void> {
    const { base, ours, theirs, targetItemId, tx } = args
    const merged = await tx
      .select()
      .from(vaultFiles)
      .where(
        and(
          eq(vaultFiles.itemId, targetItemId),
          eq(vaultFiles.isLatestVersion, true),
          isNull(vaultFiles.deletedAt),
        ),
      )

    for (const flag of ['isPrimaryModel', 'isItemThumbnail'] as const) {
      const scopes = new Map(
        [...theirs, ...base]
          .filter((file) => file[flag])
          .map((file) => [JSON.stringify(file.applicability), file]),
      )
      for (const [scope, { applicability }] of scopes) {
        const chosenIn = (files: Array<VaultFileRow>) =>
          files
            .filter(
              (file) =>
                file[flag] && JSON.stringify(file.applicability) === scope,
            )
            .map((file) => file.storagePath)
            .sort()
        const branchChose =
          chosenIn(ours).join('\n') !== chosenIn(base).join('\n')
        if (branchChose && chosenIn(merged).length > 0) continue

        // Nothing to take over when main's choice is a file the branch did not
        // take. No choice at all is one: the thumbnail was cleared.
        const theirChoice = chosenIn(theirs)
        const target = merged.find(
          (file) =>
            theirChoice.includes(file.storagePath) &&
            JSON.stringify(file.applicability) === scope,
        )
        if (target?.[flag] || (!target && theirChoice.length > 0)) continue
        await tx
          .update(vaultFiles)
          .set({ [flag]: false })
          .where(
            and(
              eq(vaultFiles.itemId, targetItemId),
              eq(vaultFiles[flag], true),
              applicability
                ? eq(vaultFiles.applicability, applicability)
                : isNull(vaultFiles.applicability),
            ),
          )
        if (!target) continue
        await tx
          .update(vaultFiles)
          .set({ [flag]: true })
          .where(eq(vaultFiles.id, target.id))
      }
    }
  }

  /**
   * The rows of the three versions a merge compares, dead ones included, each
   * as its own reader sees it. Nothing without a base: there is no telling who
   * changed what.
   *
   * Main changes the base where it stands until it releases another version. It
   * counts as it was when the branch took its copy.
   */
  private static async filesToMerge(args: {
    baseItemId: string | null
    ourItemId: string
    theirItemId: string
    branchId: string
    tx?: TransactionClient
  }): Promise<{
    base: Array<VaultFileRow>
    ours: Array<VaultFileRow>
    theirs: Array<VaultFileRow>
    shared: boolean
  }> {
    const { baseItemId, ourItemId, theirItemId, tx } = args
    if (!baseItemId) {
      return {
        base: [],
        ours: [],
        theirs: [],
        shared: ourItemId === baseItemId,
      }
    }
    return this.versionsToMerge(
      { ...args, baseItemId },
      await this.filesOfItems([baseItemId, ourItemId, theirItemId], tx),
      await changesInPlace(baseItemId, ourItemId, tx),
    )
  }

  private static async filesOfItems(
    itemIds: Array<string>,
    tx?: TransactionClient,
  ): Promise<FilesOfItems> {
    const client = tx ?? db
    const wanted = [...new Set(itemIds)]
    const byItem = new Map(
      wanted.map((itemId) => [itemId, [] as Array<VaultFileRow>]),
    )
    for (let i = 0; i < wanted.length; i += LOOKUP_CHUNK) {
      const rows = await client
        .select()
        .from(vaultFiles)
        .where(inArray(vaultFiles.itemId, wanted.slice(i, i + LOOKUP_CHUNK)))
      for (const row of rows) byItem.get(row.itemId)?.push(row)
    }
    return {
      byItem,
      mainBranchIds: await this.mainBranchesOf(
        [...byItem.values()].flat(),
        client,
      ),
    }
  }

  private static versionsToMerge(
    {
      baseItemId,
      ourItemId,
      theirItemId,
      branchId,
    }: {
      baseItemId: string
      ourItemId: string
      theirItemId: string
      branchId: string
    },
    { byItem, mainBranchIds }: FilesOfItems,
    since: ChangesInPlace | null,
  ) {
    const shared = ourItemId === baseItemId
    const seenFrom = (itemId: string, reader: string | null) =>
      this.visibleOf(byItem.get(itemId) ?? [], reader, mainBranchIds)
    const theirs = seenFrom(theirItemId, null)
    const ours = seenFrom(ourItemId, branchId)
    const base = seenFrom(baseItemId, null)
    return {
      // A new version of a file is recorded by no commit, so the row main
      // still has is always worked out
      base:
        since || (baseItemId === theirItemId && !shared)
          ? filesAsTaken(base, ours, since)
          : base,
      ours,
      theirs,
      shared,
    }
  }

  /**
   * Delete a file (soft delete)
   */
  static async deleteFile(
    fileId: string,
    userId: string,
    judged?: JudgedContent,
  ): Promise<void> {
    const file = await this.getFileMetadata(fileId)

    if (!file) {
      throw new NotFoundError('File', fileId)
    }

    if (file.deletedAt) {
      throw new ValidationError('File is already deleted')
    }

    // Check if file is checked out
    if (file.isCheckedOut) {
      throw new ResourceLockedError('File', 'Cannot delete a checked-out file')
    }

    // Get item for tracking
    const item = await db
      .select()
      .from(items)
      .where(eq(items.id, file.itemId))
      .limit(1)
      .then((r) => r.at(0))

    // Soft delete, with its fact in the same transaction.
    await db.transaction(async (tx) => {
      await holdContent(tx, [judged])
      const deleted = (
        await tx
          .update(vaultFiles)
          .set({
            deletedAt: new Date(),
            deletedBy: userId,
          })
          .where(eq(vaultFiles.id, fileId))
          .returning()
      ).at(0)
      if (!deleted) {
        throw new NotFoundError('File', fileId, { operation: 'deleteFile' })
      }
      await recordFileEvent(tx, FILE_DELETED, userId, null, deleted)
    })

    // Log delete action
    await this.logAction({
      fileId,
      action: 'delete',
      performedBy: userId,
      details: {
        originalFileName: file.originalFileName,
      },
    })

    // Track file removal in commit history
    if (item?.designId) {
      try {
        // Determine which branch to commit to
        const branchInfo = await ItemService.getItemBranchInfo(file.itemId, {
          userId,
        })
        let targetBranchId: string | null = file.branchId

        if (!targetBranchId) {
          if (branchInfo) {
            targetBranchId = branchInfo.branchId
          } else {
            const mainBranch = await BranchService.getMainBranch(item.designId)
            targetBranchId = mainBranch?.id || null
          }
        }

        if (targetBranchId) {
          await CommitService.create(
            {
              branchId: targetBranchId,
              message: `File removed from ${item.itemNumber || 'item'}: ${file.originalFileName}`,
              itemChanges: [
                {
                  itemId: file.itemId,
                  changeType: 'modified',
                  fieldChanges: [
                    {
                      fieldName: 'file_removed',
                      fieldPath: 'files',
                      oldValue: {
                        fileId,
                        fileName: file.originalFileName,
                        fileSize: file.fileSize,
                        mimeType: file.mimeType,
                      },
                      newValue: null,
                      fieldCategory: 'attribute',
                    },
                  ],
                },
              ],
            },
            userId,
          )
        }
      } catch (error) {
        vaultLogger.warn(
          { err: error },
          'Failed to create commit for file deletion',
        )
      }
    }
  }

  /**
   * Restore a deleted file
   */
  static async restoreFile(fileId: string, userId: string): Promise<void> {
    const file = await this.getFileMetadata(fileId)

    if (!file) {
      throw new NotFoundError('File', fileId)
    }

    if (!file.deletedAt) {
      throw new ValidationError('File is not deleted')
    }

    // The restore and its fact commit together, conditional on the row still
    // being deleted, so two restores racing record one restoration.
    const restored = await db.transaction(async (tx) => {
      const row = (
        await tx
          .update(vaultFiles)
          .set({
            deletedAt: null,
            deletedBy: null,
          })
          .where(
            and(eq(vaultFiles.id, fileId), isNotNull(vaultFiles.deletedAt)),
          )
          .returning()
      ).at(0)
      if (!row) return false
      await recordFileEvent(tx, FILE_RESTORED, userId, null, row)
      return true
    })
    if (!restored) {
      throw new ValidationError('File is not deleted')
    }

    // Log restore action
    await this.logAction({
      fileId,
      action: 'restore',
      performedBy: userId,
      details: {
        originalFileName: file.originalFileName,
      },
    })
  }

  /**
   * Name the holder of a file's edit lock, and refuse.
   *
   * Every way of losing the lock ends here, so what a loser is told does not
   * depend on which way they lost. The holder is named as a person rather
   * than as the raw user id the message used to carry: `getFileLockStatus`
   * already discloses that person's name and email to anyone who can see the
   * file, so this reveals nothing new and reads like an answer.
   */
  private static async refuseLockedByAnother(
    fileId: string,
    holderId: string | null,
  ): Promise<never> {
    const holder = holderId
      ? await db
          .select({ name: users.name, email: users.email })
          .from(users)
          .where(eq(users.id, holderId))
          .limit(1)
      : []

    throw new ResourceLockedError(
      'File',
      `already checked out by ${holder.at(0)?.name || holder.at(0)?.email || 'another user'}`,
      { operation: 'FileService.checkOutFile', fileId },
    )
  }

  /**
   * Take the edit lock on a file row that is free and not deleted.
   *
   * `is_checked_out = false` and `deleted_at IS NULL` ride in the UPDATE's own
   * WHERE, so the row's state at write time decides the winner. An empty
   * `returning()` is an ordinary outcome — somebody else got there — which is
   * why this answers `false` rather than throwing or using `takeFirst`.
   */
  private static async claimFileLock(
    fileId: string,
    userId: string,
  ): Promise<boolean> {
    const claimed = await db
      .update(vaultFiles)
      .set({
        isCheckedOut: true,
        checkedOutBy: userId,
        checkedOutAt: new Date(),
      })
      .where(
        and(
          eq(vaultFiles.id, fileId),
          eq(vaultFiles.isCheckedOut, false),
          isNull(vaultFiles.deletedAt),
        ),
      )
      .returning({ id: vaultFiles.id })

    return claimed.at(0) !== undefined
  }

  /**
   * Unwind one file's checkout, but only while it is still expired.
   *
   * `forceReleaseLock` is the admin unlock: it clears whatever is there, which
   * is right for a person pressing the button and wrong on this path. Between
   * reading a stale lock and releasing it, another caller can claim the row
   * fresh, and an unconditional clear would take that brand-new lock away —
   * reintroducing, one layer down, the very overwrite this method exists to
   * prevent. The age predicate is `cleanupExpiredCheckouts`' own, narrowed to
   * a single row: a lock claimed since the read carries a `checked_out_at` of
   * now, so it cannot match, and the release becomes a no-op instead of theft.
   *
   * The history entry matches what `forceReleaseLock(…, 'auto-expired')`
   * wrote, so the audit trail for an auto-expiry is unchanged.
   */
  private static async releaseExpiredLock(
    fileId: string,
    releasedBy: string,
  ): Promise<boolean> {
    const cutoff = new Date(
      Date.now() - MAX_FILE_CHECKOUT_HOURS * 60 * 60 * 1000,
    )

    const released = await db
      .update(vaultFiles)
      .set({
        isCheckedOut: false,
        checkedOutBy: null,
        checkedOutAt: null,
      })
      .where(
        and(
          eq(vaultFiles.id, fileId),
          eq(vaultFiles.isCheckedOut, true),
          lt(vaultFiles.checkedOutAt, cutoff),
        ),
      )
      .returning({ id: vaultFiles.id })

    if (!released.at(0)) return false

    await this.logAction({
      fileId,
      action: 'auto-expired',
      performedBy: releasedBy,
      details: { reason: 'auto-expired' },
    })

    return true
  }

  /**
   * Check out a file (lock for editing)
   *
   * The claim is a compare-and-set, not a decision taken from a SELECT moments
   * earlier. It used to be the latter: read the row, conclude in JavaScript
   * that nobody held it, then `UPDATE … WHERE id = $1` unconditionally. Two
   * callers reaching that read together both concluded the file was free and
   * both wrote, and the second silently overwrote the first — two people
   * holding the same exclusive lock on a binary CAD file, which is precisely
   * the lost work check-out exists to prevent. Nothing surfaced it: the loser
   * got a 200 and a lock they did not have.
   *
   * Same shape as `CheckoutService.claimExistingCheckout` for item checkouts,
   * down to the two passes. The second pass exists for two states only — an
   * expired lock this call has just unwound, and a lock released between the
   * first claim and the read that followed it. Spinning against live
   * contention would turn a 423 into a hang.
   */
  static async checkOutFile(fileId: string, userId: string): Promise<void> {
    for (let attempt = 0; attempt < 2; attempt++) {
      const file = await this.getFileMetadata(fileId)

      if (!file) {
        throw new NotFoundError('File', fileId)
      }

      if (file.deletedAt) {
        throw new ValidationError('Cannot check out a deleted file')
      }

      if (file.isCheckedOut) {
        // Only an expired lock may be taken off its holder.
        if (!FileService.isLockExpired(file.checkedOutAt)) {
          await FileService.refuseLockedByAnother(fileId, file.checkedOutBy)
        }
        if (!(await FileService.releaseExpiredLock(fileId, userId))) {
          // Somebody else unwound it first, or re-took it fresh. Either way
          // the read above is stale — go round and decide against the truth.
          continue
        }
      }

      if (await FileService.claimFileLock(fileId, userId)) {
        // Logged only on a real claim: a checkout entry for a caller who
        // never held the lock is a lie in the file's history.
        await this.logAction({
          fileId,
          action: 'checkout',
          performedBy: userId,
          details: {
            originalFileName: file.originalFileName,
          },
        })
        return
      }
    }

    // Two passes and the lock is still not ours. Name whoever holds it now,
    // or say the row was contended throughout. What must never happen is
    // returning as though the checkout had succeeded.
    const settled = await this.getFileMetadata(fileId)
    if (settled?.isCheckedOut) {
      await FileService.refuseLockedByAnother(fileId, settled.checkedOutBy)
    }
    throw new ResourceLockedError(
      'File',
      'contended by concurrent checkouts; try again',
      { operation: 'FileService.checkOutFile', fileId },
    )
  }

  /**
   * Retire the current head of a file's version chain, inside the caller's
   * transaction, and say whether this caller is the one who retired it.
   *
   * The same compare-and-set `checkOutFile` uses for the edit lock, applied to
   * the version chain: `is_latest_version = true` rides the UPDATE's own WHERE
   * and the write is read back with `.returning()`, so the row's state at write
   * time decides who supersedes it. An empty result is an ordinary outcome —
   * somebody else's new version already took the head — which is why this
   * answers `false` rather than throwing. Callers pass whichever of their own
   * read-time preconditions must still hold at write time as `guards`; a
   * precondition checked only by an earlier SELECT is not a precondition.
   *
   * The lock columns are cleared alongside the flags because a superseded row
   * is nobody's to edit. `checkInFile` used to leave `is_checked_out = true`
   * and its holder on the row it demoted — only the no-new-data branch cleared
   * them — so every version created by a check-in left behind a frozen row
   * still advertising a checkout that could never be checked in. That leaked
   * into `getFileLockStatus`, into the admin unlock list, and into
   * `cleanupExpiredCheckouts`, which dutifully "expired" locks on history.
   */
  private static async demoteLatestVersion(
    tx: TransactionClient,
    fileId: string,
    ...guards: Array<SQL>
  ): Promise<boolean> {
    const demoted = await tx
      .update(vaultFiles)
      .set({
        isLatestVersion: false,
        // The thumbnail designation moves to the new version, so it must not
        // linger here and give the item two candidates.
        isItemThumbnail: false,
        isCheckedOut: false,
        checkedOutBy: null,
        checkedOutAt: null,
      })
      .where(
        and(
          eq(vaultFiles.id, fileId),
          eq(vaultFiles.isLatestVersion, true),
          ...guards,
        ),
      )
      .returning({ id: vaultFiles.id })

    return demoted.at(0) !== undefined
  }

  /**
   * Drop a blob written for a row that was never inserted.
   *
   * Every path that writes to the vault stores the bytes *before* the row that
   * names them, because the reverse order is worse: a demote that commits and
   * a store that then fails leaves the file with no latest version at all,
   * which is unrecoverable without hand-editing the table. Storing first makes
   * the failure mode an unreferenced blob instead, and nothing reaches a blob
   * except through the row that names it — so an orphan is invisible, not
   * corrupting. This is best effort for that reason: it tidies up when it can,
   * and a failure here is logged rather than raised over the error the caller
   * is already reporting.
   */
  private static async discardOrphanedBlob(storagePath: string): Promise<void> {
    try {
      const storage = await this.getStorage()
      await storage.delete(storagePath)
    } catch (error) {
      vaultLogger.warn(
        { err: error, storagePath },
        'Failed to discard an orphaned vault blob',
      )
    }
  }

  /**
   * The file a new version says it was derived from, checked.
   *
   * It must be a file of the same item, because the copies made for a working
   * version and a release follow the link within that item. It must also be
   * visible where the new version goes: on no branch, on main, or on the same
   * branch. Otherwise a file on main could name one that exists only on an
   * open change order.
   *
   * Any version will do. An export of version 1 can arrive after version 2 was
   * checked in, and version 1 is then the truth.
   */
  private static async resolveDerivativeSource(args: {
    sourceFileId: string
    itemId: string
    branchId: string | null
  }): Promise<{ id: string; fileVersion: number }> {
    const { sourceFileId, itemId, branchId } = args
    const source = await db
      .select({
        id: vaultFiles.id,
        itemId: vaultFiles.itemId,
        fileVersion: vaultFiles.fileVersion,
        deletedAt: vaultFiles.deletedAt,
        branchId: vaultFiles.branchId,
        branchType: branches.branchType,
      })
      .from(vaultFiles)
      .leftJoin(branches, eq(branches.id, vaultFiles.branchId))
      .where(eq(vaultFiles.id, sourceFileId))
      .limit(1)
      .then((rows) => rows.at(0))

    if (!source) {
      throw new NotFoundError('File', sourceFileId)
    }
    const refuse = (message: string, code: string) =>
      new ValidationError(message, [
        { field: 'derivativeSourceFileId', message, code },
      ])
    if (source.itemId !== itemId) {
      throw refuse(
        'The derivative source must be a file of the same item',
        'DERIVATIVE_SOURCE_OTHER_ITEM',
      )
    }
    if (source.deletedAt) {
      throw refuse(
        'A derivative cannot point at a deleted source file',
        'DERIVATIVE_SOURCE_DELETED',
      )
    }
    if (
      source.branchId !== null &&
      source.branchId !== branchId &&
      source.branchType !== BRANCH_TYPES.main
    ) {
      throw refuse(
        'The derivative source is on another branch',
        'DERIVATIVE_SOURCE_OTHER_BRANCH',
      )
    }
    return { id: source.id, fileVersion: source.fileVersion }
  }

  /**
   * Check in a file (unlock and optionally upload new version)
   *
   * `derivativeSourceFileId` says what the new version was derived from, as it
   * does on an upload. Without it the file is still derived from what it was
   * derived from, but nobody has said from which version, or that a converter
   * wrote these bytes, so neither is claimed.
   */
  static async checkInFile(
    fileId: string,
    userId: string,
    newFileData?: Buffer,
    metadata?: FileUploadMetadata,
    derivativeSourceFileId?: string,
    judged?: JudgedContent,
  ): Promise<FileRecord | null> {
    const file = await this.getFileMetadata(fileId)

    if (!file) {
      throw new NotFoundError('File', fileId)
    }

    if (!file.isCheckedOut) {
      throw new ValidationError('File is not checked out')
    }

    if (file.checkedOutBy !== userId) {
      throw new PermissionDeniedError('file', 'check in')
    }

    let newVersion: FileRecord | null = null

    // If new file data provided, create new version
    if (newFileData && metadata) {
      // Get item info
      const result = await db
        .select()
        .from(items)
        .where(eq(items.id, file.itemId))
        .limit(1)

      const item = result.at(0)

      if (!item) {
        throw new NotFoundError('Item', file.itemId)
      }

      if (derivativeSourceFileId === fileId) {
        throw new ValidationError('A file cannot be derived from itself', [
          {
            field: 'derivativeSourceFileId',
            message: 'The source is the file being checked in',
            code: 'DERIVATIVE_SOURCE_SELF',
          },
        ])
      }
      const derivativeSource = derivativeSourceFileId
        ? await this.resolveDerivativeSource({
            sourceFileId: derivativeSourceFileId,
            itemId: file.itemId,
            branchId: file.branchId,
          })
        : null

      // The same naming rule as an upload, with the chain being extended
      // excluded from the clash check: a new version of `10298.sldprt` stays
      // `10298.sldprt` whatever the local copy was called, while anything the
      // rule does not rename (a PDF, a STEP, any file under the default
      // `preserve` mode) takes the name it was checked in with.
      const stored: FileUploadMetadata = {
        ...metadata,
        ...(await this.resolveStoredFileName({
          item,
          submittedFileName: metadata.originalFileName,
          branchId: file.branchId,
          replacingFileId: file.id,
        })),
      }

      // Create new version
      const newVersionNumber = file.fileVersion + 1
      const newFileId = crypto.randomUUID()
      const fileHash = await generateFileHash(newFileData)
      const sanitized = sanitizeFilename(stored.originalFileName)
      const storagePath = generateStoragePath(
        item.masterId,
        item.revision,
        newFileId,
        newVersionNumber,
        sanitized,
      )

      // Store new version first: the bytes are the side effect that cannot be
      // rolled back, so they go outside the transaction, and the path is keyed
      // on a fresh id that nothing else can collide with.
      const storage = await this.getStorage()
      await storage.store(storagePath, newFileData)

      const extractedMetadata = await extractFileMetadata(
        stored.originalFileName,
        stored.mimeType,
        newFileData,
      )

      // Demote and insert as one unit. Two check-ins of the same file — a
      // double-submitted upload is enough — each demoted the old row and each
      // inserted a row claiming to be version N+1 and latest. Two heads of one
      // chain is a state no reader models: `listItemFiles` shows the file
      // twice, `listFileVersions` reports a duplicated version number, and
      // which bytes an item's "current" drawing means depends on row order.
      const write = db.transaction(async (tx) => {
        await holdContent(tx, [judged])
        // The ownership precondition read above rides into the WHERE with the
        // chain-head predicate: the lock must still be ours at write time, not
        // merely have been ours when we looked.
        const won = await FileService.demoteLatestVersion(
          tx,
          fileId,
          eq(vaultFiles.checkedOutBy, userId),
        )
        if (!won) return null

        // Insert new version record (preserve branchId from original file)
        return recordFileEvent(
          tx,
          FILE_CHECKED_IN,
          userId,
          fileId,
          takeFirst(
            await tx
              .insert(vaultFiles)
              .values({
                id: newFileId,
                itemId: file.itemId,
                branchId: file.branchId,
                fileName: sanitized,
                originalFileName: stored.originalFileName,
                fileSize: newFileData.length,
                mimeType: stored.mimeType,
                fileHash,
                storageType: (process.env.VAULT_TYPE as string) || 'local',
                storagePath,
                fileVersion: newVersionNumber,
                isLatestVersion: true,
                isCheckedOut: false,
                uploadedBy: userId,
                metadata: { ...extractedMetadata, ...stored },
                applicability: file.applicability,
                // The category rides the version chain. A manual category is a
                // person's answer about the file's role, which a new revision of
                // the same file does not change; an auto category is re-detected,
                // since the replacement may be a different kind of file entirely.
                fileCategory:
                  file.categorySource === 'manual'
                    ? file.fileCategory
                    : detectFileCategory(
                        stored.originalFileName,
                        stored.mimeType,
                      ),
                categorySource: file.categorySource,
                // Carry the thumbnail designation onto the new version, but only if
                // the replacement is still a usable image
                isItemThumbnail:
                  file.isItemThumbnail &&
                  isThumbnailableImage(
                    stored.originalFileName,
                    stored.mimeType,
                  ),
                derivativeSourceFileId:
                  derivativeSource?.id ?? file.derivativeSourceFileId,
                derivativeSourceFileVersion:
                  derivativeSource?.fileVersion ?? null,
              })
              .returning(),
          ),
        )
      })
      const newRecord = await write.catch(async (error: unknown) => {
        await FileService.discardOrphanedBlob(storagePath)
        throw error
      })

      if (!newRecord) {
        await FileService.discardOrphanedBlob(storagePath)
        throw new ConflictError(
          `File '${file.originalFileName}' was superseded or unlocked while this check-in was being written; check the file's current version before checking in again`,
          { operation: 'FileService.checkInFile', fileId },
        )
      }

      newVersion = newRecord as FileRecord
    } else {
      // Just unlock without new version
      await db
        .update(vaultFiles)
        .set({
          isCheckedOut: false,
          checkedOutBy: null,
          checkedOutAt: null,
        })
        .where(eq(vaultFiles.id, fileId))
    }

    // Log checkin action
    await this.logAction({
      fileId,
      action: 'checkin',
      performedBy: userId,
      details: {
        originalFileName: file.originalFileName,
        newVersion: newVersion ? newVersion.fileVersion : null,
        ...(derivativeSourceFileId && newVersion
          ? {
              derivativeSourceFileId: newVersion.derivativeSourceFileId,
              derivativeSourceFileVersion:
                newVersion.derivativeSourceFileVersion,
            }
          : {}),
      },
    })

    return newVersion
  }

  /**
   * Replace a file's content with system-generated bytes, as a new version.
   *
   * This is the path for machine-authored rewrites — stamping a watermark,
   * embedding a signature — which have no human holding a checkout to check
   * back in. It is deliberately *not* an escape hatch around the lock:
   *
   * - A file someone has checked out is refused. They are mid-edit, and their
   *   check-in would silently discard whatever we wrote underneath them.
   * - Only the latest version is replaceable. Superseded versions are frozen
   *   history and rewriting one would make the chain lie.
   * - The previous version keeps its bytes and stays downloadable, so the
   *   pre-stamp original is always recoverable.
   *
   * `action` is what lands in the file's history — 'watermark', 'sign', and so
   * on — so the trail says what the machine did, not a generic 'checkin'.
   *
   * All three refusals are re-checked in the demote's WHERE, so losing to a
   * concurrent writer raises `ConflictError` (409) rather than producing a
   * second chain head. `ConflictError` is the right class for the two callers
   * of this method. `JobService.markFailed` does not consult an error
   * allowlist — it re-queues *any* thrown error until `maxAttempts`, so the
   * watermark job's retry does not depend on the class chosen here; the only
   * allowlist in the tree, `isRetryableError`, governs the browser's fetch
   * client, and 409 is deliberately absent from it because a superseded write
   * must be re-read before it is re-attempted, never blindly replayed. PDF
   * signing is a synchronous route, where 409 is what tells the caller their
   * view of the file is stale — as distinct from the 423 this raises when a
   * person holds the edit lock.
   */
  static async replaceContent(args: {
    fileId: string
    data: Buffer
    /** Recorded as the uploader of the new version. */
    userId: string
    /** History action for the rewrite, e.g. 'watermark'. */
    action: string
    details?: Record<string, unknown>
    /** As `UploadFileOptions.judged`: a rewrite somebody asked for has one. */
    judged?: JudgedContent
  }): Promise<FileRecord> {
    const { fileId, data, userId, action } = args

    const file = await this.getFileMetadata(fileId)
    if (!file) throw new NotFoundError('File', fileId)

    if (file.deletedAt) {
      throw new ValidationError('File has been deleted')
    }
    if (!file.isLatestVersion) {
      throw new ValidationError(
        'Only the latest version of a file can be rewritten',
      )
    }
    if (file.isCheckedOut) {
      throw new ResourceLockedError(
        file.originalFileName,
        'checked out for editing',
        { operation: 'FileService.replaceContent', fileId },
      )
    }

    const item = (
      await db.select().from(items).where(eq(items.id, file.itemId)).limit(1)
    ).at(0)

    if (!item) throw new NotFoundError('Item', file.itemId)

    const newVersionNumber = file.fileVersion + 1
    const newFileId = crypto.randomUUID()
    const fileHash = await generateFileHash(data)
    const storagePath = generateStoragePath(
      item.masterId,
      item.revision,
      newFileId,
      newVersionNumber,
      file.fileName,
    )

    // Bytes first, and deliberately so. This used to demote the current version
    // and only then store the new one, which meant a storage failure — a full
    // disk, an S3 timeout — committed the demote and then threw, leaving the
    // file with no latest version at all: invisible to `listItemFiles`,
    // undownloadable, and recoverable only by hand-editing the table. Storing
    // first turns that same failure into an unreferenced blob and no database
    // change whatsoever.
    const storage = await this.getStorage()
    await storage.store(storagePath, data)

    const write = db.transaction(async (tx) => {
      await holdContent(tx, [args.judged])
      // Every precondition read above rides into the WHERE, because a machine
      // rewrite runs unattended and its read can be arbitrarily stale: the row
      // must still be the chain head, still undeleted, and still unlocked at
      // the moment the demote lands.
      const won = await FileService.demoteLatestVersion(
        tx,
        fileId,
        isNull(vaultFiles.deletedAt),
        eq(vaultFiles.isCheckedOut, false),
      )
      if (!won) return null

      // This demotes the head of a version chain and inserts its successor,
      // which is literally the `file.checked_in` contract — and it recorded
      // nothing. It is the path the superseded-watermark job and the signed
      // release PDF writer both take, so the artefact an audit or ERP consumer
      // most needs was the one that never reached the log.
      return recordFileEvent(
        tx,
        FILE_CHECKED_IN,
        userId,
        fileId,
        takeFirst(
          await tx
            .insert(vaultFiles)
            .values({
              id: newFileId,
              itemId: file.itemId,
              branchId: file.branchId,
              fileName: file.fileName,
              originalFileName: file.originalFileName,
              fileSize: data.length,
              mimeType: file.mimeType,
              fileHash,
              storageType: (process.env.VAULT_TYPE as string) || 'local',
              storagePath,
              fileVersion: newVersionNumber,
              isLatestVersion: true,
              isCheckedOut: false,
              uploadedBy: userId,
              // The rewrite replaces bytes, not meaning: the file is the same
              // document playing the same role, so its category and description
              // ride across verbatim rather than being re-detected.
              metadata: {
                ...(file.metadata as Record<string, unknown> | null),
                [action]: { at: new Date().toISOString(), ...args.details },
              },
              applicability: file.applicability,
              fileCategory: file.fileCategory,
              categorySource: file.categorySource,
              isItemThumbnail: file.isItemThumbnail,
              thumbnailFileId: file.thumbnailFileId,
              // The same content, stamped or signed: still made from what it
              // was made from.
              derivativeSourceFileId: file.derivativeSourceFileId,
              derivativeSourceFileVersion: file.derivativeSourceFileVersion,
              derivativeConverter: file.derivativeConverter,
              derivativeConverterVersion: file.derivativeConverterVersion,
            })
            .returning(),
        ),
      )
    })
    const newRecord = await write.catch(async (error: unknown) => {
      await FileService.discardOrphanedBlob(storagePath)
      throw error
    })

    if (!newRecord) {
      await FileService.discardOrphanedBlob(storagePath)
      throw new ConflictError(
        `File '${file.originalFileName}' was superseded, deleted, or checked out while its ${action} was being written; re-read the current version and retry`,
        { operation: 'FileService.replaceContent', fileId },
      )
    }

    await this.logAction({
      fileId: newFileId,
      action,
      performedBy: userId,
      details: {
        originalFileName: file.originalFileName,
        previousFileId: fileId,
        previousVersion: file.fileVersion,
        newVersion: newVersionNumber,
        ...args.details,
      },
    })

    return newRecord as FileRecord
  }

  /**
   * Get file history
   */
  static async getFileHistory(fileId: string): Promise<Array<any>> {
    const history = await db
      .select()
      .from(vaultFileHistory)
      .where(eq(vaultFileHistory.fileId, fileId))
      .orderBy(desc(vaultFileHistory.performedAt))

    return history
  }

  /**
   * Log an action in the file history
   */
  private static async logAction(params: {
    fileId: string
    action: string
    performedBy: string
    details?: any
  }): Promise<void> {
    await db.insert(vaultFileHistory).values({
      fileId: params.fileId,
      action: params.action,
      performedBy: params.performedBy,
      details: params.details || {},
    })
  }

  /**
   * Log an access that hands an open stream to the caller. If the log fails
   * the caller never receives the stream, so nobody else can close it.
   */
  private static async logStreamedAction(
    stream: ReadableStream,
    params: Parameters<typeof FileService.logAction>[0],
  ): Promise<void> {
    try {
      await this.logAction(params)
    } catch (error) {
      await stream.cancel().catch(() => {})
      throw error
    }
  }

  /**
   * Get storage statistics
   */
  static async getStorageStats(): Promise<{
    totalFiles: number
    totalSize: number
    filesByType: Record<string, number>
  }> {
    const files = await db
      .select()
      .from(vaultFiles)
      .where(isNull(vaultFiles.deletedAt))

    const totalFiles = files.length
    const totalSize = files.reduce(
      (sum, file) => sum + Number(file.fileSize),
      0,
    )

    const filesByType: Record<string, number> = {}
    files.forEach((file) => {
      const type = file.mimeType.split('/')[0]!
      filesByType[type] = (filesByType[type] || 0) + 1
    })

    return { totalFiles, totalSize, filesByType }
  }

  /**
   * Get the primary CAD model file for an item
   * Returns the file marked as isPrimaryModel, or null if none
   */
  static async getPrimaryModel(
    itemId: string,
    selections?: Record<string, string>,
  ): Promise<FileRecord | null> {
    const files = await db
      .select()
      .from(vaultFiles)
      .where(
        and(
          eq(vaultFiles.itemId, itemId),
          eq(vaultFiles.isPrimaryModel, true),
          eq(vaultFiles.isLatestVersion, true),
          isNull(vaultFiles.deletedAt),
        ),
      )
      .orderBy(desc(vaultFiles.uploadedAt))

    const records = files as Array<FileRecord>
    if (!selections) {
      return (
        records.find((file) => !file.applicability) ?? records.at(0) ?? null
      )
    }

    const effective = records.filter((file) =>
      applicabilityMatches(file.applicability, selections),
    )
    return (
      effective.find((file) => Boolean(file.applicability)) ??
      effective.find((file) => !file.applicability) ??
      null
    )
  }

  /**
   * Get the image file a user has designated as this item's thumbnail, if any.
   */
  static async getDesignatedThumbnail(
    itemId: string,
  ): Promise<FileRecord | null> {
    const [file] = await db
      .select()
      .from(vaultFiles)
      .where(
        and(
          eq(vaultFiles.itemId, itemId),
          eq(vaultFiles.isItemThumbnail, true),
          eq(vaultFiles.isLatestVersion, true),
          isNull(vaultFiles.deletedAt),
        ),
      )
      .limit(1)

    return (file as FileRecord | undefined) ?? null
  }

  /**
   * Get the thumbnail file ID for an item.
   * Precedence: an image the user explicitly designated, then the generated
   * thumbnail of the primary model, then any file's generated thumbnail.
   */
  static async getItemThumbnailFileId(itemId: string): Promise<string | null> {
    // A user-designated image wins over anything auto-generated
    const designated = await this.getDesignatedThumbnail(itemId)
    if (designated) {
      return designated.id
    }

    // Then the primary model's generated thumbnail
    const primary = await this.getPrimaryModel(itemId, {})
    if (primary?.thumbnailFileId) {
      return primary.thumbnailFileId
    }

    // Fall back to any file for this item that has a thumbnail
    const [file] = await db
      .select({ thumbnailFileId: vaultFiles.thumbnailFileId })
      .from(vaultFiles)
      .where(
        and(
          eq(vaultFiles.itemId, itemId),
          isNull(vaultFiles.deletedAt),
          isNull(vaultFiles.applicability),
          isNotNull(vaultFiles.thumbnailFileId),
        ),
      )
      .limit(1)

    return file?.thumbnailFileId ?? null
  }

  /**
   * Clear the thumbnail designation from every file on an item.
   * Returns the number of files that were cleared.
   *
   * Takes an optional transaction so a caller that is about to designate a
   * new thumbnail can do both halves as one unit — `uq_vault_files_item_thumbnail`
   * rejects the window between them.
   */
  private static async clearItemThumbnailFlag(
    itemId: string,
    tx?: TransactionClient,
  ): Promise<number> {
    const client = tx ?? db
    const cleared = await client
      .update(vaultFiles)
      .set({ isItemThumbnail: false })
      .where(
        and(
          eq(vaultFiles.itemId, itemId),
          eq(vaultFiles.isItemThumbnail, true),
        ),
      )
      .returning({ id: vaultFiles.id })

    return cleared.length
  }

  /**
   * Designate an uploaded image as its item's thumbnail.
   * Only one file per item can be the thumbnail - this unsets any existing one.
   *
   * The clear and the set are one transaction. They used to be two statements,
   * which left a window in which the item had no thumbnail at all and, worse,
   * let two simultaneous designations both clear and both set: the item ended
   * up with two flagged files and which one the UI showed came down to row
   * order. `uq_vault_files_item_thumbnail` now makes the loser of that race
   * fail instead, and the retry below re-runs it — the second attempt clears
   * the winner's flag and takes the designation, so the last caller in wins,
   * which is what a user pressing "use this image" means.
   */
  static async setItemThumbnail(
    fileId: string,
    userId: string,
    judged?: JudgedContent,
  ): Promise<void> {
    const file = await this.getFileMetadata(fileId)

    if (!file) {
      throw new NotFoundError('File', fileId)
    }

    if (file.deletedAt) {
      throw new ValidationError('Cannot use a deleted file as a thumbnail')
    }

    if (file.applicability) {
      throw new ValidationError(
        'The item thumbnail must be common to every execution',
      )
    }

    if (!isThumbnailableImage(file.originalFileName, file.mimeType)) {
      throw new ValidationError(
        `Only image files can be used as an item thumbnail (${getThumbnailImageExtensions().join(', ')})`,
      )
    }

    // One retry, not a loop: the only way to lose is to a concurrent setter,
    // and the second attempt reads that setter's committed flag and clears it.
    for (let attempt = 0; attempt < 2; attempt++) {
      try {
        await db.transaction(async (tx) => {
          await holdContent(tx, [judged])
          await FileService.clearItemThumbnailFlag(file.itemId, tx)

          await tx
            .update(vaultFiles)
            .set({ isItemThumbnail: true })
            .where(eq(vaultFiles.id, fileId))
        })
        break
      } catch (error) {
        const pgError = asPostgresError(error)
        const lostTheRace =
          isUniqueViolation(error) &&
          pgError !== null &&
          constraintOf(pgError) === 'uq_vault_files_item_thumbnail'
        if (!lostTheRace) throw error
        if (attempt === 1) {
          throw new ConflictError(
            'Another thumbnail was designated for this item while the request was in flight; re-read the item and retry',
            { operation: 'FileService.setItemThumbnail', fileId },
          )
        }
      }
    }

    await this.logAction({
      fileId,
      action: 'set_thumbnail',
      performedBy: userId,
      details: {
        itemId: file.itemId,
        fileName: file.originalFileName,
      },
    })
  }

  /**
   * Remove the thumbnail designation from an item, falling back to the
   * generated CAD thumbnail (if any).
   */
  static async clearItemThumbnail(
    itemId: string,
    userId: string,
    judged?: JudgedContent,
  ): Promise<void> {
    const current = await this.getDesignatedThumbnail(itemId)

    await db.transaction(async (tx) => {
      await holdContent(tx, [judged])
      await this.clearItemThumbnailFlag(itemId, tx)
    })

    if (current) {
      await this.logAction({
        fileId: current.id,
        action: 'clear_thumbnail',
        performedBy: userId,
        details: {
          itemId,
          fileName: current.originalFileName,
        },
      })
    }
  }

  /**
   * Overrule a file's auto-detected category, or drop back to auto-detection.
   *
   * Detection is a guess from the filename — a PDF can hold a spec, a
   * certificate, a test report, or a drawing, and nothing in the bytes says
   * which. Passing a category records a person's answer and marks it manual,
   * after which nothing re-detects over it (including a new version uploaded
   * on check-in). Passing `null` clears the override and re-detects.
   *
   * Recategorizing the primary CAD model as something else clears the primary
   * designation but does not promote another file — the item is left with no
   * primary model until someone picks one.
   */
  static async setFileCategory(
    fileId: string,
    category: FileCategory | null,
    userId: string,
    judged?: JudgedContent,
  ): Promise<FileRecord> {
    const file = await this.getFileMetadata(fileId)

    if (!file) {
      throw new NotFoundError('File', fileId)
    }

    if (file.deletedAt) {
      throw new ValidationError('Cannot recategorize a deleted file')
    }

    if (file.fileCategory === THUMBNAIL_FILE_CATEGORY) {
      throw new ValidationError(
        'Generated thumbnails are managed by the system and cannot be recategorized',
      )
    }

    const nextCategory =
      category ?? detectFileCategory(file.originalFileName, file.mimeType)
    const nextSource: CategorySource = category === null ? 'auto' : 'manual'

    // 'Primary model' only means something for a CAD model — it marks the file
    // the 3D viewer and downstream conversions reach for. Keep the two in step
    // rather than stranding a "primary" specification on the item.
    let isPrimaryModel = file.isPrimaryModel
    if (nextCategory !== 'cad_model') {
      isPrimaryModel = false
    } else if (!isPrimaryModel) {
      const [sameScopePrimary] = await db
        .select({ id: vaultFiles.id })
        .from(vaultFiles)
        .where(
          and(
            eq(vaultFiles.itemId, file.itemId),
            eq(vaultFiles.isPrimaryModel, true),
            isNull(vaultFiles.deletedAt),
            file.applicability
              ? eq(vaultFiles.applicability, file.applicability)
              : isNull(vaultFiles.applicability),
          ),
        )
        .limit(1)
      isPrimaryModel = !sameScopePrimary
    }

    const [updated] = await db.transaction(async (tx) => {
      await holdContent(tx, [judged])
      return tx
        .update(vaultFiles)
        .set({
          fileCategory: nextCategory,
          categorySource: nextSource,
          isPrimaryModel,
        })
        .where(eq(vaultFiles.id, fileId))
        .returning()
    })

    if (!updated) {
      throw new NotFoundError('File', fileId)
    }

    await this.logAction({
      fileId,
      action: 'set_category',
      performedBy: userId,
      details: {
        itemId: file.itemId,
        fileName: file.originalFileName,
        from: file.fileCategory,
        to: nextCategory,
        source: nextSource,
      },
    })

    return updated as FileRecord
  }

  /** Set the primary CAD model within this file's applicability scope. */
  static async setPrimaryModel(
    fileId: string,
    userId: string,
    judged?: JudgedContent,
  ): Promise<void> {
    const file = await this.getFileMetadata(fileId)

    if (!file) {
      throw new NotFoundError('File', fileId)
    }

    if (file.deletedAt) {
      throw new ValidationError('Cannot set a deleted file as primary model')
    }

    // Clear the scope's current primary and set the new one together: done
    // as two statements, a failure between them left the item with no primary
    // model at all, and the CAD converter calls this from a background job
    // nobody is watching.
    await db.transaction(async (tx) => {
      await holdContent(tx, [judged])
      // A common primary remains the fallback for execution-specific scopes.
      await tx
        .update(vaultFiles)
        .set({ isPrimaryModel: false })
        .where(
          and(
            eq(vaultFiles.itemId, file.itemId),
            eq(vaultFiles.isPrimaryModel, true),
            file.applicability
              ? eq(vaultFiles.applicability, file.applicability)
              : isNull(vaultFiles.applicability),
          ),
        )

      await tx
        .update(vaultFiles)
        .set({ isPrimaryModel: true })
        .where(eq(vaultFiles.id, fileId))
    })

    // Log action
    await this.logAction({
      fileId,
      action: 'set_primary',
      performedBy: userId,
      details: {
        itemId: file.itemId,
        fileName: file.originalFileName,
      },
    })
  }

  /**
   * Get the lock (checkout) status of a file with user details
   */
  static async getFileLockStatus(fileId: string): Promise<{
    isLocked: boolean
    isExpired?: boolean
    lockedBy?: { id: string; name: string; email: string }
    lockedAt?: Date
    lockedFor?: number // minutes
  }> {
    const file = await this.getFileMetadata(fileId)

    if (!file) {
      throw new NotFoundError('File', fileId)
    }

    if (!file.isCheckedOut || !file.checkedOutBy) {
      return { isLocked: false }
    }

    // Get user info for the locker
    const [user] = await db
      .select()
      .from(users)
      .where(eq(users.id, file.checkedOutBy))
      .limit(1)

    // Calculate lock duration in minutes
    const lockedFor = file.checkedOutAt
      ? Math.floor(
          (Date.now() - new Date(file.checkedOutAt).getTime()) / 1000 / 60,
        )
      : undefined

    return {
      isLocked: true,
      isExpired: FileService.isLockExpired(file.checkedOutAt),
      lockedBy: {
        id: file.checkedOutBy,
        name: user?.name ?? 'Unknown User',
        email: user?.email ?? 'unknown',
      },
      lockedAt: file.checkedOutAt ?? undefined,
      lockedFor,
    }
  }

  /**
   * Check if a file checkout lock has expired based on MAX_FILE_CHECKOUT_HOURS.
   */
  private static isLockExpired(checkedOutAt: Date | null): boolean {
    if (!checkedOutAt) return false
    const maxMs = MAX_FILE_CHECKOUT_HOURS * 60 * 60 * 1000
    return Date.now() - new Date(checkedOutAt).getTime() > maxMs
  }

  /**
   * Force-release a file checkout lock (for admin unlock or auto-expiry).
   */
  static async forceReleaseLock(
    fileId: string,
    releasedBy: string,
    reason: string = 'force-unlock',
  ): Promise<void> {
    await db
      .update(vaultFiles)
      .set({
        isCheckedOut: false,
        checkedOutBy: null,
        checkedOutAt: null,
      })
      .where(eq(vaultFiles.id, fileId))

    await this.logAction({
      fileId,
      action: reason,
      performedBy: releasedBy,
      details: { reason },
    })
  }

  /**
   * Release all expired file checkout locks. Returns number of locks released.
   */
  static async cleanupExpiredCheckouts(): Promise<number> {
    const maxMs = MAX_FILE_CHECKOUT_HOURS * 60 * 60 * 1000
    const cutoff = new Date(Date.now() - maxMs)

    const expired = await db
      .update(vaultFiles)
      .set({
        isCheckedOut: false,
        checkedOutBy: null,
        checkedOutAt: null,
      })
      .where(
        and(
          eq(vaultFiles.isCheckedOut, true),
          lt(vaultFiles.checkedOutAt, cutoff),
        ),
      )
      .returning()

    return expired.length
  }

  /**
   * List all versions of a file
   * Finds the file, then queries all versions with the same fileName and itemId
   */
  static async listFileVersions(fileId: string): Promise<
    Array<{
      id: string
      fileVersion: number
      isLatestVersion: boolean
      fileName: string
      originalFileName: string
      fileSize: number
      mimeType: string
      uploadedAt: Date
      uploadedBy: { id: string; name: string }
    }>
  > {
    // Get the file to find its fileName and itemId
    const file = await this.getFileMetadata(fileId)

    if (!file) {
      throw new NotFoundError('File', fileId)
    }

    // Query all versions with the same fileName and itemId
    const versions = await db
      .select({
        id: vaultFiles.id,
        fileVersion: vaultFiles.fileVersion,
        isLatestVersion: vaultFiles.isLatestVersion,
        fileName: vaultFiles.fileName,
        originalFileName: vaultFiles.originalFileName,
        fileSize: vaultFiles.fileSize,
        mimeType: vaultFiles.mimeType,
        uploadedAt: vaultFiles.uploadedAt,
        uploadedById: vaultFiles.uploadedBy,
        userName: users.name,
      })
      .from(vaultFiles)
      .leftJoin(users, eq(vaultFiles.uploadedBy, users.id))
      .where(
        and(
          eq(vaultFiles.itemId, file.itemId),
          eq(vaultFiles.fileName, file.fileName),
          isNull(vaultFiles.deletedAt),
        ),
      )
      .orderBy(desc(vaultFiles.fileVersion))

    return versions.map((v) => ({
      id: v.id,
      fileVersion: v.fileVersion,
      isLatestVersion: v.isLatestVersion,
      fileName: v.fileName,
      originalFileName: v.originalFileName,
      fileSize: Number(v.fileSize),
      mimeType: v.mimeType,
      uploadedAt: v.uploadedAt,
      uploadedBy: {
        id: v.uploadedById,
        name: v.userName ?? 'Unknown User',
      },
    }))
  }

  /**
   * Get a specific file record by version number
   * Uses the provided fileId to find the file family, then returns the specific version
   */
  static async getFileByVersion(
    fileId: string,
    version: number,
  ): Promise<FileRecord | null> {
    // Get the file to find its fileName and itemId
    const file = await this.getFileMetadata(fileId)

    if (!file) {
      throw new NotFoundError('File', fileId)
    }

    // Query the specific version
    const [versionFile] = await db
      .select()
      .from(vaultFiles)
      .where(
        and(
          eq(vaultFiles.itemId, file.itemId),
          eq(vaultFiles.fileName, file.fileName),
          eq(vaultFiles.fileVersion, version),
          isNull(vaultFiles.deletedAt),
        ),
      )
      .limit(1)

    return versionFile as FileRecord | null
  }

  /**
   * Download a specific version of a file
   */
  static async downloadFileVersion(
    fileId: string,
    version: number,
    userId: string,
  ): Promise<Buffer> {
    const file = await this.getFileByVersion(fileId, version)

    if (!file) {
      throw new NotFoundError('File version', `${fileId} v${version}`)
    }

    // Get file from storage
    const storage = await this.getStorage()
    const data = await storage.retrieve(file.storagePath)

    // Log download action
    await this.logAction({
      fileId: file.id,
      action: 'download',
      performedBy: userId,
      details: {
        fileSize: data.length,
        version,
      },
    })

    return data
  }

  /**
   * Create a read stream for a specific version of a file (for large file downloads)
   */
  static async createFileVersionStream(
    fileId: string,
    version: number,
    userId: string,
  ): Promise<{ stream: ReadableStream; file: FileRecord }> {
    const file = await this.getFileByVersion(fileId, version)

    if (!file) {
      throw new NotFoundError('File version', `${fileId} v${version}`)
    }

    // Get stream from storage
    const storage = await this.getStorage()
    const stream = await storage.createReadStream(file.storagePath)

    // Log download action
    await this.logStreamedAction(stream, {
      fileId: file.id,
      action: 'download',
      performedBy: userId,
      details: {
        fileSize: file.fileSize,
        version,
        streaming: true,
      },
    })

    return { stream, file }
  }

  /**
   * List files across items with item and uploader context.
   * Used for the vault/files browser page.
   *
   * `accessScope` is the caller's reach, from
   * `AccessControlService.getAccessScope`. It draws the same boundary the
   * by-id file routes draw through `requireFileAccess`: `null`/`undefined` is
   * cross-program authority and leaves the query untouched, an empty scope
   * admits only files on the types that scope on nothing. Omitting it lists
   * the whole instance, so every caller reached from a request passes it —
   * the parameter is optional only for internal callers that have already
   * bounded their own scope.
   */
  static async listAllFiles(
    options: {
      limit?: number
      latestOnly?: boolean
      includeDeleted?: boolean
      accessScope?: AccessScope | null
    } = {},
  ): Promise<Array<FileRecordWithItem>> {
    const {
      limit = 100,
      latestOnly = true,
      includeDeleted = false,
      accessScope,
    } = options

    const conditions = [
      // Exclude thumbnail files from normal listings
      or(
        isNull(vaultFiles.fileCategory),
        ne(vaultFiles.fileCategory, 'thumbnail'),
      ),
    ]

    if (!includeDeleted) {
      conditions.push(isNull(vaultFiles.deletedAt))
    }

    if (latestOnly) {
      conditions.push(eq(vaultFiles.isLatestVersion, true))
    }

    // Also filter out files from deleted items
    conditions.push(notDeleted())

    // The query already innerJoins `items`, so the shared program boundary
    // drops straight in. Null (cross-program authority) yields no condition.
    const inScope = accessScopeCondition(accessScope)
    if (inScope) {
      conditions.push(inScope)
    }

    const files = await db
      .select({
        // File fields
        id: vaultFiles.id,
        itemId: vaultFiles.itemId,
        branchId: vaultFiles.branchId,
        fileName: vaultFiles.fileName,
        originalFileName: vaultFiles.originalFileName,
        fileSize: vaultFiles.fileSize,
        mimeType: vaultFiles.mimeType,
        fileHash: vaultFiles.fileHash,
        storageType: vaultFiles.storageType,
        storagePath: vaultFiles.storagePath,
        fileVersion: vaultFiles.fileVersion,
        isLatestVersion: vaultFiles.isLatestVersion,
        isCheckedOut: vaultFiles.isCheckedOut,
        checkedOutBy: vaultFiles.checkedOutBy,
        checkedOutAt: vaultFiles.checkedOutAt,
        uploadedBy: vaultFiles.uploadedBy,
        uploadedAt: vaultFiles.uploadedAt,
        metadata: vaultFiles.metadata,
        fileCategory: vaultFiles.fileCategory,
        categorySource: vaultFiles.categorySource,
        isPrimaryModel: vaultFiles.isPrimaryModel,
        isItemThumbnail: vaultFiles.isItemThumbnail,
        // Derivative provenance (additive): null everywhere it is unknown.
        derivativeSourceFileId: vaultFiles.derivativeSourceFileId,
        derivativeSourceFileVersion: vaultFiles.derivativeSourceFileVersion,
        derivativeConverter: vaultFiles.derivativeConverter,
        derivativeConverterVersion: vaultFiles.derivativeConverterVersion,
        cadMetadata: vaultFiles.cadMetadata,
        deletedAt: vaultFiles.deletedAt,
        deletedBy: vaultFiles.deletedBy,
        // Item fields
        item: {
          id: items.id,
          itemNumber: items.itemNumber,
          itemType: items.itemType,
          name: items.name,
          state: items.state,
        },
        // Uploader fields
        uploader: {
          id: users.id,
          name: users.name,
          email: users.email,
        },
      })
      .from(vaultFiles)
      .innerJoin(items, eq(vaultFiles.itemId, items.id))
      .innerJoin(users, eq(vaultFiles.uploadedBy, users.id))
      .where(and(...conditions))
      .orderBy(desc(vaultFiles.uploadedAt))
      .limit(limit)

    return files as Array<FileRecordWithItem>
  }
}

/**
 * Publish a file fact for a vault row and hand the row back, so a write can
 * be wrapped without restating the record. `previousFileId` is the version
 * record a check-in supersedes; null otherwise.
 *
 * The item behind the row is read for two things the row lacks: its master,
 * so a consumer can follow a file across revisions, and its design, without
 * which a program-scoped webhook subscription could never match a file fact.
 */
async function recordFileEvent<T extends typeof vaultFiles.$inferSelect>(
  tx: TransactionClient,
  definition:
    | typeof FILE_UPLOADED
    | typeof FILE_CHECKED_IN
    | typeof FILE_DELETED
    | typeof FILE_RESTORED,
  actorId: string,
  previousFileId: string | null,
  record: T,
): Promise<T> {
  const owner = (
    await tx
      .select({ masterId: items.masterId, designId: items.designId })
      .from(items)
      .where(eq(items.id, record.itemId))
      .limit(1)
  ).at(0)
  if (!owner) {
    throw new NotFoundError('Item', record.itemId, {
      operation: 'recordFileEvent',
    })
  }
  await publishDomainEvent(tx, definition, {
    actorId,
    subject: { id: record.itemId, masterId: owner.masterId },
    context: {
      designId: owner.designId ?? undefined,
      branchId: record.branchId ?? undefined,
    },
    payload: {
      fileId: record.id,
      itemId: record.itemId,
      itemMasterId: owner.masterId,
      branchId: record.branchId ?? null,
      fileName: record.fileName,
      fileCategory: record.fileCategory ?? null,
      fileVersion: record.fileVersion,
      fileSize: record.fileSize,
      mimeType: record.mimeType,
      fileHash: record.fileHash,
      previousFileId,
    },
  })
  return record
}
