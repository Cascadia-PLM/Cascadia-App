// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Cascadia PLM LLC

import { Link, createFileRoute, useRouter } from '@tanstack/react-router'
import { useQuery } from '@tanstack/react-query'
import { useState } from 'react'
import { ArrowLeft, FileBox, GitBranch, GitMerge, Trash2 } from 'lucide-react'
import { useTranslation } from 'react-i18next'
import { z } from 'zod'
import { DetailHeader, PageContainer } from '@/components/layout'
import { common_i18n_namespace } from '@/i18n/common.i18n'
import { workspaceDetail_i18n_namespace } from './$id.i18n'
import {
  Badge,
  Button,
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
  Tabs,
  TabsContent,
  TabsList,
  TabsTrigger,
} from '@/components/ui'
import { useAlertDialog } from '@/hooks/useAlertDialog'
import { useErrorHandler } from '@/hooks/useErrorHandler'
import {
  useInvalidateResources,
  workspaceCommitsQuery,
  workspaceDetailQuery,
} from '@/query'
import { apiFetch } from '@/api/client'
import { ConvertToChangeOrderDialog } from '@/components/workspaces/ConvertToChangeOrderDialog'
import { MergeToChangeOrderDialog } from '@/components/workspaces/MergeToChangeOrderDialog'
import { WorkspaceItemsPanel } from '@/components/workspaces/WorkspaceItemsPanel'

/** The tabs the workspace page renders; the search schema derives from this list. */
const WORKSPACE_DETAIL_TABS = ['overview', 'items', 'commits'] as const
type WorkspaceDetailTab = (typeof WORKSPACE_DETAIL_TABS)[number]

// Search schema for tab state
const workspaceDetailSearchSchema = z.object({
  tab: z.enum(WORKSPACE_DETAIL_TABS).optional().default('overview'),
})

export const Route = createFileRoute('/designs/workspaces/$id')({
  component: WorkspaceDetailPage,
  validateSearch: workspaceDetailSearchSchema,
  loader: async ({ context: { queryClient }, params }) => {
    await Promise.all([
      queryClient.ensureQueryData(workspaceDetailQuery(params.id)),
      queryClient.ensureQueryData(workspaceCommitsQuery(params.id)),
    ])
  },
})

function WorkspaceDetailPage() {
  const { t } = useTranslation(workspaceDetail_i18n_namespace)
  const { t: tc } = useTranslation(common_i18n_namespace)
  const { id } = Route.useParams()
  const router = useRouter()
  const { confirm } = useAlertDialog()
  const { handleError, showSuccess } = useErrorHandler()
  const invalidate = useInvalidateResources()
  const [convertToChangeOrderDialogOpen, setConvertToChangeOrderDialogOpen] =
    useState(false)
  const [mergeToChangeOrderDialogOpen, setMergeToChangeOrderDialogOpen] =
    useState(false)

  const { data: workspace } = useQuery(workspaceDetailQuery(id))
  const { data: commits = [], isLoading: loadingCommits } = useQuery(
    workspaceCommitsQuery(id),
  )

  // Tab state from URL
  const search = Route.useSearch()
  const activeTab = search.tab

  const handleTabChange = (tab: WorkspaceDetailTab) => {
    router.navigate({
      to: '/designs/workspaces/$id',
      params: { id },
      search: { tab },
      replace: true,
    })
  }

  if (!workspace) return null

  const displayName = workspace.name.replace('workspace/', '')

  const handleDelete = () => {
    // Only items created on the workspace die with it — checkouts revert
    const draftCount = workspace.workspaceOnlyItemCount

    const description = [
      t('deleteDescription', { name: displayName }),
      ...(draftCount > 0
        ? [t('deleteDraftWarning', { count: draftCount })]
        : []),
      t('deleteIrreversible'),
    ].join('\n\n')

    confirm({
      title: t('deleteTitle'),
      description,
      actionLabel:
        draftCount > 0
          ? t('deleteWorkspaceAndItems', { count: draftCount })
          : t('deleteWorkspace'),
      cancelLabel: tc('cancel'),
      variant: 'destructive',
      onConfirm: async () => {
        try {
          await apiFetch(`/api/v1/workspaces/${id}`, {
            method: 'DELETE',
          })

          showSuccess(
            t('deletedTitle'),
            t('deletedDescription', { name: displayName }),
          )
          await invalidate('workspaces')
          router.navigate({ to: '/designs/workspaces' })
        } catch (error) {
          handleError(error, { title: t('deleteFailed') })
        }
      },
    })
  }

  return (
    <PageContainer>
      <DetailHeader
        back={
          <Link to="/designs/workspaces">
            <Button aria-label={tc('back')} variant="outline" size="icon">
              <ArrowLeft className="h-4 w-4" />
            </Button>
          </Link>
        }
        media={<GitBranch className="h-8 w-8 text-accent-fg" />}
        title={displayName}
        badges={
          <Badge variant="secondary" className="text-base">
            {t('workspace')}
          </Badge>
        }
        summary={workspace.designName}
      >
        <Button
          variant="default"
          onClick={() => setConvertToChangeOrderDialogOpen(true)}
          disabled={workspace.itemCount === 0}
        >
          <FileBox className="h-4 w-4 mr-2" />
          {t('convertToEco')}
        </Button>
        <Button
          variant="outline"
          onClick={() => setMergeToChangeOrderDialogOpen(true)}
          disabled={workspace.itemCount === 0}
        >
          <GitMerge className="h-4 w-4 mr-2" />
          {t('mergeToEco')}
        </Button>
        <Button variant="destructive" onClick={handleDelete}>
          <Trash2 className="h-4 w-4 mr-2" />
          {tc('delete')}
        </Button>
      </DetailHeader>

      {/* Tabs */}
      <Tabs
        value={activeTab}
        onValueChange={(value) => handleTabChange(value as WorkspaceDetailTab)}
        className="w-full"
      >
        <TabsList className="grid w-full grid-cols-3">
          <TabsTrigger value="overview">{tc('overview')}</TabsTrigger>
          <TabsTrigger value="items">{t('items')}</TabsTrigger>
          <TabsTrigger value="commits">
            {t('commits', { count: commits.length })}
          </TabsTrigger>
        </TabsList>

        {/* Overview Tab */}
        <TabsContent value="overview" className="mt-6 space-y-6">
          <Card>
            <CardHeader>
              <CardTitle>{t('summary')}</CardTitle>
              <CardDescription>{t('summaryDescription')}</CardDescription>
            </CardHeader>
            <CardContent>
              <dl className="grid grid-cols-1 md:grid-cols-2 gap-6">
                <div>
                  <dt className="text-sm font-medium text-fg-muted">
                    {tc('workspaceName')}
                  </dt>
                  <dd className="mt-1 text-lg font-semibold text-fg">
                    {displayName}
                  </dd>
                </div>
                <div>
                  <dt className="text-sm font-medium text-fg-muted">
                    {t('design')}
                  </dt>
                  <dd className="mt-1">
                    <Link
                      to="/designs/$id"
                      params={{ id: workspace.designId }}
                      className="text-lg text-accent-fg hover:underline"
                    >
                      {workspace.designCode || workspace.designName}
                    </Link>
                  </dd>
                </div>
                <div>
                  <dt className="text-sm font-medium text-fg-muted">
                    {t('items')}
                  </dt>
                  <dd className="mt-1 text-lg text-fg">
                    {t('itemCount', { count: workspace.itemCount })}
                  </dd>
                </div>
                <div>
                  <dt className="text-sm font-medium text-fg-muted">
                    {tc('created')}
                  </dt>
                  <dd className="mt-1 text-lg text-fg">
                    {new Date(workspace.createdAt).toLocaleDateString()}
                  </dd>
                </div>
              </dl>
            </CardContent>
          </Card>

          {/* Actions Card */}
          <Card>
            <CardHeader>
              <CardTitle>{t('actions')}</CardTitle>
              <CardDescription>{t('actionsDescription')}</CardDescription>
            </CardHeader>
            <CardContent className="space-y-3">
              <div className="p-4 border border-border-strong rounded-lg">
                <div className="flex items-start gap-3">
                  <FileBox className="h-5 w-5 text-accent-fg mt-1" />
                  <div className="flex-1">
                    <h3 className="font-medium text-fg mb-1">
                      {t('convertToEco')}
                    </h3>
                    <p className="text-sm text-fg-secondary mb-3">
                      {t('convertDescription')}
                    </p>
                    <Button
                      size="sm"
                      onClick={() => setConvertToChangeOrderDialogOpen(true)}
                      disabled={workspace.itemCount === 0}
                    >
                      <FileBox className="h-4 w-4 mr-2" />
                      {t('convertToEco')}
                    </Button>
                  </div>
                </div>
              </div>

              <div className="p-4 border border-border-strong rounded-lg">
                <div className="flex items-start gap-3">
                  <GitMerge className="h-5 w-5 text-purple-600 dark:text-purple-400 mt-1" />
                  <div className="flex-1">
                    <h3 className="font-medium text-fg mb-1">
                      {t('mergeTitle')}
                    </h3>
                    <p className="text-sm text-fg-secondary mb-3">
                      {t('mergeDescription')}
                    </p>
                    <Button
                      size="sm"
                      variant="outline"
                      onClick={() => setMergeToChangeOrderDialogOpen(true)}
                      disabled={workspace.itemCount === 0}
                    >
                      <GitMerge className="h-4 w-4 mr-2" />
                      {t('mergeToEco')}
                    </Button>
                  </div>
                </div>
              </div>
            </CardContent>
          </Card>
        </TabsContent>

        {/* Items Tab */}
        <TabsContent value="items" className="mt-6">
          <WorkspaceItemsPanel workspaceId={workspace.id} />
        </TabsContent>

        {/* Commits Tab */}
        <TabsContent value="commits" className="mt-6">
          <Card>
            <CardHeader>
              <CardTitle>{t('commitHistory')}</CardTitle>
              <CardDescription>{t('commitHistoryDescription')}</CardDescription>
            </CardHeader>
            <CardContent>
              {loadingCommits ? (
                <div className="text-center py-8 text-fg-muted">
                  {t('loadingCommits')}
                </div>
              ) : commits.length === 0 ? (
                <div className="text-center py-8 border rounded-lg">
                  <GitBranch className="h-12 w-12 mx-auto mb-4 opacity-50 text-fg-subtle" />
                  <p className="text-fg-muted">{t('noCommits')}</p>
                  <p className="text-sm text-fg-subtle mt-2">
                    {t('noCommitsDescription')}
                  </p>
                </div>
              ) : (
                <div className="space-y-3">
                  {commits.map((commit) => (
                    <div
                      key={commit.id}
                      className="p-4 bg-surface-muted rounded-lg border border-border-strong"
                    >
                      <div className="font-medium text-fg">
                        {commit.message || t('noMessage')}
                      </div>
                      <div className="text-sm text-fg-muted mt-1">
                        {commit.createdAt instanceof Date
                          ? commit.createdAt.toLocaleString()
                          : new Date(commit.createdAt).toLocaleString()}
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </CardContent>
          </Card>
        </TabsContent>
      </Tabs>

      {/* Dialogs */}
      <ConvertToChangeOrderDialog
        open={convertToChangeOrderDialogOpen}
        onOpenChange={setConvertToChangeOrderDialogOpen}
        workspaceId={workspace.id}
        workspaceName={displayName}
        itemCount={workspace.itemCount}
        onSuccess={(changeOrderId, changeOrderNumber) => {
          showSuccess(
            t('ecoCreatedTitle'),
            t('ecoCreatedDescription', { number: changeOrderNumber }),
          )
          void invalidate('workspaces', 'change-orders')
          router.navigate({
            to: '/change-orders/$id',
            params: { id: changeOrderId },
          })
        }}
      />

      <MergeToChangeOrderDialog
        open={mergeToChangeOrderDialogOpen}
        onOpenChange={setMergeToChangeOrderDialogOpen}
        workspaceId={workspace.id}
        workspaceName={displayName}
        designId={workspace.designId}
        itemCount={workspace.itemCount}
        onSuccess={(changeOrderId) => {
          showSuccess(t('mergedTitle'), t('mergedDescription'))
          void invalidate('workspaces', 'change-orders')
          router.navigate({
            to: '/change-orders/$id',
            params: { id: changeOrderId },
          })
        }}
      />
    </PageContainer>
  )
}
