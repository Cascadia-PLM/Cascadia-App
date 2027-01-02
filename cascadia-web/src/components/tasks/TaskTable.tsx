// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Cascadia PLM LLC

import { Link } from '@tanstack/react-router'
import { useCallback } from 'react'
import { useTranslation } from 'react-i18next'
import { Edit, Eye, MoreVertical, Trash2 } from 'lucide-react'
import { taskTable_i18n_namespace } from './TaskTable.i18n'
import type { Task } from '@cascadia/commons/items/types/task'
import type { ColumnFiltersState, DataGridColumn, Row } from '@/components/ui'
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

interface TaskTableProps {
  items: Array<Task>
  onEdit?: (task: Task) => void
  onDelete?: (task: Task) => void
  /** Held by the page, so its state chips and the State column agree. */
  columnFilters?: ColumnFiltersState
  onColumnFiltersChange?: (filters: ColumnFiltersState) => void
}

const PRIORITY_KEYS = {
  Low: 'low',
  Medium: 'medium',
  High: 'high',
  Critical: 'critical',
} as const

type PriorityValue = keyof typeof PRIORITY_KEYS

const priorityKey = (priority: string) =>
  priority in PRIORITY_KEYS
    ? PRIORITY_KEYS[priority as PriorityValue]
    : undefined

const priorityColors: Record<
  string,
  'default' | 'secondary' | 'success' | 'warning' | 'destructive'
> = {
  Low: 'secondary',
  Medium: 'default',
  High: 'warning',
  Critical: 'destructive',
}

const formatDate = (date?: string | Date) => {
  if (!date) return '-'
  try {
    return new Date(date).toLocaleDateString()
  } catch {
    return '-'
  }
}

export function TaskTable({
  items,
  onEdit,
  onDelete,
  columnFilters,
  onColumnFiltersChange,
}: TaskTableProps) {
  const { t } = useTranslation(taskTable_i18n_namespace)
  const { t: tc } = useTranslation(common_i18n_namespace)
  // State filter options and badges come from the Task lifecycle's
  // configuration, not from a list in code
  const { data: lifecycle } = useLifecyclePhases('Task')
  const stateFilterOptions = (lifecycle?.states ?? []).map((state) => ({
    label: state.name,
    value: state.id,
  }))

  const columns: Array<DataGridColumn<Task>> = [
    {
      id: 'itemNumber',
      header: tc('taskNumber'),
      accessorKey: 'itemNumber',
      enableFiltering: true,
      filterType: 'text',
      filterPlaceholder: tc('searchPlaceholder'),
      cell: ({ row }) =>
        row.original.id ? (
          <Link
            to="/tasks/$id"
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
          <div className="max-w-md truncate" title={value}>
            {value || '-'}
          </div>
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
        { label: tc('low'), value: 'Low' },
        { label: tc('medium'), value: 'Medium' },
        { label: tc('high'), value: 'High' },
        { label: tc('critical'), value: 'Critical' },
      ],
      cell: ({ getValue }) => {
        const value = getValue() as string | undefined
        if (!value) return null
        const key = priorityKey(value)
        return (
          <Badge variant={priorityColors[value]}>{key ? tc(key) : value}</Badge>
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
        <StateBadge itemType="Task" state={getValue() as string} />
      ),
    },
    {
      id: 'dueDate',
      header: tc('dueDate'),
      accessorKey: 'dueDate',
      enableSorting: true,
      cell: ({ getValue }) =>
        formatDate(getValue() as string | Date | undefined),
    },
    {
      id: 'estimatedHours',
      header: t('estHours'),
      accessorKey: 'estimatedHours',
      enableSorting: true,
      enableFiltering: true,
      filterType: 'range',
      filterPlaceholder: tc('any'),
      meta: { align: 'right' },
      cell: ({ getValue }) => {
        const value = getValue() as number | undefined
        return value || '-'
      },
    },
  ]

  const renderRowActions = (row: Row<Task>) => {
    const task = row.original
    const hasActions = task.id || onEdit || onDelete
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
          {task.id && (
            <DropdownMenuItem asChild>
              <Link to="/tasks/$id" params={{ id: task.id }}>
                <Eye className="mr-2 h-4 w-4" />
                {tc('viewDetails')}
              </Link>
            </DropdownMenuItem>
          )}
          {onEdit && (
            <DropdownMenuItem onClick={() => onEdit(task)}>
              <Edit className="mr-2 h-4 w-4" />
              {tc('edit')}
            </DropdownMenuItem>
          )}
          {onDelete && (
            <>
              <DropdownMenuSeparator />
              <DropdownMenuItem
                onClick={() => onDelete(task)}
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
    (row: Row<Task>) => {
      const task = row.original
      const hasActions = onEdit || onDelete
      if (!hasActions) return null

      return (
        <>
          {onEdit && (
            <ContextMenuItem onClick={() => onEdit(task)}>
              <Edit className="mr-2 h-4 w-4" />
              {tc('edit')}
            </ContextMenuItem>
          )}
          {onDelete && (
            <>
              <ContextMenuSeparator />
              <ContextMenuItem
                onClick={() => onDelete(task)}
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
    [onEdit, onDelete],
  )

  const getRowUrl = useCallback((row: Task) => {
    return row.id ? `/tasks/${row.id}` : ''
  }, [])

  return (
    <DataGrid
      layoutKey="tasks"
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
      exportFilename="tasks"
      columnFilters={columnFilters}
      onColumnFiltersChange={onColumnFiltersChange}
    />
  )
}
