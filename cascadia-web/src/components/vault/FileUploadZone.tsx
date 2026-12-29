// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Cascadia PLM LLC

import { useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { FileIcon, ImageIcon, Upload, X } from 'lucide-react'
import { FileApplicabilityPicker } from './FileApplicabilityPicker'
import { fileUploadZone_i18n_namespace } from './FileUploadZone.i18n'
import type { ChangeEvent, DragEvent } from 'react'
import type {
  Make,
  OptionApplicability,
  OptionModel,
} from '@cascadia/commons/types/variants'
import { common_i18n_namespace } from '@/i18n/common.i18n'
import { Button } from '@/components/ui'
import { cn } from '@/utils'
import { apiErrorFromResponse } from '@/api/client'

/**
 * Image types accepted as an item thumbnail. Mirrors the server-side allowlist
 * in `src/vault/utils/file-utils.ts` (SVG excluded - it is scriptable).
 */
const THUMBNAILABLE_MIME_TYPES = [
  'image/png',
  'image/jpeg',
  'image/gif',
  'image/bmp',
  'image/webp',
]

function canBeThumbnail(file: File): boolean {
  return THUMBNAILABLE_MIME_TYPES.includes(file.type.toLowerCase())
}

interface FileUploadZoneProps {
  itemId: string
  branchId?: string
  /**
   * Hide the uploader when the owning item is not mutable in the active
   * version context. File mutations are authorized by the item checkout, not
   * independently by this component.
   */
  readOnly?: boolean
  onUploadComplete?: (files: Array<any>) => void
  onUploadError?: (error: Error) => void
  maxSizeBytes?: number
  accept?: string
  className?: string
  /** Offer a "use as thumbnail" toggle on image files (default: true) */
  allowThumbnailSelection?: boolean
  /** Product option vocabulary; omitted for non-configurable items. */
  optionModel?: OptionModel | null
  makes?: Array<Make> | null
}

interface FileWithPreview {
  file: File
  id: string
  preview?: string
  applicability: OptionApplicability | null
}

export function FileUploadZone({
  itemId,
  branchId,
  readOnly = false,
  onUploadComplete,
  onUploadError,
  maxSizeBytes = 500 * 1024 * 1024, // 500MB
  accept,
  className,
  allowThumbnailSelection = true,
  optionModel,
  makes,
}: FileUploadZoneProps) {
  const { t } = useTranslation(fileUploadZone_i18n_namespace)
  const { t: tc } = useTranslation(common_i18n_namespace)
  const [isDragging, setIsDragging] = useState(false)
  const [selectedFiles, setSelectedFiles] = useState<Array<FileWithPreview>>([])
  const [uploading, setUploading] = useState(false)
  // Local id of the file to designate as the item thumbnail (at most one)
  const [thumbnailId, setThumbnailId] = useState<string | null>(null)
  const fileInputRef = useRef<HTMLInputElement>(null)

  const handleDragEnter = (e: DragEvent<HTMLDivElement>) => {
    e.preventDefault()
    e.stopPropagation()
    setIsDragging(true)
  }

  const handleDragLeave = (e: DragEvent<HTMLDivElement>) => {
    e.preventDefault()
    e.stopPropagation()
    setIsDragging(false)
  }

  const handleDragOver = (e: DragEvent<HTMLDivElement>) => {
    e.preventDefault()
    e.stopPropagation()
  }

  const handleDrop = (e: DragEvent<HTMLDivElement>) => {
    e.preventDefault()
    e.stopPropagation()
    setIsDragging(false)
    if (readOnly) return

    const files = Array.from(e.dataTransfer.files)
    addFiles(files)
  }

  const handleFileInput = (e: ChangeEvent<HTMLInputElement>) => {
    if (readOnly) return
    if (e.target.files) {
      const files = Array.from(e.target.files)
      addFiles(files)
    }
  }

  const addFiles = (files: Array<File>) => {
    if (readOnly) return
    const newFiles: Array<FileWithPreview> = files.map((file) => {
      const id = crypto.randomUUID()

      // Create preview for images
      let preview: string | undefined
      if (file.type.startsWith('image/')) {
        preview = URL.createObjectURL(file)
      }

      return { file, id, preview, applicability: null }
    })

    setSelectedFiles((prev) => [...prev, ...newFiles])
  }

  const removeFile = (id: string) => {
    setSelectedFiles((prev) => {
      const file = prev.find((f) => f.id === id)
      if (file?.preview) {
        URL.revokeObjectURL(file.preview)
      }
      return prev.filter((f) => f.id !== id)
    })
    setThumbnailId((current) => (current === id ? null : current))
  }

  const toggleThumbnail = (id: string) => {
    setThumbnailId((current) => (current === id ? null : id))
    setSelectedFiles((current) =>
      current.map((entry) =>
        entry.id === id ? { ...entry, applicability: null } : entry,
      ),
    )
  }

  const setApplicability = (
    id: string,
    applicability: OptionApplicability | null,
  ) => {
    setSelectedFiles((current) =>
      current.map((entry) =>
        entry.id === id ? { ...entry, applicability } : entry,
      ),
    )
    if (applicability) {
      setThumbnailId((current) => (current === id ? null : current))
    }
  }

  const handleUpload = async () => {
    if (readOnly || selectedFiles.length === 0) return

    setUploading(true)
    const formData = new FormData()

    // Include branch context for version-aware file uploads
    if (branchId) {
      formData.append('branchId', branchId)
    }

    selectedFiles.forEach((fileWithPreview, index) => {
      formData.append(`file_${index}`, fileWithPreview.file)
      if (fileWithPreview.applicability) {
        formData.append(
          `file_${index}_applicability`,
          JSON.stringify(fileWithPreview.applicability),
        )
      }
      if (fileWithPreview.id === thumbnailId) {
        formData.append(`file_${index}_isThumbnail`, 'true')
      }
    })

    try {
      const response = await fetch(`/api/v1/items/${itemId}/files/upload`, {
        method: 'POST',
        body: formData,
      })

      if (!response.ok) {
        throw await apiErrorFromResponse(response, tc('uploadFailed'))
      }

      const result = await response.json()

      // Clear selected files
      selectedFiles.forEach((file) => {
        if (file.preview) {
          URL.revokeObjectURL(file.preview)
        }
      })
      setSelectedFiles([])
      setThumbnailId(null)

      onUploadComplete?.(result.files)
    } catch (error) {
      onUploadError?.(error as Error)
    } finally {
      setUploading(false)
    }
  }

  const formatFileSize = (bytes: number): string => {
    if (bytes === 0) return '0 Bytes'
    const k = 1024
    const sizes = ['Bytes', 'KB', 'MB', 'GB']
    const i = Math.floor(Math.log(bytes) / Math.log(k))
    return Math.round((bytes / Math.pow(k, i)) * 100) / 100 + ' ' + sizes[i]
  }

  // The uploader has no read-only action. Keeping it out of the tree also
  // prevents drag/drop and a retained file-input reference from being used
  // when the parent switches to a protected or historical context.
  if (readOnly) return null

  return (
    <div className={cn('space-y-4', className)}>
      {/* Drop Zone */}
      <div
        onDragEnter={handleDragEnter}
        onDragOver={handleDragOver}
        onDragLeave={handleDragLeave}
        onDrop={handleDrop}
        className={cn(
          'border-2 border-dashed rounded-lg p-8 text-center transition-colors',
          isDragging
            ? 'border-accent bg-accent-soft'
            : 'border-border-strong hover:border-border-strong',
        )}
      >
        <Upload className="w-12 h-12 mx-auto mb-4 text-fg-subtle" />
        <p className="text-lg font-medium text-fg mb-2">{t('dropHere')}</p>
        <p className="text-sm text-fg-secondary mb-4">
          {t('maxFileSize', { size: formatFileSize(maxSizeBytes) })}
        </p>
        <input
          ref={fileInputRef}
          type="file"
          multiple
          accept={accept}
          onChange={handleFileInput}
          className="hidden"
        />
        <Button
          type="button"
          variant="outline"
          onClick={() => fileInputRef.current?.click()}
          disabled={uploading}
        >
          {t('selectFiles')}
        </Button>
      </div>

      {/* Selected Files List */}
      {selectedFiles.length > 0 && (
        <div className="space-y-2">
          <h3 className="font-medium text-fg">
            {t('selectedFiles', { count: selectedFiles.length })}
          </h3>
          <div className="space-y-2 max-h-64 overflow-y-auto">
            {selectedFiles.map((fileWithPreview) => (
              <div
                key={fileWithPreview.id}
                className="flex items-center gap-3 p-3 bg-surface-muted rounded-lg"
              >
                {fileWithPreview.preview ? (
                  <img
                    src={fileWithPreview.preview}
                    alt={fileWithPreview.file.name}
                    className="w-10 h-10 object-cover rounded"
                  />
                ) : (
                  <FileIcon className="w-10 h-10 text-fg-subtle" />
                )}
                <div className="flex-1 min-w-0">
                  <p className="text-sm font-medium text-fg truncate">
                    {fileWithPreview.file.name}
                  </p>
                  <p className="text-xs text-fg-secondary">
                    {formatFileSize(fileWithPreview.file.size)}
                    {fileWithPreview.id === thumbnailId && (
                      <span className="ml-2 text-accent-fg">
                        {t('willBeThumbnail')}
                      </span>
                    )}
                  </p>
                  {optionModel && optionModel.families.length > 0 && (
                    <div className="mt-2">
                      <FileApplicabilityPicker
                        model={optionModel}
                        makes={makes ?? []}
                        value={fileWithPreview.applicability}
                        onChange={(next) =>
                          setApplicability(fileWithPreview.id, next)
                        }
                      />
                    </div>
                  )}
                </div>
                {allowThumbnailSelection &&
                  canBeThumbnail(fileWithPreview.file) && (
                    <Button
                      type="button"
                      variant={
                        fileWithPreview.id === thumbnailId ? 'default' : 'ghost'
                      }
                      size="icon"
                      onClick={() => toggleThumbnail(fileWithPreview.id)}
                      disabled={uploading}
                      aria-pressed={fileWithPreview.id === thumbnailId}
                      title={
                        fileWithPreview.id === thumbnailId
                          ? t('doNotUseAsThumbnail')
                          : t('useAsThumbnail')
                      }
                    >
                      <ImageIcon className="w-4 h-4" />
                    </Button>
                  )}
                <Button
                  type="button"
                  variant="ghost"
                  size="icon"
                  onClick={() => removeFile(fileWithPreview.id)}
                  disabled={uploading}
                  title={tc('remove')}
                >
                  <X className="w-4 h-4" />
                </Button>
              </div>
            ))}
          </div>

          {/* Upload Button */}
          <div className="flex justify-end gap-2">
            <Button
              type="button"
              variant="outline"
              onClick={() => {
                selectedFiles.forEach((file) => {
                  if (file.preview) {
                    URL.revokeObjectURL(file.preview)
                  }
                })
                setSelectedFiles([])
                setThumbnailId(null)
              }}
              disabled={uploading}
            >
              {tc('clearAll')}
            </Button>
            <Button type="button" onClick={handleUpload} disabled={uploading}>
              {uploading
                ? tc('uploading')
                : t(
                    selectedFiles.length === 1
                      ? 'uploadFiles_one'
                      : 'uploadFiles_other',
                    { count: selectedFiles.length },
                  )}
            </Button>
          </div>
        </div>
      )}
    </div>
  )
}
