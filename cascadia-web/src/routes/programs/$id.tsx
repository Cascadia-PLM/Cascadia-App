// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Cascadia PLM LLC

import { Link, createFileRoute, useNavigate } from '@tanstack/react-router'
import { useQuery } from '@tanstack/react-query'
import { useState } from 'react'
import { useTranslation } from 'react-i18next'
import {
  ArrowLeft,
  Box,
  Edit,
  GitBranch,
  Plus,
  Save,
  Trash2,
  X,
} from 'lucide-react'
import { programDetail_i18n_namespace } from './program-detail.i18n'
import type { ProgramDetailMessageKey } from './program-detail.i18n'
import type {
  CreateProgramInput,
  Program,
} from '@cascadia/commons/types/program'
import type { Design } from '@cascadia/commons/types/design'
import { common_i18n_namespace } from '@/i18n/common.i18n'
import { PageContainer } from '@/components/layout'
import { ProgramHistoryGraphView } from '@/components/programs/ProgramHistoryGraphView'
import { ProgramModelViewer } from '@/components/programs/ProgramModelViewer'
import { ProgramTeamCard } from '@/components/programs/ProgramTeamCard'
import { deleteProgramWarning } from '@/components/programs/delete-program-warning'
import { Slot } from '@/ui/slot-registry'
import { ScopeGraphView } from '@/components/graph/ScopeGraphView'
import {
  Badge,
  Button,
  Card,
  CardContent,
  CardDescription,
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
} from '@/components/ui'
import {
  ViewEditBadge,
  ViewEditText,
  ViewEditTextarea,
} from '@/components/ui/view-edit-field'
import {
  AttributesEditor,
  formatAttributeValue,
} from '@/components/items/AttributesEditor'
import { useAlertDialog } from '@/hooks/useAlertDialog'
import { useErrorHandler } from '@/hooks/useErrorHandler'
import {
  designListQuery,
  programDetailQuery,
  useInvalidateResources,
} from '@/query'
import { apiFetch } from '@/api/client'

export const Route = createFileRoute('/programs/$id')({
  component: ProgramDetailPage,
  loader: async ({ context: { queryClient }, params }) => {
    await Promise.all([
      queryClient.ensureQueryData(programDetailQuery(params.id)),
      queryClient.ensureQueryData(designListQuery(params.id)),
    ])
  },
})

const STATUS_LABEL_KEYS: Record<string, ProgramDetailMessageKey> = {
  Active: 'statusActive',
  'On Hold': 'statusOnHold',
  Completed: 'statusCompleted',
  Cancelled: 'statusCancelled',
}

const STATUS_OPTION_KEYS: Array<{
  value: string
  labelKey: ProgramDetailMessageKey
}> = [
  { value: 'Active', labelKey: 'statusActive' },
  { value: 'On Hold', labelKey: 'statusOnHold' },
  { value: 'Completed', labelKey: 'statusCompleted' },
  { value: 'Cancelled', labelKey: 'statusCancelled' },
]

const DESIGN_TYPE_LABEL_KEYS: Record<string, ProgramDetailMessageKey> = {
  Engineering: 'designTypeEngineering',
  Library: 'designTypeLibrary',
  Family: 'designTypeFamily',
}

const ROLE_LABEL_KEYS: Record<string, ProgramDetailMessageKey> = {
  admin: 'roleAdmin',
  lead: 'roleLead',
  engineer: 'roleEngineer',
  viewer: 'roleViewer',
}

function statusVariant(
  value: string,
): 'default' | 'secondary' | 'success' | 'warning' | 'destructive' | 'outline' {
  const map: Record<
    string,
    'success' | 'warning' | 'secondary' | 'destructive'
  > = {
    Active: 'success',
    'On Hold': 'warning',
    Completed: 'secondary',
    Cancelled: 'destructive',
  }
  return map[value] ?? 'default'
}

function toDateInputValue(value: string | null | undefined): string {
  if (!value) return ''
  return new Date(value).toISOString().slice(0, 10)
}

function ProgramDetailPage() {
  const { id } = Route.useParams()
  const { data: program } = useQuery(programDetailQuery(id))
  const { data: designs = [] } = useQuery(designListQuery(id))

  if (!program) return null

  return <ProgramDetail program={program} designs={designs} />
}

function ProgramDetail({
  program,
  designs,
}: {
  program: Program
  designs: Array<Design>
}) {
  const navigate = useNavigate()
  const { confirm } = useAlertDialog()
  const { handleError, showSuccess } = useErrorHandler()
  const invalidate = useInvalidateResources()
  const { t } = useTranslation(programDetail_i18n_namespace)
  const { t: tc } = useTranslation(common_i18n_namespace)
  const statusOptions = STATUS_OPTION_KEYS.map((option) => ({
    value: option.value,
    label: t(option.labelKey),
  }))

  const [isEditing, setIsEditing] = useState(false)
  const [isSubmitting, setIsSubmitting] = useState(false)
  const [editProgram, setEditProgram] = useState<Program>(program)
  const [attributes, setAttributes] = useState<Record<string, unknown>>(
    program.attributes ?? {},
  )

  const updateField = <TKey extends keyof Program>(
    field: TKey,
    value: Program[TKey],
  ) => {
    setEditProgram((prev) => ({ ...prev, [field]: value }))
  }

  const handleEdit = () => {
    setEditProgram(program)
    setAttributes(program.attributes ?? {})
    setIsEditing(true)
  }

  const handleCancelEdit = () => {
    setEditProgram(program)
    setAttributes(program.attributes ?? {})
    setIsEditing(false)
  }

  const handleSave = async () => {
    setIsSubmitting(true)
    try {
      const data: CreateProgramInput = {
        code: editProgram.code,
        name: editProgram.name,
        description: editProgram.description || '',
        // The DB column is a plain varchar (typed `string`), but the Status
        // control only ever sets one of the four enum values.
        status: editProgram.status as CreateProgramInput['status'],
        customer: editProgram.customer || '',
        contractNumber: editProgram.contractNumber || '',
        // `null`, not `''`: an emptied `<input type="date">` reads back as
        // the empty string, and a program with no dates set starts there.
        // Both spellings mean "no date" and the server normalizes either
        // (see `clearableDate`), but only one of them says so.
        startDate: editProgram.startDate || null,
        targetEndDate: editProgram.targetEndDate || null,
        attributes,
      }
      await apiFetch(`/api/v1/programs/${program.id}`, {
        method: 'PUT',
        body: JSON.stringify(data),
      })

      setIsEditing(false)
      showSuccess(
        t('programUpdated'),
        t('programUpdatedDescription', { code: data.code }),
      )
      await invalidate('programs')
    } catch (error) {
      handleError(error, { title: t('failedToUpdateProgram') })
    } finally {
      setIsSubmitting(false)
    }
  }

  const handleDelete = () => {
    confirm({
      title: t('deleteProgram'),
      description: deleteProgramWarning(program.code),
      actionLabel: tc('delete'),
      cancelLabel: tc('cancel'),
      variant: 'destructive',
      onConfirm: async () => {
        try {
          await apiFetch(`/api/v1/programs/${program.id}`, {
            method: 'DELETE',
          })

          showSuccess(
            t('programDeleted'),
            t('programDeletedDescription', { code: program.code }),
          )
          await invalidate('programs')
          navigate({ to: '/programs' })
        } catch (error) {
          handleError(error, { title: t('failedToDeleteProgram') })
        }
      },
    })
  }

  return (
    <PageContainer>
      {/* Header */}
      <div className="flex items-center justify-between">
        <div className="flex items-center gap-4">
          <Link to="/programs">
            <Button aria-label={tc('back')} variant="outline" size="icon">
              <ArrowLeft className="h-4 w-4" />
            </Button>
          </Link>
          <div>
            <div className="flex items-center gap-3">
              <h1 className="text-xl font-semibold text-fg">{program.code}</h1>
              <Badge
                className="text-base"
                variant={statusVariant(program.status)}
              >
                {t(STATUS_LABEL_KEYS[program.status] ?? 'statusActive')}
              </Badge>
            </div>
            <p className="text-fg-secondary mt-1">{program.name}</p>
          </div>
        </div>

        <div className="flex gap-2">
          {isEditing ? (
            <>
              <Button variant="outline" onClick={handleCancelEdit}>
                <X className="h-4 w-4 mr-2" />
                {tc('cancel')}
              </Button>
              <Button onClick={handleSave} disabled={isSubmitting}>
                <Save className="h-4 w-4 mr-2" />
                {isSubmitting ? tc('saving') : tc('save')}
              </Button>
            </>
          ) : (
            <>
              <Button variant="outline" onClick={handleEdit}>
                <Edit className="h-4 w-4 mr-2" />
                {tc('edit')}
              </Button>
              <Button variant="destructive" onClick={handleDelete}>
                <Trash2 className="h-4 w-4 mr-2" />
                {tc('delete')}
              </Button>
            </>
          )}
        </div>
      </div>

      <Tabs defaultValue="overview">
        <TabsList>
          <TabsTrigger value="overview">{tc('overview')}</TabsTrigger>
          <TabsTrigger value="team">{t('team')}</TabsTrigger>
        </TabsList>

        <TabsContent value="team">
          <ProgramTeamCard program={program} />
        </TabsContent>

        <TabsContent value="overview">
          {/* Main Layout with Sidebar */}
          <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
            {/* Main Content - Left 2 columns */}
            <div className="lg:col-span-2 space-y-6">
              {/* Overview */}
              <Card>
                <CardHeader>
                  <CardTitle>{tc('overview')}</CardTitle>
                  <CardDescription>{t('overviewDescription')}</CardDescription>
                </CardHeader>
                <CardContent>
                  <FieldList className="grid grid-cols-1 md:grid-cols-2 gap-6">
                    <ViewEditText
                      label={t('programCode')}
                      value={isEditing ? editProgram.code : program.code}
                      onChange={(v) => updateField('code', v)}
                      isEditing={isEditing}
                      required
                    />

                    <ViewEditText
                      label={tc('name')}
                      value={isEditing ? editProgram.name : program.name}
                      onChange={(v) => updateField('name', v)}
                      isEditing={isEditing}
                      required
                    />

                    <ViewEditBadge
                      label={tc('status')}
                      value={isEditing ? editProgram.status : program.status}
                      onChange={(v) => updateField('status', v)}
                      isEditing={isEditing}
                      options={statusOptions}
                      variant={statusVariant}
                    />

                    <ViewEditText
                      label={t('customer')}
                      value={
                        isEditing ? editProgram.customer : program.customer
                      }
                      onChange={(v) => updateField('customer', v)}
                      isEditing={isEditing}
                    />

                    <ViewEditText
                      label={t('contractNumber')}
                      value={
                        isEditing
                          ? editProgram.contractNumber
                          : program.contractNumber
                      }
                      onChange={(v) => updateField('contractNumber', v)}
                      isEditing={isEditing}
                    />

                    <ViewEditText
                      label={t('startDate')}
                      value={
                        isEditing
                          ? toDateInputValue(editProgram.startDate)
                          : program.startDate
                            ? new Date(program.startDate).toLocaleDateString()
                            : null
                      }
                      onChange={(v) => updateField('startDate', v)}
                      isEditing={isEditing}
                      inputType="date"
                    />

                    <ViewEditText
                      label={t('targetEndDate')}
                      value={
                        isEditing
                          ? toDateInputValue(editProgram.targetEndDate)
                          : program.targetEndDate
                            ? new Date(
                                program.targetEndDate,
                              ).toLocaleDateString()
                            : null
                      }
                      onChange={(v) => updateField('targetEndDate', v)}
                      isEditing={isEditing}
                      inputType="date"
                    />

                    <ViewEditTextarea
                      label={tc('description')}
                      value={
                        isEditing
                          ? editProgram.description
                          : program.description
                      }
                      onChange={(v) => updateField('description', v)}
                      isEditing={isEditing}
                      className="md:col-span-2"
                    />
                  </FieldList>
                </CardContent>
              </Card>

              <Slot
                name="program-overview-sections"
                props={{ programId: program.id }}
              />

              {/* 3D Model — pick a design, then a top-level part of it */}
              <ProgramModelViewer designs={designs} />

              {/* Program Graph */}
              <Card>
                <CardHeader>
                  <div className="flex items-center gap-2">
                    <GitBranch className="h-5 w-5 text-fg-subtle" />
                    <CardTitle>{t('programGraph')}</CardTitle>
                  </div>
                  <CardDescription>
                    {t('programGraphDescription')}
                  </CardDescription>
                </CardHeader>
                <CardContent>
                  <ScopeGraphView
                    rootType="program"
                    rootId={program.id}
                    inlineHeight="500px"
                  />
                </CardContent>
              </Card>

              {/* Change History */}
              {designs.length > 0 && (
                <Card>
                  <CardHeader>
                    <div className="flex items-center gap-2">
                      <GitBranch className="h-5 w-5 text-fg-subtle" />
                      <CardTitle>{t('changeHistory')}</CardTitle>
                    </div>
                    <CardDescription>
                      {t('changeHistoryDescription')}
                    </CardDescription>
                  </CardHeader>
                  <CardContent className="p-0">
                    <ProgramHistoryGraphView programId={program.id} />
                  </CardContent>
                </Card>
              )}
            </div>

            {/* Sidebar - Right column */}
            <div className="space-y-6">
              {/* Designs */}
              <Card>
                <CardHeader className="flex flex-row items-center justify-between">
                  <div>
                    <CardTitle>{t('designsTitle')}</CardTitle>
                    <CardDescription>
                      {t('designCount', { count: designs.length })}
                    </CardDescription>
                  </div>
                  <Link to="/designs" search={{ programId: program.id }}>
                    <Button variant="outline" size="sm">
                      <Plus className="h-4 w-4 mr-2" />
                      {t('addDesign')}
                    </Button>
                  </Link>
                </CardHeader>
                <CardContent>
                  {designs.length > 0 ? (
                    <div className="space-y-3">
                      {designs.map((design) => (
                        <Link
                          key={design.id}
                          to="/designs/$id"
                          params={{ id: design.id }}
                          className="flex items-center justify-between p-4 rounded-lg border border-border-strong hover:bg-surface-muted transition-colors"
                        >
                          <div className="flex items-center gap-3">
                            <Box className="h-5 w-5 text-fg-subtle" />
                            <div>
                              <p className="font-medium text-fg">
                                {design.code}
                              </p>
                              <p className="text-sm text-fg-muted">
                                {design.name}
                              </p>
                            </div>
                          </div>
                          <Badge
                            variant={
                              design.designType === 'Library'
                                ? 'secondary'
                                : 'default'
                            }
                          >
                            {t(
                              DESIGN_TYPE_LABEL_KEYS[design.designType] ??
                                'designTypeEngineering',
                            )}
                          </Badge>
                        </Link>
                      ))}
                    </div>
                  ) : (
                    <div className="text-center py-8 text-fg-muted">
                      {t('noDesigns', { action: t('addDesign') })}
                    </div>
                  )}
                </CardContent>
              </Card>

              {/* Custom Attributes */}
              {isEditing ? (
                <Card>
                  <AttributesEditor
                    value={attributes}
                    onChange={setAttributes}
                    className="border-0 rounded-none"
                  />
                </Card>
              ) : (
                <Card>
                  <Collapsible
                    defaultOpen={
                      Object.keys(program.attributes || {}).length > 0
                    }
                  >
                    <CardHeader className="pb-3">
                      <CollapsibleTrigger className="flex items-center justify-between w-full hover:opacity-70">
                        <CardTitle>{tc('customAttributes')}</CardTitle>
                      </CollapsibleTrigger>
                    </CardHeader>
                    <CollapsibleContent>
                      <CardContent className="pt-0">
                        {Object.keys(program.attributes || {}).length > 0 ? (
                          <FieldList className="space-y-3">
                            {Object.entries(program.attributes || {}).map(
                              ([key, value]) => (
                                <div key={key} className="space-y-1">
                                  <dt className="text-sm font-medium text-fg-muted">
                                    {key}
                                  </dt>
                                  <dd className="text-fg">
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

              {/* Metadata */}
              <Collapsible defaultOpen={false}>
                <Card>
                  <CardHeader>
                    <CollapsibleTrigger className="hover:opacity-70">
                      <CardTitle>{tc('metadata')}</CardTitle>
                    </CollapsibleTrigger>
                  </CardHeader>
                  <CollapsibleContent>
                    <CardContent className="space-y-3">
                      <div className="space-y-1">
                        <dt className="text-sm font-medium text-fg-muted">
                          {tc('created')}
                        </dt>
                        <dd className="text-fg">
                          {new Date(program.createdAt).toLocaleDateString()}
                        </dd>
                      </div>

                      <div className="space-y-1">
                        <dt className="text-sm font-medium text-fg-muted">
                          {tc('lastModified')}
                        </dt>
                        <dd className="text-fg">
                          {new Date(program.updatedAt).toLocaleDateString()}
                        </dd>
                      </div>

                      <div className="space-y-1">
                        <dt className="text-sm font-medium text-fg-muted">
                          {t('programId')}
                        </dt>
                        <dd className="text-sm font-mono text-fg-secondary">
                          {program.id}
                        </dd>
                      </div>

                      {program.userRole && (
                        <div className="space-y-1">
                          <dt className="text-sm font-medium text-fg-muted">
                            {t('yourRole')}
                          </dt>
                          <dd>
                            <Badge variant="outline">
                              {t(
                                ROLE_LABEL_KEYS[program.userRole] ??
                                  'roleViewer',
                              )}
                            </Badge>
                          </dd>
                        </div>
                      )}
                    </CardContent>
                  </CollapsibleContent>
                </Card>
              </Collapsible>
            </div>
          </div>
        </TabsContent>
      </Tabs>
    </PageContainer>
  )
}
