// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Cascadia PLM LLC

import { Link } from '@tanstack/react-router'
import { useCallback } from 'react'
import { useTranslation } from 'react-i18next'
import { Edit, Eye, MoreVertical, Trash2 } from 'lucide-react'
import { partTable_i18n_namespace } from './PartTable.i18n'
import { PartThumbnail } from './PartThumbnail'
import type { Part } from '@cascadia/commons/items/types/part'
import type {
  ColumnFiltersState,
  DataGridColumn,
  PaginationState,
  Row,
  SortingState,
} from '@/components/ui'
import { common_i18n_namespace } from '@/i18n/common.i18n'
import { Badge, Button, DataGrid, TooltipProvider } from '@/components/ui'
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

interface PartTableProps {
  items: Array<Part>
  onEdit?: (part: Part) => void
  onDelete?: (part: Part) => void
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

export function PartTable({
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
}: PartTableProps) {
  const { t } = useTranslation(partTable_i18n_namespace)
  const { t: tc } = useTranslation(common_i18n_namespace)
  // State filter options and badges come from the Part lifecycle's
  // configuration, not from a list in code
  const { data: lifecycle } = useLifecyclePhases('Part')
  const stateFilterOptions = (lifecycle?.states ?? []).map((state) => ({
    label: state.name,
    value: state.id,
  }))

  const columns: Array<DataGridColumn<Part>> = [
    {
      id: 'thumbnail',
      header: '',
      enableSorting: false,
      enableFiltering: false,
      meta: { width: '48px' },
      cell: ({ row }) =>
        row.original.id ? (
          <PartThumbnail itemId={row.original.id} size="xs" preview />
        ) : null,
    },
    {
      id: 'itemNumber',
      header: t('itemNumber'),
      accessorKey: 'itemNumber',
      enableFiltering: true,
      filterType: 'text',
      filterPlaceholder: tc('filterPlaceholder'),
      cell: ({ row }) =>
        row.original.id ? (
          <Link
            to="/parts/$id"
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
      header: t('revision'),
      accessorKey: 'revision',
      enableSorting: true,
      enableFiltering: false, // Revisions are short, filtering not useful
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
      id: 'configurable',
      header: t('variants'),
      accessorFn: (row) => (row.optionModel ? 'yes' : 'no'),
      enableSorting: true,
      enableFiltering: true,
      filterType: 'select',
      filterOptions: [
        { label: t('configurable'), value: 'yes' },
        { label: t('notConfigurable'), value: 'no' },
      ],
      cell: ({ getValue }) =>
        getValue() === 'yes' ? (
          <Badge variant="outline" className="text-accent-fg border-accent">
            {t('configurable')}
          </Badge>
        ) : null,
    },
    {
      id: 'partType',
      header: tc('type'),
      accessorKey: 'partType',
      enableFiltering: true,
      filterType: 'multiSelect',
      filterOptions: [
        { label: t('manufacture'), value: 'Manufacture' },
        { label: t('purchase'), value: 'Purchase' },
        { label: t('software'), value: 'Software' },
        { label: t('phantom'), value: 'Phantom' },
      ],
      cell: ({ getValue }) => {
        const value = getValue() as
          'Manufacture' | 'Purchase' | 'Software' | 'Phantom' | undefined
        if (!value) return null
        return (
          <Badge
            variant={
              {
                Manufacture: 'default' as const,
                Purchase: 'secondary' as const,
                Software: 'success' as const,
                Phantom: 'outline' as const,
              }[value]
            }
          >
            {value === 'Manufacture'
              ? t('manufacture')
              : value === 'Purchase'
                ? t('purchase')
                : value === 'Software'
                  ? t('software')
                  : t('phantom')}
          </Badge>
        )
      },
    },
    {
      id: 'material',
      header: t('material'),
      accessorKey: 'material',
      enableFiltering: true,
      filterType: 'text',
      filterPlaceholder: tc('filterPlaceholder'),
      cell: ({ getValue }) => (getValue() as string) || '-',
    },
    {
      id: 'state',
      header: t('state'),
      accessorKey: 'state',
      enableFiltering: true,
      filterType: 'multiSelect',
      filterOptions: stateFilterOptions,
      cell: ({ getValue }) => (
        <StateBadge itemType="Part" state={getValue() as string} />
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
          itemType="Part"
          state={row.original.state ?? ''}
          className="text-xs"
        />
      ),
    },
    {
      id: 'cost',
      header: t('cost'),
      accessorKey: 'cost',
      enableFiltering: true,
      filterType: 'range',
      filterPlaceholder: t('any'),
      meta: { align: 'right' },
      cell: ({ row }) => {
        const cost = row.original.cost
        const currency = row.original.costCurrency
        if (!cost) return '-'
        return `${currency} ${parseFloat(cost).toFixed(2)}`
      },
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

  const renderRowActions = (row: Row<Part>) => {
    const part = row.original
    const hasActions = part.id || onEdit || onDelete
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
          {part.id && (
            <DropdownMenuItem asChild>
              <Link to="/parts/$id" params={{ id: part.id }}>
                <Eye className="mr-2 h-4 w-4" />
                {tc('viewDetails')}
              </Link>
            </DropdownMenuItem>
          )}
          {onEdit && (
            <DropdownMenuItem onClick={() => onEdit(part)}>
              <Edit className="mr-2 h-4 w-4" />
              {tc('edit')}
            </DropdownMenuItem>
          )}
          {onDelete && (
            <>
              <DropdownMenuSeparator />
              <DropdownMenuItem
                onClick={() => onDelete(part)}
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
    (row: Row<Part>) => {
      const part = row.original
      const hasActions = onEdit || onDelete
      if (!hasActions) return null

      return (
        <>
          {onEdit && (
            <ContextMenuItem onClick={() => onEdit(part)}>
              <Edit className="mr-2 h-4 w-4" />
              {tc('edit')}
            </ContextMenuItem>
          )}
          {onDelete && (
            <>
              <ContextMenuSeparator />
              <ContextMenuItem
                onClick={() => onDelete(part)}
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
    [onEdit, onDelete, t],
  )

  // Get URL for row (for "Open in new tab")
  const getRowUrl = useCallback((row: Part) => {
    return row.id ? `/parts/${row.id}` : ''
  }, [])

  return (
    // One provider for the whole grid rather than one per cell. The delay keeps
    // previews from firing as the pointer sweeps down the thumbnail column;
    // skipDelayDuration 0 means each row re-arms that delay independently.
    <TooltipProvider delayDuration={400} skipDelayDuration={0}>
      <DataGrid
        layoutKey="parts"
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
        exportFilename="parts"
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
    </TooltipProvider>
  )
}
