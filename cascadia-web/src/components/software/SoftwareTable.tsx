// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Cascadia PLM LLC

import { Link } from '@tanstack/react-router'
import { useCallback } from 'react'
import { useTranslation } from 'react-i18next'
import { Edit, Eye, MoreVertical, Trash2 } from 'lucide-react'
import { softwareTable_i18n_namespace } from './SoftwareTable.i18n'
import type { Software } from '@cascadia/commons/items/types/software'
import type {
  ColumnFiltersState,
  DataGridColumn,
  PaginationState,
  Row,
  SortingState,
} from '@/components/ui'
import { Badge, Button, DataGrid } from '@/components/ui'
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

type SoftwareType =
  'firmware' | 'application' | 'library' | 'configuration' | 'fpga'
type SourceMode = 'internal' | 'external'

const SOFTWARE_TYPE_KEYS: Record<string, SoftwareType> = {
  firmware: 'firmware',
  application: 'application',
  library: 'library',
  configuration: 'configuration',
  fpga: 'fpga',
}

const SOURCE_MODE_KEYS: Record<string, SourceMode> = {
  internal: 'internal',
  external: 'external',
}

interface SoftwareTableProps {
  items: Array<Software>
  onEdit?: (sw: Software) => void
  onDelete?: (sw: Software) => void
  // Initial state from URL (uncontrolled - just sets starting values)
  defaultSorting?: SortingState
  defaultColumnFilters?: ColumnFiltersState
  defaultGlobalFilter?: string
  // Server-side pagination
  serverSidePagination?: boolean
  totalRows?: number
  onPageChange?: (page: number, pageSize: number) => void
  isLoading?: boolean
  // Server-side operations (controlled state)
  serverSideOperations?: boolean
  sorting?: SortingState
  onSortingChange?: (sorting: SortingState) => void
  columnFilters?: ColumnFiltersState
  onColumnFiltersChange?: (filters: ColumnFiltersState) => void
  globalFilter?: string
  onGlobalFilterChange?: (filter: string) => void
  pagination?: PaginationState
  onPaginationChange?: (pagination: PaginationState) => void
}

export function SoftwareTable({
  items,
  onEdit,
  onDelete,
  defaultSorting,
  defaultColumnFilters,
  defaultGlobalFilter,
  serverSidePagination,
  totalRows,
  onPageChange,
  isLoading,
  serverSideOperations,
  sorting,
  onSortingChange,
  columnFilters,
  onColumnFiltersChange,
  globalFilter,
  onGlobalFilterChange,
  pagination,
  onPaginationChange,
}: SoftwareTableProps) {
  const { t } = useTranslation(softwareTable_i18n_namespace)
  const { t: tc } = useTranslation(common_i18n_namespace)
  // State filter options and badges come from the Software lifecycle's
  // configuration, not from a list in code
  const { data: lifecycle } = useLifecyclePhases('Software')
  const stateFilterOptions = (lifecycle?.states ?? []).map((state) => ({
    label: state.name,
    value: state.id,
  }))

  const softwareTypeLabel = (value: string): string => {
    const key = SOFTWARE_TYPE_KEYS[value]
    return key ? t(key) : value
  }

  const sourceModeLabel = (value: string): string => {
    const key = SOURCE_MODE_KEYS[value]
    return key ? t(key) : value
  }

  const columns: Array<DataGridColumn<Software>> = [
    {
      id: 'itemNumber',
      header: tc('itemNumber'),
      accessorKey: 'itemNumber',
      enableFiltering: true,
      filterType: 'text',
      filterPlaceholder: tc('filterPlaceholder'),
      cell: ({ row }) =>
        row.original.id ? (
          <Link
            to="/software/$id"
            params={{ id: row.original.id }}
            className="font-mono text-sm text-accent-fg hover:text-accent-fg hover:underline"
          >
            {row.original.itemNumber}
          </Link>
        ) : (
          <span className="font-mono text-sm">{row.original.itemNumber}</span>
        ),
    },
    {
      id: 'name',
      header: tc('name'),
      accessorKey: 'name',
      enableFiltering: true,
      filterType: 'text',
      filterPlaceholder: tc('filterPlaceholder'),
      cell: ({ getValue }) => (getValue() as string) || '-',
    },
    {
      id: 'revision',
      header: tc('revision'),
      accessorKey: 'revision',
      enableFiltering: false,
      cell: ({ getValue }) => (
        <span className="font-mono text-sm">{getValue() as string}</span>
      ),
    },
    {
      id: 'softwareType',
      header: tc('type'),
      accessorKey: 'softwareType',
      enableFiltering: true,
      filterType: 'multiSelect',
      filterOptions: [
        { label: t('firmware'), value: 'firmware' },
        { label: t('application'), value: 'application' },
        { label: t('library'), value: 'library' },
        { label: t('configuration'), value: 'configuration' },
        { label: t('fpga'), value: 'fpga' },
      ],
      cell: ({ getValue }) => {
        const value = getValue() as string | undefined
        if (!value) return '-'
        return <span className="capitalize">{softwareTypeLabel(value)}</span>
      },
    },
    {
      id: 'version',
      header: tc('version'),
      accessorKey: 'version',
      enableFiltering: true,
      filterType: 'text',
      filterPlaceholder: tc('filterPlaceholder'),
      cell: ({ getValue }) => {
        const value = getValue() as string | undefined
        return value ? <span className="font-mono text-sm">{value}</span> : '-'
      },
    },
    {
      id: 'targetHardware',
      header: t('targetHardware'),
      accessorKey: 'targetHardware',
      enableFiltering: true,
      filterType: 'text',
      filterPlaceholder: tc('filterPlaceholder'),
      cell: ({ getValue }) => (getValue() as string) || '-',
    },
    {
      id: 'sourceMode',
      header: tc('source'),
      accessorKey: 'sourceMode',
      enableFiltering: true,
      filterType: 'multiSelect',
      filterOptions: [
        { label: t('internal'), value: 'internal' },
        { label: t('external'), value: 'external' },
      ],
      cell: ({ getValue }) => {
        const value = getValue() as string | undefined
        if (!value) return '-'
        return (
          <Badge variant={value === 'internal' ? 'default' : 'secondary'}>
            {sourceModeLabel(value)}
          </Badge>
        )
      },
    },
    {
      id: 'state',
      header: tc('lifecycleState'),
      accessorKey: 'state',
      enableFiltering: true,
      filterType: 'multiSelect',
      filterOptions: stateFilterOptions,
      cell: ({ getValue }) => {
        const value = getValue() as string | undefined
        if (!value) return '-'
        return <StateBadge itemType="Software" state={value} />
      },
    },
  ]

  const renderRowActions = (row: Row<Software>) => {
    const sw = row.original
    const hasActions = sw.id || onEdit || onDelete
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
          {sw.id && (
            <DropdownMenuItem asChild>
              <Link to="/software/$id" params={{ id: sw.id }}>
                <Eye className="mr-2 h-4 w-4" />
                {tc('viewDetails')}
              </Link>
            </DropdownMenuItem>
          )}
          {onEdit && (
            <DropdownMenuItem onClick={() => onEdit(sw)}>
              <Edit className="mr-2 h-4 w-4" />
              {tc('edit')}
            </DropdownMenuItem>
          )}
          {onDelete && (
            <>
              <DropdownMenuSeparator />
              <DropdownMenuItem
                onClick={() => onDelete(sw)}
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
    (row: Row<Software>) => {
      const sw = row.original
      const hasActions = onEdit || onDelete
      if (!hasActions) return null

      return (
        <>
          {onEdit && (
            <ContextMenuItem onClick={() => onEdit(sw)}>
              <Edit className="mr-2 h-4 w-4" />
              {tc('edit')}
            </ContextMenuItem>
          )}
          {onDelete && (
            <>
              <ContextMenuSeparator />
              <ContextMenuItem
                onClick={() => onDelete(sw)}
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
    [onEdit, onDelete, tc],
  )

  const getRowUrl = useCallback((row: Software) => {
    return row.id ? `/software/${row.id}` : ''
  }, [])

  return (
    <DataGrid
      layoutKey="software"
      data={items}
      columns={columns}
      getRowId={(row) => row.id ?? row.itemNumber ?? ''}
      enableRowActions={true}
      renderRowActions={renderRowActions}
      enableContextMenu
      getRowUrl={getRowUrl}
      renderContextMenuItems={renderContextMenuItems}
      defaultSorting={defaultSorting}
      defaultColumnFilters={defaultColumnFilters}
      defaultGlobalFilter={defaultGlobalFilter}
      emptyMessage={t('emptyMessage')}
      emptyDescription={t('emptyDescription')}
      exportFilename="software"
      serverSidePagination={serverSidePagination}
      totalRows={totalRows}
      onPageChange={onPageChange}
      isLoading={isLoading}
      serverSideOperations={serverSideOperations}
      sorting={sorting}
      onSortingChange={onSortingChange}
      columnFilters={columnFilters}
      onColumnFiltersChange={onColumnFiltersChange}
      globalFilter={globalFilter}
      onGlobalFilterChange={onGlobalFilterChange}
      pagination={pagination}
      onPaginationChange={onPaginationChange}
    />
  )
}
