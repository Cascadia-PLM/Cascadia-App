// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Cascadia PLM LLC

import { useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import {
  Archive,
  Box,
  Download,
  Eye,
  FileIcon,
  FileSpreadsheet,
  FileText,
  Image as ImageIcon,
  Lock,
  Music,
  Trash2,
  Unlock,
  Video,
} from 'lucide-react'
import { isDisplayableImage } from '@cascadia/commons/vault/image-files'
import {
  primarySourceFileId,
  provenanceDepthByFileId,
} from '@cascadia/commons/vault/file-provenance'
import {
  FILE_CATEGORY_DEFINITIONS,
  FILE_CATEGORY_OPTIONS,
  FILE_CATEGORY_VALUES,
  isFileCategory,
} from '@cascadia/commons/vault/file-categories'
import { isPreviewable } from '@cascadia/commons/vault/preview'
import { applicabilityMatches } from '@cascadia/commons/types/variants'
import type {
  Make,
  OptionApplicability,
  OptionModel,
} from '@cascadia/commons/types/variants'
import type { DataGridColumn, Row } from '@/components/ui'
import type { FileCategory } from '@cascadia/commons/vault/file-categories'
import {
  Badge,
  Button,
  DataGrid,
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui'
import { cn } from '@/utils'
import { useAlertDialog } from '@/hooks/useAlertDialog'
import { useErrorHandler } from '@/hooks/useErrorHandler'
import { useSystemAccess } from '@/hooks/usePermissions'
import { useInvalidateResources } from '@/query'
import { itemFilesQuery } from '@/query/options/item-files'
import { FileCategoryMenu } from '@/components/vault/FileCategoryMenu'
import { FilePreviewDialog } from '@/components/vault/FilePreviewDialog'
import { FileApplicabilityPicker } from '@/components/vault/FileApplicabilityPicker'
import { OptionConditionChips } from '@/components/variants/OptionConditionChips'
import { Slot } from '@/ui/slot-registry'
import { apiErrorFromResponse } from '@/api/client'
import { downloadBlob } from '@/utils/download'

/**
 * Category order comes from the shared vocabulary, not from file extensions.
 * A deployment that wants DWG before STEP changes the category definition or
 * the stored category, not this comparator.
 */
const categoryOrderRank = (file: FileRecord): number => {
  if (!isFileCategory(file.fileCategory)) return FILE_CATEGORY_VALUES.length
  return FILE_CATEGORY_VALUES.indexOf(file.fileCategory)
}

/**
 * Workshop order: native DWG/DXF first, then STEP/IGES exchange models, then
 * PDF drawings, then thumbnails/previews.
 */
const extensionOrderRank = (file: FileRecord): number => {
  const name = file.originalFileName.toLowerCase()
  const ext = name.split('.').pop() ?? ''
  if (ext === 'dwg' || ext === 'dxf') return 0
  if (ext === 'step' || ext === 'stp' || ext === 'iges' || ext === 'igs')
    return 1
  if (ext === 'pdf') return 2
  if (['png', 'jpg', 'jpeg', 'webp', 'gif', 'svg'].includes(ext)) return 3
  return 4
}

/** The native CAD formats. Everything else in the vault is a derivative of one of these. */
const NATIVE_CAD_EXTENSIONS = ['dwg', 'dxf']

const fileExtension = (file: FileRecord): string =>
  file.originalFileName.toLowerCase().split('.').pop() ?? ''

const isNativeCadFile = (file: FileRecord): boolean =>
  NATIVE_CAD_EXTENSIONS.includes(fileExtension(file))

/**
 * The file the list marks `Primary`.
 *
 * Legacy rows carry `isPrimaryModel` on the exported GLB, not on the DWG: that flag is what the CAD
 * viewer uses to pick the model it renders, so it is deliberately left alone here. For *display* the
 * native DWG/DXF wins whenever the item has one — the native file is the model the workshop opens,
 * and every STEP/GLB/PDF beside it was generated from it — with the newest native version winning
 * among its own versions. Only an item with no native file falls back to the stored flag.
 */
export const displayPrimaryFileId = (
  files: Array<FileRecord>,
): string | null => {
  // Provenance first: the root of a derivative chain is the model, whatever
  // format it has. The native-format fallback below still covers lists with no
  // provenance at all (legacy rows, no converter, plain attachments).
  const derivedFrom = primarySourceFileId(files)
  if (derivedFrom) return derivedFrom

  const natives = files.filter(isNativeCadFile)
  if (natives.length > 0) {
    const latest = natives.filter((file) => file.isLatestVersion)
    const pool = latest.length > 0 ? latest : natives
    return pool.reduce((best, file) =>
      file.fileVersion > best.fileVersion ? file : best,
    ).id
  }
  return files.find((file) => file.isPrimaryModel)?.id ?? null
}

/**
 * Display order: a source leads its derivatives, then the workshop order.
 *
 * Depth comes from provenance and is format-neutral, so the source of a chain
 * leads even when it is not a DWG — the hardcoded native check only remains as
 * the tie-break and fallback for lists with no provenance.
 */
const compareFilesForDisplay =
  (depthByFileId: Map<string, number>) =>
  (a: FileRecord, b: FileRecord): number => {
    const depth =
      (depthByFileId.get(a.id) ?? 0) - (depthByFileId.get(b.id) ?? 0)
    if (depth !== 0) return depth

    // DWG/DXF is the native model and must lead even when legacy data marks a
    // STEP file as primary. Within a format group the primary file still leads.
    const extensionRank = extensionOrderRank(a) - extensionOrderRank(b)
    if (extensionRank !== 0) return extensionRank

    if (Boolean(a.isPrimaryModel) !== Boolean(b.isPrimaryModel)) {
      return a.isPrimaryModel ? -1 : 1
    }

    const rank = categoryOrderRank(a) - categoryOrderRank(b)
    if (rank !== 0) return rank

    const version = b.fileVersion - a.fileVersion
    if (version !== 0) return version
    const uploaded = String(b.uploadedAt).localeCompare(String(a.uploadedAt))
    if (uploaded !== 0) return uploaded
    return String(a.originalFileName).localeCompare(String(b.originalFileName))
  }

export interface FileRecord {
  id: string
  itemId: string
  fileName: string
  originalFileName: string
  fileSize: number
  mimeType: string
  fileVersion: number
  isLatestVersion: boolean
  isCheckedOut: boolean
  checkedOutBy: string | null
  uploadedBy: string
  uploadedAt: string
  metadata?: any
  applicability?: OptionApplicability | null
  fileCategory?: string
  categorySource?: string
  isPrimaryModel?: boolean
  isItemThumbnail?: boolean
  /** The file this row was derived from, and that file's version then. */
  derivativeSourceFileId?: string | null
  derivativeSourceFileVersion?: number | null
}

interface FileListProps {
  itemId: string
  branchId?: string
  mainBranchId?: string
  /**
   * Show only content-neutral actions (preview, viewers, download, and lock
   * cleanup). The owning item decides this from its version context and edit
   * checkout.
   */
  readOnly?: boolean
  onFileDeleted?: (fileId: string) => void
  onFileCheckedOut?: (fileId: string) => void
  onFileCheckedIn?: (fileId: string) => void
  onViewCAD?: (fileId: string, fileName: string) => void
  /**
   * Called instead of opening the built-in preview dialog, for pages that host
   * the viewer inline (as `DocumentDetail` does).
   */
  onPreviewFile?: (file: FileRecord) => void
  /** Called after the item's thumbnail is set or cleared */
  onThumbnailChanged?: () => void
  className?: string
  /** Enables execution filtering and applicability editing for Parts. */
  optionModel?: OptionModel | null
  makes?: Array<Make> | null
}

export function FileList({
  itemId,
  branchId,
  mainBranchId,
  readOnly = false,
  onFileDeleted,
  onFileCheckedOut,
  onFileCheckedIn,
  onViewCAD,
  onPreviewFile,
  onThumbnailChanged,
  className,
  optionModel,
  makes,
}: FileListProps) {
  const { confirm } = useAlertDialog()
  const { handleError } = useErrorHandler()
  const invalidate = useInvalidateResources()
  // Offer Force Unlock to exactly the population the route charges for it:
  // `system:manage`, the same grant POST /items/:id/unlock's force branch
  // requires. This used to be an `isAdmin` prop that no call site ever
  // passed, so the control had never rendered anywhere in the app.
  const { canManage } = useSystemAccess()
  const [previewFile, setPreviewFile] = useState<FileRecord | null>(null)
  const [selectedMakeCode, setSelectedMakeCode] = useState('all')

  const {
    data: files = [],
    isLoading: loading,
    error: queryError,
  } = useQuery(itemFilesQuery<FileRecord>(itemId, { branchId, mainBranchId }))

  const error = queryError ? queryError.message : null
  const activeMakes = (makes ?? []).filter((make) => make.active)
  const selectedMake = activeMakes.find(
    (make) => make.code === selectedMakeCode,
  )
  const effectiveFiles = selectedMake
    ? files.filter((file) =>
        applicabilityMatches(file.applicability, selectedMake.selections),
      )
    : files
  const depthByFileId = provenanceDepthByFileId(effectiveFiles)
  const orderedFiles = effectiveFiles
    .slice()
    .sort(compareFilesForDisplay(depthByFileId))
  // Which row the list calls "primary". The stored `isPrimaryModel` flag is not the answer for
  // items whose rows mark the GLB: see displayPrimaryFileId.
  const displayPrimaryId = displayPrimaryFileId(effectiveFiles)

  const loadFiles = () => invalidate('files')

  const handlePreview = (file: FileRecord) => {
    if (!isPreviewable(file.originalFileName, file.fileSize)) return
    if (onPreviewFile) onPreviewFile(file)
    else setPreviewFile(file)
  }

  const handleDownload = async (file: FileRecord) => {
    try {
      const response = await fetch(`/api/v1/files/${file.id}/download`)

      if (!response.ok) {
        throw new Error('Download failed')
      }

      downloadBlob(await response.blob(), file.originalFileName)
    } catch (err) {
      handleError(err, { title: 'Download failed' })
    }
  }

  const handleDelete = (fileId: string) => {
    if (readOnly) return
    confirm({
      title: 'Delete File',
      description: 'Are you sure you want to delete this file?',
      actionLabel: 'Delete',
      cancelLabel: 'Cancel',
      variant: 'destructive',
      onConfirm: async () => {
        try {
          const response = await fetch(`/api/v1/files/${fileId}`, {
            method: 'DELETE',
          })

          if (!response.ok) {
            throw await apiErrorFromResponse(response, 'Delete failed')
          }

          await invalidate('files')
          onFileDeleted?.(fileId)
        } catch (err) {
          handleError(err, { title: 'Delete failed' })
        }
      },
    })
  }

  const handleCheckOut = async (fileId: string) => {
    if (readOnly) return
    try {
      const response = await fetch(`/api/v1/files/${fileId}/checkout`, {
        method: 'POST',
      })

      if (!response.ok) {
        throw await apiErrorFromResponse(response, 'Checkout failed')
      }

      // Reload files to get updated status
      await loadFiles()
      onFileCheckedOut?.(fileId)
    } catch (err) {
      handleError(err, { title: 'Checkout failed' })
    }
  }

  const handleCheckIn = async (fileId: string) => {
    try {
      const response = await fetch(`/api/v1/files/${fileId}/checkin`, {
        method: 'POST',
      })

      if (!response.ok) {
        throw await apiErrorFromResponse(response, 'Checkin failed')
      }

      // Reload files to get updated status
      await loadFiles()
      onFileCheckedIn?.(fileId)
    } catch (err) {
      handleError(err, { title: 'Checkin failed' })
    }
  }

  const handleForceUnlock = (fileId: string) => {
    confirm({
      title: 'Force Unlock File',
      description:
        'This will release the checkout lock held by another user. Any unsaved changes by that user will be lost.',
      actionLabel: 'Force Unlock',
      variant: 'destructive',
      onConfirm: async () => {
        try {
          const response = await fetch(`/api/v1/files/${fileId}/force-unlock`, {
            method: 'POST',
          })

          if (!response.ok) {
            throw await apiErrorFromResponse(response, 'Force unlock failed')
          }

          await loadFiles()
        } catch (err) {
          handleError(err, { title: 'Force unlock failed' })
        }
      },
    })
  }

  const handleSetThumbnail = async (file: FileRecord) => {
    if (readOnly) return
    const isCurrent = file.isItemThumbnail === true

    try {
      const response = await fetch(`/api/v1/items/${itemId}/files/thumbnail`, {
        method: isCurrent ? 'DELETE' : 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: isCurrent ? undefined : JSON.stringify({ fileId: file.id }),
      })

      if (!response.ok) {
        throw await apiErrorFromResponse(response, 'Failed to update thumbnail')
      }

      await invalidate('files')
      onThumbnailChanged?.()
    } catch (err) {
      handleError(err, { title: 'Failed to update thumbnail' })
    }
  }

  const handleSetCategory = async (
    file: FileRecord,
    category: FileCategory | null,
  ) => {
    if (readOnly) return
    try {
      const response = await fetch(`/api/v1/files/${file.id}/category`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ category }),
      })

      if (!response.ok) {
        throw await apiErrorFromResponse(response, 'Failed to update category')
      }

      await invalidate('files')
    } catch (err) {
      handleError(err, { title: 'Failed to update category' })
    }
  }

  const handleSetApplicability = async (
    file: FileRecord,
    applicability: OptionApplicability | null,
  ) => {
    if (readOnly) return
    try {
      const response = await fetch(`/api/v1/files/${file.id}/applicability`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ applicability }),
      })

      if (!response.ok) {
        throw await apiErrorFromResponse(
          response,
          'Failed to update file applicability',
        )
      }

      await invalidate('files')
    } catch (err) {
      handleError(err, { title: 'Failed to update file applicability' })
    }
  }

  // Same rule the server applies when the designation is saved
  const canBeThumbnail = (file: FileRecord): boolean =>
    isDisplayableImage(file.originalFileName, file.mimeType)

  const getFileIcon = (mimeType: string, fileCategory?: string) => {
    // Check file category first (more specific)
    if (fileCategory === 'cad_model')
      return <Box className="w-4 h-4 text-blue-500" />
    if (fileCategory === 'drawing')
      return <FileText className="w-4 h-4 text-purple-500" />

    // Fall back to mime type detection
    if (mimeType.startsWith('image/')) return <ImageIcon className="w-4 h-4" />
    if (mimeType.startsWith('video/')) return <Video className="w-4 h-4" />
    if (mimeType.startsWith('audio/')) return <Music className="w-4 h-4" />
    if (mimeType.includes('pdf')) return <FileText className="w-4 h-4" />
    if (mimeType.includes('sheet') || mimeType.includes('excel'))
      return <FileSpreadsheet className="w-4 h-4" />
    if (mimeType.includes('zip') || mimeType.includes('tar'))
      return <Archive className="w-4 h-4" />
    return <FileIcon className="w-4 h-4" />
  }

  const getCategoryBadge = (file: FileRecord) => {
    // The same answer the viewer and the sort use: a source leads its
    // derivatives, whatever format it has. The stored flag remains the
    // fallback inside displayPrimaryFileId.
    const primary =
      displayPrimaryId === file.id ? (
        <Badge variant="success" className="text-xs">
          Primary
        </Badge>
      ) : null

    // The stored category is the user's or the server's classification. It is
    // deliberately not overridden by an extension rule here: the category
    // picker and filter use the same field, so the badge must agree with them.
    if (!isFileCategory(file.fileCategory)) {
      return primary
    }

    const config = FILE_CATEGORY_DEFINITIONS[file.fileCategory]
    if (!config.badged) {
      return primary
    }

    return (
      <div className="flex items-center gap-1">
        <Badge variant={config.badgeVariant} className="text-xs">
          {config.badgeLabel}
        </Badge>
        {primary}
      </div>
    )
  }

  const isViewableCAD = (file: FileRecord): boolean => {
    const ext = file.originalFileName.toLowerCase().split('.').pop()
    return ext === 'stl' || ext === 'obj'
  }

  const formatFileSize = (bytes: number): string => {
    if (bytes === 0) return '0 Bytes'
    const k = 1024
    const sizes = ['Bytes', 'KB', 'MB', 'GB']
    const i = Math.floor(Math.log(bytes) / Math.log(k))
    return Math.round((bytes / Math.pow(k, i)) * 100) / 100 + ' ' + sizes[i]
  }

  const formatDate = (dateString: string): string => {
    const date = new Date(dateString)
    return date.toLocaleDateString() + ' ' + date.toLocaleTimeString()
  }

  if (loading) {
    return (
      <div className={cn('text-center py-8', className)}>
        <p className="text-slate-600 dark:text-slate-400">Loading files...</p>
      </div>
    )
  }

  if (error) {
    return (
      <div className={cn('text-center py-8', className)}>
        <p className="text-red-600 dark:text-red-400">Error: {error}</p>
        <Button onClick={loadFiles} className="mt-4">
          Retry
        </Button>
      </div>
    )
  }

  if (files.length === 0) {
    return (
      <div className={cn('text-center py-8', className)}>
        <FileIcon className="w-16 h-16 mx-auto mb-4 text-slate-300 dark:text-slate-600" />
        <p className="text-slate-600 dark:text-slate-400">
          No files attached to this item
        </p>
      </div>
    )
  }

  const columns: Array<DataGridColumn<FileRecord>> = [
    {
      id: 'icon',
      header: '',
      accessorFn: () => '', // Not used for display
      enableSorting: false,
      enableFiltering: false,
      cell: ({ row }) => {
        const file = row.original
        const icon = getFileIcon(file.mimeType, file.fileCategory)
        if (!isPreviewable(file.originalFileName, file.fileSize)) {
          return icon
        }
        return (
          <button
            type="button"
            className="rounded p-1 -m-1 text-slate-500 transition-colors hover:bg-slate-100 hover:text-blue-600 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500 dark:text-slate-400 dark:hover:bg-slate-800 dark:hover:text-blue-400"
            onClick={(event) => {
              event.stopPropagation()
              handlePreview(file)
            }}
            title="Preview file"
            aria-label={`Preview ${file.originalFileName}`}
          >
            {icon}
          </button>
        )
      },
    },
    {
      id: 'fileName',
      header: 'File Name',
      accessorKey: 'originalFileName',
      enableFiltering: true,
      filterType: 'text',
      filterPlaceholder: 'Search files...',
      cell: ({ row }) => {
        const file = row.original
        return (
          <div className="space-y-1">
            <div className="flex items-center gap-2">
              <p className="font-medium text-slate-900 dark:text-white">
                {file.originalFileName}
              </p>
              {getCategoryBadge(file)}
              {file.isItemThumbnail && (
                <Badge variant="secondary" className="text-xs">
                  Thumbnail
                </Badge>
              )}
            </div>
            {file.metadata?.description && (
              <p className="text-xs text-slate-600 dark:text-slate-400">
                {file.metadata.description}
              </p>
            )}
          </div>
        )
      },
    },
    {
      id: 'fileSize',
      header: 'Size',
      accessorKey: 'fileSize',
      enableSorting: true,
      enableFiltering: true,
      filterType: 'range',
      filterPlaceholder: 'Any',
      cell: ({ getValue }) => {
        const bytes = getValue() as number
        return (
          <span className="text-slate-600 dark:text-slate-400">
            {formatFileSize(bytes)}
          </span>
        )
      },
    },
    ...(optionModel
      ? [
          {
            id: 'applicability',
            header: 'Applicability',
            accessorFn: (file: FileRecord) =>
              file.applicability ? 'conditional' : 'all',
            enableFiltering: true,
            filterType: 'select' as const,
            filterOptions: [
              { label: 'All executions', value: 'all' },
              { label: 'Conditional', value: 'conditional' },
            ],
            cell: ({ row }: { row: Row<FileRecord> }) => {
              const applicability = row.original.applicability
              if (!applicability) {
                return (
                  <span className="text-xs text-slate-500">All executions</span>
                )
              }
              return (
                <div className="space-y-1">
                  {applicability.any.map((condition, index) => (
                    <div
                      key={`${JSON.stringify(condition)}-${index}`}
                      className="flex items-center gap-1"
                    >
                      {index > 0 && (
                        <span className="text-[10px] font-medium text-slate-400">
                          OR
                        </span>
                      )}
                      <OptionConditionChips
                        condition={condition}
                        model={optionModel}
                      />
                    </div>
                  ))}
                </div>
              )
            },
          },
        ]
      : []),
    {
      id: 'fileVersion',
      header: 'Version',
      accessorKey: 'fileVersion',
      enableSorting: true,
      enableFiltering: true,
      filterType: 'range',
      filterPlaceholder: 'Any',
      cell: ({ row }) => {
        const file = row.original
        return (
          <span className="text-slate-600 dark:text-slate-400">
            v{file.fileVersion}
            {file.isLatestVersion && (
              <span className="ml-2 text-xs text-green-600 dark:text-green-400">
                (latest)
              </span>
            )}
          </span>
        )
      },
    },
    {
      id: 'uploadedAt',
      header: 'Uploaded',
      accessorKey: 'uploadedAt',
      enableSorting: true,
      cell: ({ getValue }) => {
        const dateString = getValue() as string
        return (
          <p className="text-sm text-slate-600 dark:text-slate-400">
            {formatDate(dateString)}
          </p>
        )
      },
    },
    {
      id: 'isCheckedOut',
      header: 'Status',
      accessorKey: 'isCheckedOut',
      enableFiltering: true,
      filterType: 'select',
      filterOptions: [
        { label: 'Available', value: 'false' },
        { label: 'Checked Out', value: 'true' },
      ],
      cell: ({ getValue }) => {
        const isCheckedOut = getValue() as boolean
        if (isCheckedOut) {
          return (
            <div className="flex items-center gap-1 text-amber-600 dark:text-amber-400">
              <Lock className="w-3 h-3" />
              <span className="text-xs">Checked Out</span>
            </div>
          )
        }
        return (
          <div className="flex items-center gap-1 text-green-600 dark:text-green-400">
            <Unlock className="w-3 h-3" />
            <span className="text-xs">Available</span>
          </div>
        )
      },
    },
    {
      id: 'fileCategory',
      header: 'Category',
      accessorKey: 'fileCategory',
      enableFiltering: true,
      filterType: 'multiSelect',
      filterOptions: FILE_CATEGORY_OPTIONS,
      // Hide column by default (already shown in fileName column)
      cell: () => null,
    },
  ]

  const renderRowActions = (row: Row<FileRecord>) => {
    const file = row.original
    return (
      <div className="flex justify-end gap-1">
        {!readOnly && <Slot name="file-row-actions" props={{ file }} />}
        {isViewableCAD(file) && onViewCAD && (
          <Button
            variant="ghost"
            size="icon"
            onClick={() => onViewCAD(file.id, file.originalFileName)}
            title="View in 3D"
          >
            <Eye className="w-4 h-4" />
          </Button>
        )}
        {!readOnly && (
          <FileCategoryMenu
            category={file.fileCategory}
            categorySource={file.categorySource}
            onChange={(category) => handleSetCategory(file, category)}
          />
        )}
        {!readOnly && optionModel && (
          <FileApplicabilityPicker
            model={optionModel}
            makes={makes ?? []}
            value={file.applicability}
            onChange={(next) => void handleSetApplicability(file, next)}
            compact
          />
        )}
        {!readOnly && canBeThumbnail(file) && !file.applicability && (
          <Button
            variant="ghost"
            size="icon"
            onClick={() => handleSetThumbnail(file)}
            aria-pressed={file.isItemThumbnail === true}
            title={
              file.isItemThumbnail
                ? 'Remove as thumbnail'
                : 'Use as item thumbnail'
            }
            className={cn(
              file.isItemThumbnail && 'text-blue-600 dark:text-blue-400',
            )}
          >
            <ImageIcon className="w-4 h-4" />
          </Button>
        )}
        <Button
          variant="ghost"
          size="icon"
          onClick={() => handleDownload(file)}
          title="Download"
        >
          <Download className="w-4 h-4" />
        </Button>
        {!file.isCheckedOut ? (
          !readOnly && (
            <Button
              variant="ghost"
              size="icon"
              onClick={() => handleCheckOut(file.id)}
              title="Check Out"
            >
              <Lock className="w-4 h-4" />
            </Button>
          )
        ) : (
          <>
            <Button
              variant="ghost"
              size="icon"
              onClick={() => handleCheckIn(file.id)}
              title="Check In"
            >
              <Unlock className="w-4 h-4" />
            </Button>
            {canManage && (
              <Button
                variant="ghost"
                size="icon"
                onClick={() => handleForceUnlock(file.id)}
                title="Force Unlock (Admin)"
                className="text-red-600 dark:text-red-400 hover:text-red-700 dark:hover:text-red-300"
              >
                <Unlock className="w-4 h-4" />
              </Button>
            )}
          </>
        )}
        {!readOnly && (
          <Button
            variant="ghost"
            size="icon"
            onClick={() => handleDelete(file.id)}
            disabled={file.isCheckedOut}
            title="Delete"
          >
            <Trash2 className="w-4 h-4" />
          </Button>
        )}
      </div>
    )
  }

  return (
    <div className={cn('space-y-3', className)}>
      {optionModel && activeMakes.length > 0 && (
        <div className="flex items-center justify-end gap-2">
          <span className="text-xs text-slate-500 dark:text-slate-400">
            Show files for
          </span>
          <Select value={selectedMakeCode} onValueChange={setSelectedMakeCode}>
            <SelectTrigger className="h-8 w-56 text-sm">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="all">All files</SelectItem>
              {activeMakes.map((make) => (
                <SelectItem key={make.code} value={make.code}>
                  {make.code}
                  {make.name ? ` — ${make.name}` : ''}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>
      )}
      <DataGrid
        data={orderedFiles}
        columns={columns}
        getRowId={(row) => row.id}
        enableRowActions={true}
        renderRowActions={renderRowActions}
        emptyMessage="No files attached to this item"
        emptyDescription={
          readOnly
            ? 'No files are available in this version'
            : 'Upload files to get started'
        }
      />
      <FilePreviewDialog
        file={previewFile}
        onOpenChange={(open) => {
          if (!open) setPreviewFile(null)
        }}
      />
    </div>
  )
}
