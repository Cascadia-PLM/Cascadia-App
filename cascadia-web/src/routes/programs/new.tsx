// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Cascadia PLM LLC

import { Link, createFileRoute, useNavigate } from '@tanstack/react-router'
import { useState } from 'react'
import { ArrowLeft } from 'lucide-react'
import { useTranslation } from 'react-i18next'
import { programNew_i18n_namespace } from './new.i18n'
import type {
  CreateProgramInput,
  Program,
} from '@cascadia/commons/types/program'
import { common_i18n_namespace } from '@/i18n/common.i18n'
import { PageContainer } from '@/components/layout'
import { ProgramForm } from '@/components/programs/ProgramForm'
import {
  Button,
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from '@/components/ui'
import { useErrorHandler } from '@/hooks/useErrorHandler'
import { apiFetch } from '@/api/client'

export const Route = createFileRoute('/programs/new')({
  component: NewProgramPage,
})

function NewProgramPage() {
  const navigate = useNavigate()
  const { handleError, showSuccess } = useErrorHandler()
  const { t } = useTranslation(programNew_i18n_namespace)
  const { t: tc } = useTranslation(common_i18n_namespace)
  const [isSubmitting, setIsSubmitting] = useState(false)

  const handleCreateProgram = async (data: CreateProgramInput) => {
    setIsSubmitting(true)
    try {
      const result = await apiFetch<{ data: { program: Program } }>(
        '/api/v1/programs',
        {
          method: 'POST',
          body: JSON.stringify(data),
        },
      )

      showSuccess(
        t('programCreated'),
        t('programCreatedDescription', { code: data.code }),
      )

      // Navigate to the new program's detail page
      navigate({ to: '/programs/$id', params: { id: result.data.program.id } })
    } catch (error) {
      handleError(error, { title: t('failedToCreateProgram') })
    } finally {
      setIsSubmitting(false)
    }
  }

  const handleCancel = () => {
    navigate({ to: '/programs' })
  }

  return (
    <PageContainer maxWidth="wide">
      {/* Header */}
      <div className="flex items-center gap-4">
        <Link to="/programs">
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
          <CardTitle>{t('programDetails')}</CardTitle>
          <CardDescription>{t('requiredFieldsNote')}</CardDescription>
        </CardHeader>
        <CardContent>
          <ProgramForm
            onSubmit={handleCreateProgram}
            onCancel={handleCancel}
            isSubmitting={isSubmitting}
          />
        </CardContent>
      </Card>
    </PageContainer>
  )
}
