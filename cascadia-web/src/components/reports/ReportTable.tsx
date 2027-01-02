// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Cascadia PLM LLC

import { Link } from '@tanstack/react-router'
import { useCallback } from 'react'
import { useTranslation } from 'react-i18next'
import { Eye, EyeOff, Pencil, Play, Trash2 } from 'lucide-react'
import { reportTable_i18n_namespace } from './ReportTable.i18n'
import type { Report } from '@cascadia/commons/reports/types'
import type { DataGridColumn, Row } from '@/components/ui'
import { Badge, Button, DataGrid } from '@/components/ui'
import { common_i18n_namespace } from '@/i18n/common.i18n'

interface ReportTableProps {
  reports: Array<Report>
  onDelete?: (report: Report) => void
}

export function ReportTable({ reports, onDelete }: ReportTableProps) {
  const { t } = useTranslation(reportTable_i18n_namespace)
  const { t: tc } = useTranslation(common_i18n_namespace)

  const columns: Array<DataGridColumn<Report>> = [
    {
      id: 'name',
      header: tc('name'),
      accessorKey: 'name',
      enableFiltering: true,
      filterType: 'text',
      filterPlaceholder: t('searchReportsPlaceholder'),
      cell: ({ row }) =>
        row.original.id ? (
          <Link
            to="/reports/$id/view"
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
      filterPlaceholder: t('searchDescriptionsPlaceholder'),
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
      id: 'isPublic',
      header: tc('visibility'),
      accessorKey: 'isPublic',
      enableFiltering: true,
      filterType: 'select',
      filterOptions: [
        { label: tc('public'), value: 'true' },
        { label: tc('private'), value: 'false' },
      ],
      cell: ({ getValue }) => {
        const isPublic = getValue() as boolean
        if (isPublic) {
          return (
            <Badge variant="default" className="gap-1">
              <Eye className="w-3 h-3" />
              {tc('public')}
            </Badge>
          )
        }
        return (
          <Badge variant="outline" className="gap-1">
            <EyeOff className="w-3 h-3" />
            {tc('private')}
          </Badge>
        )
      },
    },
    {
      id: 'columnsCount',
      header: tc('columns'),
      accessorFn: (row) => row.columns?.length || 0,
      enableSorting: true,
      enableFiltering: true,
      filterType: 'range',
      filterPlaceholder: tc('any'),
      meta: { align: 'right' },
    },
    {
      id: 'filtersCount',
      header: tc('filters'),
      accessorFn: (row) => row.filters?.length || 0,
      enableSorting: true,
      enableFiltering: true,
      filterType: 'range',
      filterPlaceholder: tc('any'),
      meta: { align: 'right' },
    },
  ]

  const renderRowActions = (row: Row<Report>) => {
    const report = row.original
    if (!report.id) return null

    return (
      <div className="flex justify-end gap-2">
        <Link to="/reports/$id/view" params={{ id: report.id }}>
          <Button variant="ghost" size="sm" title={t('runReport')}>
            <Play className="w-4 h-4" />
          </Button>
        </Link>
        <Link to="/reports/$id/edit" params={{ id: report.id }}>
          <Button variant="ghost" size="sm" title={t('editReport')}>
            <Pencil className="w-4 h-4" />
          </Button>
        </Link>
        {onDelete && (
          <Button
            variant="ghost"
            size="sm"
            onClick={() => onDelete(report)}
            className="text-danger-fg hover:text-danger-fg"
            title={t('deleteReportAction')}
          >
            <Trash2 className="w-4 h-4" />
          </Button>
        )}
      </div>
    )
  }

  const getRowUrl = useCallback((row: Report) => {
    return row.id ? `/reports/${row.id}/view` : undefined
  }, [])

  return (
    <DataGrid
      data={reports}
      columns={columns}
      getRowId={(row) => row.id || row.name}
      enableRowActions={true}
      renderRowActions={renderRowActions}
      enableContextMenu
      getRowUrl={getRowUrl}
      emptyMessage={t('noReportsFound')}
      emptyDescription={t('noReportsDescription')}
      exportFilename="reports"
    />
  )
}
