// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Cascadia PLM LLC

import { useState } from 'react'
import { useTranslation } from 'react-i18next'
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
  FILE_CATEGORY_DEFINITIONS,
  FILE_CATEGORY_OPTIONS,
  isFileCategory,
} from '@cascadia/commons/vault/file-categories'
import { isPreviewable } from '@cascadia/commons/vault/preview'
import { applicabilityMatches } from '@cascadia/commons/types/variants'
import { fileList_i18n_namespace } from './FileList.i18n'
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
import { common_i18n_namespace } from '@/i18n/common.i18n'
import { FilePreviewDialog } from '@/components/vault/FilePreviewDialog'
import { orderFilesForDisplay } from '@/components/vault/file-order'
import { FileApplicabilityPicker } from '@/components/vault/FileApplicabilityPicker'
import { OptionConditionChips } from '@/components/variants/OptionConditionChips'
import { Slot } from '@/ui/slot-registry'
import { apiErrorFromResponse } from '@/api/client'
import { downloadBlob } from '@/utils/download'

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
  /** The file this one was derived from. */
  derivativeSourceFileId?: string | null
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
  const { t } = useTranslation(fileList_i18n_namespace)
  const { t: tc } = useTranslation(common_i18n_namespace)
  const categoryLabels: Record<FileCategory, string> = {
    cad_model: tc('cadModel'),
    drawing: tc('drawing'),
    specification: tc('specification'),
    analysis: tc('analysis'),
    reference: tc('reference'),
    other: tc('other'),
  }
  const shortCategoryLabels: Record<FileCategory, string> = {
    cad_model: tc('cadModel'),
    drawing: tc('drawing'),
    specification: t('badgeSpecification'),
    analysis: tc('analysis'),
    reference: tc('reference'),
    other: tc('other'),
  }
  const categoryOptions = FILE_CATEGORY_OPTIONS.map((option) => ({
    ...option,
    label: categoryLabels[option.value],
  }))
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
  const { files: orderedFiles, primaryIds } =
    orderFilesForDisplay(effectiveFiles)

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
        throw new Error(tc('downloadFailed'))
      }

      downloadBlob(await response.blob(), file.originalFileName)
    } catch (err) {
      handleError(err, { title: tc('downloadFailed') })
    }
  }

  const handleDelete = (fileId: string) => {
    if (readOnly) return
    confirm({
      title: tc('deleteFile'),
      description: t('deleteConfirm'),
      actionLabel: tc('delete'),
      cancelLabel: tc('cancel'),
      variant: 'destructive',
      onConfirm: async () => {
        try {
          const response = await fetch(`/api/v1/files/${fileId}`, {
            method: 'DELETE',
          })

          if (!response.ok) {
            throw await apiErrorFromResponse(response, tc('deleteFailed'))
          }

          await invalidate('files')
          onFileDeleted?.(fileId)
        } catch (err) {
          handleError(err, { title: tc('deleteFailed') })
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
        throw await apiErrorFromResponse(response, t('checkoutFailed'))
      }

      // Reload files to get updated status
      await loadFiles()
      onFileCheckedOut?.(fileId)
    } catch (err) {
      handleError(err, { title: t('checkoutFailed') })
    }
  }

  const handleCheckIn = async (fileId: string) => {
    try {
      const response = await fetch(`/api/v1/files/${fileId}/checkin`, {
        method: 'POST',
      })

      if (!response.ok) {
        throw await apiErrorFromResponse(response, t('checkinFailed'))
      }

      // Reload files to get updated status
      await loadFiles()
      onFileCheckedIn?.(fileId)
    } catch (err) {
      handleError(err, { title: t('checkinFailed') })
    }
  }

  const handleForceUnlock = (fileId: string) => {
    confirm({
      title: t('forceUnlockFile'),
      description: t('forceUnlockDescription'),
      actionLabel: t('forceUnlock'),
      variant: 'destructive',
      onConfirm: async () => {
        try {
          const response = await fetch(`/api/v1/files/${fileId}/force-unlock`, {
            method: 'POST',
          })

          if (!response.ok) {
            throw await apiErrorFromResponse(response, t('forceUnlockFailed'))
          }

          await loadFiles()
        } catch (err) {
          handleError(err, { title: t('forceUnlockFailed') })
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
        throw await apiErrorFromResponse(response, t('updateThumbnailFailed'))
      }

      await invalidate('files')
      onThumbnailChanged?.()
    } catch (err) {
      handleError(err, { title: t('updateThumbnailFailed') })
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
        throw await apiErrorFromResponse(response, tc('updateCategoryFailed'))
      }

      await invalidate('files')
    } catch (err) {
      handleError(err, { title: tc('updateCategoryFailed') })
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
          t('updateApplicabilityFailed'),
        )
      }

      await invalidate('files')
    } catch (err) {
      handleError(err, { title: t('updateApplicabilityFailed') })
    }
  }

  // Same rule the server applies when the designation is saved
  const canBeThumbnail = (file: FileRecord): boolean =>
    isDisplayableImage(file.originalFileName, file.mimeType)

  const getFileIcon = (mimeType: string, fileCategory?: string) => {
    // Check file category first (more specific)
    if (fileCategory === 'cad_model')
      return <Box className="w-4 h-4 text-accent-fg" />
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
    // Not the stored flag: the converter puts that on the GLB, and the list
    // marks the file the GLB was made from.
    const primary = primaryIds.has(file.id) ? (
      <Badge variant="success" className="text-xs">
        {tc('primaryFile')}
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
          {shortCategoryLabels[file.fileCategory]}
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
        <p className="text-fg-secondary">{tc('loadingFiles')}</p>
      </div>
    )
  }

  if (error) {
    return (
      <div className={cn('text-center py-8', className)}>
        <p className="text-danger-fg">{tc('errorWithDetail', { error })}</p>
        <Button onClick={loadFiles} className="mt-4">
          {tc('retry')}
        </Button>
      </div>
    )
  }

  if (files.length === 0) {
    return (
      <div className={cn('text-center py-8', className)}>
        <FileIcon className="w-16 h-16 mx-auto mb-4 text-fg-subtle" />
        <p className="text-fg-secondary">{t('noFiles')}</p>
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
            className="rounded p-1 -m-1 text-fg-muted transition-colors hover:bg-surface-muted hover:text-accent-fg focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
            onClick={(event) => {
              event.stopPropagation()
              handlePreview(file)
            }}
            title={t('previewFile')}
            aria-label={t('previewNamed', {
              fileName: file.originalFileName,
            })}
          >
            {icon}
          </button>
        )
      },
    },
    {
      id: 'fileName',
      header: tc('fileName'),
      accessorKey: 'originalFileName',
      enableFiltering: true,
      filterType: 'text',
      filterPlaceholder: tc('searchFiles'),
      cell: ({ row }) => {
        const file = row.original
        return (
          <div className="space-y-1">
            <div className="flex items-center gap-2">
              <p className="font-medium text-fg">{file.originalFileName}</p>
              {getCategoryBadge(file)}
              {file.isItemThumbnail && (
                <Badge variant="secondary" className="text-xs">
                  {tc('thumbnail')}
                </Badge>
              )}
            </div>
            {file.metadata?.description && (
              <p className="text-xs text-fg-secondary">
                {file.metadata.description}
              </p>
            )}
          </div>
        )
      },
    },
    {
      id: 'fileSize',
      header: tc('size'),
      accessorKey: 'fileSize',
      enableSorting: true,
      enableFiltering: true,
      filterType: 'range',
      filterPlaceholder: tc('any'),
      cell: ({ getValue }) => {
        const bytes = getValue() as number
        return (
          <span className="text-fg-secondary">{formatFileSize(bytes)}</span>
        )
      },
    },
    ...(optionModel
      ? [
          {
            id: 'applicability',
            header: t('applicability'),
            accessorFn: (file: FileRecord) =>
              file.applicability ? 'conditional' : 'all',
            enableFiltering: true,
            filterType: 'select' as const,
            filterOptions: [
              { label: tc('allExecutions'), value: 'all' },
              { label: t('conditional'), value: 'conditional' },
            ],
            cell: ({ row }: { row: Row<FileRecord> }) => {
              const applicability = row.original.applicability
              if (!applicability) {
                return (
                  <span className="text-xs text-fg-muted">
                    {tc('allExecutions')}
                  </span>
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
                        <span className="text-[10px] font-medium text-fg-subtle">
                          {tc('or')}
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
      header: tc('version'),
      accessorKey: 'fileVersion',
      enableSorting: true,
      enableFiltering: true,
      filterType: 'range',
      filterPlaceholder: tc('any'),
      cell: ({ row }) => {
        const file = row.original
        return (
          <span className="text-fg-secondary">
            v{file.fileVersion}
            {file.isLatestVersion && (
              <span className="ml-2 text-xs text-success-fg">
                {tc('latest')}
              </span>
            )}
          </span>
        )
      },
    },
    {
      id: 'uploadedAt',
      header: tc('uploaded'),
      accessorKey: 'uploadedAt',
      enableSorting: true,
      cell: ({ getValue }) => {
        const dateString = getValue() as string
        return (
          <p className="text-sm text-fg-secondary">{formatDate(dateString)}</p>
        )
      },
    },
    {
      id: 'isCheckedOut',
      header: tc('status'),
      accessorKey: 'isCheckedOut',
      enableFiltering: true,
      filterType: 'select',
      filterOptions: [
        { label: tc('available'), value: 'false' },
        { label: t('checkedOut'), value: 'true' },
      ],
      cell: ({ getValue }) => {
        const isCheckedOut = getValue() as boolean
        if (isCheckedOut) {
          return (
            <div className="flex items-center gap-1 text-warning-fg">
              <Lock className="w-3 h-3" />
              <span className="text-xs">{t('checkedOut')}</span>
            </div>
          )
        }
        return (
          <div className="flex items-center gap-1 text-success-fg">
            <Unlock className="w-3 h-3" />
            <span className="text-xs">{tc('available')}</span>
          </div>
        )
      },
    },
    {
      id: 'fileCategory',
      header: tc('category'),
      accessorKey: 'fileCategory',
      enableFiltering: true,
      filterType: 'multiSelect',
      filterOptions: categoryOptions,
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
            title={tc('viewIn3d')}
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
                ? t('removeAsThumbnail')
                : t('useAsItemThumbnail')
            }
            className={cn(file.isItemThumbnail && 'text-accent-fg')}
          >
            <ImageIcon className="w-4 h-4" />
          </Button>
        )}
        <Button
          variant="ghost"
          size="icon"
          onClick={() => handleDownload(file)}
          title={tc('download')}
        >
          <Download className="w-4 h-4" />
        </Button>
        {!file.isCheckedOut ? (
          !readOnly && (
            <Button
              variant="ghost"
              size="icon"
              onClick={() => handleCheckOut(file.id)}
              title={t('checkOut')}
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
              title={t('checkIn')}
            >
              <Unlock className="w-4 h-4" />
            </Button>
            {canManage && (
              <Button
                variant="ghost"
                size="icon"
                onClick={() => handleForceUnlock(file.id)}
                title={t('forceUnlockAdmin')}
                className="text-danger-fg hover:text-danger-fg"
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
            title={tc('delete')}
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
          <span className="text-xs text-fg-muted">{t('showFilesFor')}</span>
          <Select value={selectedMakeCode} onValueChange={setSelectedMakeCode}>
            <SelectTrigger
              aria-label={t('showFilesFor')}
              className="h-8 w-56 text-sm"
            >
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="all">{tc('allFiles')}</SelectItem>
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
        emptyMessage={t('noFiles')}
        emptyDescription={
          readOnly ? t('emptyNotAvailable') : t('emptyUploadHint')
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
