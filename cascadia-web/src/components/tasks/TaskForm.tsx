// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Cascadia PLM LLC

import { useForm } from '@tanstack/react-form'
import { useState } from 'react'
import { useTranslation } from 'react-i18next'
import { taskSchema } from '@cascadia/commons/items/types/task'
import { taskForm_i18n_namespace } from './TaskForm.i18n'
import type { Task } from '@cascadia/commons/items/types/task'
import { AttributesEditor } from '@/components/items/AttributesEditor'
import { ItemNumberField } from '@/components/items/ItemNumberField'
import { zodValidator } from '@/form-validation'
import { common_i18n_namespace } from '@/i18n/common.i18n'
import {
  Button,
  FormField,
  Input,
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
  Textarea,
} from '@/components/ui'

interface TaskFormProps {
  task?: Partial<Task>
  onSubmit: (data: Task) => void | Promise<void>
  onCancel?: () => void
  isSubmitting?: boolean
}

export function TaskForm({
  task,
  onSubmit,
  onCancel,
  isSubmitting,
}: TaskFormProps) {
  const { t } = useTranslation(taskForm_i18n_namespace)
  const { t: tc } = useTranslation(common_i18n_namespace)
  const [attributes, setAttributes] = useState<Record<string, unknown>>(
    task?.attributes ?? {},
  )
  const form = useForm({
    defaultValues: {
      itemType: 'Task' as const,
      priority: 'Medium' as const,
      itemNumber: '',
      name: '',
      description: '',
      projectId: '',
      assignee: '',
      dueDate: '',
      estimatedHours: '',
      actualHours: '',
      tags: [] as Array<string>,
      ...task,
    },
    validators: {
      onSubmit: zodValidator(taskSchema),
    },
    onSubmit: async ({ value }) => {
      const submissionData = {
        ...value,
        attributes,
      } as Task
      await onSubmit(submissionData)
    },
  })

  let submitLabel: string = t('createTask')
  if (isSubmitting) submitLabel = tc('saving')
  else if (task?.id) submitLabel = t('updateTask')

  return (
    <form
      onSubmit={(e) => {
        e.preventDefault()
        e.stopPropagation()
        form.handleSubmit()
      }}
      className="space-y-6"
    >
      <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
        {/* Item Number */}
        <form.Field name="itemNumber">
          {(field) => (
            <ItemNumberField
              itemType="Task"
              label={tc('taskNumber')}
              name={field.name}
              value={field.state.value}
              onChange={field.handleChange}
              onBlur={field.handleBlur}
              error={field.state.meta.errors[0]}
            />
          )}
        </form.Field>

        {/* Name */}
        <form.Field name="name">
          {(field) => (
            <FormField
              label={tc('taskName')}
              error={field.state.meta.errors[0]}
              className="md:col-span-2"
            >
              <Input
                name={field.name}
                value={field.state.value}
                onChange={(e) => field.handleChange(e.target.value)}
                onBlur={field.handleBlur}
                placeholder={t('namePlaceholder')}
                error={!!field.state.meta.errors.length}
              />
            </FormField>
          )}
        </form.Field>

        {/* Description */}
        <form.Field name="description">
          {(field) => (
            <FormField
              label={tc('description')}
              error={field.state.meta.errors[0]}
              className="md:col-span-2"
            >
              <Textarea
                name={field.name}
                value={field.state.value}
                onChange={(e) => field.handleChange(e.target.value)}
                onBlur={field.handleBlur}
                placeholder={t('descriptionPlaceholder')}
                rows={4}
                error={!!field.state.meta.errors.length}
              />
            </FormField>
          )}
        </form.Field>

        {/* State */}
        <form.Field name="state">
          {(field) => (
            <FormField
              label={tc('lifecycleState')}
              error={field.state.meta.errors[0]}
            >
              <Select
                value={field.state.value}
                onValueChange={(value) => field.handleChange(value)}
              >
                <SelectTrigger error={!!field.state.meta.errors.length}>
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="Backlog">{t('stateBacklog')}</SelectItem>
                  <SelectItem value="ToDo">{t('stateToDo')}</SelectItem>
                  <SelectItem value="InProgress">
                    {t('stateInProgress')}
                  </SelectItem>
                  <SelectItem value="InReview">{t('stateInReview')}</SelectItem>
                  <SelectItem value="Done">{t('stateDone')}</SelectItem>
                  <SelectItem value="Cancelled">
                    {t('stateCancelled')}
                  </SelectItem>
                </SelectContent>
              </Select>
            </FormField>
          )}
        </form.Field>

        {/* Priority */}
        <form.Field name="priority">
          {(field) => (
            <FormField
              label={tc('priority')}
              error={field.state.meta.errors[0]}
            >
              <Select
                value={field.state.value}
                onValueChange={(value) =>
                  field.handleChange(
                    value as 'Low' | 'Medium' | 'High' | 'Critical',
                  )
                }
              >
                <SelectTrigger error={!!field.state.meta.errors.length}>
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="Low">{tc('low')}</SelectItem>
                  <SelectItem value="Medium">{tc('medium')}</SelectItem>
                  <SelectItem value="High">{tc('high')}</SelectItem>
                  <SelectItem value="Critical">{tc('critical')}</SelectItem>
                </SelectContent>
              </Select>
            </FormField>
          )}
        </form.Field>

        {/* Project ID */}
        <form.Field name="projectId">
          {(field) => (
            <FormField
              label={t('projectId')}
              error={field.state.meta.errors[0]}
              helpText={t('projectIdHelp')}
            >
              <Input
                name={field.name}
                value={field.state.value}
                onChange={(e) => field.handleChange(e.target.value)}
                onBlur={field.handleBlur}
                placeholder="project-uuid..."
                error={!!field.state.meta.errors.length}
              />
            </FormField>
          )}
        </form.Field>

        {/* Assignee */}
        <form.Field name="assignee">
          {(field) => (
            <FormField
              label={tc('assignee')}
              error={field.state.meta.errors[0]}
              helpText={t('assigneeHelp')}
            >
              <Input
                name={field.name}
                value={field.state.value}
                onChange={(e) => field.handleChange(e.target.value)}
                onBlur={field.handleBlur}
                placeholder="user-uuid..."
                error={!!field.state.meta.errors.length}
              />
            </FormField>
          )}
        </form.Field>

        {/* Due Date */}
        <form.Field name="dueDate">
          {(field) => (
            <FormField label={tc('dueDate')} error={field.state.meta.errors[0]}>
              <Input
                name={field.name}
                value={
                  field.state.value instanceof Date
                    ? field.state.value.toISOString().slice(0, 16)
                    : (field.state.value ?? '')
                }
                onChange={(e) => field.handleChange(e.target.value)}
                onBlur={field.handleBlur}
                type="datetime-local"
                error={!!field.state.meta.errors.length}
              />
            </FormField>
          )}
        </form.Field>

        {/* Estimated Hours */}
        <form.Field name="estimatedHours">
          {(field) => (
            <FormField
              label={tc('estimatedHours')}
              error={field.state.meta.errors[0]}
            >
              <Input
                name={field.name}
                value={field.state.value}
                onChange={(e) => field.handleChange(e.target.value)}
                onBlur={field.handleBlur}
                type="number"
                step="0.5"
                placeholder="8.0"
                error={!!field.state.meta.errors.length}
              />
            </FormField>
          )}
        </form.Field>

        {/* Actual Hours */}
        <form.Field name="actualHours">
          {(field) => (
            <FormField
              label={tc('actualHours')}
              error={field.state.meta.errors[0]}
            >
              <Input
                name={field.name}
                value={field.state.value}
                onChange={(e) => field.handleChange(e.target.value)}
                onBlur={field.handleBlur}
                type="number"
                step="0.5"
                placeholder="7.5"
                error={!!field.state.meta.errors.length}
              />
            </FormField>
          )}
        </form.Field>

        {/* Tags */}
        <form.Field name="tags">
          {(field) => (
            <FormField
              label={tc('tags')}
              helpText={t('tagsHelp')}
              className="md:col-span-2"
            >
              <Input
                placeholder="frontend, urgent, bug-fix"
                onChange={(e) => {
                  const tags = e.target.value
                    .split(',')
                    .map((value) => value.trim())
                    .filter(Boolean)
                  field.handleChange(tags)
                }}
                defaultValue={field.state.value.join(', ') || ''}
              />
            </FormField>
          )}
        </form.Field>
      </div>

      {/* Custom Attributes */}
      <AttributesEditor
        value={attributes}
        onChange={setAttributes}
        disabled={isSubmitting}
      />

      {/* Actions */}
      <div className="flex gap-3 justify-end pt-4 border-t">
        {onCancel && (
          <Button
            type="button"
            variant="outline"
            onClick={onCancel}
            disabled={isSubmitting}
          >
            {tc('cancel')}
          </Button>
        )}
        <Button type="submit" disabled={isSubmitting}>
          {submitLabel}
        </Button>
      </div>
    </form>
  )
}
