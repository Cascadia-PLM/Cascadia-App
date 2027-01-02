// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Cascadia PLM LLC

import { createFileRoute, useNavigate } from '@tanstack/react-router'
import { useState } from 'react'
import { useTranslation } from 'react-i18next'
import { ArrowLeft } from 'lucide-react'
import { reportNew_i18n_namespace } from './new.i18n'
import type { ReportCreateInput } from '@cascadia/commons/reports/types'
import { PageContainer } from '@/components/layout'
import { ReportBuilder } from '@/components/reports/ReportBuilder'
import { Button } from '@/components/ui'
import { useErrorHandler } from '@/hooks/useErrorHandler'
import { apiErrorFromResponse } from '@/api/client'
import { common_i18n_namespace } from '@/i18n/common.i18n'

export const Route = createFileRoute('/reports/new')({
  component: NewReportPage,
})

function NewReportPage() {
  const { t } = useTranslation(reportNew_i18n_namespace)
  const { t: tc } = useTranslation(common_i18n_namespace)
  const navigate = useNavigate()
  const { handleError } = useErrorHandler()
  const [isSubmitting, setIsSubmitting] = useState(false)

  const handleSubmit = async (data: ReportCreateInput) => {
    setIsSubmitting(true)
    try {
      const response = await fetch('/api/v1/reports', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(data),
      })

      if (!response.ok) {
        throw await apiErrorFromResponse(response, t('createFailed'))
      }

      const { report } = await response.json()
      navigate({ to: '/reports/$id/view', params: { id: report.id } })
    } catch (error) {
      handleError(error, { title: t('createFailed') })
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
          onClick={() => navigate({ to: '/reports' })}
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
        onSubmit={handleSubmit}
        onCancel={() => navigate({ to: '/reports' })}
        isSubmitting={isSubmitting}
      />
    </PageContainer>
  )
}
