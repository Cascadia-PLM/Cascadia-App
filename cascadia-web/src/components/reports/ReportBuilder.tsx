// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Cascadia PLM LLC

import { useState } from 'react'
import { useForm } from '@tanstack/react-form'
import { useTranslation } from 'react-i18next'
import { ChevronDown, ChevronUp, Plus, Trash2 } from 'lucide-react'
import {
  filterOperators,
  formatTypes,
  reportSchema,
} from '@cascadia/commons/reports/types'
import { reportBuilder_i18n_namespace } from './ReportBuilder.i18n'
import type {
  FieldDefinition,
  FilterOperator,
  FormatType,
  ReportColumn,
  ReportCreateInput,
  ReportFilter,
  ReportSort,
} from '@cascadia/commons/reports/types'
import { useEnabledItemTypeOptions } from '@/hooks/useFeatureModules'
import {
  Button,
  Card,
  FormField,
  Input,
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
  Textarea,
} from '@/components/ui'
import { common_i18n_namespace } from '@/i18n/common.i18n'

interface ReportBuilderProps {
  initialData?: Partial<ReportCreateInput>
  onSubmit: (data: ReportCreateInput) => void | Promise<void>
  onCancel?: () => void
  isSubmitting?: boolean
}

// Available item types
const itemTypes = [
  { value: 'Part', label: 'itemTypePart' },
  { value: 'Document', label: 'itemTypeDocument' },
  { value: 'ChangeOrder', label: 'itemTypeChangeOrder' },
  { value: 'Requirement', label: 'itemTypeRequirement' },
  { value: 'Task', label: 'itemTypeTask' },
  { value: 'TestPlan', label: 'itemTypeTestPlan' },
  { value: 'TestCase', label: 'itemTypeTestCase' },
  { value: 'Issue', label: 'itemTypeIssue' },
] as const satisfies ReadonlyArray<{
  value: string
  label: keyof I18nResources['reports.reportBuilder']
}>

// Operator labels for display
type OperatorLabelKey =
  | 'equals'
  | 'notEquals'
  | 'greaterThan'
  | 'lessThan'
  | 'greaterThanOrEqual'
  | 'lessThanOrEqual'
  | 'contains'
  | 'doesNotContain'
  | 'inList'
  | 'notInList'
  | 'isEmpty'
  | 'isNotEmpty'
  | 'startsWith'
  | 'endsWith'
  | 'between'

const operatorLabels: Record<FilterOperator, OperatorLabelKey> = {
  eq: 'equals',
  ne: 'notEquals',
  gt: 'greaterThan',
  lt: 'lessThan',
  gte: 'greaterThanOrEqual',
  lte: 'lessThanOrEqual',
  like: 'contains',
  not_like: 'doesNotContain',
  in: 'inList',
  not_in: 'notInList',
  is_null: 'isEmpty',
  is_not_null: 'isNotEmpty',
  starts_with: 'startsWith',
  ends_with: 'endsWith',
  between: 'between',
}

const formatLabels: Record<
  FormatType,
  keyof I18nResources['reports.reportBuilder']
> = {
  text: 'formatText',
  number: 'formatNumber',
  currency: 'formatCurrency',
  date: 'formatDate',
  datetime: 'formatDatetime',
  boolean: 'formatBoolean',
  email: 'formatEmail',
  url: 'formatUrl',
  percentage: 'formatPercentage',
}

type BuilderFieldCommonLabelKey =
  | 'itemNumber'
  | 'revision'
  | 'name'
  | 'lifecycleState'
  | 'description'
  | 'type'
  | 'fileName'
  | 'fileSize'
  | 'mimeType'
  | 'changeType'
  | 'priority'
  | 'reasonForChange'
  | 'riskLevel'
  | 'status'
  | 'category'
  | 'dueDate'
  | 'estimatedHours'
  | 'actualHours'

type BuilderFieldLocalLabelKey =
  | 'fieldCreatedAt'
  | 'fieldModifiedAt'
  | 'fieldMaterial'
  | 'fieldWeight'
  | 'fieldCost'
  | 'fieldLeadTimeDays'

type BuilderField = Omit<FieldDefinition, 'label'> &
  (
    | {
        label: BuilderFieldCommonLabelKey
        labelIsCommon: true
      }
    | {
        label: BuilderFieldLocalLabelKey
        labelIsCommon?: false
      }
  )

// Get available fields based on item type
function getAvailableFields(itemType: string): Array<BuilderField> {
  const baseFields: Array<BuilderField> = [
    {
      path: 'itemNumber',
      label: 'itemNumber',
      labelIsCommon: true,
      type: 'string',
    },
    {
      path: 'revision',
      label: 'revision',
      labelIsCommon: true,
      type: 'string',
    },
    { path: 'name', label: 'name', labelIsCommon: true, type: 'string' },
    {
      path: 'state',
      label: 'lifecycleState',
      labelIsCommon: true,
      type: 'string',
    },
    { path: 'createdAt', label: 'fieldCreatedAt', type: 'datetime' },
    { path: 'modifiedAt', label: 'fieldModifiedAt', type: 'datetime' },
  ]

  const typeSpecificFields: Record<string, Array<BuilderField>> = {
    Part: [
      {
        path: 'parts.description',
        label: 'description',
        labelIsCommon: true,
        type: 'string',
        table: 'parts',
      },
      {
        path: 'parts.partType',
        label: 'type',
        labelIsCommon: true,
        type: 'string',
        table: 'parts',
      },
      {
        path: 'parts.material',
        label: 'fieldMaterial',
        type: 'string',
        table: 'parts',
      },
      {
        path: 'parts.weight',
        label: 'fieldWeight',
        type: 'number',
        table: 'parts',
      },
      {
        path: 'parts.cost',
        label: 'fieldCost',
        type: 'number',
        table: 'parts',
      },
      {
        path: 'parts.leadTimeDays',
        label: 'fieldLeadTimeDays',
        type: 'number',
        table: 'parts',
      },
    ],
    Document: [
      {
        path: 'documents.description',
        label: 'description',
        labelIsCommon: true,
        type: 'string',
        table: 'documents',
      },
      {
        path: 'documents.fileName',
        label: 'fileName',
        labelIsCommon: true,
        type: 'string',
        table: 'documents',
      },
      {
        path: 'documents.fileSize',
        label: 'fileSize',
        labelIsCommon: true,
        type: 'number',
        table: 'documents',
      },
      {
        path: 'documents.mimeType',
        label: 'mimeType',
        labelIsCommon: true,
        type: 'string',
        table: 'documents',
      },
    ],
    ChangeOrder: [
      {
        path: 'change_orders.changeType',
        label: 'changeType',
        labelIsCommon: true,
        type: 'string',
        table: 'change_orders',
      },
      {
        path: 'change_orders.priority',
        label: 'priority',
        labelIsCommon: true,
        type: 'string',
        table: 'change_orders',
      },
      {
        path: 'change_orders.reasonForChange',
        label: 'reasonForChange',
        labelIsCommon: true,
        type: 'string',
        table: 'change_orders',
      },
      {
        path: 'change_orders.riskLevel',
        label: 'riskLevel',
        labelIsCommon: true,
        type: 'string',
        table: 'change_orders',
      },
    ],
    Requirement: [
      {
        path: 'requirements.description',
        label: 'description',
        labelIsCommon: true,
        type: 'string',
        table: 'requirements',
      },
      {
        path: 'requirements.type',
        label: 'type',
        labelIsCommon: true,
        type: 'string',
        table: 'requirements',
      },
      {
        path: 'requirements.priority',
        label: 'priority',
        labelIsCommon: true,
        type: 'string',
        table: 'requirements',
      },
      {
        path: 'requirements.status',
        label: 'status',
        labelIsCommon: true,
        type: 'string',
        table: 'requirements',
      },
      {
        path: 'requirements.category',
        label: 'category',
        labelIsCommon: true,
        type: 'string',
        table: 'requirements',
      },
    ],
    Task: [
      {
        path: 'tasks.description',
        label: 'description',
        labelIsCommon: true,
        type: 'string',
        table: 'tasks',
      },
      {
        path: 'tasks.priority',
        label: 'priority',
        labelIsCommon: true,
        type: 'string',
        table: 'tasks',
      },
      {
        path: 'tasks.dueDate',
        label: 'dueDate',
        labelIsCommon: true,
        type: 'date',
        table: 'tasks',
      },
      {
        path: 'tasks.estimatedHours',
        label: 'estimatedHours',
        labelIsCommon: true,
        type: 'number',
        table: 'tasks',
      },
      {
        path: 'tasks.actualHours',
        label: 'actualHours',
        labelIsCommon: true,
        type: 'number',
        table: 'tasks',
      },
    ],
  }

  return [...baseFields, ...(typeSpecificFields[itemType] ?? [])]
}

// Use the imported types from reports/types.ts, with local simplified versions for form manipulation
type LocalReportColumn = {
  fieldPath: string
  label: string
  displayOrder: number
  isVisible: boolean
  formatType?: string
}

type LocalReportFilter = {
  fieldPath: string
  operator: string
  value?: string
  value2?: string
  displayOrder?: number
}

type LocalReportSort = {
  fieldPath: string
  direction: 'asc' | 'desc'
  priority: number
}

export function ReportBuilder({
  initialData,
  onSubmit,
  onCancel,
  isSubmitting,
}: ReportBuilderProps) {
  const { t } = useTranslation(reportBuilder_i18n_namespace)
  const { t: tc } = useTranslation(common_i18n_namespace)
  const [selectedItemType, setSelectedItemType] = useState(
    initialData?.itemType || 'Part',
  )
  const availableItemTypes = useEnabledItemTypeOptions(itemTypes)

  // Typed locals pin the form's field generics to the report artifact shapes.
  const defaultColumns: Array<ReportColumn> = initialData?.columns ?? [
    {
      fieldPath: 'itemNumber',
      label: tc('itemNumber'),
      displayOrder: 0,
      isVisible: true,
    },
  ]
  const defaultFilters: Array<ReportFilter> = initialData?.filters ?? []
  const defaultSorts: Array<ReportSort> = initialData?.sorts ?? []

  const form = useForm({
    defaultValues: {
      name: initialData?.name ?? '',
      description: initialData?.description ?? '',
      itemType: initialData?.itemType ?? 'Part',
      isPublic: initialData?.isPublic ?? false,
      columns: defaultColumns,
      filters: defaultFilters,
      sorts: defaultSorts,
    },
    onSubmit: async ({ value }) => {
      // Validate with Zod and then submit
      const result = reportSchema.safeParse(value)
      if (result.success) {
        await onSubmit(result.data)
      }
    },
  })

  const availableFields = getAvailableFields(selectedItemType)
  const fieldLabel = (field: BuilderField): string =>
    field.labelIsCommon ? tc(field.label) : t(field.label)

  // Column management
  const addColumn = () => {
    const columns = form.getFieldValue('columns')
    const newColumn: LocalReportColumn = {
      fieldPath: 'itemNumber',
      label: tc('itemNumber'),
      displayOrder: columns.length,
      isVisible: true,
    }
    form.setFieldValue('columns', [
      ...columns,
      newColumn,
    ] as ReportCreateInput['columns'])
  }

  const removeColumn = (index: number) => {
    const columns = form.getFieldValue('columns')
    const updated = columns
      .filter((_, i) => i !== index)
      .map((col, i) => ({ ...col, displayOrder: i }))
    form.setFieldValue('columns', updated)
  }

  const moveColumn = (index: number, direction: 'up' | 'down') => {
    const columns = form.getFieldValue('columns')
    const newColumns = [...columns]
    const newIndex = direction === 'up' ? index - 1 : index + 1
    if (newIndex < 0 || newIndex >= columns.length) return

    const current = newColumns[index]
    const target = newColumns[newIndex]
    if (!current || !target) return

    newColumns[index] = target
    newColumns[newIndex] = current

    form.setFieldValue(
      'columns',
      newColumns.map((col, i) => ({
        ...col,
        displayOrder: i,
      })),
    )
  }

  const updateColumn = (index: number, field: string, value: string) => {
    const columns = form.getFieldValue('columns')
    const updated = [...columns]
    const existing = updated[index]
    if (!existing) return
    if (field === 'fieldPath') {
      const fieldDef = availableFields.find((f) => f.path === value)
      updated[index] = {
        ...existing,
        fieldPath: value,
        label: fieldDef ? fieldLabel(fieldDef) : value,
      }
    } else {
      updated[index] = { ...existing, [field]: value }
    }
    form.setFieldValue('columns', updated)
  }

  // Filter management
  const addFilter = () => {
    const filters = form.getFieldValue('filters')
    const newFilter: LocalReportFilter = {
      fieldPath: 'itemNumber',
      operator: 'eq',
      value: '',
      displayOrder: filters.length,
    }
    form.setFieldValue('filters', [
      ...filters,
      newFilter,
    ] as ReportCreateInput['filters'])
  }

  const removeFilter = (index: number) => {
    const filters = form.getFieldValue('filters')
    const updated = filters
      .filter((_, i) => i !== index)
      .map((f, i) => ({ ...f, displayOrder: i }))
    form.setFieldValue('filters', updated)
  }

  const updateFilter = (index: number, field: string, value: string) => {
    const filters = form.getFieldValue('filters')
    const updated = [...filters]
    const existing = updated[index]
    if (!existing) return
    updated[index] = { ...existing, [field]: value }
    form.setFieldValue('filters', updated)
  }

  // Sort management
  const addSort = () => {
    const sorts = form.getFieldValue('sorts')
    const newSort: LocalReportSort = {
      fieldPath: 'itemNumber',
      direction: 'asc',
      priority: sorts.length,
    }
    form.setFieldValue('sorts', [
      ...sorts,
      newSort,
    ] as ReportCreateInput['sorts'])
  }

  const removeSort = (index: number) => {
    const sorts = form.getFieldValue('sorts')
    const updated = sorts
      .filter((_, i) => i !== index)
      .map((s, i) => ({ ...s, priority: i }))
    form.setFieldValue('sorts', updated)
  }

  const updateSort = (index: number, field: string, value: string) => {
    const sorts = form.getFieldValue('sorts')
    const updated = [...sorts]
    const existing = updated[index]
    if (!existing) return
    updated[index] = { ...existing, [field]: value }
    form.setFieldValue('sorts', updated)
  }

  const handleItemTypeChange = (value: string) => {
    setSelectedItemType(value)
    form.setFieldValue('itemType', value)
    form.setFieldValue('columns', [
      {
        fieldPath: 'itemNumber',
        label: tc('itemNumber'),
        displayOrder: 0,
        isVisible: true,
      },
    ] as ReportCreateInput['columns'])
    form.setFieldValue('filters', [] as ReportCreateInput['filters'])
    form.setFieldValue('sorts', [] as ReportCreateInput['sorts'])
  }

  let submitLabel: string = t('createReport')
  if (initialData?.name) submitLabel = t('updateReport')
  if (isSubmitting) submitLabel = tc('saving')

  return (
    <form
      onSubmit={(e) => {
        e.preventDefault()
        e.stopPropagation()
        form.handleSubmit()
      }}
      className="space-y-8"
    >
      {/* Report Information Section */}
      <Card className="p-6">
        <h3 className="text-lg font-semibold mb-4">{t('reportInformation')}</h3>
        <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
          <form.Field name="name">
            {(field) => (
              <FormField
                label={t('reportName')}
                required
                error={field.state.meta.errors[0]}
              >
                <Input
                  name={field.name}
                  value={field.state.value}
                  onChange={(e) => field.handleChange(e.target.value)}
                  onBlur={field.handleBlur}
                  placeholder={t('reportNamePlaceholder')}
                  error={field.state.meta.errors.length > 0}
                />
              </FormField>
            )}
          </form.Field>

          <form.Field name="itemType">
            {(field) => (
              <FormField
                label={tc('itemType')}
                required
                error={field.state.meta.errors[0]}
              >
                <Select
                  value={selectedItemType}
                  onValueChange={handleItemTypeChange}
                >
                  <SelectTrigger>
                    <SelectValue placeholder={t('selectItemTypePlaceholder')} />
                  </SelectTrigger>
                  <SelectContent>
                    {availableItemTypes.map((type) => (
                      <SelectItem key={type.value} value={type.value}>
                        {t(type.label)}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </FormField>
            )}
          </form.Field>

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
                />
              </FormField>
            )}
          </form.Field>

          <form.Field name="isPublic">
            {(field) => (
              <FormField label={tc('visibility')}>
                <label className="flex items-center gap-2 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={field.state.value}
                    onChange={(e) => field.handleChange(e.target.checked)}
                    className="w-4 h-4 rounded border-border-strong"
                  />
                  <span className="text-sm">{t('makePublic')}</span>
                </label>
              </FormField>
            )}
          </form.Field>
        </div>
      </Card>

      {/* Columns Section */}
      <Card className="p-6">
        <div className="flex items-center justify-between mb-4">
          <h3 className="text-lg font-semibold">{tc('columns')}</h3>
          <Button type="button" variant="outline" size="sm" onClick={addColumn}>
            <Plus className="w-4 h-4 mr-1" />
            {t('addColumn')}
          </Button>
        </div>

        <form.Field name="columns">
          {(field) => (
            <>
              {field.state.meta.errors.length > 0 && (
                <p className="text-sm text-danger-fg mb-4">
                  {String(field.state.meta.errors[0])}
                </p>
              )}

              <div className="space-y-3">
                {field.state.value.map(
                  (column: ReportColumn, index: number) => (
                    <div
                      key={index}
                      className="flex items-center gap-3 p-3 bg-surface-muted rounded-lg"
                    >
                      <div className="flex flex-col gap-1">
                        <Button
                          aria-label={t('moveUp')}
                          type="button"
                          variant="ghost"
                          size="sm"
                          onClick={() => moveColumn(index, 'up')}
                          disabled={index === 0}
                          className="h-6 w-6 p-0"
                        >
                          <ChevronUp className="w-4 h-4" />
                        </Button>
                        <Button
                          aria-label={t('moveDown')}
                          type="button"
                          variant="ghost"
                          size="sm"
                          onClick={() => moveColumn(index, 'down')}
                          disabled={index === field.state.value.length - 1}
                          className="h-6 w-6 p-0"
                        >
                          <ChevronDown className="w-4 h-4" />
                        </Button>
                      </div>

                      <Select
                        value={column.fieldPath}
                        onValueChange={(value) =>
                          updateColumn(index, 'fieldPath', value)
                        }
                      >
                        <SelectTrigger aria-label={t('field')} className="w-48">
                          <SelectValue placeholder={t('selectField')} />
                        </SelectTrigger>
                        <SelectContent>
                          {availableFields.map((f) => (
                            <SelectItem key={f.path} value={f.path}>
                              {fieldLabel(f)}
                            </SelectItem>
                          ))}
                        </SelectContent>
                      </Select>

                      <Input
                        value={column.label}
                        onChange={(e) =>
                          updateColumn(index, 'label', e.target.value)
                        }
                        placeholder={t('columnLabelPlaceholder')}
                        className="flex-1"
                      />

                      <Select
                        value={column.formatType || 'text'}
                        onValueChange={(value) =>
                          updateColumn(index, 'formatType', value)
                        }
                      >
                        <SelectTrigger
                          aria-label={t('format')}
                          className="w-32"
                        >
                          <SelectValue placeholder={t('format')} />
                        </SelectTrigger>
                        <SelectContent>
                          {formatTypes.map((format) => (
                            <SelectItem key={format} value={format}>
                              {t(formatLabels[format])}
                            </SelectItem>
                          ))}
                        </SelectContent>
                      </Select>

                      <Button
                        aria-label={tc('delete')}
                        type="button"
                        variant="ghost"
                        size="sm"
                        onClick={() => removeColumn(index)}
                        disabled={field.state.value.length === 1}
                        className="text-danger-fg hover:text-danger-fg"
                      >
                        <Trash2 className="w-4 h-4" />
                      </Button>
                    </div>
                  ),
                )}
              </div>
            </>
          )}
        </form.Field>
      </Card>

      {/* Filters Section */}
      <Card className="p-6">
        <div className="flex items-center justify-between mb-4">
          <h3 className="text-lg font-semibold">{t('filtersOptional')}</h3>
          <Button type="button" variant="outline" size="sm" onClick={addFilter}>
            <Plus className="w-4 h-4 mr-1" />
            {t('addFilter')}
          </Button>
        </div>

        <form.Field name="filters">
          {(field) => (
            <>
              {field.state.value.length === 0 ? (
                <p className="text-sm text-fg-muted">{t('noFilters')}</p>
              ) : (
                <div className="space-y-3">
                  {field.state.value.map(
                    (filter: ReportFilter, index: number) => (
                      <div
                        key={index}
                        className="flex items-center gap-3 p-3 bg-surface-muted rounded-lg"
                      >
                        <Select
                          value={filter.fieldPath}
                          onValueChange={(value) =>
                            updateFilter(index, 'fieldPath', value)
                          }
                        >
                          <SelectTrigger
                            aria-label={t('field')}
                            className="w-48"
                          >
                            <SelectValue placeholder={t('selectField')} />
                          </SelectTrigger>
                          <SelectContent>
                            {availableFields.map((f) => (
                              <SelectItem key={f.path} value={f.path}>
                                {fieldLabel(f)}
                              </SelectItem>
                            ))}
                          </SelectContent>
                        </Select>

                        <Select
                          value={filter.operator}
                          onValueChange={(value) =>
                            updateFilter(index, 'operator', value)
                          }
                        >
                          <SelectTrigger
                            aria-label={t('operator')}
                            className="w-48"
                          >
                            <SelectValue placeholder={t('operator')} />
                          </SelectTrigger>
                          <SelectContent>
                            {filterOperators.map((op) => (
                              <SelectItem key={op} value={op}>
                                {tc(operatorLabels[op])}
                              </SelectItem>
                            ))}
                          </SelectContent>
                        </Select>

                        {!['is_null', 'is_not_null'].includes(
                          filter.operator,
                        ) && (
                          <Input
                            value={filter.value || ''}
                            onChange={(e) =>
                              updateFilter(index, 'value', e.target.value)
                            }
                            placeholder={t('value')}
                            className="flex-1"
                          />
                        )}

                        {filter.operator === 'between' && (
                          <Input
                            value={filter.value2 || ''}
                            onChange={(e) =>
                              updateFilter(index, 'value2', e.target.value)
                            }
                            placeholder={t('endValue')}
                            className="flex-1"
                          />
                        )}

                        <Button
                          aria-label={tc('delete')}
                          type="button"
                          variant="ghost"
                          size="sm"
                          onClick={() => removeFilter(index)}
                          className="text-danger-fg hover:text-danger-fg"
                        >
                          <Trash2 className="w-4 h-4" />
                        </Button>
                      </div>
                    ),
                  )}
                </div>
              )}
            </>
          )}
        </form.Field>
      </Card>

      {/* Sorting Section */}
      <Card className="p-6">
        <div className="flex items-center justify-between mb-4">
          <h3 className="text-lg font-semibold">{t('sortingOptional')}</h3>
          <Button type="button" variant="outline" size="sm" onClick={addSort}>
            <Plus className="w-4 h-4 mr-1" />
            {t('addSort')}
          </Button>
        </div>

        <form.Field name="sorts">
          {(field) => (
            <>
              {field.state.value.length === 0 ? (
                <p className="text-sm text-fg-muted">{t('noSorting')}</p>
              ) : (
                <div className="space-y-3">
                  {field.state.value.map((sort: ReportSort, index: number) => (
                    <div
                      key={index}
                      className="flex items-center gap-3 p-3 bg-surface-muted rounded-lg"
                    >
                      <span className="text-sm font-medium text-fg-muted w-8">
                        #{index + 1}
                      </span>

                      <Select
                        value={sort.fieldPath}
                        onValueChange={(value) =>
                          updateSort(index, 'fieldPath', value)
                        }
                      >
                        <SelectTrigger aria-label={t('field')} className="w-48">
                          <SelectValue placeholder={t('selectField')} />
                        </SelectTrigger>
                        <SelectContent>
                          {availableFields.map((f) => (
                            <SelectItem key={f.path} value={f.path}>
                              {fieldLabel(f)}
                            </SelectItem>
                          ))}
                        </SelectContent>
                      </Select>

                      <Select
                        value={sort.direction}
                        onValueChange={(value) =>
                          updateSort(index, 'direction', value)
                        }
                      >
                        <SelectTrigger
                          aria-label={t('direction')}
                          className="w-40"
                        >
                          <SelectValue placeholder={t('direction')} />
                        </SelectTrigger>
                        <SelectContent>
                          <SelectItem value="asc">{tc('ascending')}</SelectItem>
                          <SelectItem value="desc">
                            {tc('descending')}
                          </SelectItem>
                        </SelectContent>
                      </Select>

                      <Button
                        aria-label={tc('delete')}
                        type="button"
                        variant="ghost"
                        size="sm"
                        onClick={() => removeSort(index)}
                        className="text-danger-fg hover:text-danger-fg"
                      >
                        <Trash2 className="w-4 h-4" />
                      </Button>
                    </div>
                  ))}
                </div>
              )}
            </>
          )}
        </form.Field>
      </Card>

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
          {submitLabel}
        </Button>
      </div>
    </form>
  )
}
