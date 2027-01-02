// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Cascadia PLM LLC

import { useEffect } from 'react'
import { useForm, useStore } from '@tanstack/react-form'
import { useQuery } from '@tanstack/react-query'
import { useTranslation } from 'react-i18next'
import { z } from 'zod'
import { designForm_i18n_namespace } from './DesignForm.i18n'
import type { CreateDesignInput, Design } from '@cascadia/commons/types/design'
import type { Program } from '@cascadia/commons/types/program'
import { common_i18n_namespace } from '@/i18n/common.i18n'
import { zodValidator } from '@/form-validation'
import { usePermission } from '@/hooks/usePermissions'
import { designFamiliesQuery, lifecycleListQuery } from '@/query'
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

function makeDesignFormSchema(t: (key: string) => string) {
  return z.object({
    name: z.string().min(1, t('nameRequired')).max(200),
    code: z
      .string()
      .min(1, t('codeRequired'))
      .max(50)
      .regex(/^[A-Z0-9-]+$/, t('codeFormat')),
    description: z.string().optional(),
    designType: z.enum(['Engineering', 'Library', 'Family']).optional(),
    programId: z
      .string()
      .transform((val) => (val === '' ? null : val))
      .nullable()
      .refine(
        (val) => val === null || z.string().uuid().safeParse(val).success,
        t('invalidProgram'),
      ),
    parentDesignId: z
      .string()
      .transform((val) => (val === '' || val === 'none' ? null : val))
      .nullable()
      .refine(
        (val) => val === null || z.string().uuid().safeParse(val).success,
        t('invalidFamily'),
      ),
    plannedQuantity: z
      .string()
      .transform((val) => (val === '' ? null : parseInt(val, 10)))
      .nullable()
      .refine(
        (val) => val === null || (Number.isInteger(val) && val > 0),
        t('positiveInteger'),
      ),
    ecoWorkflowDefinitionId: z.string().optional().nullable(),
    ecnWorkflowDefinitionId: z.string().optional().nullable(),
    mcoWorkflowDefinitionId: z.string().optional().nullable(),
    deviationWorkflowDefinitionId: z.string().optional().nullable(),
    xcoWorkflowDefinitionId: z.string().optional().nullable(),
  })
}

interface DesignFormProps {
  design?: Partial<Design>
  programs?: Array<Program>
  defaultProgramId?: string
  onSubmit: (data: CreateDesignInput) => void | Promise<void>
  onCancel?: () => void
  isSubmitting?: boolean
}

export function DesignForm({
  design,
  programs = [],
  defaultProgramId,
  onSubmit,
  onCancel,
  isSubmitting,
}: DesignFormProps) {
  const { t } = useTranslation(designForm_i18n_namespace)
  const { t: tc } = useTranslation(common_i18n_namespace)
  const designFormSchema = makeDesignFormSchema((key) => t(key as never))
  const form = useForm({
    defaultValues: {
      name: design?.name || '',
      code: design?.code || '',
      description: design?.description || '',
      designType:
        (design?.designType as
          'Engineering' | 'Library' | 'Family' | undefined) ?? 'Engineering',
      programId: design?.programId || defaultProgramId || '',
      parentDesignId: design?.parentDesignId || '',
      plannedQuantity: design?.plannedQuantity?.toString() || '',
      ecoWorkflowDefinitionId: design?.workflowPolicies?.ECO || '',
      ecnWorkflowDefinitionId: design?.workflowPolicies?.ECN || '',
      mcoWorkflowDefinitionId: design?.workflowPolicies?.MCO || '',
      deviationWorkflowDefinitionId: design?.workflowPolicies?.Deviation || '',
      xcoWorkflowDefinitionId: design?.workflowPolicies?.XCO || '',
    },
    validators: {
      onSubmit: zodValidator(designFormSchema),
    },
    onSubmit: async ({ value }) => {
      // Form stores values as strings; convert for submission
      const submissionData: CreateDesignInput = {
        name: value.name,
        code: value.code.toUpperCase(),
        description: value.description || undefined,
        // Fixed at creation (the select is disabled when editing), and the
        // update endpoint rejects it — so an edit does not send it.
        designType: design?.id ? undefined : value.designType,
        programId: value.programId || null,
        parentDesignId: value.parentDesignId || null,
        plannedQuantity: value.plannedQuantity
          ? parseInt(value.plannedQuantity, 10)
          : undefined,
        // The wire shape is one changeType -> workflow map (the DB stores a
        // row per type); the five selects stay as the form's own state.
        workflowPolicies: {
          ECO: value.ecoWorkflowDefinitionId || null,
          ECN: value.ecnWorkflowDefinitionId || null,
          MCO: value.mcoWorkflowDefinitionId || null,
          Deviation: value.deviationWorkflowDefinitionId || null,
          XCO: value.xcoWorkflowDefinitionId || null,
        },
      }
      await onSubmit(submissionData)
    },
  })

  // Watch programId and designType to fetch families
  const programId = useStore(form.store, (state) => state.values.programId)
  const designType = useStore(form.store, (state) => state.values.designType)

  // Available families for the selected program. Cached and shared, so
  // creating a Family design refreshes this picker everywhere it is open.
  const { data: families = [], isLoading: loadingFamilies } = useQuery(
    designFamiliesQuery(programId || undefined),
  )
  const { data: workflows = [] } = useQuery(lifecycleListQuery())
  const drivingWorkflows = workflows
    .filter((workflow) => workflow.lifecycleType === 'Driving')
    .sort((left, right) => left.name.localeCompare(right.name))

  // Clear parentDesignId when changing to family type
  useEffect(() => {
    if (designType === 'Family') {
      form.setFieldValue('parentDesignId', '')
    }
  }, [designType, form])

  const isEditMode = !!design?.id
  const showParentSelector = designType !== 'Family' && designType !== 'Library'
  // Which workflow a design's change orders run is workflow configuration: only
  // offer the selectors to someone who could also edit the workflows themselves.
  const { allowed: canManageWorkflows } = usePermission('lifecycles', 'manage')
  const showWorkflowSelectors = designType !== 'Family' && canManageWorkflows
  // Who may leave a design in no program: whoever may create designs at large,
  // and, for one that is in a program, an administrator. The server decides;
  // this keeps the form from offering what it would refuse.
  const { allowed: canCreateDesigns } = usePermission('designs', 'create')
  const { allowed: canManageSystem } = usePermission('system', 'manage')
  const offersNoProgram = design?.id
    ? canManageSystem || !design.programId
    : canCreateDesigns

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
        {/* Name */}
        <form.Field name="name">
          {(field) => (
            <FormField
              label={t('designName')}
              required
              error={field.state.meta.errors[0]}
              className="md:col-span-2"
            >
              <Input
                name={field.name}
                value={field.state.value}
                onChange={(e) => field.handleChange(e.target.value)}
                onBlur={field.handleBlur}
                placeholder={t('designNamePlaceholder')}
                error={!!field.state.meta.errors.length}
              />
            </FormField>
          )}
        </form.Field>

        {/* Code */}
        <form.Field name="code">
          {(field) => (
            <FormField
              label={t('designCode')}
              required
              error={field.state.meta.errors[0]}
              helpText={t('designCodeHelp')}
            >
              <Input
                name={field.name}
                value={field.state.value}
                onChange={(e) =>
                  field.handleChange(e.target.value.toUpperCase())
                }
                onBlur={field.handleBlur}
                placeholder="UAV-T1"
                error={!!field.state.meta.errors.length}
              />
            </FormField>
          )}
        </form.Field>

        {/* Design Type */}
        <form.Field name="designType">
          {(field) => (
            <FormField
              label={tc('type')}
              error={field.state.meta.errors[0]}
              helpText={
                field.state.value === 'Family' ? t('familyHelp') : undefined
              }
            >
              <Select
                value={field.state.value}
                onValueChange={(value) =>
                  field.handleChange(
                    value as 'Engineering' | 'Library' | 'Family',
                  )
                }
                disabled={isEditMode}
              >
                <SelectTrigger>
                  <SelectValue placeholder={t('selectType')} />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="Engineering">
                    {tc('designTypeEngineering')}
                  </SelectItem>
                  <SelectItem value="Family">{tc('designFamily')}</SelectItem>
                  <SelectItem value="Library">{tc('designLibrary')}</SelectItem>
                </SelectContent>
              </Select>
            </FormField>
          )}
        </form.Field>

        {/* Program */}
        <form.Field
          name="programId"
          validators={{
            onSubmit: ({ value }) =>
              value || offersNoProgram ? undefined : 'Choose a program',
          }}
        >
          {(field) => (
            <FormField
              label={t('program')}
              required={!offersNoProgram}
              error={field.state.meta.errors[0]}
              helpText={
                offersNoProgram ? t('programHelp') : t('programHelpRequired')
              }
            >
              <Select
                value={field.state.value || (offersNoProgram ? 'none' : '')}
                onValueChange={(value) =>
                  field.handleChange(value === 'none' ? '' : value)
                }
              >
                <SelectTrigger>
                  <SelectValue placeholder={t('selectProgram')} />
                </SelectTrigger>
                <SelectContent>
                  {offersNoProgram && (
                    <SelectItem value="none">{t('noProgram')}</SelectItem>
                  )}
                  {programs.map((program) => (
                    <SelectItem key={program.id} value={program.id}>
                      {program.code} - {program.name}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </FormField>
          )}
        </form.Field>

        {/* Parent Family (only for design type) */}
        {showParentSelector && (
          <form.Field name="parentDesignId">
            {(field) => (
              <FormField
                label={t('parentFamily')}
                error={field.state.meta.errors[0]}
                helpText={t('parentFamilyHelp')}
              >
                <Select
                  value={field.state.value || 'none'}
                  onValueChange={(value) =>
                    field.handleChange(value === 'none' ? '' : value)
                  }
                  disabled={loadingFamilies}
                >
                  <SelectTrigger>
                    <SelectValue
                      placeholder={
                        loadingFamilies
                          ? t('loadingFamilies')
                          : t('selectFamily')
                      }
                    />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="none">{t('noFamily')}</SelectItem>
                    {families.map((family) => (
                      <SelectItem key={family.id} value={family.id}>
                        {family.code} - {family.name}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </FormField>
            )}
          </form.Field>
        )}

        {/* Planned Quantity */}
        <form.Field name="plannedQuantity">
          {(field) => (
            <FormField
              label={t('plannedQuantity')}
              error={field.state.meta.errors[0]}
              helpText={t('plannedQuantityHelp')}
            >
              <Input
                name={field.name}
                type="number"
                value={field.state.value}
                onChange={(e) => field.handleChange(e.target.value)}
                onBlur={field.handleBlur}
                placeholder="100"
                error={!!field.state.meta.errors.length}
              />
            </FormField>
          )}
        </form.Field>

        {showWorkflowSelectors && (
          <div className="md:col-span-2 space-y-3 rounded-lg border border-border p-4">
            <div>
              <h3 className="text-sm font-semibold text-fg">
                {t('workflows')}
              </h3>
              <p className="text-sm text-fg-muted">{t('workflowsHelp')}</p>
            </div>
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              {(
                [
                  ['ecoWorkflowDefinitionId', t('ecoWorkflow')],
                  ['ecnWorkflowDefinitionId', t('ecnWorkflow')],
                  ['mcoWorkflowDefinitionId', t('mcoWorkflow')],
                  ['deviationWorkflowDefinitionId', t('deviationWorkflow')],
                  ['xcoWorkflowDefinitionId', t('xcoWorkflow')],
                ] as const
              ).map(([fieldName, label]) => (
                <form.Field key={fieldName} name={fieldName}>
                  {(field) => (
                    <FormField label={label}>
                      <Select
                        value={field.state.value || 'default'}
                        onValueChange={(value) =>
                          field.handleChange(value === 'default' ? '' : value)
                        }
                      >
                        <SelectTrigger>
                          <SelectValue placeholder={t('useDefault')} />
                        </SelectTrigger>
                        <SelectContent>
                          <SelectItem value="default">
                            {t('useDefault')}
                          </SelectItem>
                          {drivingWorkflows.map((workflow) => (
                            <SelectItem key={workflow.id} value={workflow.id}>
                              {workflow.name}
                            </SelectItem>
                          ))}
                        </SelectContent>
                      </Select>
                    </FormField>
                  )}
                </form.Field>
              ))}
            </div>
          </div>
        )}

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
                rows={3}
                error={!!field.state.meta.errors.length}
              />
            </FormField>
          )}
        </form.Field>
      </div>

      {/* Form Actions */}
      <div className="flex justify-end gap-3 pt-4 border-t">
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
          {isSubmitting
            ? tc('saving')
            : design?.id
              ? t('updateDesign')
              : t('createDesign')}
        </Button>
      </div>
    </form>
  )
}
