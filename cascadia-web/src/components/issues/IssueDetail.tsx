// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Cascadia PLM LLC

import { Link } from '@tanstack/react-router'
import { useEffect, useId, useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { useTranslation } from 'react-i18next'
import { ArrowLeft, Edit, Save, Trash2, X } from 'lucide-react'
import { assert } from '@cascadia/commons/types/assert'
import { issueDetail_i18n_namespace } from './IssueDetail.i18n'
import type { Issue } from '@cascadia/commons/items/types/issue'
import type { Design } from '@cascadia/commons/types/design'
import { PageContainer } from '@/components/layout'
import {
  AttributesEditor,
  formatAttributeValue,
} from '@/components/items/AttributesEditor'
import { StateBadge } from '@/components/items/StateBadge'
import { ItemHistoryTab } from '@/components/items/ItemHistoryTab'
import { DesignMultiSelector } from '@/components/versioning/DesignMultiSelector'
import { useVersionContext } from '@/hooks/useVersionContext'
import { itemAtContextQuery } from '@/query/options/items'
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
  ViewEditStatic,
  ViewEditText,
  ViewEditTextarea,
} from '@/components/ui'
import { useAlertDialog } from '@/hooks/useAlertDialog'
import { FreeTransitionControl } from '@/components/items/FreeTransitionControl'
import { common_i18n_namespace } from '@/i18n/common.i18n'

const LEVEL_KEYS = {
  Critical: 'critical',
  High: 'high',
  Medium: 'medium',
  Low: 'low',
} as const

type LevelValue = keyof typeof LEVEL_KEYS

const LEVEL_VALUES = [
  'Critical',
  'High',
  'Medium',
  'Low',
] as const satisfies ReadonlyArray<LevelValue>

const CATEGORY_VALUES = [
  'Design',
  'Manufacturing',
  'Quality',
  'Customer',
  'Safety',
  'Other',
] as const

const levelKey = (value: string) =>
  value in LEVEL_KEYS ? LEVEL_KEYS[value as LevelValue] : undefined

const stateVariant = (state: string) => {
  const variants: Record<
    string,
    'default' | 'secondary' | 'success' | 'warning' | 'destructive'
  > = {
    Open: 'default',
    InProgress: 'warning',
    Pending: 'secondary',
    Resolved: 'success',
    Verified: 'success',
    Closed: 'secondary',
    Cancelled: 'destructive',
  }
  return variants[state] || 'default'
}

const severityVariant = (severity: string) => {
  const variants: Record<
    string,
    'default' | 'secondary' | 'success' | 'warning' | 'destructive'
  > = {
    Critical: 'destructive',
    High: 'warning',
    Medium: 'default',
    Low: 'secondary',
  }
  return variants[severity] || 'default'
}

const priorityVariant = (priority: string) => {
  const variants: Record<
    string,
    'default' | 'secondary' | 'success' | 'warning' | 'destructive'
  > = {
    Critical: 'destructive',
    High: 'warning',
    Medium: 'default',
    Low: 'secondary',
  }
  return variants[priority] || 'default'
}

const createEmptyIssue = (): Issue => ({
  id: undefined,
  masterId: undefined,
  itemType: 'Issue',
  itemNumber: '',
  name: '',
  description: '',
  state: 'Open',
  isCurrent: true,
  severity: 'Medium',
  priority: 'Medium',
  category: undefined,
  reportedBy: undefined,
  reportedDate: undefined,
  assignedTo: undefined,
  resolution: '',
  resolvedDate: undefined,
  rootCause: '',
  affectedItemIds: [],
  programId: undefined,
  designId: undefined,
  designIds: [],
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
export const ISSUE_DETAIL_TABS = ['details', 'history'] as const
export type IssueDetailTab = (typeof ISSUE_DETAIL_TABS)[number]

interface IssueDetailProps {
  issue?: Issue
  /** Available designs for the design selector */
  designs?: Array<Design>
  /** Default design IDs (for create mode from a design context) */
  defaultDesignIds?: Array<string>
  /** Callback when issue is saved */
  onSave: (issue: Issue) => Promise<void>
  onDelete?: () => Promise<void>
  onCancel: () => void
  /** Called after a lifecycle transition succeeds (reload the issue) */
  onTransitioned?: () => void
  isSubmitting?: boolean
  activeTab?: IssueDetailTab
  onTabChange?: (tab: IssueDetailTab) => void
}

export function IssueDetail({
  issue: initialIssue,
  designs = [],
  defaultDesignIds = [],
  onSave,
  onDelete,
  onCancel,
  onTransitioned,
  isSubmitting = false,
  activeTab = 'details',
  onTabChange,
}: IssueDetailProps) {
  const { t } = useTranslation(issueDetail_i18n_namespace)
  const { t: tc } = useTranslation(common_i18n_namespace)
  const { confirm } = useAlertDialog()
  const levelLabel = (value: string) => {
    const key = levelKey(value)
    return key ? tc(key) : value
  }
  const severityOptions = LEVEL_VALUES.map((value) => ({
    value,
    label: levelLabel(value),
  }))
  const priorityOptions = LEVEL_VALUES.map((value) => ({
    value,
    label: levelLabel(value),
  }))
  const categoryLabel = (category: string) => {
    switch (category) {
      case 'Design':
        return t('categoryDesign')
      case 'Manufacturing':
        return tc('manufacturing')
      case 'Quality':
        return t('categoryQuality')
      case 'Customer':
        return t('categoryCustomer')
      case 'Safety':
        return t('categorySafety')
      case 'Other':
        return tc('other')
      default:
        return category
    }
  }
  const categoryOptions = CATEGORY_VALUES.map((value) => ({
    value,
    label: categoryLabel(value),
  }))
  const designsTitleId = useId()

  const isCreateMode = !initialIssue?.id

  const [issue, setIssue] = useState<Issue>(
    () =>
      initialIssue || {
        ...createEmptyIssue(),
        designIds: defaultDesignIds,
      },
  )
  const [isEditing, setIsEditing] = useState(isCreateMode)
  const [attributes, setAttributes] = useState<Record<string, unknown>>(
    initialIssue?.attributes ?? {},
  )

  const { context, setContext } = useVersionContext(
    isCreateMode ? undefined : issue.designId,
  )

  // The issue as it stood at the selected version context. Viewing `main`
  // addresses nothing, so the query stays disabled and the caller's copy is
  // shown — the same rule the shared factory encodes for every detail page.
  const { data: versionAtContext } = useQuery(
    itemAtContextQuery<Issue>(
      issue.id ?? '',
      context,
      !isCreateMode && Boolean(issue.designId),
    ),
  )
  const displayedIssue = isCreateMode ? issue : (versionAtContext ?? issue)

  useEffect(() => {
    if (initialIssue) {
      setIssue(initialIssue)
      setAttributes(initialIssue.attributes ?? {})
    }
  }, [initialIssue])

  const currentIssue = isCreateMode ? issue : displayedIssue

  // Get selected designs for display
  const selectedDesigns = (issue.designIds || [])
    .map((id) => designs.find((d) => d.id === id))
    .filter((d): d is Design => d !== undefined)

  const updateField = (field: keyof Issue, value: unknown) => {
    setIssue((prev) => ({ ...prev, [field]: value }))
  }

  const handleEdit = () => {
    setIssue(currentIssue)
    setIsEditing(true)
  }

  const handleSave = async () => {
    const issueWithAttributes = {
      ...issue,
      attributes,
    }
    await onSave(issueWithAttributes)
    if (!isCreateMode) setIsEditing(false)
  }

  const handleCancelEdit = () => {
    if (isCreateMode) {
      onCancel()
    } else {
      setIssue(currentIssue)
      setAttributes(currentIssue.attributes ?? {})
      setIsEditing(false)
    }
  }

  const handleDelete = () => {
    if (!onDelete || !currentIssue.id) return
    assert(currentIssue.itemNumber !== undefined, 'Issue has an item number')
    confirm({
      title: t('deleteIssue'),
      description: t('deleteDescription', {
        itemNumber: currentIssue.itemNumber,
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
          <Link to="/issues">
            <Button aria-label={tc('back')} variant="outline" size="icon">
              <ArrowLeft className="h-4 w-4" />
            </Button>
          </Link>
          <div>
            <h1 className="text-xl font-semibold text-fg">
              {isCreateMode ? t('createNewIssue') : currentIssue.itemNumber}
            </h1>
            <p className="text-sm text-fg-muted mt-0.5">
              {isCreateMode
                ? t('createSubtitle')
                : currentIssue.name || tc('unnamed')}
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
                    ? t('createIssue')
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
        <div className="flex gap-2 flex-wrap items-center">
          <StateBadge
            itemType="Issue"
            state={currentIssue.state ?? 'Open'}
            className="text-sm"
          />
          {currentIssue.id && (
            <FreeTransitionControl
              itemId={currentIssue.id}
              state={currentIssue.state}
              onTransitioned={onTransitioned}
            />
          )}
          {currentIssue.severity && (
            <Badge
              variant={severityVariant(currentIssue.severity)}
              className="text-sm"
            >
              {t('severityBadge', {
                severity: levelLabel(currentIssue.severity),
              })}
            </Badge>
          )}
          {currentIssue.priority && (
            <Badge
              variant={priorityVariant(currentIssue.priority)}
              className="text-sm"
            >
              {t('priorityBadge', {
                priority: levelLabel(currentIssue.priority),
              })}
            </Badge>
          )}
          {currentIssue.category && (
            <Badge variant="secondary" className="text-sm">
              {categoryLabel(currentIssue.category)}
            </Badge>
          )}
        </div>
      )}

      <Tabs
        value={activeTab}
        onValueChange={(value) => onTabChange?.(value as IssueDetailTab)}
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
                      label={tc('issueNumber')}
                      value={
                        isEditing ? issue.itemNumber : currentIssue.itemNumber
                      }
                      onChange={(v) => updateField('itemNumber', v)}
                      isEditing={isEditing && isCreateMode}
                      placeholder="ISS-000001"
                      required
                    />
                    <ViewEditText
                      label={tc('title')}
                      value={isEditing ? issue.name : currentIssue.name}
                      onChange={(v) => updateField('name', v)}
                      isEditing={isEditing}
                      placeholder={t('titlePlaceholder')}
                      required
                    />
                    {/* State is never edited through the form — Free-
                        lifecycle transitions run through the transition
                        control next to the state badge above (WI-2.1/2.2) */}
                    <ViewEditBadge
                      label={tc('lifecycleState')}
                      value={currentIssue.state}
                      onChange={() => undefined}
                      isEditing={false}
                      options={[]}
                      variant={stateVariant}
                    />
                    <ViewEditBadge
                      label={tc('category')}
                      value={isEditing ? issue.category : currentIssue.category}
                      onChange={(v) => updateField('category', v)}
                      isEditing={isEditing}
                      options={categoryOptions}
                    />
                    <ViewEditBadge
                      label={tc('severity')}
                      value={isEditing ? issue.severity : currentIssue.severity}
                      onChange={(v) => updateField('severity', v)}
                      isEditing={isEditing}
                      options={severityOptions}
                      variant={severityVariant}
                    />
                    <ViewEditBadge
                      label={tc('priority')}
                      value={isEditing ? issue.priority : currentIssue.priority}
                      onChange={(v) => updateField('priority', v)}
                      isEditing={isEditing}
                      options={priorityOptions}
                      variant={priorityVariant}
                    />
                    <ViewEditTextarea
                      label={tc('description')}
                      value={
                        isEditing ? issue.description : currentIssue.description
                      }
                      onChange={(v) => updateField('description', v)}
                      isEditing={isEditing}
                      placeholder={t('descriptionPlaceholder')}
                      className="md:col-span-2"
                    />
                  </FieldList>
                </CardContent>
              </Card>

              <Card>
                <CardHeader>
                  <CardTitle>{t('rootCauseResolution')}</CardTitle>
                </CardHeader>
                <CardContent>
                  <FieldList className="space-y-6">
                    <ViewEditTextarea
                      label={tc('rootCause')}
                      value={
                        isEditing ? issue.rootCause : currentIssue.rootCause
                      }
                      onChange={(v) => updateField('rootCause', v)}
                      isEditing={isEditing}
                      placeholder={t('rootCausePlaceholder')}
                    />
                    <ViewEditTextarea
                      label={tc('resolution')}
                      value={
                        isEditing ? issue.resolution : currentIssue.resolution
                      }
                      onChange={(v) => updateField('resolution', v)}
                      isEditing={isEditing}
                      placeholder={t('resolutionPlaceholder')}
                    />
                  </FieldList>
                </CardContent>
              </Card>
            </div>

            <div className="space-y-6">
              <Card>
                <CardHeader>
                  <CardTitle>{tc('assignment')}</CardTitle>
                </CardHeader>
                <CardContent>
                  <FieldList className="space-y-4">
                    <ViewEditText
                      label={tc('assignedTo')}
                      value={
                        isEditing ? issue.assignedTo : currentIssue.assignedTo
                      }
                      onChange={(v) => updateField('assignedTo', v)}
                      isEditing={isEditing}
                      placeholder="user@example.com"
                    />
                    <ViewEditStatic
                      label={t('reportedDate')}
                      value={formatDate(currentIssue.reportedDate)}
                    />
                    <ViewEditStatic
                      label={t('resolvedDate')}
                      value={formatDate(currentIssue.resolvedDate)}
                    />
                  </FieldList>
                </CardContent>
              </Card>

              {/* Associated Designs - Multi-select, no branch control */}
              {designs.length > 0 && (
                <Card>
                  <CardHeader>
                    <CardTitle id={designsTitleId}>
                      {t('associatedDesigns')}
                    </CardTitle>
                  </CardHeader>
                  <CardContent>
                    {isEditing ? (
                      <div className="space-y-2">
                        <DesignMultiSelector
                          designs={designs}
                          value={issue.designIds || []}
                          onChange={(value) => updateField('designIds', value)}
                          placeholder={t('selectDesigns')}
                          aria-labelledby={designsTitleId}
                        />
                        <p className="text-sm text-fg-muted">
                          {t('associateDesignsHint')}
                        </p>
                      </div>
                    ) : selectedDesigns.length > 0 ? (
                      <div className="flex flex-wrap gap-2">
                        {selectedDesigns.map((design) => (
                          <Badge key={design.id} variant="secondary">
                            {design.code}
                          </Badge>
                        ))}
                      </div>
                    ) : (
                      <p className="text-sm text-fg-muted">
                        {t('noDesignsAssociated')}
                      </p>
                    )}
                  </CardContent>
                </Card>
              )}

              {/* Custom Attributes */}
              {isEditing ? (
                <Card>
                  <AttributesEditor
                    value={attributes}
                    onChange={setAttributes}
                    disabled={isSubmitting}
                    className="border-0 rounded-none"
                  />
                </Card>
              ) : (
                <Card>
                  <Collapsible
                    defaultOpen={
                      Object.keys(currentIssue.attributes || {}).length > 0
                    }
                  >
                    <CardHeader className="pb-3">
                      <CollapsibleTrigger className="hover:opacity-70">
                        <CardTitle>{tc('customAttributes')}</CardTitle>
                      </CollapsibleTrigger>
                    </CardHeader>
                    <CollapsibleContent>
                      <CardContent className="pt-0">
                        {Object.keys(currentIssue.attributes || {}).length >
                        0 ? (
                          <FieldList className="space-y-3">
                            {Object.entries(currentIssue.attributes || {}).map(
                              ([key, value]) => (
                                <div key={key} className="space-y-1">
                                  <dt className="text-sm font-medium text-fg-muted">
                                    {key}
                                  </dt>
                                  <dd className="text-fg bg-surface-muted px-3 py-1.5 rounded-md">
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
                          value={currentIssue.revision}
                        />
                        <ViewEditStatic
                          label={tc('created')}
                          value={formatDate(currentIssue.createdAt)}
                        />
                        <ViewEditStatic
                          label={tc('lastModified')}
                          value={formatDate(currentIssue.modifiedAt)}
                        />
                        {!isCreateMode && (
                          <ViewEditStatic
                            label={t('issueId')}
                            value={currentIssue.id}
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
          {currentIssue.id ? (
            <ItemHistoryTab
              itemId={currentIssue.id}
              designId={currentIssue.designId ?? null}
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
