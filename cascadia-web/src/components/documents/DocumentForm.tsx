// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Cascadia PLM LLC

import { useForm, useStore } from '@tanstack/react-form'
import { useEffect, useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { Info } from 'lucide-react'
import { useTranslation } from 'react-i18next'
import { documentSchema } from '@cascadia/commons/items/types/document'
import { documentForm_i18n_namespace } from './DocumentForm.i18n'
import type { Document } from '@cascadia/commons/items/types/document'
import type { Design } from '@cascadia/commons/types/design'
import { DesignSelector } from '@/components/versioning/DesignSelector'
import { DesignPhaseIndicator } from '@/components/versioning/DesignPhaseIndicator'
import { BranchSelector } from '@/components/versioning/BranchSelector'
import { AttributesEditor } from '@/components/items/AttributesEditor'
import { ItemNumberField } from '@/components/items/ItemNumberField'
import { createRequiresBranch, designStatusQuery } from '@/query'
import { zodValidator } from '@/form-validation'
import { common_i18n_namespace } from '@/i18n/common.i18n'
import { Button, FormField, Input, Textarea } from '@/components/ui'

interface DocumentFormProps {
  document?: Partial<Document>
  /** List of designs to select from */
  designs?: Array<Design>
  /** Default design ID for new documents */
  defaultDesignId?: string
  /** Called when form is submitted. Includes branchId if design is in post-release phase. */
  onSubmit: (data: Document, branchId?: string) => void | Promise<void>
  onCancel?: () => void
  isSubmitting?: boolean
}

export function DocumentForm({
  document,
  designs = [],
  defaultDesignId,
  onSubmit,
  onCancel,
  isSubmitting,
}: DocumentFormProps) {
  const { t } = useTranslation(documentForm_i18n_namespace)
  const { t: tc } = useTranslation(common_i18n_namespace)
  // Track selected design's protection status
  const [selectedBranchId, setSelectedBranchId] = useState<string | undefined>()
  const [attributes, setAttributes] = useState<Record<string, unknown>>(
    document?.attributes ?? {},
  )
  const form = useForm({
    defaultValues: {
      itemType: 'Document' as const,
      designId: document?.designId || defaultDesignId || '',
      itemNumber: '',
      name: '',
      description: '',
      fileName: '',
      mimeType: '',
      fileSize: undefined as number | undefined,
      storagePath: '',
      ...document,
    },
    validators: {
      onSubmit: zodValidator(documentSchema),
    },
    onSubmit: async ({ value }) => {
      const submissionData = {
        ...value,
        attributes,
      } as Document
      // Pass branchId if product is in post-release phase
      await onSubmit(submissionData, selectedBranchId)
    },
  })

  // Watch for design changes and fetch status
  const currentDesignId = useStore(form.store, (state) => state.values.designId)

  const { data: designStatus = null, isFetching: loadingStatus } = useQuery(
    designStatusQuery(currentDesignId, Boolean(currentDesignId)),
  )

  // A different design means a different set of branches, so the pick the
  // user made against the previous one no longer means anything.
  useEffect(() => {
    setSelectedBranchId(undefined)
  }, [currentDesignId])

  // Whether main takes the new item directly. Under change control a branch
  // is required — unless the program's scope protects only released items, in
  // which case a new draft may still go on main. Otherwise a branch is
  // optional (for private work).
  const showBranchSelector = currentDesignId && !document?.id
  const branchRequired = createRequiresBranch(designStatus)

  let submitLabel: string = t('createDocument')
  if (isSubmitting) submitLabel = tc('saving')
  else if (document?.id) submitLabel = t('updateDocument')

  return (
    <form
      onSubmit={(e) => {
        e.preventDefault()
        e.stopPropagation()
        form.handleSubmit()
      }}
      className="space-y-6"
      data-testid="document-form"
    >
      <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
        {/* Design - Required for versioning */}
        <form.Field name="designId">
          {(field) => (
            <FormField
              label={tc('design')}
              required
              error={field.state.meta.errors[0]}
              helpText={t('designHelp')}
              className="md:col-span-2"
            >
              <div className="flex items-center gap-4">
                <DesignSelector
                  designs={designs}
                  value={field.state.value}
                  onChange={(value) => field.handleChange(value)}
                  required
                  disabled={!!document?.id}
                />
                {field.state.value && !loadingStatus && designStatus && (
                  <DesignPhaseIndicator
                    designId={field.state.value}
                    status={designStatus}
                  />
                )}
              </div>
            </FormField>
          )}
        </form.Field>

        {/* Branch Selection - Available for new items in both phases */}
        {showBranchSelector && (
          <FormField
            label={tc('targetBranch')}
            required={branchRequired}
            error={
              branchRequired && !selectedBranchId
                ? t('branchRequiredError')
                : undefined
            }
            helpText={
              branchRequired ? t('branchRequiredHelp') : t('branchOptionalHelp')
            }
            className="md:col-span-2"
          >
            <BranchSelector
              designId={currentDesignId}
              value={selectedBranchId}
              onChange={setSelectedBranchId}
              showMainOption={!branchRequired}
              placeholder={
                branchRequired ? tc('selectBranch') : t('mainBranchDefault')
              }
            />
            {branchRequired && (
              <div className="flex items-start gap-2 mt-2 p-3 bg-accent-soft text-accent-fg text-sm rounded-md">
                <Info className="h-4 w-4 mt-0.5 flex-shrink-0" />
                <span>{t('branchRequiredNotice')}</span>
              </div>
            )}
            {!branchRequired && !selectedBranchId && (
              <div className="flex items-start gap-2 mt-2 p-3 bg-surface-muted text-fg-secondary text-sm rounded-md">
                <Info className="h-4 w-4 mt-0.5 flex-shrink-0" />
                <span>{t('branchOptionalNotice')}</span>
              </div>
            )}
          </FormField>
        )}

        {/* Item Number */}
        <form.Field name="itemNumber">
          {(field) => (
            <ItemNumberField
              itemType="Document"
              name={field.name}
              value={field.state.value}
              onChange={field.handleChange}
              onBlur={field.handleBlur}
              error={field.state.meta.errors[0]}
              data-testid="document-item-number"
            />
          )}
        </form.Field>

        {/* Name */}
        <form.Field name="name">
          {(field) => (
            <FormField
              label={tc('name')}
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
                data-testid="document-name"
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

        {/* File Name */}
        <form.Field name="fileName">
          {(field) => (
            <FormField
              label={tc('fileName')}
              error={field.state.meta.errors[0]}
            >
              <Input
                name={field.name}
                value={field.state.value}
                onChange={(e) => field.handleChange(e.target.value)}
                onBlur={field.handleBlur}
                placeholder="specification.pdf"
                error={!!field.state.meta.errors.length}
              />
            </FormField>
          )}
        </form.Field>

        {/* MIME Type */}
        <form.Field name="mimeType">
          {(field) => (
            <FormField
              label={tc('mimeType')}
              error={field.state.meta.errors[0]}
            >
              <Input
                name={field.name}
                value={field.state.value}
                onChange={(e) => field.handleChange(e.target.value)}
                onBlur={field.handleBlur}
                placeholder="application/pdf"
                error={!!field.state.meta.errors.length}
              />
            </FormField>
          )}
        </form.Field>

        {/* File Size */}
        <form.Field name="fileSize">
          {(field) => (
            <FormField
              label={t('fileSizeBytes')}
              error={field.state.meta.errors[0]}
            >
              <Input
                name={field.name}
                value={field.state.value ?? ''}
                onChange={(e) => {
                  const value = e.target.value
                  field.handleChange(value ? parseInt(value, 10) : undefined)
                }}
                onBlur={field.handleBlur}
                type="number"
                placeholder="1024000"
                error={!!field.state.meta.errors.length}
              />
            </FormField>
          )}
        </form.Field>

        {/* Storage Path */}
        <form.Field name="storagePath">
          {(field) => (
            <FormField
              label={tc('storagePath')}
              error={field.state.meta.errors[0]}
            >
              <Input
                name={field.name}
                value={field.state.value}
                onChange={(e) => field.handleChange(e.target.value)}
                onBlur={field.handleBlur}
                placeholder="/vault/documents/spec.pdf"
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

      {/* Form Actions */}
      <div className="flex justify-end gap-3 pt-4 border-t">
        {onCancel && (
          <Button
            type="button"
            variant="outline"
            onClick={onCancel}
            disabled={isSubmitting}
            data-testid="document-cancel"
          >
            {tc('cancel')}
          </Button>
        )}
        <Button
          type="submit"
          disabled={isSubmitting || (branchRequired && !selectedBranchId)}
          data-testid="document-submit"
        >
          {submitLabel}
        </Button>
      </div>
    </form>
  )
}
