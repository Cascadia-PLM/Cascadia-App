// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Cascadia PLM LLC

import { createFileRoute, useNavigate, useRouter } from '@tanstack/react-router'
import { useQuery } from '@tanstack/react-query'
import { useTranslation } from 'react-i18next'
import { z } from 'zod'
import { taskDetailRoute_i18n_namespace } from './$id.i18n'
import type { Task } from '@cascadia/commons/items/types/task'
import type { TaskDetailTab } from '@/components/tasks/TaskDetail'
import { TASK_DETAIL_TABS, TaskDetail } from '@/components/tasks/TaskDetail'
import { useErrorHandler } from '@/hooks/useErrorHandler'
import { entityQuery, useInvalidateResources } from '@/query'
import { apiFetch } from '@/api/client'

const taskDetailSearchSchema = z.object({
  tab: z.enum(TASK_DETAIL_TABS).optional().default('details'),
})

export const Route = createFileRoute('/tasks/$id')({
  component: TaskDetailPage,
  validateSearch: taskDetailSearchSchema,
  loader: ({ context: { queryClient }, params }) =>
    queryClient.ensureQueryData(entityQuery<Task>('tasks', params.id, 'task')),
})

function TaskDetailPage() {
  const { t } = useTranslation(taskDetailRoute_i18n_namespace)
  const router = useRouter()
  const navigate = useNavigate()
  const { showSuccess } = useErrorHandler()
  const invalidate = useInvalidateResources()
  const { id } = Route.useParams()
  const { data: task } = useQuery(entityQuery<Task>('tasks', id, 'task'))
  const search = Route.useSearch()

  if (!task) return null

  const handleSave = async (updatedTask: Task) => {
    if (!task.id) return

    await apiFetch(`/api/v1/tasks/${task.id}`, {
      method: 'PUT',
      body: JSON.stringify(updatedTask),
    })

    showSuccess(
      t('updatedTitle'),
      t('updatedDescription', { itemNumber: updatedTask.itemNumber }),
    )
    await invalidate('tasks')
  }

  const handleDelete = async () => {
    if (!task.id) return

    await apiFetch(`/api/v1/tasks/${task.id}`, {
      method: 'DELETE',
    })

    showSuccess(
      t('deletedTitle'),
      t('deletedDescription', { itemNumber: task.itemNumber }),
    )
    await invalidate('tasks')
    navigate({ to: '/tasks' })
  }

  const handleCancel = () => {
    navigate({ to: '/tasks' })
  }

  const handleTabChange = (tab: TaskDetailTab) => {
    router.navigate({
      to: '/tasks/$id',
      params: { id: task.id ?? '' },
      search: {
        tab,
      },
      replace: true,
    })
  }

  return (
    <TaskDetail
      task={task}
      onSave={handleSave}
      onDelete={handleDelete}
      onCancel={handleCancel}
      onTransitioned={() => void invalidate('tasks')}
      activeTab={search.tab}
      onTabChange={handleTabChange}
    />
  )
}
