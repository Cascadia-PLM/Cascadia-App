// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Cascadia PLM LLC

import { forwardRef, useEffect, useImperativeHandle, useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { Tags } from 'lucide-react'
import { useTranslation } from 'react-i18next'
import { designDetailsSection_i18n_namespace } from './DesignDetailsSection.i18n'
import type { Design } from '@cascadia/commons/types/design'
import type { Program } from '@cascadia/commons/types/program'
import { common_i18n_namespace } from '@/i18n/common.i18n'
import { apiFetch } from '@/api/client'
import { designFamiliesQuery, lifecycleListQuery } from '@/query'
import { useErrorHandler } from '@/hooks/useErrorHandler'
import { usePermission } from '@/hooks/usePermissions'
import {
  Badge,
  Card,
  CardContent,
  CardHeader,
  CardTitle,
  Collapsible,
  CollapsibleContent,
  CollapsibleTrigger,
  FieldList,
  LoadingSpinner,
} from '@/components/ui'
import {
  ViewEditNumber,
  ViewEditSelect,
  ViewEditTextarea,
} from '@/components/ui/view-edit-field'
import {
  AttributesEditor,
  formatAttributeValue,
} from '@/components/items/AttributesEditor'

interface DesignWithDetails extends Design {
  program?: Program | null
  parentDesign?: { id: string; code: string; name: string } | null
}

export interface DesignDetailsSectionHandle {
  save: () => Promise<void>
}

interface DesignDetailsSectionProps {
  design: DesignWithDetails
  programs: Array<Program>
  isEditing: boolean
  onEditEnd: () => void
  onUpdate: () => void
}

export const DesignDetailsSection = forwardRef<
  DesignDetailsSectionHandle,
  DesignDetailsSectionProps
>(function DesignDetailsSection(
  { design, programs, isEditing, onEditEnd, onUpdate },
  ref,
) {
  const { t } = useTranslation(designDetailsSection_i18n_namespace)
  const { t: tc } = useTranslation(common_i18n_namespace)
  const { handleError, showSuccess } = useErrorHandler()

  // Local edit state
  const [editValues, setEditValues] = useState({
    description: design.description || '',
    programId: design.programId || '',
    parentDesignId: design.parentDesignId || '',
    plannedQuantity: design.plannedQuantity?.toString() || '',
    ecoWorkflowDefinitionId: design.workflowPolicies?.ECO || '',
    ecnWorkflowDefinitionId: design.workflowPolicies?.ECN || '',
    mcoWorkflowDefinitionId: design.workflowPolicies?.MCO || '',
    deviationWorkflowDefinitionId: design.workflowPolicies?.Deviation || '',
    xcoWorkflowDefinitionId: design.workflowPolicies?.XCO || '',
  })
  const [attributes, setAttributes] = useState<Record<string, unknown>>(
    design.attributes || {},
  )

  const updateField = (field: keyof typeof editValues, value: string) => {
    setEditValues((prev) => ({ ...prev, [field]: value }))
  }

  // Reset edit state when entering edit mode or design changes
  useEffect(() => {
    if (isEditing) {
      setEditValues({
        description: design.description || '',
        programId: design.programId || '',
        parentDesignId: design.parentDesignId || '',
        plannedQuantity: design.plannedQuantity?.toString() || '',
        ecoWorkflowDefinitionId: design.workflowPolicies?.ECO || '',
        ecnWorkflowDefinitionId: design.workflowPolicies?.ECN || '',
        mcoWorkflowDefinitionId: design.workflowPolicies?.MCO || '',
        deviationWorkflowDefinitionId: design.workflowPolicies?.Deviation || '',
        xcoWorkflowDefinitionId: design.workflowPolicies?.XCO || '',
      })
      setAttributes(design.attributes || {})
    }
  }, [isEditing, design])

  // The families this design could be moved under, only while editing. A
  // design is never its own parent.
  const { data: allFamilies = [], isFetching: loadingFamilies } = useQuery({
    ...designFamiliesQuery(editValues.programId || undefined),
    enabled: isEditing,
  })
  const families = allFamilies.filter((f) => f.id !== design.id)

  const { data: workflows = [] } = useQuery(lifecycleListQuery())
  const drivingWorkflows = workflows
    .filter((workflow) => workflow.lifecycleType === 'Driving')
    .sort((left, right) => left.name.localeCompare(right.name))
  const workflowOptions = [
    { value: 'default', label: t('useDefault') },
    ...drivingWorkflows.map((workflow) => ({
      value: workflow.id,
      label: workflow.name,
    })),
  ]

  // Expose save to parent via ref
  useImperativeHandle(
    ref,
    () => ({
      async save() {
        try {
          await apiFetch(`/api/v1/designs/${design.id}`, {
            method: 'PUT',
            body: JSON.stringify({
              description: editValues.description || null,
              programId:
                editValues.programId && editValues.programId !== 'none'
                  ? editValues.programId
                  : null,
              parentDesignId:
                editValues.parentDesignId &&
                editValues.parentDesignId !== 'none'
                  ? editValues.parentDesignId
                  : null,
              plannedQuantity: editValues.plannedQuantity
                ? parseInt(editValues.plannedQuantity, 10)
                : null,
              workflowPolicies: workflowFields.reduce<
                Record<string, string | null>
              >((policies, workflowField) => {
                policies[workflowField.changeType] =
                  editValues[workflowField.key] || null
                return policies
              }, {}),
              attributes,
            }),
          })
          showSuccess(t('updatedTitle'), t('updatedDescription'))
          onEditEnd()
          onUpdate()
        } catch (error) {
          handleError(error, { title: t('updateFailed') })
          throw error
        }
      },
    }),
    [
      editValues,
      attributes,
      design.id,
      onEditEnd,
      onUpdate,
      handleError,
      showSuccess,
      t,
    ],
  )

  // Don't show parent family selector for family or library types
  const showParentSelector =
    design.designType !== 'Family' && design.designType !== 'Library'
  // Workflow configuration, offered only to a workflow manager (the server
  // enforces the same permission; this keeps the form from offering a change
  // that would be refused).
  const { allowed: canManageWorkflows } = usePermission('lifecycles', 'manage')
  const showWorkflowSelectors =
    design.designType !== 'Family' && canManageWorkflows
  const workflowFields = [
    {
      key: 'ecoWorkflowDefinitionId',
      changeType: 'ECO',
      label: t('ecoWorkflow'),
    },
    {
      key: 'ecnWorkflowDefinitionId',
      changeType: 'ECN',
      label: t('ecnWorkflow'),
    },
    {
      key: 'mcoWorkflowDefinitionId',
      changeType: 'MCO',
      label: t('mcoWorkflow'),
    },
    {
      key: 'deviationWorkflowDefinitionId',
      changeType: 'Deviation',
      label: t('deviationWorkflow'),
    },
    {
      key: 'xcoWorkflowDefinitionId',
      changeType: 'XCO',
      label: t('xcoWorkflow'),
    },
  ] as const

  const attributeCount = Object.keys(design.attributes || {}).length

  // Build program select options. A design in no program is open to every
  // user, so taking one out of its program is an administrator's choice; the
  // server refuses it to anybody else.
  const { allowed: canManageSystem } = usePermission('system', 'manage')
  const programOptions = [
    ...(canManageSystem || !design.programId
      ? [{ value: 'none', label: t('noProgram') }]
      : []),
    ...programs.map((p) => ({ value: p.id, label: `${p.code} - ${p.name}` })),
  ]

  // Build family select options — include current parentDesign so view mode can display it
  const familyEntries = isEditing
    ? families.map((f) => ({ value: f.id, label: `${f.code} - ${f.name}` }))
    : design.parentDesign
      ? [
          {
            value: design.parentDesign.id,
            label: `${design.parentDesign.code} - ${design.parentDesign.name}`,
          },
        ]
      : []
  const familyOptions = [
    { value: 'none', label: t('noFamily') },
    ...familyEntries,
  ]

  // While reading, a design with no workflow of its own gets one line rather
  // than a box of five "Use default" fields.
  const hasWorkflowOverride = workflowFields.some((field) =>
    Boolean(design.workflowPolicies?.[field.changeType]),
  )

  return (
    <div className="grid grid-cols-1 gap-4 lg:grid-cols-[minmax(0,1fr)_20rem]">
      {/* Main content */}
      <div className="min-w-0">
        <Card>
          <CardContent className="pt-4">
            <FieldList className="grid grid-cols-1 md:grid-cols-2 gap-4">
              {/* Description */}
              <ViewEditTextarea
                label={tc('description')}
                value={isEditing ? editValues.description : design.description}
                onChange={(v) => updateField('description', v)}
                isEditing={isEditing}
                placeholder={t('descriptionPlaceholder')}
                emptyText={t('noDescription')}
                rows={2}
                className="md:col-span-2"
              />

              {/* Program */}
              <ViewEditSelect
                label={t('program')}
                value={
                  isEditing
                    ? editValues.programId || 'none'
                    : design.programId || ''
                }
                onChange={(v) => updateField('programId', v)}
                isEditing={isEditing}
                options={programOptions}
                emptyText={t('noProgramLower')}
              />

              {/* Planned Quantity */}
              <ViewEditNumber
                label={t('plannedQuantity')}
                value={
                  isEditing
                    ? editValues.plannedQuantity
                    : design.plannedQuantity
                }
                onChange={(v) => updateField('plannedQuantity', v)}
                isEditing={isEditing}
                unit={t('units')}
                placeholder="100"
                emptyText={t('notSet')}
                min={1}
              />

              {/* Parent Family (only for design type) */}
              {showParentSelector && (
                <ViewEditSelect
                  label={t('parentFamily')}
                  value={
                    isEditing
                      ? editValues.parentDesignId || 'none'
                      : design.parentDesignId || ''
                  }
                  onChange={(v) => updateField('parentDesignId', v)}
                  isEditing={isEditing}
                  options={familyOptions}
                  emptyText={t('noFamilyLower')}
                  adornment={
                    isEditing && loadingFamilies ? (
                      <LoadingSpinner size="sm" />
                    ) : undefined
                  }
                />
              )}

              {showWorkflowSelectors && !isEditing && !hasWorkflowOverride && (
                <div className="md:col-span-2 text-sm">
                  <dt className="text-fg-muted">{t('changeOrderWorkflows')}</dt>
                  <dd className="text-fg">{t('allDefault')}</dd>
                </div>
              )}

              {showWorkflowSelectors && (isEditing || hasWorkflowOverride) && (
                <div className="md:col-span-2 rounded-md border border-border p-3">
                  <dt className="text-sm font-semibold text-fg">
                    {t('changeOrderWorkflows')}
                  </dt>
                  <dd className="space-y-3">
                    <p className="text-xs text-fg-muted">{t('workflowHelp')}</p>
                    <FieldList className="grid grid-cols-1 md:grid-cols-2 gap-4">
                      {workflowFields.map((workflowField) => (
                        <ViewEditSelect
                          key={workflowField.key}
                          label={workflowField.label}
                          value={
                            (isEditing
                              ? editValues[workflowField.key]
                              : design.workflowPolicies?.[
                                  workflowField.changeType
                                ]) || 'default'
                          }
                          onChange={(value) =>
                            updateField(
                              workflowField.key,
                              value === 'default' ? '' : value,
                            )
                          }
                          isEditing={isEditing}
                          options={workflowOptions}
                          emptyText={t('useDefault')}
                        />
                      ))}
                    </FieldList>
                  </dd>
                </div>
              )}
            </FieldList>
          </CardContent>
        </Card>
      </div>

      {/* Sidebar - Right column */}
      <div className="space-y-4">
        {isEditing ? (
          /* Edit mode: AttributesEditor has its own collapsible header;
             wrap in Card and suppress its inner border to match view-mode styling */
          <Card>
            <AttributesEditor
              value={attributes}
              onChange={setAttributes}
              className="border-0 rounded-none"
            />
          </Card>
        ) : (
          /* View mode: Card with collapsible */
          <Card>
            <Collapsible defaultOpen={attributeCount > 0}>
              <CardHeader className="pb-3">
                <CollapsibleTrigger className="hover:opacity-70">
                  <div className="flex items-center gap-2">
                    <Tags className="h-4 w-4 text-fg-subtle" />
                    <CardTitle>{tc('customAttributes')}</CardTitle>
                    {attributeCount > 0 && (
                      <Badge variant="secondary">{attributeCount}</Badge>
                    )}
                  </div>
                </CollapsibleTrigger>
              </CardHeader>
              <CollapsibleContent>
                <CardContent className="pt-0">
                  {attributeCount > 0 ? (
                    <FieldList className="divide-y divide-border">
                      {Object.entries(design.attributes || {}).map(
                        ([key, value]) => (
                          <div
                            key={key}
                            className="grid grid-cols-[6.5rem_minmax(0,1fr)] gap-2 py-1.5 text-sm"
                          >
                            <dt className="text-fg-muted">{key}</dt>
                            <dd className="min-w-0 break-words text-fg">
                              {formatAttributeValue(value) || '-'}
                            </dd>
                          </div>
                        ),
                      )}
                    </FieldList>
                  ) : (
                    <p className="text-sm text-fg-muted">
                      {tc('noCustomAttributes')}
                    </p>
                  )}
                </CardContent>
              </CollapsibleContent>
            </Collapsible>
          </Card>
        )}
      </div>
    </div>
  )
})
