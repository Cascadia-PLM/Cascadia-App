// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Cascadia PLM LLC

import { Link } from '@tanstack/react-router'
import { useEffect, useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { useTranslation } from 'react-i18next'
import { ArrowLeft, Edit, Save, Tag, Trash2, X } from 'lucide-react'
import { assert } from '@cascadia/commons/types/assert'
import { taskDetail_i18n_namespace } from './TaskDetail.i18n'
import type { Task } from '@cascadia/commons/items/types/task'
import { PageContainer } from '@/components/layout'
import { ItemHistoryTab } from '@/components/items/ItemHistoryTab'
import { useVersionContext } from '@/hooks/useVersionContext'
import {
  Badge,
  Button,
  Card,
  CardContent,
  CardHeader,
  CardTitle,
  Collapsible,
  CollapsibleContent,
  CollapsibleTrigger,
  FieldList,
  Tabs,
  TabsContent,
  TabsList,
  TabsTrigger,
  ViewEditBadge,
  ViewEditNumber,
  ViewEditStatic,
  ViewEditText,
  ViewEditTextarea,
} from '@/components/ui'
import { useAlertDialog } from '@/hooks/useAlertDialog'
import { itemAtContextQuery } from '@/query/options/items'
import { StateBadge } from '@/components/items/StateBadge'
import { FreeTransitionControl } from '@/components/items/FreeTransitionControl'
import { common_i18n_namespace } from '@/i18n/common.i18n'

const PRIORITY_KEYS = {
  Low: 'low',
  Medium: 'medium',
  High: 'high',
  Critical: 'critical',
} as const

type PriorityValue = keyof typeof PRIORITY_KEYS

const PRIORITY_VALUES = [
  'Low',
  'Medium',
  'High',
  'Critical',
] as const satisfies ReadonlyArray<PriorityValue>

const priorityKey = (priority: string) =>
  priority in PRIORITY_KEYS
    ? PRIORITY_KEYS[priority as PriorityValue]
    : undefined

const priorityVariant = (priority: string) => {
  const variants: Record<
    string,
    'default' | 'secondary' | 'success' | 'warning' | 'destructive'
  > = {
    Low: 'secondary',
    Medium: 'default',
    High: 'warning',
    Critical: 'destructive',
  }
  return variants[priority] || 'default'
}

const createEmptyTask = (): Task => ({
  id: undefined,
  masterId: undefined,
  itemType: 'Task',
  itemNumber: '',
  name: '',
  description: '',
  state: '',
  isCurrent: true,
  priority: 'Medium',
  assignee: undefined,
  dueDate: undefined,
  estimatedHours: undefined,
  actualHours: undefined,
  tags: [],
  programId: undefined,
  designId: undefined,
  createdAt: undefined,
  modifiedAt: undefined,
})

/**
 * The tabs this detail view renders. The route's search schema derives its
 * `tab` enum from this list, so the URL contract and the rendered tabs
 * cannot drift apart; the `onValueChange` cast below is the one seam where
 * Radix's `string` meets it, and the triggers are rendered from the same
 * source of truth.
 */
export const TASK_DETAIL_TABS = ['details', 'history'] as const
export type TaskDetailTab = (typeof TASK_DETAIL_TABS)[number]

interface TaskDetailProps {
  /** Called after a lifecycle transition succeeds (refresh the item) */
  onTransitioned?: () => void
  task?: Task
  onSave: (task: Task) => Promise<void>
  onDelete?: () => Promise<void>
  onCancel: () => void
  isSubmitting?: boolean
  activeTab?: TaskDetailTab
  onTabChange?: (tab: TaskDetailTab) => void
}

export function TaskDetail({
  onTransitioned,
  task: initialTask,
  onSave,
  onDelete,
  onCancel,
  isSubmitting = false,
  activeTab = 'details',
  onTabChange,
}: TaskDetailProps) {
  const { t } = useTranslation(taskDetail_i18n_namespace)
  const { t: tc } = useTranslation(common_i18n_namespace)
  const { confirm } = useAlertDialog()
  const priorityOptions = PRIORITY_VALUES.map((value) => ({
    value,
    label: tc(PRIORITY_KEYS[value]),
  }))
  const priorityLabel = (priority: string) => {
    const key = priorityKey(priority)
    return key ? tc(key) : priority
  }

  const isCreateMode = !initialTask?.id

  const [task, setTask] = useState<Task>(() => initialTask || createEmptyTask())
  const [isEditing, setIsEditing] = useState(isCreateMode)

  const { context, setContext } = useVersionContext(
    isCreateMode ? undefined : task.designId,
  )

  // The task as it stood at the selected version context. Viewing `main`
  // addresses nothing, so the query stays disabled and the caller's copy is
  // shown — the same rule the shared factory encodes for every detail page.
  const { data: versionAtContext } = useQuery(
    itemAtContextQuery<Task>(
      task.id ?? '',
      context,
      !isCreateMode && Boolean(task.designId),
    ),
  )
  const displayedTask = isCreateMode ? task : (versionAtContext ?? task)

  useEffect(() => {
    if (initialTask) {
      setTask(initialTask)
    }
  }, [initialTask])

  const currentTask = isCreateMode ? task : displayedTask

  const updateField = (field: keyof Task, value: any) => {
    setTask((prev) => ({ ...prev, [field]: value }))
  }

  const handleEdit = () => {
    setTask(currentTask)
    setIsEditing(true)
  }

  const handleSave = async () => {
    await onSave(task)
    if (!isCreateMode) setIsEditing(false)
  }

  const handleCancelEdit = () => {
    if (isCreateMode) {
      onCancel()
    } else {
      setTask(currentTask)
      setIsEditing(false)
    }
  }

  const handleDelete = () => {
    if (!onDelete || !currentTask.id) return
    assert(currentTask.itemNumber !== undefined, 'Task has an item number')
    confirm({
      title: t('deleteTask'),
      description: t('deleteDescription', {
        itemNumber: currentTask.itemNumber,
      }),
      actionLabel: tc('delete'),
      cancelLabel: tc('cancel'),
      variant: 'destructive',
      onConfirm: onDelete,
    })
  }

  const formatDate = (date?: string | Date | null) => {
    if (!date) return '-'
    try {
      return new Date(date).toLocaleDateString()
    } catch {
      return '-'
    }
  }

  return (
    <PageContainer>
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div className="flex items-center gap-4">
          <Link to="/tasks">
            <Button aria-label={tc('back')} variant="outline" size="icon">
              <ArrowLeft className="h-4 w-4" />
            </Button>
          </Link>
          <div>
            <h1 className="text-xl font-semibold text-fg">
              {isCreateMode ? t('createNewTask') : currentTask.itemNumber}
            </h1>
            <p className="text-sm text-fg-muted mt-0.5">
              {isCreateMode
                ? t('createSubtitle')
                : currentTask.name || tc('unnamed')}
            </p>
          </div>
        </div>

        <div className="flex gap-2">
          {isEditing ? (
            <>
              <Button
                variant="outline"
                onClick={handleCancelEdit}
                disabled={isSubmitting}
              >
                <X className="h-4 w-4 mr-2" />
                {tc('cancel')}
              </Button>
              <Button onClick={handleSave} disabled={isSubmitting}>
                <Save className="h-4 w-4 mr-2" />
                {isSubmitting
                  ? tc('saving')
                  : isCreateMode
                    ? t('createTask')
                    : tc('saveChanges')}
              </Button>
            </>
          ) : (
            <>
              <Button variant="outline" onClick={handleEdit}>
                <Edit className="h-4 w-4 mr-2" />
                {tc('edit')}
              </Button>
              {onDelete && (
                <Button variant="destructive" onClick={handleDelete}>
                  <Trash2 className="h-4 w-4 mr-2" />
                  {tc('delete')}
                </Button>
              )}
            </>
          )}
        </div>
      </div>

      {!isCreateMode && (
        <div className="flex gap-2">
          <StateBadge
            itemType="Task"
            state={currentTask.state}
            className="text-sm"
          />
          {currentTask.id && (
            <FreeTransitionControl
              itemId={currentTask.id}
              state={currentTask.state}
              onTransitioned={onTransitioned}
            />
          )}
          {currentTask.priority && (
            <Badge
              variant={priorityVariant(currentTask.priority)}
              className="text-sm"
            >
              {t('priorityBadge', {
                priority: priorityLabel(currentTask.priority),
              })}
            </Badge>
          )}
        </div>
      )}

      <Tabs
        value={activeTab}
        onValueChange={(value) => onTabChange?.(value as TaskDetailTab)}
        className="w-full"
      >
        <TabsList className="grid w-full grid-cols-2">
          <TabsTrigger value="details">{tc('details')}</TabsTrigger>
          <TabsTrigger value="history">{tc('history')}</TabsTrigger>
        </TabsList>

        <TabsContent value="details" className="mt-6">
          <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
            <div className="lg:col-span-2 space-y-6">
              <Card>
                <CardHeader>
                  <CardTitle>{tc('overview')}</CardTitle>
                </CardHeader>
                <CardContent>
                  <FieldList className="grid grid-cols-1 md:grid-cols-2 gap-6">
                    <ViewEditText
                      label={tc('itemNumber')}
                      value={
                        isEditing ? task.itemNumber : currentTask.itemNumber
                      }
                      onChange={(v) => updateField('itemNumber', v)}
                      isEditing={isEditing && isCreateMode}
                      placeholder="TASK-001"
                      required
                    />
                    <ViewEditText
                      label={tc('name')}
                      value={isEditing ? task.name : currentTask.name}
                      onChange={(v) => updateField('name', v)}
                      isEditing={isEditing}
                      placeholder={t('namePlaceholder')}
                      required
                    />
                    <ViewEditBadge
                      label={tc('priority')}
                      value={isEditing ? task.priority : currentTask.priority}
                      onChange={(v) => updateField('priority', v)}
                      isEditing={isEditing}
                      options={priorityOptions}
                      variant={priorityVariant}
                    />
                    <ViewEditTextarea
                      label={tc('description')}
                      value={
                        isEditing ? task.description : currentTask.description
                      }
                      onChange={(v) => updateField('description', v)}
                      isEditing={isEditing}
                      placeholder={t('descriptionPlaceholder')}
                      className="md:col-span-2"
                    />
                  </FieldList>
                </CardContent>
              </Card>

              {(currentTask.tags && currentTask.tags.length > 0) ||
              isEditing ? (
                <Card>
                  <CardHeader>
                    <CardTitle>{tc('tags')}</CardTitle>
                  </CardHeader>
                  <CardContent>
                    {isEditing ? (
                      <ViewEditText
                        label={tc('tagsCommaSeparated')}
                        value={task.tags?.join(', ') ?? ''}
                        onChange={(v) =>
                          updateField(
                            'tags',
                            v
                              .split(',')
                              .map((tag) => tag.trim())
                              .filter(Boolean),
                          )
                        }
                        isEditing={isEditing}
                        placeholder="tag1, tag2, tag3"
                      />
                    ) : (
                      <div className="flex flex-wrap gap-2">
                        {currentTask.tags?.map((tag, idx) => (
                          <Badge key={idx} variant="secondary">
                            <Tag className="h-3 w-3 mr-1" />
                            {tag}
                          </Badge>
                        ))}
                      </div>
                    )}
                  </CardContent>
                </Card>
              ) : null}
            </div>

            <div className="space-y-6">
              <Card>
                <CardHeader>
                  <CardTitle>{tc('assignment')}</CardTitle>
                </CardHeader>
                <CardContent>
                  <FieldList className="space-y-4">
                    <ViewEditText
                      label={tc('assignee')}
                      value={isEditing ? task.assignee : currentTask.assignee}
                      onChange={(v) => updateField('assignee', v)}
                      isEditing={isEditing}
                      placeholder="user@example.com"
                    />
                    <ViewEditText
                      label={tc('dueDate')}
                      value={
                        isEditing
                          ? task.dueDate
                            ? new Date(task.dueDate).toISOString().split('T')[0]
                            : ''
                          : formatDate(currentTask.dueDate)
                      }
                      onChange={(v) => updateField('dueDate', v)}
                      isEditing={isEditing}
                      placeholder="YYYY-MM-DD"
                    />
                    <ViewEditNumber
                      label={tc('estimatedHours')}
                      value={
                        isEditing
                          ? task.estimatedHours
                          : currentTask.estimatedHours
                      }
                      onChange={(v) =>
                        updateField(
                          'estimatedHours',
                          v ? parseFloat(v) : undefined,
                        )
                      }
                      isEditing={isEditing}
                      unit={t('hours')}
                      step="0.5"
                    />
                    <ViewEditNumber
                      label={tc('actualHours')}
                      value={
                        isEditing ? task.actualHours : currentTask.actualHours
                      }
                      onChange={(v) =>
                        updateField(
                          'actualHours',
                          v ? parseFloat(v) : undefined,
                        )
                      }
                      isEditing={isEditing}
                      unit={t('hours')}
                      step="0.5"
                    />
                  </FieldList>
                </CardContent>
              </Card>

              <Collapsible defaultOpen={false}>
                <Card>
                  <CardHeader>
                    <CollapsibleTrigger className="hover:opacity-70">
                      <CardTitle>{tc('metadata')}</CardTitle>
                    </CollapsibleTrigger>
                  </CardHeader>
                  <CollapsibleContent>
                    <CardContent>
                      <FieldList className="space-y-3">
                        <ViewEditStatic
                          label={tc('revision')}
                          value={currentTask.revision}
                        />
                        <ViewEditStatic
                          label={tc('created')}
                          value={formatDate(currentTask.createdAt)}
                        />
                        <ViewEditStatic
                          label={tc('lastModified')}
                          value={formatDate(currentTask.modifiedAt)}
                        />
                        {!isCreateMode && (
                          <ViewEditStatic
                            label={t('taskId')}
                            value={currentTask.id}
                            mono
                          />
                        )}
                      </FieldList>
                    </CardContent>
                  </CollapsibleContent>
                </Card>
              </Collapsible>
            </div>
          </div>
        </TabsContent>

        <TabsContent value="history" className="mt-6">
          {currentTask.id ? (
            <ItemHistoryTab
              itemId={currentTask.id}
              designId={currentTask.designId ?? null}
              versionContext={context}
              onViewHistoricalState={setContext}
            />
          ) : (
            <Card>
              <CardContent className="py-12 text-center">
                <p className="text-fg-muted">{t('saveFirstForHistory')}</p>
              </CardContent>
            </Card>
          )}
        </TabsContent>
      </Tabs>
    </PageContainer>
  )
}
