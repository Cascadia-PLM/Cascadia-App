// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Cascadia PLM LLC

import { Link } from '@tanstack/react-router'
import { useCallback } from 'react'
import { useTranslation } from 'react-i18next'
import { Edit, Eye, MoreVertical, Trash2 } from 'lucide-react'
import { issueTable_i18n_namespace } from './IssueTable.i18n'
import type { Issue } from '@cascadia/commons/items/types/issue'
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

interface IssueTableProps {
  items: Array<Issue>
  onEdit?: (issue: Issue) => void
  onDelete?: (issue: Issue) => void
  /**
   * The page's `useServerDataGrid().dataGridProps`: paging, sorting, filtering
   * and search all run on the server and stay in the URL.
   */
  grid?: ServerDataGridProps
}

const LEVEL_KEYS = {
  Critical: 'critical',
  High: 'high',
  Medium: 'medium',
  Low: 'low',
} as const

type LevelValue = keyof typeof LEVEL_KEYS

const levelKey = (value: string) =>
  value in LEVEL_KEYS ? LEVEL_KEYS[value as LevelValue] : undefined

const severityVariant = (
  severity: string,
): 'default' | 'secondary' | 'success' | 'warning' | 'destructive' => {
  const variants: Record<
    string,
    'default' | 'secondary' | 'success' | 'warning' | 'destructive'
  > = {
    Critical: 'destructive',
    High: 'warning',
    Medium: 'default',
    Low: 'secondary',
  }
  return variants[severity] || 'default'
}

const priorityVariant = (
  priority: string,
): 'default' | 'secondary' | 'success' | 'warning' | 'destructive' => {
  const variants: Record<
    string,
    'default' | 'secondary' | 'success' | 'warning' | 'destructive'
  > = {
    Critical: 'destructive',
    High: 'warning',
    Medium: 'default',
    Low: 'secondary',
  }
  return variants[priority] || 'default'
}

const formatDate = (date?: string | Date) => {
  if (!date) return '-'
  try {
    return new Date(date).toLocaleDateString()
  } catch {
    return '-'
  }
}

export function IssueTable({ items, onEdit, onDelete, grid }: IssueTableProps) {
  const { t } = useTranslation(issueTable_i18n_namespace)
  const { t: tc } = useTranslation(common_i18n_namespace)
  const levelLabel = (value: string) => {
    const key = levelKey(value)
    return key ? tc(key) : value
  }
  const categoryLabel = (category: string) => {
    switch (category) {
      case 'Design':
        return t('categoryDesign')
      case 'Manufacturing':
        return tc('manufacturing')
      case 'Quality':
        return t('categoryQuality')
      case 'Customer':
        return t('categoryCustomer')
      case 'Safety':
        return t('categorySafety')
      case 'Other':
        return tc('other')
      default:
        return category
    }
  }
  const categoryFilterOptions = [
    'Design',
    'Manufacturing',
    'Quality',
    'Customer',
    'Safety',
    'Other',
  ].map((value) => ({ label: categoryLabel(value), value }))
  // State filter options and badges come from the Issue lifecycle's
  // configuration, not from a list in code
  const { data: lifecycle } = useLifecyclePhases('Issue')
  const stateFilterOptions = (lifecycle?.states ?? []).map((state) => ({
    label: state.name,
    value: state.id,
  }))

  const columns: Array<DataGridColumn<Issue>> = [
    {
      id: 'itemNumber',
      header: t('issueNumberShort'),
      accessorKey: 'itemNumber',
      enableFiltering: true,
      filterType: 'text',
      filterPlaceholder: tc('searchPlaceholder'),
      cell: ({ row }) =>
        row.original.id ? (
          <Link
            to="/issues/$id"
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
      header: tc('title'),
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
      id: 'state',
      header: tc('lifecycleState'),
      accessorKey: 'state',
      enableFiltering: true,
      filterType: 'multiSelect',
      filterOptions: stateFilterOptions,
      cell: ({ getValue }) => (
        <StateBadge itemType="Issue" state={getValue() as string} />
      ),
    },
    {
      id: 'severity',
      header: tc('severity'),
      accessorKey: 'severity',
      enableFiltering: true,
      filterType: 'multiSelect',
      filterOptions: [
        { label: tc('critical'), value: 'Critical' },
        { label: tc('high'), value: 'High' },
        { label: tc('medium'), value: 'Medium' },
        { label: tc('low'), value: 'Low' },
      ],
      cell: ({ getValue }) => {
        const value = getValue() as string | undefined
        if (!value) return '-'
        return (
          <Badge variant={severityVariant(value)}>{levelLabel(value)}</Badge>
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
        { label: tc('critical'), value: 'Critical' },
        { label: tc('high'), value: 'High' },
        { label: tc('medium'), value: 'Medium' },
        { label: tc('low'), value: 'Low' },
      ],
      cell: ({ getValue }) => {
        const value = getValue() as string | undefined
        if (!value) return '-'
        return (
          <Badge variant={priorityVariant(value)}>{levelLabel(value)}</Badge>
        )
      },
    },
    {
      id: 'category',
      header: tc('category'),
      accessorKey: 'category',
      enableFiltering: true,
      filterType: 'multiSelect',
      filterOptions: categoryFilterOptions,
      cell: ({ getValue }) => {
        const value = getValue() as string | undefined
        return value ? categoryLabel(value) : '-'
      },
    },
    {
      id: 'createdAt',
      header: tc('created'),
      accessorKey: 'createdAt',
      enableSorting: true,
      cell: ({ getValue }) =>
        formatDate(getValue() as string | Date | undefined),
    },
  ]

  const renderRowActions = (row: Row<Issue>) => {
    const issue = row.original
    const hasActions = issue.id || onEdit || onDelete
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
          {issue.id && (
            <DropdownMenuItem asChild>
              <Link to="/issues/$id" params={{ id: issue.id }}>
                <Eye className="mr-2 h-4 w-4" />
                {tc('viewDetails')}
              </Link>
            </DropdownMenuItem>
          )}
          {onEdit && (
            <DropdownMenuItem onClick={() => onEdit(issue)}>
              <Edit className="mr-2 h-4 w-4" />
              {tc('edit')}
            </DropdownMenuItem>
          )}
          {onDelete && (
            <>
              <DropdownMenuSeparator />
              <DropdownMenuItem
                onClick={() => onDelete(issue)}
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
    (row: Row<Issue>) => {
      const issue = row.original
      const hasActions = onEdit || onDelete
      if (!hasActions) return null

      return (
        <>
          {onEdit && (
            <ContextMenuItem onClick={() => onEdit(issue)}>
              <Edit className="mr-2 h-4 w-4" />
              {tc('edit')}
            </ContextMenuItem>
          )}
          {onDelete && (
            <>
              <ContextMenuSeparator />
              <ContextMenuItem
                onClick={() => onDelete(issue)}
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

  const getRowUrl = useCallback((row: Issue) => {
    return row.id ? `/issues/${row.id}` : ''
  }, [])

  return (
    <DataGrid
      layoutKey="issues"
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
      exportFilename="issues"
      {...grid}
    />
  )
}
