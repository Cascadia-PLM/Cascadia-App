// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Cascadia PLM LLC

import { useTranslation } from 'react-i18next'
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
  MoreVertical,
  Music,
  RotateCcw,
  Tag,
  Trash2,
  Unlock,
  Video,
} from 'lucide-react'
import { formatFileSize } from '@cascadia/commons/vault/format-file-size'
import {
  FILE_CATEGORY_DEFINITIONS,
  FILE_CATEGORY_OPTIONS,
  isFileCategory,
} from '@cascadia/commons/vault/file-categories'
import { fileTable_i18n_namespace } from './FileTable.i18n'
import type {
  ColumnFiltersState,
  Row,
  SortingState,
} from '@tanstack/react-table'
import type { DataGridColumn } from '@/components/ui'
import type { FileRecordWithItem } from '@cascadia/commons/vault/types'
import type { FileCategory } from '@cascadia/commons/vault/file-categories'
import { useEnabledItemTypeOptions } from '@/hooks/useFeatureModules'
import { Badge, DataGrid } from '@/components/ui'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuSeparator,
  DropdownMenuSub,
  DropdownMenuSubContent,
  DropdownMenuSubTrigger,
  DropdownMenuTrigger,
} from '@/components/ui/DropdownMenu'
import {
  ContextMenuItem,
  ContextMenuRadioGroup,
  ContextMenuRadioItem,
  ContextMenuSeparator,
  ContextMenuSub,
  ContextMenuSubContent,
  ContextMenuSubTrigger,
} from '@/components/ui/ContextMenu'
import { Button } from '@/components/ui/Button'
import { ItemLink } from '@/components/items/ItemLink'
import { common_i18n_namespace } from '@/i18n/common.i18n'
import { getItemTypeLabel } from '@/items/item-type-ui'

// Re-export for backwards compatibility
export type VaultFileRecord = FileRecordWithItem

interface FileTableProps {
  files: Array<VaultFileRecord>
  onDownload?: (file: VaultFileRecord) => void
  onDelete?: (file: VaultFileRecord) => void
  onViewCAD?: (file: VaultFileRecord) => void
  /** Override a file's category, or pass null to return it to auto-detection */
  onSetCategory?: (
    file: VaultFileRecord,
    category: FileCategory | null,
  ) => void | Promise<void>
  defaultSorting?: SortingState
  defaultColumnFilters?: ColumnFiltersState
  defaultGlobalFilter?: string
}

const FILE_ITEM_TYPE_VALUES = [
  'Part',
  'Document',
  'ChangeOrder',
  'Requirement',
  'Task',
] as const

export function FileTable({
  files,
  onDownload,
  onDelete,
  onViewCAD,
  onSetCategory,
  defaultSorting,
  defaultColumnFilters,
  defaultGlobalFilter,
}: FileTableProps) {
  const { t } = useTranslation(fileTable_i18n_namespace)
  const { t: tc } = useTranslation(common_i18n_namespace)
  const itemTypeOptions = useEnabledItemTypeOptions(
    FILE_ITEM_TYPE_VALUES.map((value) => ({
      value,
      label: getItemTypeLabel(value),
    })),
  )
  const getFileIcon = (mimeType: string, fileCategory?: string | null) => {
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

  const getCategoryBadge = (
    category: string | null | undefined,
    isPrimary: boolean | undefined,
  ) => {
    if (!isFileCategory(category)) return null

    const config = FILE_CATEGORY_DEFINITIONS[category]
    if (!config.badged) return null

    return (
      <div className="flex items-center gap-1">
        <Badge variant={config.badgeVariant} className="text-xs">
          {config.badgeLabel}
        </Badge>
        {isPrimary && (
          <Badge variant="success" className="text-xs">
            {tc('primaryFile')}
          </Badge>
        )}
      </div>
    )
  }

  const isViewableCAD = (file: VaultFileRecord): boolean => {
    const ext = file.originalFileName.toLowerCase().split('.').pop()
    return ext === 'stl' || ext === 'obj'
  }

  const formatDate = (dateValue: Date | string): string => {
    const date = typeof dateValue === 'string' ? new Date(dateValue) : dateValue
    return (
      date.toLocaleDateString() +
      ' ' +
      date.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })
    )
  }

  const columns: Array<DataGridColumn<VaultFileRecord>> = [
    {
      id: 'icon',
      header: '',
      accessorFn: () => '',
      enableSorting: false,
      enableFiltering: false,
      meta: { width: '40px' },
      cell: ({ row }) =>
        getFileIcon(row.original.mimeType, row.original.fileCategory),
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
              <span className="font-medium text-fg">
                {file.originalFileName}
              </span>
              {getCategoryBadge(file.fileCategory, file.isPrimaryModel)}
            </div>
          </div>
        )
      },
    },
    {
      id: 'item',
      header: tc('item'),
      accessorFn: (row) => row.item.itemNumber,
      enableFiltering: true,
      filterType: 'text',
      filterPlaceholder: tc('searchItems'),
      cell: ({ row }) => {
        const file = row.original
        return (
          <div className="space-y-0.5">
            <ItemLink
              itemType={file.item.itemType}
              itemId={file.item.id}
              className="text-accent-fg hover:underline font-medium"
            >
              {file.item.itemNumber}
            </ItemLink>
            {file.item.name && (
              <p
                className="text-xs text-fg-muted truncate max-w-[200px]"
                title={file.item.name}
              >
                {file.item.name}
              </p>
            )}
          </div>
        )
      },
    },
    {
      id: 'itemType',
      header: tc('type'),
      accessorFn: (row) => row.item.itemType,
      enableFiltering: true,
      filterType: 'multiSelect',
      filterOptions: itemTypeOptions,
      cell: ({ row }) => {
        const itemType = row.original.item.itemType
        const variantMap: Record<string, 'default' | 'secondary' | 'outline'> =
          {
            Part: 'default',
            Document: 'secondary',
            ChangeOrder: 'outline',
            Requirement: 'secondary',
            Task: 'outline',
          }
        return (
          <Badge
            variant={variantMap[itemType] ?? 'default'}
            className="text-xs"
          >
            {getItemTypeLabel(itemType)}
          </Badge>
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
      meta: { align: 'right' as const },
      cell: ({ getValue }) => {
        const bytes = getValue() as number
        return (
          <span className="text-fg-secondary">{formatFileSize(bytes)}</span>
        )
      },
    },
    {
      id: 'fileVersion',
      header: tc('version'),
      accessorKey: 'fileVersion',
      enableSorting: true,
      cell: ({ row }) => {
        const file = row.original
        return (
          <span className="text-fg-secondary">
            v{file.fileVersion}
            {file.isLatestVersion && (
              <span className="ml-1 text-xs text-success-fg">
                {tc('latest')}
              </span>
            )}
          </span>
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
        { label: tc('checkedOut'), value: 'true' },
      ],
      cell: ({ getValue }) => {
        const isCheckedOut = getValue() as boolean
        if (isCheckedOut) {
          return (
            <div className="flex items-center gap-1 text-warning-fg">
              <Lock className="w-3 h-3" />
              <span className="text-xs">{tc('checkedOut')}</span>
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
      id: 'uploadedAt',
      header: tc('uploaded'),
      accessorKey: 'uploadedAt',
      enableSorting: true,
      cell: ({ row }) => {
        const file = row.original
        return (
          <div className="space-y-0.5">
            <p className="text-sm text-fg-secondary">
              {formatDate(file.uploadedAt)}
            </p>
            <p className="text-xs text-fg-muted">
              {t('byUploader', {
                name: file.uploader.name || file.uploader.email,
              })}
            </p>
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
      filterOptions: FILE_CATEGORY_OPTIONS,
      // Hide column by default (already shown in fileName column)
      cell: () => null,
    },
  ]

  const renderRowActions = (row: Row<VaultFileRecord>) => {
    const file = row.original
    return (
      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <Button variant="ghost" size="icon-sm">
            <MoreVertical className="h-4 w-4" />
            <span className="sr-only">{tc('openMenu')}</span>
          </Button>
        </DropdownMenuTrigger>
        <DropdownMenuContent align="end">
          {isViewableCAD(file) && onViewCAD && (
            <DropdownMenuItem onClick={() => onViewCAD(file)}>
              <Eye className="mr-2 h-4 w-4" />
              {tc('viewIn3d')}
            </DropdownMenuItem>
          )}
          {onDownload && (
            <DropdownMenuItem onClick={() => onDownload(file)}>
              <Download className="mr-2 h-4 w-4" />
              {tc('download')}
            </DropdownMenuItem>
          )}
          <DropdownMenuItem asChild>
            <ItemLink itemType={file.item.itemType} itemId={file.item.id}>
              <FileIcon className="mr-2 h-4 w-4" />
              {tc('viewItem')}
            </ItemLink>
          </DropdownMenuItem>
          {onSetCategory && (
            <DropdownMenuSub>
              <DropdownMenuSubTrigger>
                <Tag className="mr-2 h-4 w-4" />
                {tc('category')}
              </DropdownMenuSubTrigger>
              <DropdownMenuSubContent>
                <DropdownMenuRadioGroup
                  value={
                    isFileCategory(file.fileCategory) ? file.fileCategory : ''
                  }
                  onValueChange={(value) => {
                    if (isFileCategory(value)) onSetCategory(file, value)
                  }}
                >
                  {FILE_CATEGORY_OPTIONS.map((option) => (
                    <DropdownMenuRadioItem
                      key={option.value}
                      value={option.value}
                    >
                      {option.label}
                    </DropdownMenuRadioItem>
                  ))}
                </DropdownMenuRadioGroup>
                {file.categorySource === 'manual' && (
                  <>
                    <DropdownMenuSeparator />
                    <DropdownMenuItem onClick={() => onSetCategory(file, null)}>
                      <RotateCcw className="mr-2 h-4 w-4" />
                      {tc('resetToAuto')}
                    </DropdownMenuItem>
                  </>
                )}
              </DropdownMenuSubContent>
            </DropdownMenuSub>
          )}
          {onDelete && (
            <>
              <DropdownMenuSeparator />
              <DropdownMenuItem
                onClick={() => onDelete(file)}
                disabled={file.isCheckedOut}
                className="text-danger-fg"
              >
                <Trash2 className="mr-2 h-4 w-4" />
                {tc('delete')}
              </DropdownMenuItem>
            </>
          )}
        </DropdownMenuContent>
      </DropdownMenu>
    )
  }

  const renderContextMenuItems = (row: Row<VaultFileRecord>) => {
    const file = row.original
    return (
      <>
        {isViewableCAD(file) && onViewCAD && (
          <ContextMenuItem onClick={() => onViewCAD(file)}>
            <Eye className="mr-2 h-4 w-4" />
            {tc('viewIn3d')}
          </ContextMenuItem>
        )}
        {onDownload && (
          <ContextMenuItem onClick={() => onDownload(file)}>
            <Download className="mr-2 h-4 w-4" />
            {tc('download')}
          </ContextMenuItem>
        )}
        <ContextMenuItem asChild>
          <ItemLink itemType={file.item.itemType} itemId={file.item.id}>
            <FileIcon className="mr-2 h-4 w-4" />
            {tc('viewItem')}
          </ItemLink>
        </ContextMenuItem>
        {onSetCategory && (
          <ContextMenuSub>
            <ContextMenuSubTrigger>
              <Tag className="mr-2 h-4 w-4" />
              {tc('category')}
            </ContextMenuSubTrigger>
            <ContextMenuSubContent>
              <ContextMenuRadioGroup
                value={
                  isFileCategory(file.fileCategory) ? file.fileCategory : ''
                }
                onValueChange={(value) => {
                  if (isFileCategory(value)) onSetCategory(file, value)
                }}
              >
                {FILE_CATEGORY_OPTIONS.map((option) => (
                  <ContextMenuRadioItem key={option.value} value={option.value}>
                    {option.label}
                  </ContextMenuRadioItem>
                ))}
              </ContextMenuRadioGroup>
              {file.categorySource === 'manual' && (
                <>
                  <ContextMenuSeparator />
                  <ContextMenuItem onClick={() => onSetCategory(file, null)}>
                    <RotateCcw className="mr-2 h-4 w-4" />
                    {tc('resetToAuto')}
                  </ContextMenuItem>
                </>
              )}
            </ContextMenuSubContent>
          </ContextMenuSub>
        )}
        {onDelete && (
          <>
            <ContextMenuSeparator />
            <ContextMenuItem
              onClick={() => onDelete(file)}
              disabled={file.isCheckedOut}
              className="text-danger-fg focus:text-danger-fg"
            >
              <Trash2 className="mr-2 h-4 w-4" />
              {tc('delete')}
            </ContextMenuItem>
          </>
        )}
      </>
    )
  }

  return (
    <DataGrid
      data={files}
      columns={columns}
      getRowId={(row) => row.id}
      enableRowActions={true}
      renderRowActions={renderRowActions}
      enableContextMenu
      renderContextMenuItems={renderContextMenuItems}
      defaultSorting={defaultSorting}
      defaultColumnFilters={defaultColumnFilters}
      defaultGlobalFilter={defaultGlobalFilter}
      emptyMessage={t('emptyMessage')}
      emptyDescription={t('emptyDescription')}
      exportFilename="files"
    />
  )
}
