// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Cascadia PLM LLC

import { useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { useTranslation } from 'react-i18next'
import {
  ArrowUpDown,
  Clock,
  Columns3,
  Download,
  Filter,
  RefreshCw,
  Rows3,
} from 'lucide-react'
import { reportViewer_i18n_namespace } from './ReportViewer.i18n'
import type { Report, ReportColumn } from '@cascadia/commons/reports/types'
import {
  Badge,
  Button,
  Card,
  LoadingSpinner,
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui'
import { reportExecutionQuery } from '@/query'
import { apiErrorFromResponse } from '@/api/client'
import { downloadBlob } from '@/utils/download'
import { common_i18n_namespace } from '@/i18n/common.i18n'

interface ReportViewerProps {
  report: Report
}

export function ReportViewer({ report }: ReportViewerProps) {
  const { t } = useTranslation(reportViewer_i18n_namespace)
  const { t: tc } = useTranslation(common_i18n_namespace)
  // The CSV download is the one thing here that is not a cached read, so its
  // failure is the one error this component still holds itself.
  const [exportError, setExportError] = useState<string | null>(null)

  const {
    data: result,
    isFetching,
    error: executionError,
    refetch,
  } = useQuery(reportExecutionQuery(report.id))

  const error = exportError ?? executionError?.message ?? null

  /** Re-run the report against the server, clearing whatever last failed. */
  const handleRefresh = () => {
    setExportError(null)
    void refetch()
  }

  const handleExport = async () => {
    try {
      const response = await fetch(`/api/v1/reports/${report.id}/export`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({ limit: 1000 }),
      })

      if (!response.ok) {
        throw await apiErrorFromResponse(response, t('exportFailed'))
      }

      // Get the filename from the Content-Disposition header
      const contentDisposition = response.headers.get('Content-Disposition')
      let filename = `report-${report.id}.csv`
      if (contentDisposition) {
        const match = contentDisposition.match(/filename="(.+)"/)
        if (match?.[1]) {
          filename = match[1]
        }
      }

      downloadBlob(await response.blob(), filename)
    } catch (exportFailure) {
      setExportError(
        exportFailure instanceof Error
          ? exportFailure.message
          : t('exportFailed'),
      )
    }
  }

  const formatValue = (value: unknown, column: ReportColumn): string => {
    if (value === null || value === undefined) {
      return '-'
    }

    const formatType = column.formatType

    switch (formatType) {
      case 'date':
        if (typeof value === 'string' || value instanceof Date) {
          return new Date(value).toLocaleDateString()
        }
        return String(value)

      case 'datetime':
        if (typeof value === 'string' || value instanceof Date) {
          return new Date(value).toLocaleString()
        }
        return String(value)

      case 'currency':
        if (typeof value === 'number' || !isNaN(Number(value))) {
          return new Intl.NumberFormat('en-US', {
            style: 'currency',
            currency: 'USD',
          }).format(Number(value))
        }
        return String(value)

      case 'number':
        if (typeof value === 'number' || !isNaN(Number(value))) {
          return new Intl.NumberFormat().format(Number(value))
        }
        return String(value)

      case 'percentage':
        if (typeof value === 'number' || !isNaN(Number(value))) {
          return `${(Number(value) * 100).toFixed(1)}%`
        }
        return String(value)

      case 'boolean': {
        const boolValue = value as boolean
        return boolValue ? tc('yes') : tc('no')
      }

      case 'email':
        return String(value)

      case 'url':
        return String(value)

      default:
        return String(value)
    }
  }

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex items-start justify-between">
        <div>
          <h2 className="text-2xl font-bold">{report.name}</h2>
          {report.description && (
            <p className="text-fg-muted mt-1">{report.description}</p>
          )}
        </div>
        <div className="flex gap-2">
          <Button
            variant="outline"
            size="sm"
            onClick={handleRefresh}
            disabled={isFetching}
          >
            <RefreshCw
              className={`w-4 h-4 mr-2 ${isFetching ? 'animate-spin' : ''}`}
            />
            {tc('refresh')}
          </Button>
          <Button
            variant="outline"
            size="sm"
            onClick={handleExport}
            disabled={isFetching || !result}
          >
            <Download className="w-4 h-4 mr-2" />
            {t('exportCsv')}
          </Button>
        </div>
      </div>

      {/* Stats Cards */}
      {result && (
        <div className="grid grid-cols-2 md:grid-cols-4 gap-4">
          <Card className="p-4">
            <div className="flex items-center gap-3">
              <Rows3 className="w-5 h-5 text-accent-fg" />
              <div>
                <p className="text-sm text-fg-muted">{t('totalRows')}</p>
                <p className="text-xl font-semibold">{result.totalRows}</p>
              </div>
            </div>
          </Card>
          <Card className="p-4">
            <div className="flex items-center gap-3">
              <Columns3 className="w-5 h-5 text-accent-fg" />
              <div>
                <p className="text-sm text-fg-muted">{tc('columns')}</p>
                <p className="text-xl font-semibold">{result.columns.length}</p>
              </div>
            </div>
          </Card>
          <Card className="p-4">
            <div className="flex items-center gap-3">
              <Clock className="w-5 h-5 text-accent-fg" />
              <div>
                <p className="text-sm text-fg-muted">{t('executionTime')}</p>
                <p className="text-xl font-semibold">{result.durationMs}ms</p>
              </div>
            </div>
          </Card>
          <Card className="p-4">
            <div className="flex items-center gap-3">
              <Filter className="w-5 h-5 text-accent-fg" />
              <div>
                <p className="text-sm text-fg-muted">{t('activeFilters')}</p>
                <p className="text-xl font-semibold">
                  {report.filters?.length || 0}
                </p>
              </div>
            </div>
          </Card>
        </div>
      )}

      {/* Loading State */}
      {isFetching && (
        <Card className="p-12">
          <div className="flex flex-col items-center justify-center">
            <LoadingSpinner size="lg" />
            <p className="mt-4 text-fg-muted">{t('executingReport')}</p>
          </div>
        </Card>
      )}

      {/* Error State */}
      {error && !isFetching && (
        <Card className="p-6 border-danger-border bg-danger-soft">
          <p className="text-danger-fg">{error}</p>
          <Button
            variant="outline"
            size="sm"
            onClick={handleRefresh}
            className="mt-4"
          >
            {tc('tryAgain')}
          </Button>
        </Card>
      )}

      {/* Results Table */}
      {result && !isFetching && !error && (
        <Card className="overflow-hidden">
          {result.rows.length === 0 ? (
            <div className="p-12 text-center">
              <p className="text-fg-muted">{t('noDataDescription')}</p>
            </div>
          ) : (
            <div className="overflow-x-auto">
              <Table>
                <TableHeader>
                  <TableRow>
                    {result.columns
                      .filter((col) => col.isVisible !== false)
                      .map((column) => (
                        <TableHead key={column.fieldPath}>
                          {column.label}
                        </TableHead>
                      ))}
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {result.rows.map((row, rowIndex) => (
                    <TableRow key={rowIndex}>
                      {result.columns
                        .filter((col) => col.isVisible !== false)
                        .map((column) => (
                          <TableCell key={column.fieldPath}>
                            {formatValue(row[column.fieldPath], column)}
                          </TableCell>
                        ))}
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </div>
          )}

          {/* Pagination info */}
          {result.pagination && (
            <div className="px-4 py-3 border-t bg-surface-muted text-sm text-fg-muted">
              {t('showingResults', {
                shown: result.rows.length,
                total: result.totalRows,
              })}
              {result.pagination.hasMore && t('moreResultsSuffix')}
            </div>
          )}
        </Card>
      )}

      {/* Report Details */}
      <Card className="p-6">
        <h3 className="text-lg font-semibold mb-4">{t('reportDetails')}</h3>
        <div className="grid grid-cols-2 md:grid-cols-4 gap-4">
          <div>
            <p className="text-sm text-fg-muted">{tc('itemType')}</p>
            <Badge variant="secondary" className="mt-1">
              {report.itemType}
            </Badge>
          </div>
          <div>
            <p className="text-sm text-fg-muted">{tc('visibility')}</p>
            <Badge
              variant={report.isPublic ? 'default' : 'outline'}
              className="mt-1"
            >
              {report.isPublic ? tc('public') : tc('private')}
            </Badge>
          </div>
          <div>
            <p className="text-sm text-fg-muted">{tc('filters')}</p>
            <p className="font-medium">
              {t('configuredCount', { count: report.filters?.length || 0 })}
            </p>
          </div>
          <div>
            <p className="text-sm text-fg-muted">{t('sortOrder')}</p>
            <p className="font-medium">
              {t('configuredCount', { count: report.sorts?.length || 0 })}
            </p>
          </div>
        </div>

        {/* Filter Summary */}
        {report.filters && report.filters.length > 0 && (
          <div className="mt-4 pt-4 border-t">
            <p className="text-sm text-fg-muted mb-2">
              {t('activeFiltersLabel')}
            </p>
            <div className="flex flex-wrap gap-2">
              {report.filters.map((filter, index) => (
                <Badge key={index} variant="outline">
                  {filter.fieldPath} {filter.operator}{' '}
                  {filter.value || t('emptyValue')}
                </Badge>
              ))}
            </div>
          </div>
        )}

        {/* Sort Summary */}
        {report.sorts && report.sorts.length > 0 && (
          <div className="mt-4 pt-4 border-t">
            <p className="text-sm text-fg-muted mb-2">{t('sortOrderLabel')}</p>
            <div className="flex flex-wrap gap-2">
              {report.sorts.map((sort, index) => (
                <Badge key={index} variant="outline">
                  <ArrowUpDown className="w-3 h-3 mr-1" />
                  {sort.fieldPath} ({sort.direction})
                </Badge>
              ))}
            </div>
          </div>
        )}
      </Card>
    </div>
  )
}
