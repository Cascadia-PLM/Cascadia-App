// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Cascadia PLM LLC


import { Link, createFileRoute, useNavigate } from '@tanstack/react-router'
import { useQuery } from '@tanstack/react-query'
import { useState } from 'react'
import { ArrowLeft } from 'lucide-react'
import { useTranslation } from 'react-i18next'
import { z } from 'zod'
import { designNew_i18n_namespace } from './new.i18n'
import type { CreateDesignInput, Design } from '@cascadia/commons/types/design'
import { common_i18n_namespace } from '@/i18n/common.i18n'
import { PageContainer } from '@/components/layout'
import { DesignForm } from '@/components/designs/DesignForm'
import {
  Button,
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from '@/components/ui'
import { useErrorHandler } from '@/hooks/useErrorHandler'
import { programListQuery, useInvalidateResources } from '@/query'
import { apiFetch } from '@/api/client'

// Search schema to accept default programId
const newDesignSearchSchema = z.object({
  programId: z.string().uuid().optional(),
})

export const Route = createFileRoute('/designs/new')({
  validateSearch: newDesignSearchSchema,
  component: NewDesignPage,
  loader: ({ context: { queryClient } }) =>
    queryClient.ensureQueryData(programListQuery()),
})

function NewDesignPage() {
  const { t } = useTranslation(designNew_i18n_namespace)
  const { t: tc } = useTranslation(common_i18n_namespace)
  const navigate = useNavigate()
  const { handleError, showSuccess } = useErrorHandler()
  const invalidate = useInvalidateResources()
  const { data: programs = [] } = useQuery(programListQuery())
  const searchParams = Route.useSearch()
  const [isSubmitting, setIsSubmitting] = useState(false)

  const handleCreateDesign = async (data: CreateDesignInput) => {
    setIsSubmitting(true)
    try {
      const result = await apiFetch<{ data: { design: Design } }>(
        '/api/v1/designs',
        {
          method: 'POST',
          body: JSON.stringify(data),
        },
      )

      showSuccess(
        t('createdTitle'),
        t('createdDescription', { code: data.code }),
      )

      // Refresh every cached view of designs before leaving, so the list
      // page shows the new row whether it is reached by Back, by the
      // breadcrumb, or from the program it belongs to.
      await invalidate('designs')

      // Navigate to the new design's detail page
      navigate({ to: '/designs/$id', params: { id: result.data.design.id } })
    } catch (error) {
      handleError(error, { title: t('createFailed') })
    } finally {
      setIsSubmitting(false)
    }
  }

  const handleCancel = () => {
    navigate({ to: '/designs' })
  }

  return (
    <PageContainer maxWidth="wide">
      {/* Header */}
      <div className="flex items-center gap-4">
        <Link to="/designs">
          <Button aria-label={tc('back')} variant="outline" size="icon">
            <ArrowLeft className="h-4 w-4" />
          </Button>
        </Link>
        <div>
          <h1 className="text-xl font-semibold text-fg">{t('title')}</h1>
          <p className="text-sm text-fg-muted mt-0.5">{t('subtitle')}</p>
        </div>
      </div>

      {/* Form Card */}
      <Card>
        <CardHeader>
          <CardTitle>{t('designDetails')}</CardTitle>
          <CardDescription>{t('requiredFields')}</CardDescription>
        </CardHeader>
        <CardContent>
          <DesignForm
            programs={programs}
            defaultProgramId={searchParams.programId}
            onSubmit={handleCreateDesign}
            onCancel={handleCancel}
            isSubmitting={isSubmitting}
          />
        </CardContent>
      </Card>
    </PageContainer>
  )
}
