// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Cascadia PLM LLC

import { createFileRoute, useNavigate, useRouter } from '@tanstack/react-router'
import { useQuery } from '@tanstack/react-query'
import { useTranslation } from 'react-i18next'
import { z } from 'zod'
import { issueDetailRoute_i18n_namespace } from './$id.i18n'
import type { Issue } from '@cascadia/commons/items/types/issue'
import type { IssueDetailTab } from '@/components/issues/IssueDetail'
import { ISSUE_DETAIL_TABS, IssueDetail } from '@/components/issues/IssueDetail'
import { useErrorHandler } from '@/hooks/useErrorHandler'
import { designListQuery, entityQuery, useInvalidateResources } from '@/query'
import { apiFetch } from '@/api/client'

const issueDetailSearchSchema = z.object({
  tab: z.enum(ISSUE_DETAIL_TABS).optional().default('details'),
})

export const Route = createFileRoute('/issues/$id')({
  component: IssueDetailPage,
  validateSearch: issueDetailSearchSchema,
  loader: async ({ context: { queryClient }, params }) => {
    await Promise.all([
      queryClient.ensureQueryData(
        entityQuery<Issue>('issues', params.id, 'issue'),
      ),
      queryClient.ensureQueryData(designListQuery()),
    ])
  },
})

function IssueDetailPage() {
  const { t } = useTranslation(issueDetailRoute_i18n_namespace)
  const router = useRouter()
  const navigate = useNavigate()
  const { showSuccess } = useErrorHandler()
  const invalidate = useInvalidateResources()
  const { id } = Route.useParams()
  const { data: issue } = useQuery(entityQuery<Issue>('issues', id, 'issue'))
  const { data: designs = [] } = useQuery(designListQuery())
  const search = Route.useSearch()

  if (!issue) return null

  const handleSave = async (updatedIssue: Issue) => {
    if (!issue.id) return

    await apiFetch(`/api/v1/issues/${issue.id}`, {
      method: 'PUT',
      body: JSON.stringify(updatedIssue),
    })

    showSuccess(
      t('updatedTitle'),
      t('updatedDescription', { itemNumber: updatedIssue.itemNumber }),
    )
    await invalidate('issues')
  }

  const handleDelete = async () => {
    if (!issue.id) return

    await apiFetch(`/api/v1/issues/${issue.id}`, {
      method: 'DELETE',
    })

    showSuccess(
      t('deletedTitle'),
      t('deletedDescription', { itemNumber: issue.itemNumber }),
    )
    await invalidate('issues')
    navigate({ to: '/issues' })
  }

  const handleCancel = () => {
    navigate({ to: '/issues' })
  }

  const handleTabChange = (tab: IssueDetailTab) => {
    router.navigate({
      to: '/issues/$id',
      params: { id: issue.id ?? '' },
      search: {
        tab,
      },
      replace: true,
    })
  }

  return (
    <IssueDetail
      issue={issue}
      designs={designs}
      onSave={handleSave}
      onDelete={handleDelete}
      onCancel={handleCancel}
      onTransitioned={() => {
        showSuccess(t('transitionedTitle'), t('transitionedDescription'))
        void invalidate('lifecycles')
      }}
      activeTab={search.tab}
      onTabChange={handleTabChange}
    />
  )
}
