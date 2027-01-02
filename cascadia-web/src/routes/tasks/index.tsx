// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Cascadia PLM LLC

import { Link, createFileRoute, useNavigate } from '@tanstack/react-router'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { useState } from 'react'
import { useTranslation } from 'react-i18next'
import { LayoutGrid, List as ListIcon, Plus } from 'lucide-react'
import { tasksIndex_i18n_namespace } from './index.i18n'
import type { Task } from '@cascadia/commons/items/types/task'
import type { ItemFilters } from '@/query'
import type { ColumnFiltersState } from '@/components/ui'
import { PageContainer, PageHeader } from '@/components/layout'
import { TaskTable } from '@/components/tasks/TaskTable'
import { KanbanBoard } from '@/components/tasks/KanbanBoard'
import { Button } from '@/components/ui'
import { useAlertDialog } from '@/hooks/useAlertDialog'
import { useErrorHandler } from '@/hooks/useErrorHandler'
import { itemCollectionQuery, useInvalidateResources } from '@/query'
import { apiFetch } from '@/api/client'
import { common_i18n_namespace } from '@/i18n/common.i18n'
import {
  LifecycleStateChips,
  selectedStateIds,
  withSelectedStateIds,
} from '@/components/items/LifecycleStateChips'

const TASK_FILTERS: ItemFilters = { itemType: 'Task' }

// The kanban board and the stat cards both need every task at once.
const TASK_LIMIT = 1000

export const Route = createFileRoute('/tasks/')({
  component: TasksListPage,
  loader: async ({ context: { queryClient } }) => {
    await queryClient.ensureQueryData(
      itemCollectionQuery<Task>(TASK_FILTERS, TASK_LIMIT),
    )
  },
})

function TasksListPage() {
  const { t } = useTranslation(tasksIndex_i18n_namespace)
  const { t: tc } = useTranslation(common_i18n_namespace)
  const navigate = useNavigate()
  const { confirm } = useAlertDialog()
  const { handleError, showSuccess } = useErrorHandler()
  const invalidate = useInvalidateResources()
  const queryClient = useQueryClient()
  const [viewMode, setViewMode] = useState<'kanban' | 'list'>('kanban')
  // The list filters in the browser; the page holds the filters so the state
  // chips and the State column are one filter.
  const [columnFilters, setColumnFilters] = useState<ColumnFiltersState>([])

  const { data: tasks = [] } = useQuery(
    itemCollectionQuery<Task>(TASK_FILTERS, TASK_LIMIT),
  )
  const taskCountsByState = tasks.reduce<Record<string, number>>(
    (acc, task) => {
      if (task.state) acc[task.state] = (acc[task.state] ?? 0) + 1
      return acc
    },
    {},
  )

  // Navigate to new task page
  const handleEditTask = (task: Task) => {
    // Tasks don't have a detail page, so navigate to the list for now
    // You could create a /tasks/$id page for editing
    if (task.id) {
      navigate({ to: '/tasks/new' })
    }
  }

  // Dragging a card between kanban columns has to land immediately — waiting
  // for the round trip makes the card visibly snap back first. Write the new
  // state into the cache up front and roll it back if the PUT fails; the
  // invalidation that follows reconciles against the server either way.
  const handleTaskUpdate = async (updatedTask: Task) => {
    if (!updatedTask.id) return

    const taskQuery = itemCollectionQuery<Task>(TASK_FILTERS, TASK_LIMIT)
    await queryClient.cancelQueries({ queryKey: taskQuery.queryKey })
    const previous = queryClient.getQueryData<Array<Task>>(taskQuery.queryKey)

    queryClient.setQueryData<Array<Task>>(taskQuery.queryKey, (current) =>
      current?.map((task) =>
        task.id === updatedTask.id ? { ...task, ...updatedTask } : task,
      ),
    )

    try {
      // Dragging between columns is a lifecycle transition - the sealed item
      // update rejects state changes, and the lifecycle's own transitions
      // decide which moves are legal
      await apiFetch(`/api/v1/items/${updatedTask.id}/transition`, {
        method: 'POST',
        body: JSON.stringify({ toState: updatedTask.state }),
      })
    } catch (error) {
      queryClient.setQueryData(taskQuery.queryKey, previous)
      handleError(error, { title: t('updateFailed') })
      return
    }

    await invalidate('tasks')
  }

  const handleDeleteTask = (task: Task) => {
    if (!task.id) return

    confirm({
      title: t('deleteTitle'),
      description: t('deleteDescription', { itemNumber: task.itemNumber }),
      actionLabel: tc('delete'),
      cancelLabel: tc('cancel'),
      variant: 'destructive',
      onConfirm: async () => {
        try {
          await apiFetch(`/api/v1/tasks/${task.id}`, {
            method: 'DELETE',
          })

          showSuccess(
            t('deletedTitle'),
            t('deletedDescription', { itemNumber: task.itemNumber }),
          )
          await invalidate('tasks')
        } catch (error) {
          handleError(error, { title: t('deleteFailed') })
        }
      },
    })
  }

  return (
    <PageContainer>
      <PageHeader title={t('title')}>
        <Button
          variant={viewMode === 'kanban' ? 'default' : 'outline'}
          onClick={() => setViewMode('kanban')}
        >
          <LayoutGrid className="h-4 w-4 mr-2" />
          {t('kanban')}
        </Button>
        <Button
          variant={viewMode === 'list' ? 'default' : 'outline'}
          onClick={() => setViewMode('list')}
        >
          <ListIcon className="h-4 w-4 mr-2" />
          {t('list')}
        </Button>
        <Link to="/tasks/new">
          <Button>
            <Plus className="h-4 w-4 mr-2" />
            {t('createTask')}
          </Button>
        </Link>
      </PageHeader>

      {/* One chip per lifecycle state that has rows. On the board the columns
          are the states already, so the chips only filter the list. */}
      <LifecycleStateChips
        itemType="Task"
        filters={TASK_FILTERS}
        counts={taskCountsByState}
        {...(viewMode === 'list' && {
          selected: selectedStateIds(columnFilters),
          onSelectedChange: (stateIds: Array<string>) =>
            setColumnFilters(withSelectedStateIds(columnFilters, stateIds)),
        })}
      />

      {viewMode === 'kanban' ? (
        <KanbanBoard
          tasks={tasks}
          onTaskUpdate={handleTaskUpdate}
          onTaskEdit={handleEditTask}
          onTaskDelete={handleDeleteTask}
        />
      ) : (
        <TaskTable
          items={tasks}
          onEdit={handleEditTask}
          onDelete={handleDeleteTask}
          columnFilters={columnFilters}
          onColumnFiltersChange={setColumnFilters}
        />
      )}
    </PageContainer>
  )
}
