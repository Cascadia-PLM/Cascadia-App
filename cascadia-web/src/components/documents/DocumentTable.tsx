// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Cascadia PLM LLC

import { Link } from '@tanstack/react-router'
import { useCallback } from 'react'
import { Edit, Eye, MoreVertical, Trash2 } from 'lucide-react'
import { useTranslation } from 'react-i18next'
import { documentTable_i18n_namespace } from './DocumentTable.i18n'
import type { Document } from '@cascadia/commons/items/types/document'
import type { DataGridColumn, Row } from '@/components/ui'
import type { ServerDataGridProps } from '@/hooks/useServerDataGrid'
import { Badge, Button, DataGrid } from '@/components/ui'
import { PhaseBadge } from '@/components/items/PhaseBadge'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/components/ui/DropdownMenu'
import {
  ContextMenuItem,
  ContextMenuSeparator,
} from '@/components/ui/ContextMenu'
import { StateBadge } from '@/components/items/StateBadge'
import { useLifecyclePhases } from '@/hooks/useLifecyclePhases'
import { common_i18n_namespace } from '@/i18n/common.i18n'

interface DocumentTableProps {
  documents: Array<Document>
  onEdit?: (document: Document) => void
  onDelete?: (document: Document) => void
  /**
   * The page's `useServerDataGrid().dataGridProps`: paging, sorting, filtering
   * and search all run on the server and stay in the URL.
   */
  grid?: ServerDataGridProps
}

const formatFileSize = (bytes?: number) => {
  if (!bytes) return '-'
  const kb = bytes / 1024
  const mb = kb / 1024
  if (mb >= 1) {
    return `${mb.toFixed(2)} MB`
  } else if (kb >= 1) {
    return `${kb.toFixed(2)} KB`
  } else {
    return `${bytes} B`
  }
}

export function DocumentTable({
  documents,
  onEdit,
  onDelete,
  grid,
}: DocumentTableProps) {
  const { t } = useTranslation(documentTable_i18n_namespace)
  const { t: tc } = useTranslation(common_i18n_namespace)
  // State filter options and badges come from the Document lifecycle's
  // configuration, not from a list in code
  const { data: lifecycle } = useLifecyclePhases('Document')
  const stateFilterOptions = (lifecycle?.states ?? []).map((state) => ({
    label: state.name,
    value: state.id,
  }))

  const columns: Array<DataGridColumn<Document>> = [
    {
      id: 'itemNumber',
      header: tc('itemNumber'),
      accessorKey: 'itemNumber',
      enableFiltering: true,
      filterType: 'text',
      filterPlaceholder: tc('searchPlaceholder'),
      cell: ({ row }) =>
        row.original.id ? (
          <Link
            to="/documents/$id"
            params={{ id: row.original.id }}
            className="font-medium text-accent-fg hover:text-accent-fg hover:underline"
          >
            {row.original.itemNumber}
          </Link>
        ) : (
          <span className="font-medium">{row.original.itemNumber}</span>
        ),
    },
    {
      id: 'revision',
      header: tc('revision'),
      accessorKey: 'revision',
      enableSorting: true,
    },
    {
      id: 'name',
      header: tc('name'),
      accessorKey: 'name',
      enableFiltering: true,
      filterType: 'text',
      filterPlaceholder: tc('searchPlaceholder'),
      cell: ({ getValue }) => (getValue() as string) || '-',
    },
    {
      id: 'fileName',
      header: tc('fileName'),
      accessorKey: 'fileName',
      enableFiltering: true,
      filterType: 'text',
      filterPlaceholder: tc('searchFiles'),
      cell: ({ getValue }) => (getValue() as string) || '-',
    },
    {
      id: 'fileSize',
      header: tc('fileSize'),
      accessorKey: 'fileSize',
      enableSorting: true,
      enableFiltering: true,
      filterType: 'range',
      filterPlaceholder: tc('any'),
      cell: ({ getValue }) => formatFileSize(getValue() as number | undefined),
    },
    {
      id: 'state',
      header: tc('lifecycleState'),
      accessorKey: 'state',
      enableFiltering: true,
      filterType: 'multiSelect',
      filterOptions: stateFilterOptions,
      cell: ({ getValue }) => (
        <StateBadge itemType="Document" state={getValue() as string} />
      ),
    },
    {
      id: 'phase',
      header: tc('phase'),
      enableSorting: false,
      enableFiltering: false,
      meta: { width: '120px' },
      cell: ({ row }) => (
        <PhaseBadge
          itemType="Document"
          state={row.original.state ?? ''}
          className="text-xs"
        />
      ),
    },
    {
      id: 'usageCount',
      header: tc('usedIn'),
      accessorKey: 'usageCount',
      enableFiltering: false,
      enableSorting: true,
      meta: { align: 'center' },
      cell: ({ row }) => {
        const count = row.original.usageCount
        if (count === undefined) return null // Not showing usage counts (design-specific view)
        if (count === 0) return <span className="text-fg-subtle">-</span>
        return (
          <Badge variant="outline" className="text-xs">
            {tc('designCount', { count })}
          </Badge>
        )
      },
    },
  ]

  const renderRowActions = (row: Row<Document>) => {
    const document = row.original
    const hasActions = document.id || onEdit || onDelete
    if (!hasActions) return null

    return (
      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <Button size="icon-sm" variant="ghost">
            <MoreVertical className="h-4 w-4" />
            <span className="sr-only">{tc('openMenu')}</span>
          </Button>
        </DropdownMenuTrigger>
        <DropdownMenuContent align="end">
          {document.id && (
            <DropdownMenuItem asChild>
              <Link to="/documents/$id" params={{ id: document.id }}>
                <Eye className="mr-2 h-4 w-4" />
                {tc('viewDetails')}
              </Link>
            </DropdownMenuItem>
          )}
          {onEdit && (
            <DropdownMenuItem onClick={() => onEdit(document)}>
              <Edit className="mr-2 h-4 w-4" />
              {tc('edit')}
            </DropdownMenuItem>
          )}
          {onDelete && (
            <>
              <DropdownMenuSeparator />
              <DropdownMenuItem
                onClick={() => onDelete(document)}
                className="text-danger-fg focus:text-danger-fg"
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

  const renderContextMenuItems = useCallback(
    (row: Row<Document>) => {
      const document = row.original
      const hasActions = onEdit || onDelete
      if (!hasActions) return null

      return (
        <>
          {onEdit && (
            <ContextMenuItem onClick={() => onEdit(document)}>
              <Edit className="mr-2 h-4 w-4" />
              {tc('edit')}
            </ContextMenuItem>
          )}
          {onDelete && (
            <>
              <ContextMenuSeparator />
              <ContextMenuItem
                onClick={() => onDelete(document)}
                className="text-danger-fg focus:text-danger-fg"
              >
                <Trash2 className="mr-2 h-4 w-4" />
                {tc('delete')}
              </ContextMenuItem>
            </>
          )}
        </>
      )
    },
    [onEdit, onDelete, t, tc],
  )

  const getRowUrl = useCallback((row: Document) => {
    return row.id ? `/documents/${row.id}` : ''
  }, [])

  return (
    <DataGrid
      layoutKey="documents"
      data={documents}
      columns={columns}
      getRowId={(row) => row.id ?? row.itemNumber ?? ''}
      enableRowActions={true}
      renderRowActions={renderRowActions}
      enableContextMenu
      getRowUrl={getRowUrl}
      renderContextMenuItems={renderContextMenuItems}
      emptyMessage={t('emptyMessage')}
      emptyDescription={t('emptyDescription')}
      exportFilename="documents"
      {...grid}
    />
  )
}
