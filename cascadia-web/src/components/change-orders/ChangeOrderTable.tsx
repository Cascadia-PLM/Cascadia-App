// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Cascadia PLM LLC

import { Link } from '@tanstack/react-router'
import { useCallback } from 'react'
import { AlertCircle, Edit, Eye, MoreVertical, Trash2 } from 'lucide-react'
import { useTranslation } from 'react-i18next'
import { changeOrderTable_i18n_namespace } from './ChangeOrderTable.i18n'
import type { ChangeOrder } from '@cascadia/commons/items/types/change-order'
import type { DataGridColumn, Row } from '@/components/ui'
import type { ServerDataGridProps } from '@/hooks/useServerDataGrid'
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

interface ChangeOrderTableProps {
  items: Array<ChangeOrder>
  onEdit?: (changeOrder: ChangeOrder) => void
  onDelete?: (changeOrder: ChangeOrder) => void
  /**
   * The page's `useServerDataGrid().dataGridProps`: paging, sorting, filtering
   * and search all run on the server and stay in the URL.
   */
  grid?: ServerDataGridProps
}

const priorityColors: Record<
  string,
  'default' | 'secondary' | 'success' | 'warning' | 'destructive'
> = {
  low: 'secondary',
  medium: 'default',
  high: 'warning',
  critical: 'destructive',
}

const riskLevelColors: Record<
  string,
  'default' | 'secondary' | 'success' | 'warning' | 'destructive'
> = {
  low: 'success',
  medium: 'warning',
  high: 'destructive',
  critical: 'destructive',
}

const changeTypeLabels: Record<string, string> = {
  ECO: 'ECO',
  ECN: 'ECN',
  MCO: 'MCO',
  Deviation: 'DEV',
}

export function ChangeOrderTable({
  items,
  onEdit,
  onDelete,
  grid,
}: ChangeOrderTableProps) {
  const { t } = useTranslation(changeOrderTable_i18n_namespace)
  const { t: tc } = useTranslation(common_i18n_namespace)
  const priorityLabels: Record<string, string> = {
    low: tc('low'),
    medium: tc('medium'),
    high: tc('high'),
    critical: tc('critical'),
  }
  // State filter options and badges come from the ChangeOrder lifecycle's
  // configuration, not from a list in code
  const { data: lifecycle } = useLifecyclePhases('ChangeOrder')
  const stateFilterOptions = (lifecycle?.states ?? []).map((state) => ({
    label: state.name,
    value: state.id,
  }))

  // The server refuses to hard-delete a change order that has left its initial
  // state — past that it holds votes, workflow history and an affected-item
  // list that the delete would cascade away. Offering the action anyway would
  // be offering a guaranteed error, so the menu item follows the same rule.
  // A hint, not the gate: ItemService.delete is the gate.
  const isDeletable = useCallback(
    (co: ChangeOrder) =>
      (lifecycle?.states ?? []).some(
        (state) => state.isInitial === true && state.id === co.state,
      ),
    [lifecycle],
  )

  const columns: Array<DataGridColumn<ChangeOrder>> = [
    {
      id: 'itemNumber',
      header: t('coNumber'),
      accessorKey: 'itemNumber',
      enableFiltering: true,
      filterType: 'text',
      filterPlaceholder: tc('searchPlaceholder'),
      cell: ({ row }) =>
        row.original.id ? (
          <Link
            to="/change-orders/$id"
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
      cell: ({ getValue }) => {
        const value = getValue() as string
        return (
          <div className="max-w-xs truncate" title={value}>
            {value || '-'}
          </div>
        )
      },
    },
    {
      id: 'changeType',
      header: tc('type'),
      accessorKey: 'changeType',
      enableFiltering: true,
      filterType: 'multiSelect',
      filterOptions: [
        { label: 'ECO', value: 'ECO' },
        { label: 'ECN', value: 'ECN' },
        { label: 'MCO', value: 'MCO' },
        { label: t('deviation'), value: 'Deviation' },
      ],
      cell: ({ getValue }) => {
        const value = getValue() as string
        return (
          <Badge variant="default">{changeTypeLabels[value] || value}</Badge>
        )
      },
    },
    {
      id: 'priority',
      header: tc('priority'),
      accessorKey: 'priority',
      enableFiltering: true,
      filterType: 'multiSelect',
      filterOptions: [
        { label: tc('low'), value: 'low' },
        { label: tc('medium'), value: 'medium' },
        { label: tc('high'), value: 'high' },
        { label: tc('critical'), value: 'critical' },
      ],
      cell: ({ getValue }) => {
        const value = getValue() as string | undefined
        if (!value) return null
        return (
          <Badge variant={priorityColors[value]}>
            {priorityLabels[value] ?? value}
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
      cell: ({ getValue }) => (
        <StateBadge itemType="ChangeOrder" state={getValue() as string} />
      ),
    },
    {
      id: 'riskLevel',
      header: tc('riskLevel'),
      accessorKey: 'riskLevel',
      enableFiltering: true,
      filterType: 'multiSelect',
      filterOptions: [
        { label: tc('low'), value: 'low' },
        { label: tc('medium'), value: 'medium' },
        { label: tc('high'), value: 'high' },
        { label: tc('critical'), value: 'critical' },
      ],
      cell: ({ getValue }) => {
        const value = getValue() as string | undefined
        if (!value) return <span className="text-fg-subtle">-</span>

        return (
          <div className="flex items-center gap-1">
            {(value === 'high' || value === 'critical') && (
              <AlertCircle className="h-4 w-4 text-danger-fg" />
            )}
            <Badge variant={riskLevelColors[value]}>
              {priorityLabels[value] ?? value}
            </Badge>
          </div>
        )
      },
    },
  ]

  const renderRowActions = (row: Row<ChangeOrder>) => {
    const co = row.original
    const canDelete = onDelete && isDeletable(co)
    const hasActions = co.id || onEdit || canDelete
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
          {co.id && (
            <DropdownMenuItem asChild>
              <Link to="/change-orders/$id" params={{ id: co.id }}>
                <Eye className="mr-2 h-4 w-4" />
                {tc('viewDetails')}
              </Link>
            </DropdownMenuItem>
          )}
          {onEdit && (
            <DropdownMenuItem onClick={() => onEdit(co)}>
              <Edit className="mr-2 h-4 w-4" />
              {tc('edit')}
            </DropdownMenuItem>
          )}
          {canDelete && (
            <>
              <DropdownMenuSeparator />
              <DropdownMenuItem
                onClick={() => onDelete(co)}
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
    (row: Row<ChangeOrder>) => {
      const co = row.original
      const canDelete = onDelete && isDeletable(co)
      const hasActions = onEdit || canDelete
      if (!hasActions) return null

      return (
        <>
          {onEdit && (
            <ContextMenuItem onClick={() => onEdit(co)}>
              <Edit className="mr-2 h-4 w-4" />
              {tc('edit')}
            </ContextMenuItem>
          )}
          {canDelete && (
            <>
              <ContextMenuSeparator />
              <ContextMenuItem
                onClick={() => onDelete(co)}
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
    [onEdit, onDelete, isDeletable],
  )

  const getRowUrl = useCallback((row: ChangeOrder) => {
    return row.id ? `/change-orders/${row.id}` : ''
  }, [])

  return (
    <DataGrid
      layoutKey="change-orders"
      data={items}
      columns={columns}
      getRowId={(row) => row.id ?? row.itemNumber ?? ''}
      enableRowActions={true}
      renderRowActions={renderRowActions}
      enableContextMenu
      getRowUrl={getRowUrl}
      renderContextMenuItems={renderContextMenuItems}
      emptyMessage={t('emptyMessage')}
      emptyDescription={t('emptyDescription')}
      exportFilename="change-orders"
      {...grid}
    />
  )
}
