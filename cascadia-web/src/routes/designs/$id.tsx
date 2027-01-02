// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Cascadia PLM LLC

import { useRef, useState } from 'react'
import { createFileRoute, useNavigate } from '@tanstack/react-router'
import { useQuery } from '@tanstack/react-query'
import { useTranslation } from 'react-i18next'
import { z } from 'zod'
import { designDetail_i18n_namespace } from './$id.i18n'
import type { VersionContext } from '@/hooks/useVersionContext'
import type { DesignDetailsSectionHandle } from '@/components/designs/DesignDetailsSection'
import type { Branch, TagItem } from '@/components/designs/DesignPageHeader'
import { common_i18n_namespace } from '@/i18n/common.i18n'
import { DesignPageHeader } from '@/components/designs/DesignPageHeader'
import { DesignDetailsSection } from '@/components/designs/DesignDetailsSection'
import { CloneDesignDialog } from '@/components/designs/CloneDesignDialog'
import { isModuleOn, useFeatureModules } from '@/hooks/useFeatureModules'
import { getDesignTabs } from '@/ui/design-tabs'
import { Slot } from '@/ui/slot-registry'
import { HistoricalViewBanner } from '@/components/designs/HistoricalViewBanner'
import { InitialReleaseHelper } from '@/components/versioning/InitialReleaseHelper'
import { StructureTab } from '@/components/designs/StructureTab'
import { DesignModelViewer } from '@/components/designs/DesignModelViewer'
import { LibraryItemsTab } from '@/components/designs/LibraryItemsTab'
import { HistoryTab } from '@/components/designs/HistoryTab'
import { ChangeOrdersTab } from '@/components/designs/ChangeOrdersTab'
import { BaselinesTab } from '@/components/designs/BaselinesTab'
import { MembersTab } from '@/components/designs/MembersTab'
import { PageContainer } from '@/components/layout'
import { ScopeGraphView } from '@/components/graph/ScopeGraphView'
import {
  Card,
  CardContent,
  Tabs,
  TabsContent,
  TabsList,
  TabsTrigger,
} from '@/components/ui'
import { useAlertDialog } from '@/hooks/useAlertDialog'
import { useErrorHandler } from '@/hooks/useErrorHandler'
import { useVersionContext } from '@/hooks/useVersionContext'
import {
  designBranchesQuery,
  designDetailQuery,
  designTagsQuery,
  programListQuery,
  useInvalidateResources,
} from '@/query'
import { apiFetch } from '@/api/client'

/** The tabs the design page renders; the search schema derives from this list. */
const DESIGN_DETAIL_TABS = [
  'structure',
  'items',
  'graph',
  'history',
  'ecos',
  'baselines',
  'members',
] as const
/** One of the above, or the value of a tab a module package registered. */
type DesignDetailTab = string

// Search schema for URL validation
const designSearchSchema = z.object({
  // A string, not the enum: a module's tab is not in core's list. One that
  // names nothing lands on the default tab — see `requestedTab`.
  tab: z.string().optional(),
  branch: z.string().uuid().optional(),
  tag: z.string().uuid().optional(),
  commit: z.string().uuid().optional(),
  // DataGrid URL state (used by useServerDataGrid on Items tab)
  page: z.coerce.number().int().positive().optional(),
  pageSize: z.coerce.number().int().positive().optional(),
  sortBy: z.string().optional(),
  sortOrder: z.enum(['asc', 'desc']).optional(),
  search: z.coerce.string().optional(),
  filter_itemType: z.coerce.string().optional(),
  filter_state: z.coerce.string().optional(),
  filter_name: z.coerce.string().optional(),
  filter_itemNumber: z.coerce.string().optional(),
})

export const Route = createFileRoute('/designs/$id')({
  validateSearch: designSearchSchema,
  component: DesignDetailPage,
  loader: async ({ context: { queryClient }, params }) => {
    await Promise.all([
      queryClient.ensureQueryData(designDetailQuery(params.id)),
      queryClient.ensureQueryData(designBranchesQuery(params.id)),
      queryClient.ensureQueryData(designTagsQuery(params.id)),
      queryClient.ensureQueryData(programListQuery()),
    ])
  },
})

function DesignDetailPage() {
  const { t } = useTranslation(designDetail_i18n_namespace)
  const { t: tc } = useTranslation(common_i18n_namespace)
  const { id } = Route.useParams()
  const navigate = useNavigate()
  const { confirm } = useAlertDialog()
  const { handleError, showSuccess } = useErrorHandler()
  const invalidate = useInvalidateResources()
  const searchParams = Route.useSearch()
  const detailsRef = useRef<DesignDetailsSectionHandle>(null)
  const [isEditingDetails, setIsEditingDetails] = useState(false)
  const [isSavingDetails, setIsSavingDetails] = useState(false)
  const [isCloneDialogOpen, setIsCloneDialogOpen] = useState(false)
  const enabledModules = useFeatureModules()
  // Tabs module packages add to the standard layout, minus those of a module
  // this deployment has switched off.
  const moduleTabs = getDesignTabs().filter((tab) =>
    isModuleOn(enabledModules, tab.module),
  )

  const { data: design } = useQuery(designDetailQuery(id))
  const { data: branches = [] } = useQuery(designBranchesQuery<Branch>(id))
  const { data: tags = [] } = useQuery(designTagsQuery<TagItem>(id))
  const { data: programs = [] } = useQuery(programListQuery())

  // Version context from URL
  const { context, isHistoricalView, setContext, setMainContext } =
    useVersionContext(id)

  // Handle version context change
  const handleContextChange = (newContext: VersionContext) => {
    setContext(newContext)
  }

  // Handle view baseline (from baselines tab or history tab)
  const handleViewBaseline = (tagId: string, tagName: string) => {
    setContext({ type: 'tag', tagId, tagName })
  }

  // Handle return to current
  const handleReturnToCurrent = () => {
    setMainContext()
  }

  // Toggle edit mode for details section
  const handleEdit = () => {
    setIsEditingDetails(true)
  }

  const handleCancelEdit = () => {
    setIsEditingDetails(false)
  }

  const handleSaveDetails = async () => {
    setIsSavingDetails(true)
    try {
      await detailsRef.current?.save()
    } catch {
      // Error already handled inside save()
    } finally {
      setIsSavingDetails(false)
    }
  }

  // Refresh data after update
  const handleDetailsUpdate = () => {
    void invalidate('designs')
  }

  if (!design) return null

  // Determine if this is a family or library design
  const isFamily = design.designType === 'Family'
  const isLibrary = design.designType === 'Library'

  // Active tab from URL (default varies by design type)
  const defaultTab = isFamily ? 'members' : isLibrary ? 'items' : 'structure'
  // A link to a tab whose feature module is switched off lands on the default
  // tab rather than on an empty panel.
  const isKnownTab =
    searchParams.tab !== undefined &&
    ((DESIGN_DETAIL_TABS as ReadonlyArray<string>).includes(searchParams.tab) ||
      moduleTabs.some((tab) => tab.value === searchParams.tab))
  const requestedTab = isKnownTab ? searchParams.tab : undefined
  const activeTab = requestedTab || defaultTab

  // Handle tab change
  const handleTabChange = (tab: DesignDetailTab) => {
    navigate({
      to: '/designs/$id',
      params: { id },
      search: (prev: z.infer<typeof designSearchSchema>) => ({
        ...prev,
        tab,
      }),
    })
  }

  const handleArchive = () => {
    confirm({
      title: t('archiveTitle'),
      description: t('archiveDescription', { code: design.code }),
      actionLabel: t('archive'),
      cancelLabel: tc('cancel'),
      variant: 'destructive',
      onConfirm: async () => {
        try {
          await apiFetch(`/api/v1/designs/${id}`, {
            method: 'DELETE',
          })

          showSuccess(
            t('archivedTitle'),
            t('archivedDescription', { code: design.code }),
          )
          await invalidate('designs')
          navigate({ to: '/designs' })
        } catch (error) {
          handleError(error, { title: t('archiveFailed') })
        }
      },
    })
  }

  return (
    <PageContainer>
      {/* Header */}
      <DesignPageHeader
        design={design}
        branches={branches}
        tags={tags}
        versionContext={context}
        onContextChange={handleContextChange}
        isHistoricalView={isHistoricalView}
        isEditing={isEditingDetails}
        isSaving={isSavingDetails}
        onEdit={handleEdit}
        onSave={handleSaveDetails}
        onCancelEdit={handleCancelEdit}
        onArchive={handleArchive}
        onClone={() => setIsCloneDialogOpen(true)}
      />

      {/* Clone Design Dialog */}
      <CloneDesignDialog
        open={isCloneDialogOpen}
        onOpenChange={setIsCloneDialogOpen}
        sourceDesignId={design.id}
        sourceDesignCode={design.code}
        sourceDesignName={design.name}
      />

      {/* Banners module packages add — an MBOM's upstream changes, say */}
      <Slot
        name="design-page-banners"
        props={{
          design: { id: design.id, designType: design.designType },
          isHistoricalView,
        }}
      />

      {/* Design Details Section */}
      <DesignDetailsSection
        ref={detailsRef}
        design={design}
        programs={programs}
        isEditing={isEditingDetails}
        onEditEnd={() => setIsEditingDetails(false)}
        onUpdate={handleDetailsUpdate}
      />

      {/* Historical View Banner - only for regular designs */}
      {!isFamily && isHistoricalView && (
        <HistoricalViewBanner
          context={context}
          onReturnToCurrent={handleReturnToCurrent}
        />
      )}

      {/* Initial Release Helper - shown in pre-release phase, only for regular designs */}
      {!isFamily && !isHistoricalView && (
        <InitialReleaseHelper designId={design.id} />
      )}

      {/* Tabs - Different for Family vs Library vs Regular Designs */}
      {isFamily ? (
        /* Family Design Tabs - Only Members */
        <Tabs
          value={activeTab}
          onValueChange={(value) => handleTabChange(value)}
          className="w-full"
        >
          <TabsList>
            <TabsTrigger value="members">{t('members')}</TabsTrigger>
          </TabsList>

          <TabsContent value="members">
            <MembersTab
              designId={design.id}
              designCode={design.code}
              programId={design.programId}
            />
          </TabsContent>
        </Tabs>
      ) : isLibrary ? (
        /* Library Design Tabs - Items, History, ECOs, Baselines */
        <Tabs
          value={activeTab}
          onValueChange={(value) => handleTabChange(value)}
          className="w-full"
        >
          <TabsList>
            <TabsTrigger value="items">{t('items')}</TabsTrigger>
            <TabsTrigger value="graph">{t('graph')}</TabsTrigger>
            <TabsTrigger value="history">{tc('history')}</TabsTrigger>
            <TabsTrigger value="ecos">{tc('changeOrders')}</TabsTrigger>
            <TabsTrigger value="baselines">{t('baselines')}</TabsTrigger>
          </TabsList>

          <TabsContent value="items">
            <LibraryItemsTab
              designId={design.id}
              versionContext={context}
              isHistoricalView={isHistoricalView}
            />
          </TabsContent>

          <TabsContent value="graph">
            <Card>
              <CardContent className="pt-4">
                <ScopeGraphView rootType="design" rootId={design.id} />
              </CardContent>
            </Card>
          </TabsContent>

          <TabsContent value="history">
            <HistoryTab
              designId={design.id}
              versionContext={context}
              onViewHistoricalState={handleContextChange}
            />
          </TabsContent>

          <TabsContent value="ecos">
            <ChangeOrdersTab
              designId={design.id}
              versionContext={context}
              isHistoricalView={isHistoricalView}
            />
          </TabsContent>

          <TabsContent value="baselines">
            <BaselinesTab
              designId={design.id}
              tags={tags}
              versionContext={context}
              isHistoricalView={isHistoricalView}
              onViewBaseline={handleViewBaseline}
            />
          </TabsContent>
        </Tabs>
      ) : (
        /* Regular Design Tabs - Structure, History, ECOs, Baselines */
        <Tabs
          value={activeTab}
          onValueChange={(value) => handleTabChange(value)}
          className="w-full"
        >
          <TabsList>
            <TabsTrigger value="structure">{t('structure')}</TabsTrigger>
            {moduleTabs.map((tab) => (
              <TabsTrigger key={tab.value} value={tab.value}>
                {tab.label}
              </TabsTrigger>
            ))}
            <TabsTrigger value="graph">{t('graph')}</TabsTrigger>
            <TabsTrigger value="history">{tc('history')}</TabsTrigger>
            <TabsTrigger value="ecos">{tc('changeOrders')}</TabsTrigger>
            <TabsTrigger value="baselines">{t('baselines')}</TabsTrigger>
          </TabsList>

          <TabsContent value="structure" className="space-y-4">
            <StructureTab
              designId={design.id}
              designCode={design.code}
              designName={design.name}
              versionContext={context}
              isHistoricalView={isHistoricalView}
            />
            {/* 3D viewer — sits below the structure tab's own cards, the last
                of which is Non-Structure Items. */}
            <DesignModelViewer
              designId={design.id}
              versionContext={context}
              mainBranchId={design.defaultBranchId ?? undefined}
              hideWhenEmpty
            />
          </TabsContent>

          {moduleTabs.map((tab) => (
            <TabsContent key={tab.value} value={tab.value}>
              <tab.component
                designId={design.id}
                designCode={design.code}
                programId={design.programId}
                versionContext={context}
                isHistoricalView={isHistoricalView}
              />
            </TabsContent>
          ))}

          <TabsContent value="graph">
            <Card>
              <CardContent className="pt-4">
                <ScopeGraphView rootType="design" rootId={design.id} />
              </CardContent>
            </Card>
          </TabsContent>

          <TabsContent value="history">
            <HistoryTab
              designId={design.id}
              versionContext={context}
              onViewHistoricalState={handleContextChange}
            />
          </TabsContent>

          <TabsContent value="ecos">
            <ChangeOrdersTab
              designId={design.id}
              versionContext={context}
              isHistoricalView={isHistoricalView}
            />
          </TabsContent>

          <TabsContent value="baselines">
            <BaselinesTab
              designId={design.id}
              tags={tags}
              versionContext={context}
              isHistoricalView={isHistoricalView}
              onViewBaseline={handleViewBaseline}
            />
          </TabsContent>
        </Tabs>
      )}
    </PageContainer>
  )
}
