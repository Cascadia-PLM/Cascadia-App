// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Cascadia PLM LLC

import { Link } from '@tanstack/react-router'
import { useCallback } from 'react'
import { useTranslation } from 'react-i18next'
import { CheckCircle, Edit2, Trash2, XCircle } from 'lucide-react'
import { lifecycleTable_i18n_namespace } from './LifecycleTable.i18n'
import type { LifecycleDefinition } from '@cascadia/commons/lifecycles/types'
import type { DataGridColumn, Row } from '@/components/ui'
import { Badge, Button, DataGrid } from '@/components/ui'
import { common_i18n_namespace } from '@/i18n/common.i18n'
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

interface LifecycleTableProps {
  lifecycles: Array<LifecycleDefinition>
  onDelete?: (lifecycle: LifecycleDefinition) => void
}

export function LifecycleTable({ lifecycles, onDelete }: LifecycleTableProps) {
  const { t } = useTranslation(lifecycleTable_i18n_namespace)
  const { t: tc } = useTranslation(common_i18n_namespace)
  const columns: Array<DataGridColumn<LifecycleDefinition>> = [
    {
      id: 'name',
      header: tc('name'),
      accessorKey: 'name',
      enableFiltering: true,
      filterType: 'text',
      filterPlaceholder: t('searchLifecycles'),
      cell: ({ row }) =>
        row.original.id ? (
          <Link
            to="/lifecycles/$id"
            params={{ id: row.original.id }}
            className="font-medium text-accent-fg hover:text-accent-fg hover:underline"
          >
            {row.original.name}
          </Link>
        ) : (
          <span className="font-medium">{row.original.name}</span>
        ),
    },
    {
      id: 'description',
      header: tc('description'),
      accessorKey: 'description',
      enableFiltering: true,
      filterType: 'text',
      filterPlaceholder: t('searchDescriptions'),
      cell: ({ getValue }) => {
        const value = getValue() as string
        return (
          <div className="max-w-xs truncate text-fg-muted" title={value}>
            {value || '-'}
          </div>
        )
      },
    },
    {
      id: 'statesCount',
      header: t('states'),
      accessorFn: (row) => row.states.length,
      enableSorting: true,
      enableFiltering: true,
      filterType: 'range',
      filterPlaceholder: tc('any'),
      meta: { align: 'right' },
    },
    {
      id: 'changeActionsCount',
      header: t('changeActions'),
      accessorFn: (row) => Object.keys(row.changeActionMappings || {}).length,
      enableSorting: true,
      enableFiltering: true,
      filterType: 'range',
      filterPlaceholder: tc('any'),
      meta: { align: 'right' },
    },
    {
      id: 'isActive',
      header: tc('status'),
      accessorKey: 'isActive',
      enableFiltering: true,
      filterType: 'select',
      filterOptions: [
        { label: tc('active'), value: 'true' },
        { label: tc('inactive'), value: 'false' },
      ],
      cell: ({ getValue }) => {
        const isActive = getValue() as boolean
        if (isActive) {
          return (
            <Badge variant="success">
              <CheckCircle className="h-3 w-3 mr-1" />
              {tc('active')}
            </Badge>
          )
        }
        return (
          <Badge variant="secondary">
            <XCircle className="h-3 w-3 mr-1" />
            {tc('inactive')}
          </Badge>
        )
      },
    },
  ]

  const renderRowActions = (row: Row<LifecycleDefinition>) => {
    const lifecycle = row.original
    const hasActions = lifecycle.id || onDelete
    if (!hasActions) return null

    return (
      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <Button size="icon" variant="ghost">
            <Edit2 className="h-4 w-4" />
            <span className="sr-only">{tc('openMenu')}</span>
          </Button>
        </DropdownMenuTrigger>
        <DropdownMenuContent align="end">
          {lifecycle.id && (
            <DropdownMenuItem asChild>
              <Link to="/lifecycles/$id" params={{ id: lifecycle.id }}>
                <Edit2 className="mr-2 h-4 w-4" />
                {t('editLifecycle')}
              </Link>
            </DropdownMenuItem>
          )}
          {onDelete && (
            <>
              <DropdownMenuSeparator />
              <DropdownMenuItem
                onClick={() => onDelete(lifecycle)}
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
    (row: Row<LifecycleDefinition>) => {
      const lifecycle = row.original
      if (!onDelete) return null

      return (
        <>
          <ContextMenuSeparator />
          <ContextMenuItem
            onClick={() => onDelete(lifecycle)}
            className="text-danger-fg focus:text-danger-fg"
          >
            <Trash2 className="mr-2 h-4 w-4" />
            {tc('delete')}
          </ContextMenuItem>
        </>
      )
    },
    [onDelete, tc],
  )

  const getRowUrl = useCallback((row: LifecycleDefinition) => {
    return row.id ? `/lifecycles/${row.id}` : undefined
  }, [])

  return (
    <DataGrid
      data={lifecycles}
      columns={columns}
      getRowId={(row) => row.id || row.name}
      enableRowActions={true}
      renderRowActions={renderRowActions}
      enableContextMenu
      getRowUrl={getRowUrl}
      renderContextMenuItems={renderContextMenuItems}
      emptyMessage={t('noLifecyclesFound')}
      emptyDescription={t('emptyDescription')}
      exportFilename="lifecycles"
    />
  )
}
