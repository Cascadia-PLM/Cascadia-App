// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Cascadia PLM LLC

import { createFileRoute, useNavigate } from '@tanstack/react-router'
import { useQuery } from '@tanstack/react-query'
import { useState } from 'react'
import { useTranslation } from 'react-i18next'
import { ArrowLeft } from 'lucide-react'
import { reportEditRoute_i18n_namespace } from './edit.i18n'
import type { ReportCreateInput } from '@cascadia/commons/reports/types'
import { PageContainer } from '@/components/layout'
import { ReportBuilder } from '@/components/reports/ReportBuilder'
import { Button } from '@/components/ui'
import { useErrorHandler } from '@/hooks/useErrorHandler'
import { reportDetailQuery, useInvalidateResources } from '@/query'
import { apiFetch } from '@/api/client'
import { common_i18n_namespace } from '@/i18n/common.i18n'

export const Route = createFileRoute('/reports/$id/edit')({
  component: EditReportPage,
  loader: ({ context: { queryClient }, params }) =>
    queryClient.ensureQueryData(reportDetailQuery(params.id)),
})

function EditReportPage() {
  const { t } = useTranslation(reportEditRoute_i18n_namespace)
  const { t: tc } = useTranslation(common_i18n_namespace)
  const navigate = useNavigate()
  const { handleError } = useErrorHandler()
  const invalidate = useInvalidateResources()
  const { id } = Route.useParams()
  const { data: report } = useQuery(reportDetailQuery(id))
  const [isSubmitting, setIsSubmitting] = useState(false)

  if (!report) return null

  const handleSubmit = async (data: ReportCreateInput) => {
    setIsSubmitting(true)
    try {
      await apiFetch(`/api/v1/reports/${id}`, {
        method: 'PUT',
        body: JSON.stringify(data),
      })

      await invalidate('reports')

      navigate({ to: '/reports/$id/view', params: { id } })
    } catch (error) {
      handleError(error, { title: t('updateFailed') })
    } finally {
      setIsSubmitting(false)
    }
  }

  return (
    <PageContainer maxWidth="wide">
      {/* Header */}
      <div className="flex items-center gap-4">
        <Button
          variant="ghost"
          size="sm"
          onClick={() => navigate({ to: '/reports/$id/view', params: { id } })}
        >
          <ArrowLeft className="h-4 w-4 mr-2" />
          {tc('back')}
        </Button>
        <div>
          <h1 className="text-xl font-semibold text-fg">{t('title')}</h1>
          <p className="text-sm text-fg-muted mt-0.5">{t('subtitle')}</p>
        </div>
      </div>

      {/* Report Builder */}
      <ReportBuilder
        initialData={report}
        onSubmit={handleSubmit}
        onCancel={() => navigate({ to: '/reports/$id/view', params: { id } })}
        isSubmitting={isSubmitting}
      />
    </PageContainer>
  )
}
