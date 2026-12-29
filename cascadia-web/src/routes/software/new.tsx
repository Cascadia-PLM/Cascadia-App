// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Cascadia PLM LLC

import { createFileRoute, useNavigate } from '@tanstack/react-router'
import { useQuery } from '@tanstack/react-query'
import { useState } from 'react'
import { useTranslation } from 'react-i18next'
import { z } from 'zod'
import { softwareNew_i18n_namespace } from './new.i18n'
import type { Software } from '@cascadia/commons/items/types/software'
import { SoftwareDetail } from '@/components/software/SoftwareDetail'
import { useErrorHandler } from '@/hooks/useErrorHandler'
import { designListQuery, useInvalidateResources } from '@/query'
import { apiFetch } from '@/api/client'

// Search schema to accept default designId
const newSoftwareSearchSchema = z.object({
  designId: z.string().uuid().optional(),
})

export const Route = createFileRoute('/software/new')({
  validateSearch: newSoftwareSearchSchema,
  component: NewSoftwarePage,
  loader: ({ context: { queryClient } }) =>
    queryClient.ensureQueryData(designListQuery()),
})

function NewSoftwarePage() {
  const { t } = useTranslation(softwareNew_i18n_namespace)
  const navigate = useNavigate()
  const { handleError, showSuccess } = useErrorHandler()
  const invalidate = useInvalidateResources()
  const { data: designs = [] } = useQuery(designListQuery())
  const searchParams = Route.useSearch()
  const [isSubmitting, setIsSubmitting] = useState(false)

  const handleSave = async (software: Software, branchId?: string) => {
    setIsSubmitting(true)
    try {
      const payload = {
        ...software,
        itemType: 'Software',
        ...(branchId && { branchId }),
      }
      const result = await apiFetch<{ data: { item: Software } }>(
        '/api/v1/items',
        {
          method: 'POST',
          body: JSON.stringify(payload),
        },
      )

      showSuccess(
        t('createdTitle'),
        t('createdDescription', {
          name: software.name || t('softwareItemFallback'),
        }),
      )

      await invalidate('software')

      navigate({ to: '/software/$id', params: { id: result.data.item.id! } })
    } catch (error) {
      handleError(error, { title: t('createFailed') })
      throw error
    } finally {
      setIsSubmitting(false)
    }
  }

  const handleCancel = () => {
    navigate({ to: '/software' })
  }

  return (
    <SoftwareDetail
      designs={designs}
      defaultDesignId={searchParams.designId}
      onSave={handleSave}
      onCancel={handleCancel}
      isSubmitting={isSubmitting}
    />
  )
}
