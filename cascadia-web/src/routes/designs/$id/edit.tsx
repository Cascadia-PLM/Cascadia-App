// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Cascadia PLM LLC


import { Link, createFileRoute, useNavigate } from '@tanstack/react-router'
import { useQuery } from '@tanstack/react-query'
import { useState } from 'react'
import { ArrowLeft } from 'lucide-react'
import { useTranslation } from 'react-i18next'
import { designEdit_i18n_namespace } from './edit.i18n'
import type { CreateDesignInput } from '@cascadia/commons/types/design'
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
import {
  designDetailQuery,
  programListQuery,
  useInvalidateResources,
} from '@/query'
import { apiFetch } from '@/api/client'

export const Route = createFileRoute('/designs/$id/edit')({
  component: EditDesignPage,
  loader: async ({ context: { queryClient }, params }) => {
    await Promise.all([
      queryClient.ensureQueryData(designDetailQuery(params.id)),
      queryClient.ensureQueryData(programListQuery()),
    ])
  },
})

function EditDesignPage() {
  const { t } = useTranslation(designEdit_i18n_namespace)
  const { t: tc } = useTranslation(common_i18n_namespace)
  const { id } = Route.useParams()
  const navigate = useNavigate()
  const { handleError, showSuccess } = useErrorHandler()
  const invalidate = useInvalidateResources()
  const { data: design } = useQuery(designDetailQuery(id))
  const { data: programs = [] } = useQuery(programListQuery())
  const [isSubmitting, setIsSubmitting] = useState(false)

  const handleUpdateDesign = async (data: CreateDesignInput) => {
    setIsSubmitting(true)
    try {
      await apiFetch(`/api/v1/designs/${id}`, {
        method: 'PUT',
        body: JSON.stringify(data),
      })

      showSuccess(
        t('updatedTitle'),
        t('updatedDescription', { code: data.code }),
      )

      await invalidate('designs')

      // Navigate back to the design detail page
      navigate({ to: '/designs/$id', params: { id } })
    } catch (error) {
      handleError(error, { title: t('updateFailed') })
    } finally {
      setIsSubmitting(false)
    }
  }

  const handleCancel = () => {
    navigate({ to: '/designs/$id', params: { id } })
  }

  if (!design) return null

  return (
    <PageContainer maxWidth="wide">
      {/* Header */}
      <div className="flex items-center gap-4">
        <Link to="/designs/$id" params={{ id }}>
          <Button aria-label={tc('back')} variant="outline" size="icon">
            <ArrowLeft className="h-4 w-4" />
          </Button>
        </Link>
        <div>
          <h1 className="text-xl font-semibold text-fg">{t('title')}</h1>
          <p className="text-sm text-fg-muted mt-0.5">
            {t('subtitle', { code: design.code })}
          </p>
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
            design={design}
            programs={programs}
            onSubmit={handleUpdateDesign}
            onCancel={handleCancel}
            isSubmitting={isSubmitting}
          />
        </CardContent>
      </Card>
    </PageContainer>
  )
}
