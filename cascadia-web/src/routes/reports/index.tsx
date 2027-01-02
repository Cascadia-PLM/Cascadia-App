// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Cascadia PLM LLC

import { Link, createFileRoute } from '@tanstack/react-router'
import { useQuery } from '@tanstack/react-query'
import { useTranslation } from 'react-i18next'
import { BarChart3, Plus } from 'lucide-react'
import { reportsList_i18n_namespace } from './index.i18n'
import type { Report } from '@cascadia/commons/reports/types'
import { PageContainer } from '@/components/layout'
import {
  Button,
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from '@/components/ui'
import { useAlertDialog } from '@/hooks/useAlertDialog'
import { useErrorHandler } from '@/hooks/useErrorHandler'
import { reportListQuery, useInvalidateResources } from '@/query'
import { apiFetch } from '@/api/client'
import { common_i18n_namespace } from '@/i18n/common.i18n'
import { ReportTable } from '@/components/reports/ReportTable'

export const Route = createFileRoute('/reports/')({
  component: ReportsListPage,
  loader: ({ context: { queryClient } }) =>
    queryClient.ensureQueryData(reportListQuery()),
})

function ReportsListPage() {
  const { t } = useTranslation(reportsList_i18n_namespace)
  const { t: tc } = useTranslation(common_i18n_namespace)
  const { confirm } = useAlertDialog()
  const { handleError } = useErrorHandler()
  const invalidate = useInvalidateResources()
  const { data: reports = [] } = useQuery(reportListQuery())

  const handleDeleteReport = (report: Report) => {
    if (!report.id) return

    confirm({
      title: t('deleteReportTitle'),
      description: t('deleteReportDescription', { name: report.name }),
      actionLabel: tc('delete'),
      cancelLabel: tc('cancel'),
      variant: 'destructive',
      onConfirm: async () => {
        try {
          await apiFetch(`/api/v1/reports/${report.id}`, {
            method: 'DELETE',
          })

          await invalidate('reports')
        } catch (error) {
          handleError(error, { title: t('deleteReportFailed') })
        }
      },
    })
  }

  // Group reports by item type
  const reportsByType = reports.reduce<Record<string, Array<Report>>>(
    (acc, report) => {
      const type = report.itemType
      const bucket = (acc[type] ??= [])
      bucket.push(report)
      return acc
    },
    {},
  )

  const itemTypeLabels: Record<string, string> = {
    Part: t('itemTypePart'),
    Document: t('itemTypeDocument'),
    ChangeOrder: t('itemTypeChangeOrder'),
    Project: t('itemTypeProject'),
    Requirement: t('itemTypeRequirement'),
    Task: t('itemTypeTask'),
  }

  return (
    <PageContainer>
      {/* Header */}
      <div className="flex items-center justify-between">
        <div>
          <h1 className="text-xl font-semibold text-fg">{t('title')}</h1>
          <p className="text-sm text-fg-muted mt-0.5">{t('subtitle')}</p>
        </div>
        <Link to="/reports/new">
          <Button>
            <Plus className="h-4 w-4 mr-2" />
            {t('createReport')}
          </Button>
        </Link>
      </div>

      {/* Stats */}
      <div className="grid grid-cols-1 md:grid-cols-4 gap-4">
        <Card>
          <CardHeader className="pb-3">
            <CardDescription>{t('totalReports')}</CardDescription>
            <CardTitle className="text-3xl">{reports.length}</CardTitle>
          </CardHeader>
        </Card>
        <Card>
          <CardHeader className="pb-3">
            <CardDescription>{t('publicReports')}</CardDescription>
            <CardTitle className="text-3xl">
              {reports.filter((r) => r.isPublic).length}
            </CardTitle>
          </CardHeader>
        </Card>
        <Card>
          <CardHeader className="pb-3">
            <CardDescription>{t('privateReports')}</CardDescription>
            <CardTitle className="text-3xl">
              {reports.filter((r) => !r.isPublic).length}
            </CardTitle>
          </CardHeader>
        </Card>
        <Card>
          <CardHeader className="pb-3">
            <CardDescription>{t('itemTypes')}</CardDescription>
            <CardTitle className="text-3xl">
              {Object.keys(reportsByType).length}
            </CardTitle>
          </CardHeader>
        </Card>
      </div>

      {/* Reports by Item Type */}
      {reports.length === 0 ? (
        <Card>
          <CardContent className="py-12">
            <div className="text-center">
              <BarChart3 className="mx-auto h-12 w-12 text-fg-subtle" />
              <h3 className="mt-4 text-lg font-medium text-fg">
                {t('noReportsYet')}
              </h3>
              <p className="mt-2 text-sm text-fg-muted">
                {t('noReportsDescription')}
              </p>
              <div className="mt-6">
                <Link to="/reports/new">
                  <Button>
                    <Plus className="h-4 w-4 mr-2" />
                    {t('createReport')}
                  </Button>
                </Link>
              </div>
            </div>
          </CardContent>
        </Card>
      ) : (
        Object.entries(reportsByType).map(([itemType, typeReports]) => (
          <Card key={itemType}>
            <CardHeader>
              <CardTitle>
                {t('reportsForType', {
                  type: itemTypeLabels[itemType] || itemType,
                })}
              </CardTitle>
              <CardDescription>
                {t('reportCount', { count: typeReports.length })}
              </CardDescription>
            </CardHeader>
            <CardContent>
              <ReportTable
                reports={typeReports}
                onDelete={handleDeleteReport}
              />
            </CardContent>
          </Card>
        ))
      )}
    </PageContainer>
  )
}
