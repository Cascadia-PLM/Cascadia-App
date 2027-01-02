// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Cascadia PLM LLC

import { useRef, useState } from 'react'
import { AlertCircle, Download, FileSpreadsheet, Upload, X } from 'lucide-react'
import { useTranslation } from 'react-i18next'
import {
  ACCEPTED_EXTENSIONS,
  MAX_FILE_SIZE,
  ParseError,
  autoDetectMappings,
  getImportConfig,
  parseFile,
} from '@cascadia/commons/import'
import { fileUploadStep_i18n_namespace } from './FileUploadStep.i18n'
import type { ChangeEvent, DragEvent } from 'react'
import type {
  ColumnMapping,
  ImportItemType,
  ParsedFile,
} from '@cascadia/commons/import'
import { Badge, Button } from '@/components/ui'
import { cn } from '@/utils'
import { apiErrorFromResponse } from '@/api/client'
import { downloadBlob } from '@/utils/download'
import { common_i18n_namespace } from '@/i18n/common.i18n'
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/Table'

interface FileUploadStepProps {
  itemType?: ImportItemType
  value: ParsedFile | null
  onChange: (file: ParsedFile, mappings: Array<ColumnMapping>) => void
  onClear?: () => void
}

/**
 * Step 2: Upload and parse Excel/CSV file.
 */
export function FileUploadStep({
  itemType = 'Part',
  value,
  onChange,
  onClear,
}: FileUploadStepProps) {
  const { t } = useTranslation(fileUploadStep_i18n_namespace)
  const { t: tc } = useTranslation(common_i18n_namespace)
  const config = getImportConfig(itemType)
  const [isDragging, setIsDragging] = useState(false)
  const [isProcessing, setIsProcessing] = useState(false)
  const [error, setError] = useState<string | null>(null)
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

  const handleDrop = async (e: DragEvent<HTMLDivElement>) => {
    e.preventDefault()
    e.stopPropagation()
    setIsDragging(false)

    const [file] = Array.from(e.dataTransfer.files)
    if (file) {
      await processFile(file)
    }
  }

  const handleFileInput = async (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0]
    if (file) {
      await processFile(file)
    }
  }

  const processFile = async (file: File) => {
    setIsProcessing(true)
    setError(null)

    try {
      const parsed = await parseFile(file)
      const mappings = autoDetectMappings(parsed.headers, itemType)
      onChange(parsed, mappings)
    } catch (err) {
      if (err instanceof ParseError) {
        setError(err.message)
      } else {
        setError(t('parseFailed'))
      }
    } finally {
      setIsProcessing(false)
    }
  }

  const handleClear = () => {
    setError(null)
    if (fileInputRef.current) {
      fileInputRef.current.value = ''
    }
  }

  const handleDownloadTemplate = async () => {
    try {
      const templatePath = `/api/v1/import/templates/${config.pluralLabel.toLowerCase()}`
      const response = await fetch(templatePath)
      if (!response.ok) {
        throw await apiErrorFromResponse(response, t('downloadTemplateFailed'))
      }

      downloadBlob(
        await response.blob(),
        `${config.pluralLabel.toLowerCase()}-import-template.csv`,
      )
    } catch {
      setError(t('downloadTemplateFailed'))
    }
  }

  const formatFileSize = (bytes: number): string => {
    if (bytes === 0) return '0 Bytes'
    const k = 1024
    const sizes = ['Bytes', 'KB', 'MB', 'GB']
    const i = Math.floor(Math.log(bytes) / Math.log(k))
    return Math.round((bytes / Math.pow(k, i)) * 100) / 100 + ' ' + sizes[i]
  }

  return (
    <div className="space-y-6">
      <div className="text-center mb-8">
        <h3 className="text-lg font-semibold text-fg">
          {t('uploadHeading', {
            itemType: config.pluralLabel.toLowerCase(),
          })}
        </h3>
        <p className="text-sm text-fg-secondary mt-1">
          {t('uploadSubheading')}
        </p>
      </div>

      {/* Template Download */}
      <div className="flex justify-center">
        <Button
          variant="outline"
          size="sm"
          onClick={handleDownloadTemplate}
          className="text-accent-fg"
        >
          <Download className="h-4 w-4 mr-2" />
          {t('downloadTemplate')}
        </Button>
      </div>

      {/* Drop Zone */}
      {!value ? (
        <div
          onDragEnter={handleDragEnter}
          onDragOver={handleDragOver}
          onDragLeave={handleDragLeave}
          onDrop={handleDrop}
          className={cn(
            'border-2 border-dashed rounded-lg p-12 text-center transition-colors cursor-pointer',
            isDragging
              ? 'border-accent bg-accent-soft'
              : 'border-border-strong hover:border-border-strong',
            isProcessing && 'opacity-50 pointer-events-none',
          )}
          onClick={() => fileInputRef.current?.click()}
        >
          {isProcessing ? (
            <>
              <div className="w-12 h-12 mx-auto mb-4 animate-spin rounded-full border-4 border-border-strong border-t-accent" />
              <p className="text-lg font-medium text-fg">
                {t('processingFile')}
              </p>
            </>
          ) : (
            <>
              <Upload className="w-12 h-12 mx-auto mb-4 text-fg-subtle" />
              <p className="text-lg font-medium text-fg mb-2">
                {t('dropHint')}
              </p>
              <p className="text-sm text-fg-secondary">
                {t('supported', {
                  extensions: ACCEPTED_EXTENSIONS.join(', '),
                  size: formatFileSize(MAX_FILE_SIZE),
                })}
              </p>
            </>
          )}
          <input
            ref={fileInputRef}
            type="file"
            accept={ACCEPTED_EXTENSIONS.join(',')}
            onChange={handleFileInput}
            className="hidden"
          />
        </div>
      ) : (
        /* File Preview */
        <div className="border rounded-lg p-6 bg-surface-muted">
          <div className="flex items-start gap-4">
            <div className="p-3 bg-surface rounded-lg shadow-sm">
              <FileSpreadsheet className="w-8 h-8 text-success-fg" />
            </div>
            <div className="flex-1 min-w-0">
              <h4 className="font-medium text-fg truncate">{value.fileName}</h4>
              <div className="flex items-center gap-3 mt-2">
                <Badge variant="outline">{value.fileType.toUpperCase()}</Badge>
                <span className="text-sm text-fg-secondary">
                  {tc('rowsCount', { count: value.totalRows })}
                </span>
                <span className="text-sm text-fg-secondary">
                  {tc('columnsCount', { count: value.headers.length })}
                </span>
              </div>
            </div>
            <Button
              aria-label={tc('remove')}
              variant="ghost"
              size="icon"
              onClick={() => {
                handleClear()
                onClear?.()
              }}
            >
              <X className="h-4 w-4" />
            </Button>
          </div>

          {/* Preview of first few rows */}
          <div className="mt-4 overflow-x-auto">
            <div className="text-sm font-medium text-fg-secondary mb-2">
              {t('previewFirstRows')}
            </div>
            <Table>
              <TableHeader>
                <TableRow>
                  {value.headers.slice(0, 6).map((header, i) => (
                    <TableHead key={i}>{header}</TableHead>
                  ))}
                  {value.headers.length > 6 && (
                    <TableHead>
                      {t('moreColumns', { count: value.headers.length - 6 })}
                    </TableHead>
                  )}
                </TableRow>
              </TableHeader>
              <TableBody>
                {value.rows.slice(0, 3).map((row, rowIdx) => (
                  <TableRow key={rowIdx}>
                    {value.headers.slice(0, 6).map((header, colIdx) => (
                      <TableCell
                        key={colIdx}
                        className="text-fg-secondary max-w-[150px] truncate"
                      >
                        {row[header] !== undefined ? String(row[header]) : '-'}
                      </TableCell>
                    ))}
                    {value.headers.length > 6 && <TableCell>...</TableCell>}
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </div>
        </div>
      )}

      {/* Error Message */}
      {error && (
        <div className="p-4 rounded-lg bg-danger-soft border border-danger-border">
          <div className="flex items-start gap-3">
            <AlertCircle className="h-5 w-5 text-danger-fg mt-0.5" />
            <div>
              <p className="font-medium text-danger-fg">
                {t('errorProcessing')}
              </p>
              <p className="text-sm text-danger-fg">{error}</p>
            </div>
          </div>
        </div>
      )}
    </div>
  )
}
