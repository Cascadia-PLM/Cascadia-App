// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Cascadia PLM LLC

import { useState } from 'react'
import { useTranslation } from 'react-i18next'
import { Calendar, Clock, Edit, Trash2, User } from 'lucide-react'
import { kanbanBoard_i18n_namespace } from './KanbanBoard.i18n'
import type { Task } from '@cascadia/commons/items/types/task'
import { Badge, Button, Card, CardContent, CardHeader } from '@/components/ui'
import { useLifecyclePhases } from '@/hooks/useLifecyclePhases'
import { common_i18n_namespace } from '@/i18n/common.i18n'

interface KanbanBoardProps {
  tasks: Array<Task>
  onTaskUpdate?: (task: Task) => void
  onTaskEdit?: (task: Task) => void
  onTaskDelete?: (task: Task) => void
}

/** Column header tint for a lifecycle colour name; neutral when none declared */
const COLUMN_TINT_BY_COLOR: Record<string, string> = {
  green: 'bg-success-soft',
  emerald: 'bg-success-soft',
  red: 'bg-danger-soft',
  yellow: 'bg-warning-soft',
  orange: 'bg-warning-soft',
  blue: 'bg-accent-soft',
  cyan: 'bg-accent-soft',
  indigo: 'bg-accent-soft',
  purple: 'bg-purple-100 dark:bg-purple-900/30',
  gray: 'bg-surface-muted',
  slate: 'bg-surface-muted',
}

const PRIORITY_KEYS = {
  Low: 'low',
  Medium: 'medium',
  High: 'high',
  Critical: 'critical',
} as const

type PriorityValue = keyof typeof PRIORITY_KEYS

const priorityKey = (priority: string) =>
  priority in PRIORITY_KEYS
    ? PRIORITY_KEYS[priority as PriorityValue]
    : undefined

const priorityColors: Record<string, string> = {
  Low: 'bg-surface-strong text-fg-secondary',
  Medium: 'bg-accent-soft text-accent-fg',
  High: 'bg-warning-border text-warning-fg',
  Critical: 'bg-danger-border text-danger-fg',
}

export function KanbanBoard({
  tasks,
  onTaskUpdate,
  onTaskEdit,
  onTaskDelete,
}: KanbanBoardProps) {
  const { t } = useTranslation(kanbanBoard_i18n_namespace)
  const { t: tc } = useTranslation(common_i18n_namespace)
  const [draggedTask, setDraggedTask] = useState<Task | null>(null)
  const priorityLabel = (priority: string) => {
    const key = priorityKey(priority)
    return key ? tc(key) : priority
  }

  // One column per state of the Task lifecycle, in its configured order and
  // under its configured names - the board is the lifecycle, drawn sideways
  const { data: taskLifecycle } = useLifecyclePhases('Task')
  const COLUMNS = (taskLifecycle?.states ?? []).map((state) => ({
    id: state.id,
    name: state.name,
    color: state.color
      ? (COLUMN_TINT_BY_COLOR[state.color] ?? COLUMN_TINT_BY_COLOR.slate)
      : COLUMN_TINT_BY_COLOR.slate,
  }))

  const handleDragStart = (task: Task) => {
    setDraggedTask(task)
  }

  const handleDragOver = (e: React.DragEvent) => {
    e.preventDefault()
  }

  const handleDrop = (columnId: string) => {
    if (draggedTask && draggedTask.state !== columnId) {
      const updatedTask = { ...draggedTask, state: columnId }
      onTaskUpdate?.(updatedTask)
    }
    setDraggedTask(null)
  }

  const getTasksByColumn = (columnId: string) => {
    return tasks.filter((task) => task.state === columnId)
  }

  const formatDate = (date?: string | Date) => {
    if (!date) return null
    try {
      return new Date(date).toLocaleDateString('en-US', {
        month: 'short',
        day: 'numeric',
      })
    } catch {
      return null
    }
  }

  const isOverdue = (dueDate?: string | Date) => {
    if (!dueDate) return false
    return new Date(dueDate) < new Date()
  }

  return (
    <div
      role="group"
      aria-label={t('taskBoard')}
      tabIndex={0}
      className="flex gap-4 overflow-x-auto pb-4"
    >
      {COLUMNS.map((column) => {
        const columnTasks = getTasksByColumn(column.id)
        return (
          <div
            key={column.id}
            className="flex-shrink-0 w-80"
            onDragOver={handleDragOver}
            onDrop={() => handleDrop(column.id)}
          >
            {/* Column Header */}
            <div className={`${column.color} rounded-t-lg p-3 border-b`}>
              <div className="flex items-center justify-between">
                <h3 className="font-semibold text-fg">{column.name}</h3>
                <Badge variant="secondary" className="text-xs">
                  {columnTasks.length}
                </Badge>
              </div>
            </div>

            {/* Column Content */}
            <div className="bg-surface-muted rounded-b-lg p-3 min-h-[600px] space-y-3">
              {columnTasks.length === 0 ? (
                <p className="text-sm text-fg-muted text-center py-8">
                  {t('noTasks')}
                </p>
              ) : (
                columnTasks.map((task) => (
                  <Card
                    key={task.id}
                    draggable
                    onDragStart={() => handleDragStart(task)}
                    className="cursor-move hover:shadow-lg transition-shadow bg-surface"
                  >
                    <CardHeader className="p-3 pb-2">
                      {/* Task Header */}
                      <div className="flex items-start justify-between gap-2">
                        <div className="flex-1 min-w-0">
                          <h4 className="font-medium text-sm text-fg truncate">
                            {task.name || task.itemNumber}
                          </h4>
                          <p className="text-xs text-fg-muted mt-1">
                            {task.itemNumber}
                          </p>
                        </div>
                        {task.priority && (
                          <Badge
                            className={`text-xs ${priorityColors[task.priority] || ''}`}
                          >
                            {priorityLabel(task.priority)}
                          </Badge>
                        )}
                      </div>
                    </CardHeader>

                    <CardContent className="p-3 pt-0 space-y-2">
                      {/* Description */}
                      {task.description && (
                        <p className="text-xs text-fg-secondary line-clamp-2">
                          {task.description}
                        </p>
                      )}

                      {/* Task Metadata */}
                      <div className="space-y-1 text-xs text-fg-muted">
                        {/* Due Date */}
                        {task.dueDate && (
                          <div className="flex items-center gap-1">
                            <Calendar className="h-3 w-3" />
                            <span
                              className={
                                isOverdue(task.dueDate)
                                  ? 'text-danger-fg font-medium'
                                  : ''
                              }
                            >
                              {formatDate(task.dueDate)}
                            </span>
                          </div>
                        )}

                        {/* Estimated Hours */}
                        {task.estimatedHours && (
                          <div className="flex items-center gap-1">
                            <Clock className="h-3 w-3" />
                            <span>
                              {t('hoursEstimated', {
                                hours: task.estimatedHours,
                              })}
                            </span>
                          </div>
                        )}

                        {/* Assignee */}
                        {task.assignee && (
                          <div className="flex items-center gap-1">
                            <User className="h-3 w-3" />
                            <span className="truncate">
                              {task.assignee.slice(0, 8)}...
                            </span>
                          </div>
                        )}
                      </div>

                      {/* Tags */}
                      {task.tags && task.tags.length > 0 && (
                        <div className="flex flex-wrap gap-1">
                          {task.tags.map((tag, idx) => (
                            <Badge
                              key={idx}
                              variant="secondary"
                              className="text-xs"
                            >
                              {tag}
                            </Badge>
                          ))}
                        </div>
                      )}

                      {/* Actions */}
                      <div className="flex gap-1 pt-2 border-t">
                        {onTaskEdit && (
                          <Button
                            variant="ghost"
                            size="sm"
                            onClick={() => onTaskEdit(task)}
                            className="flex-1 h-7 text-xs"
                          >
                            <Edit className="h-3 w-3 mr-1" />
                            {tc('edit')}
                          </Button>
                        )}
                        {onTaskDelete && (
                          <Button
                            aria-label={tc('delete')}
                            variant="ghost"
                            size="sm"
                            onClick={() => onTaskDelete(task)}
                            className="h-7 text-xs text-danger-fg hover:text-danger-fg hover:bg-danger-soft"
                          >
                            <Trash2 className="h-3 w-3" />
                          </Button>
                        )}
                      </div>
                    </CardContent>
                  </Card>
                ))
              )}
            </div>
          </div>
        )
      })}
    </div>
  )
}
