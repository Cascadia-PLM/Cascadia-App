// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Cascadia PLM LLC

import { createFileRoute, useNavigate } from '@tanstack/react-router'
import { useState } from 'react'
import { useTranslation } from 'react-i18next'
import { taskNewRoute_i18n_namespace } from './new.i18n'
import type { Task } from '@cascadia/commons/items/types/task'
import { TaskDetail } from '@/components/tasks/TaskDetail'
import { useErrorHandler } from '@/hooks/useErrorHandler'
import { apiFetch } from '@/api/client'

export const Route = createFileRoute('/tasks/new')({
  component: NewTaskPage,
})

function NewTaskPage() {
  const { t } = useTranslation(taskNewRoute_i18n_namespace)
  const navigate = useNavigate()
  const { handleError, showSuccess } = useErrorHandler()
  const [isSubmitting, setIsSubmitting] = useState(false)

  const handleSave = async (task: Task) => {
    setIsSubmitting(true)
    try {
      const payload = { ...task, itemType: 'Task' }
      const result = await apiFetch<{ data: { item: Task } }>('/api/v1/items', {
        method: 'POST',
        body: JSON.stringify(payload),
      })

      showSuccess(
        t('createdTitle'),
        t('createdDescription', { itemNumber: task.itemNumber }),
      )
      navigate({ to: '/tasks/$id', params: { id: result.data.item.id! } })
    } catch (error) {
      handleError(error, { title: t('createFailed') })
      throw error
    } finally {
      setIsSubmitting(false)
    }
  }

  const handleCancel = () => {
    navigate({ to: '/tasks' })
  }

  return (
    <TaskDetail
      onSave={handleSave}
      onCancel={handleCancel}
      isSubmitting={isSubmitting}
    />
  )
}
