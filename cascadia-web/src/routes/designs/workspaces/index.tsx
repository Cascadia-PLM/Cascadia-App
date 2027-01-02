// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Cascadia PLM LLC

import { Link, createFileRoute } from '@tanstack/react-router'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { GitBranch, Trash2 } from 'lucide-react'
import { useTranslation } from 'react-i18next'
import { workspacesList_i18n_namespace } from './index.i18n'
import type { Workspace } from '@/query'
import { PageContainer, PageHeader } from '@/components/layout'
import { common_i18n_namespace } from '@/i18n/common.i18n'
import {
  Badge,
  Button,
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from '@/components/ui'
import { useAlertDialog } from '@/hooks/useAlertDialog'
import { useErrorHandler } from '@/hooks/useErrorHandler'
import {
  useInvalidateResources,
  workspaceDetailQuery,
  workspaceListQuery,
} from '@/query'
import { apiFetch } from '@/api/client'

export const Route = createFileRoute('/designs/workspaces/')({
  component: WorkspacesPage,
  loader: ({ context: { queryClient } }) =>
    queryClient.ensureQueryData(workspaceListQuery()),
})

function WorkspacesPage() {
  const { t } = useTranslation(workspacesList_i18n_namespace)
  const { t: tc } = useTranslation(common_i18n_namespace)
  const queryClient = useQueryClient()
  const { confirm } = useAlertDialog()
  const { handleError, showSuccess } = useErrorHandler()
  const invalidate = useInvalidateResources()
  const { data: workspaces = [] } = useQuery(workspaceListQuery())

  const handleDeleteWorkspace = async (workspace: Workspace) => {
    const displayName = workspace.name.replace('workspace/', '')

    // Fetch the draft count to show in the confirmation — only items created
    // on the workspace die with it
    let draftCount = 0
    try {
      const detail = await queryClient.fetchQuery(
        workspaceDetailQuery(workspace.id),
      )
      draftCount = detail.workspaceOnlyItemCount
    } catch {
      // If we can't fetch, proceed without count
    }

    const description = [
      t('deleteDescription', {
        name: displayName,
        designName: workspace.designName,
      }),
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
          await apiFetch(`/api/v1/workspaces/${workspace.id}`, {
            method: 'DELETE',
          })

          showSuccess(
            t('deletedTitle'),
            t('deletedDescription', { name: displayName }),
          )
          await invalidate('workspaces')
        } catch (error) {
          handleError(error, { title: t('deleteFailed') })
        }
      },
    })
  }

  // Group workspaces by design
  const workspacesByDesign = workspaces.reduce<
    Record<string, { designName: string; workspaces: Array<Workspace> }>
  >((acc, ws) => {
    const group = (acc[ws.designId] ??= {
      designName: ws.designName,
      workspaces: [],
    })
    group.workspaces.push(ws)
    return acc
  }, {})

  return (
    <PageContainer>
      <PageHeader title={t('title')} />

      {/* Workspaces by Design */}
      {Object.keys(workspacesByDesign).length === 0 ? (
        <Card>
          <CardContent className="py-12 text-center">
            <GitBranch className="h-12 w-12 text-fg-subtle mx-auto mb-4" />
            <h3 className="text-lg font-medium text-fg mb-2">
              {t('emptyTitle')}
            </h3>
            <p className="text-fg-secondary max-w-md mx-auto">
              {t('emptyDescription')}
            </p>
          </CardContent>
        </Card>
      ) : (
        Object.entries(workspacesByDesign).map(
          ([designId, { designName, workspaces: designWorkspaces }]) => (
            <Card key={designId}>
              <CardHeader>
                <CardTitle className="flex items-center gap-2">
                  <Link
                    to="/designs/$id"
                    params={{ id: designId }}
                    className="hover:underline"
                  >
                    {designName}
                  </Link>
                </CardTitle>
                <CardDescription>
                  {t('workspaceCount', { count: designWorkspaces.length })}
                </CardDescription>
              </CardHeader>
              <CardContent>
                <div className="space-y-3">
                  {designWorkspaces.map((workspace) => {
                    const displayName = workspace.name.replace('workspace/', '')
                    return (
                      <div
                        key={workspace.id}
                        className="flex items-center justify-between p-3 bg-surface-muted rounded-lg hover:bg-surface-muted transition-colors"
                      >
                        <Link
                          to="/designs/workspaces/$id"
                          params={{ id: workspace.id }}
                          className="flex items-center gap-3 flex-1"
                        >
                          <GitBranch className="h-5 w-5 text-accent-fg" />
                          <div>
                            <div className="font-medium text-fg hover:text-accent-fg">
                              {displayName}
                            </div>
                            <div className="text-sm text-fg-muted">
                              {t('createdWithDate', {
                                date: new Date(
                                  workspace.createdAt,
                                ).toLocaleDateString(),
                              })}
                            </div>
                          </div>
                          {workspace.isLocked && (
                            <Badge variant="secondary">{tc('locked')}</Badge>
                          )}
                        </Link>
                        <Button
                          aria-label={tc('delete')}
                          variant="ghost"
                          size="icon"
                          onClick={() => handleDeleteWorkspace(workspace)}
                          className="text-fg-muted hover:text-danger-fg"
                        >
                          <Trash2 className="h-4 w-4" />
                        </Button>
                      </div>
                    )
                  })}
                </div>
              </CardContent>
            </Card>
          ),
        )
      )}
    </PageContainer>
  )
}
