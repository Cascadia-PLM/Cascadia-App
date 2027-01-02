// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Cascadia PLM LLC

import { useForm } from '@tanstack/react-form'
import { useState } from 'react'
import { useTranslation } from 'react-i18next'
import { issueSchema } from '@cascadia/commons/items/types/issue'
import { issueForm_i18n_namespace } from './IssueForm.i18n'
import type { Issue } from '@cascadia/commons/items/types/issue'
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

interface IssueFormProps {
  issue?: Partial<Issue>
  onSubmit: (data: Issue) => void | Promise<void>
  onCancel?: () => void
  isSubmitting?: boolean
}

export function IssueForm({
  issue,
  onSubmit,
  onCancel,
  isSubmitting,
}: IssueFormProps) {
  const { t } = useTranslation(issueForm_i18n_namespace)
  const { t: tc } = useTranslation(common_i18n_namespace)
  const [attributes, setAttributes] = useState<Record<string, unknown>>(
    issue?.attributes ?? {},
  )
  const form = useForm({
    defaultValues: {
      itemType: 'Issue' as const,
      state: 'Open',
      severity: 'Medium' as const,
      priority: 'Medium' as const,
      itemNumber: '',
      name: '',
      description: '',
      category: undefined as string | undefined,
      assignedTo: '',
      resolution: '',
      rootCause: '',
      programId: '',
      ...issue,
    },
    validators: {
      onSubmit: zodValidator(issueSchema),
    },
    onSubmit: async ({ value }) => {
      const submissionData = {
        ...value,
        attributes,
      } as Issue
      await onSubmit(submissionData)
    },
  })

  let submitLabel: string = t('createIssue')
  if (isSubmitting) submitLabel = tc('saving')
  else if (issue?.id) submitLabel = t('updateIssue')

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
              itemType="Issue"
              label={tc('issueNumber')}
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
              label={tc('issueTitle')}
              error={field.state.meta.errors[0]}
              className="md:col-span-2"
            >
              <Input
                name={field.name}
                value={field.state.value}
                onChange={(e) => field.handleChange(e.target.value)}
                onBlur={field.handleBlur}
                placeholder={t('titlePlaceholder')}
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

        {/* Severity */}
        <form.Field name="severity">
          {(field) => (
            <FormField
              label={tc('severity')}
              error={field.state.meta.errors[0]}
            >
              <Select
                value={field.state.value}
                onValueChange={(value) =>
                  field.handleChange(
                    value as 'Critical' | 'High' | 'Medium' | 'Low',
                  )
                }
              >
                <SelectTrigger error={!!field.state.meta.errors.length}>
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="Critical">{tc('critical')}</SelectItem>
                  <SelectItem value="High">{tc('high')}</SelectItem>
                  <SelectItem value="Medium">{tc('medium')}</SelectItem>
                  <SelectItem value="Low">{tc('low')}</SelectItem>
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
                    value as 'Critical' | 'High' | 'Medium' | 'Low',
                  )
                }
              >
                <SelectTrigger error={!!field.state.meta.errors.length}>
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="Critical">{tc('critical')}</SelectItem>
                  <SelectItem value="High">{tc('high')}</SelectItem>
                  <SelectItem value="Medium">{tc('medium')}</SelectItem>
                  <SelectItem value="Low">{tc('low')}</SelectItem>
                </SelectContent>
              </Select>
            </FormField>
          )}
        </form.Field>

        {/* Category */}
        <form.Field name="category">
          {(field) => (
            <FormField
              label={tc('category')}
              error={field.state.meta.errors[0]}
            >
              <Select
                value={field.state.value || ''}
                onValueChange={(value) =>
                  field.handleChange(value || undefined)
                }
              >
                <SelectTrigger error={!!field.state.meta.errors.length}>
                  <SelectValue placeholder={t('selectCategory')} />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="Design">{t('categoryDesign')}</SelectItem>
                  <SelectItem value="Manufacturing">
                    {tc('manufacturing')}
                  </SelectItem>
                  <SelectItem value="Quality">
                    {t('categoryQuality')}
                  </SelectItem>
                  <SelectItem value="Customer">
                    {t('categoryCustomer')}
                  </SelectItem>
                  <SelectItem value="Safety">{t('categorySafety')}</SelectItem>
                  <SelectItem value="Other">{tc('other')}</SelectItem>
                </SelectContent>
              </Select>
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
                  <SelectItem value="Open">{t('stateOpen')}</SelectItem>
                  <SelectItem value="InProgress">
                    {t('stateInProgress')}
                  </SelectItem>
                  <SelectItem value="Pending">{t('statePending')}</SelectItem>
                  <SelectItem value="Resolved">{t('stateResolved')}</SelectItem>
                  <SelectItem value="Verified">{t('stateVerified')}</SelectItem>
                  <SelectItem value="Closed">{t('stateClosed')}</SelectItem>
                  <SelectItem value="Cancelled">
                    {t('stateCancelled')}
                  </SelectItem>
                </SelectContent>
              </Select>
            </FormField>
          )}
        </form.Field>

        {/* Assigned To */}
        <form.Field name="assignedTo">
          {(field) => (
            <FormField
              label={tc('assignedTo')}
              error={field.state.meta.errors[0]}
              helpText={t('assignedToHelp')}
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

        {/* Root Cause */}
        <form.Field name="rootCause">
          {(field) => (
            <FormField
              label={tc('rootCause')}
              error={field.state.meta.errors[0]}
              className="md:col-span-2"
            >
              <Textarea
                name={field.name}
                value={field.state.value}
                onChange={(e) => field.handleChange(e.target.value)}
                onBlur={field.handleBlur}
                placeholder={t('rootCausePlaceholder')}
                rows={3}
                error={!!field.state.meta.errors.length}
              />
            </FormField>
          )}
        </form.Field>

        {/* Resolution */}
        <form.Field name="resolution">
          {(field) => (
            <FormField
              label={tc('resolution')}
              error={field.state.meta.errors[0]}
              className="md:col-span-2"
            >
              <Textarea
                name={field.name}
                value={field.state.value}
                onChange={(e) => field.handleChange(e.target.value)}
                onBlur={field.handleBlur}
                placeholder={t('resolutionPlaceholder')}
                rows={3}
                error={!!field.state.meta.errors.length}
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
