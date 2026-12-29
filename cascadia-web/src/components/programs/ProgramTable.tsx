// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Cascadia PLM LLC

import { Link } from '@tanstack/react-router'
import { useCallback } from 'react'
import { useTranslation } from 'react-i18next'
import { Edit, Eye, MoreVertical, Trash2 } from 'lucide-react'
import { programTable_i18n_namespace } from './ProgramTable.i18n'
import type { Program } from '@cascadia/commons/types/program'
import type { ProgramTableMessageKey } from './ProgramTable.i18n'
import type {
  ColumnFiltersState,
  DataGridColumn,
  PaginationState,
  Row,
  SortingState,
} from '@/components/ui'
import { common_i18n_namespace } from '@/i18n/common.i18n'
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

interface ProgramTableProps {
  items: Array<Program>
  onEdit?: (program: Program) => void
  onDelete?: (program: Program) => void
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

const statusColors: Record<
  string,
  'default' | 'secondary' | 'success' | 'warning' | 'destructive'
> = {
  Active: 'success',
  'On Hold': 'warning',
  Completed: 'secondary',
  Cancelled: 'destructive',
}

const STATUS_LABEL_KEYS: Record<string, ProgramTableMessageKey> = {
  Active: 'statusActive',
  'On Hold': 'statusOnHold',
  Completed: 'statusCompleted',
  Cancelled: 'statusCancelled',
}

export function ProgramTable({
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
}: ProgramTableProps) {
  const { t } = useTranslation(programTable_i18n_namespace)
  const { t: tc } = useTranslation(common_i18n_namespace)
  const columns: Array<DataGridColumn<Program>> = [
    {
      id: 'code',
      header: tc('code'),
      accessorKey: 'code',
      enableFiltering: true,
      filterType: 'text',
      filterPlaceholder: tc('filterPlaceholder'),
      cell: ({ row }) => (
        <Link
          to="/programs/$id"
          params={{ id: row.original.id }}
          className="font-medium text-accent-fg hover:underline"
        >
          {row.original.code}
        </Link>
      ),
    },
    {
      id: 'name',
      header: tc('name'),
      accessorKey: 'name',
      enableFiltering: true,
      filterType: 'text',
      filterPlaceholder: tc('filterPlaceholder'),
    },
    {
      id: 'status',
      header: tc('status'),
      accessorKey: 'status',
      enableFiltering: true,
      filterType: 'multiSelect',
      filterOptions: [
        { label: t('statusActive'), value: 'Active' },
        { label: t('statusOnHold'), value: 'On Hold' },
        { label: t('statusCompleted'), value: 'Completed' },
        { label: t('statusCancelled'), value: 'Cancelled' },
      ],
      cell: ({ getValue }) => {
        const value = getValue() as string
        return (
          <Badge variant={statusColors[value] ?? 'default'}>
            {t(STATUS_LABEL_KEYS[value] ?? 'statusActive')}
          </Badge>
        )
      },
    },
    {
      id: 'customer',
      header: t('customer'),
      accessorKey: 'customer',
      enableFiltering: true,
      filterType: 'text',
      filterPlaceholder: tc('filterPlaceholder'),
      cell: ({ getValue }) => (getValue() as string) || '-',
    },
    {
      id: 'startDate',
      header: t('startDate'),
      accessorKey: 'startDate',
      cell: ({ getValue }) => {
        const value = getValue() as string | Date | null
        if (!value) return '-'
        return new Date(value).toLocaleDateString()
      },
    },
    {
      id: 'targetEndDate',
      header: t('targetEnd'),
      accessorKey: 'targetEndDate',
      cell: ({ getValue }) => {
        const value = getValue() as string | Date | null
        if (!value) return '-'
        return new Date(value).toLocaleDateString()
      },
    },
  ]

  const renderRowActions = (row: Row<Program>) => {
    const program = row.original
    return (
      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <Button size="icon-sm" variant="ghost">
            <MoreVertical className="h-4 w-4" />
            <span className="sr-only">{tc('openMenu')}</span>
          </Button>
        </DropdownMenuTrigger>
        <DropdownMenuContent align="end">
          <DropdownMenuItem asChild>
            <Link to="/programs/$id" params={{ id: program.id }}>
              <Eye className="mr-2 h-4 w-4" />
              {tc('viewDetails')}
            </Link>
          </DropdownMenuItem>
          {onEdit && (
            <DropdownMenuItem onClick={() => onEdit(program)}>
              <Edit className="mr-2 h-4 w-4" />
              {tc('edit')}
            </DropdownMenuItem>
          )}
          {onDelete && (
            <>
              <DropdownMenuSeparator />
              <DropdownMenuItem
                onClick={() => onDelete(program)}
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

  // Context menu items (Edit, Delete)
  const renderContextMenuItems = useCallback(
    (row: Row<Program>) => {
      const program = row.original
      const hasActions = onEdit || onDelete
      if (!hasActions) return null

      return (
        <>
          {onEdit && (
            <ContextMenuItem onClick={() => onEdit(program)}>
              <Edit className="mr-2 h-4 w-4" />
              {tc('edit')}
            </ContextMenuItem>
          )}
          {onDelete && (
            <>
              <ContextMenuSeparator />
              <ContextMenuItem
                onClick={() => onDelete(program)}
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

  // Get URL for row (for "Open in new tab")
  const getRowUrl = useCallback((row: Program) => {
    return `/programs/${row.id}`
  }, [])

  return (
    <DataGrid
      data={items}
      columns={columns}
      getRowId={(row) => row.id}
      enableRowActions={true}
      renderRowActions={renderRowActions}
      enableContextMenu
      getRowUrl={getRowUrl}
      renderContextMenuItems={renderContextMenuItems}
      defaultSorting={defaultSorting}
      defaultColumnFilters={defaultColumnFilters}
      defaultGlobalFilter={defaultGlobalFilter}
      emptyMessage={t('noProgramsFound')}
      emptyDescription={t('noProgramsDescription')}
      exportFilename="programs"
      serverSidePagination={serverSidePagination}
      totalRows={totalRows}
      onPageChange={onPageChange}
      isLoading={isLoading}
      // Server-side operations (controlled state)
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
