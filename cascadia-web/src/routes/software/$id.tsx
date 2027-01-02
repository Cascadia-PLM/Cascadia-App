// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Cascadia PLM LLC

import { createFileRoute, useNavigate, useRouter } from '@tanstack/react-router'
import { useQuery } from '@tanstack/react-query'
import { useTranslation } from 'react-i18next'
import { z } from 'zod'
import { softwareDetailRoute_i18n_namespace } from './$id.i18n'
import type { Software } from '@cascadia/commons/items/types/software'
import type { SoftwareDetailTab } from '@/components/software/SoftwareDetail'
import type { ItemDeleteIntent } from '@/components/items/itemBranchActions'
import { deleteItemByIntent } from '@/components/items/itemBranchActions'
import {
  SOFTWARE_DETAIL_TABS,
  SoftwareDetail,
} from '@/components/software/SoftwareDetail'
import { useErrorHandler } from '@/hooks/useErrorHandler'
import {
  designListQuery,
  entityQuery,
  fileMetadataQuery,
  useInvalidateResources,
} from '@/query'
import { apiFetch } from '@/api/client'

// Version-context params + tab. useVersionContext reads and writes
// branch/tag/commit through the URL; validateSearch strips anything the
// schema does not name, so without these a context switch (or a
// revise-checkout navigation) silently lands back on main.
const softwareDetailSearchSchema = z.object({
  branch: z.string().uuid().optional(),
  tag: z.string().uuid().optional(),
  commit: z.string().uuid().optional(),
  tab: z.enum(SOFTWARE_DETAIL_TABS).optional().default('details'),
})

export const Route = createFileRoute('/software/$id')({
  component: SoftwareDetailPage,
  validateSearch: softwareDetailSearchSchema,
  loader: async ({ context: { queryClient }, params }) => {
    const [software] = await Promise.all([
      queryClient.ensureQueryData(
        entityQuery<Software>('software', params.id, 'software'),
      ),
      queryClient.ensureQueryData(designListQuery()),
    ])

    if (software.buildArtifactFileId) {
      // Artifact metadata is supplementary: a stale/deleted pointer should
      // leave the detail usable with its fallback label, not fail the route.
      await queryClient
        .ensureQueryData(fileMetadataQuery(software.buildArtifactFileId))
        .catch(() => undefined)
    }
  },
})

function SoftwareDetailPage() {
  const { t } = useTranslation(softwareDetailRoute_i18n_namespace)
  const router = useRouter()
  const navigate = useNavigate()
  const { showSuccess } = useErrorHandler()
  const invalidate = useInvalidateResources()
  const { id } = Route.useParams()
  const { data: software } = useQuery(
    entityQuery<Software>('software', id, 'software'),
  )
  const { data: designs = [] } = useQuery(designListQuery())
  const search = Route.useSearch()

  if (!software) return null

  const handleSave = async (updated: Software) => {
    if (!software.id) return

    await apiFetch(`/api/v1/software/${software.id}`, {
      method: 'PUT',
      body: JSON.stringify(updated),
    })

    showSuccess(
      t('updatedTitle'),
      t('updatedDescription', { itemNumber: updated.itemNumber }),
    )
    await invalidate('software')
  }

  const handleDelete = async (intent: ItemDeleteIntent) => {
    if (!software.id) return

    await deleteItemByIntent({
      itemId: software.id,
      mainDeletePath: `/api/v1/software/${software.id}`,
      intent,
    })

    await invalidate('software', 'change-orders')
    if (intent.kind === 'change-order') {
      showSuccess(
        t('removedFromEcoTitle'),
        t('removedFromEcoDescription', { itemNumber: software.itemNumber }),
      )
      return
    }

    if (intent.kind === 'branch') {
      showSuccess(
        t('branchDeletionTitle'),
        t('branchDeletedDescription', { itemNumber: software.itemNumber }),
      )
    } else {
      showSuccess(
        t('deletedTitle'),
        t('deletedDescription', { itemNumber: software.itemNumber }),
      )
    }
    navigate({ to: '/software' })
  }

  const handleCancel = () => {
    navigate({ to: '/software' })
  }

  const handleTabChange = (tab: SoftwareDetailTab) => {
    router.navigate({
      to: '/software/$id',
      params: { id: software.id ?? '' },
      search: {
        ...search,
        tab,
      },
      replace: true,
    })
  }

  return (
    <SoftwareDetail
      software={software}
      designs={designs}
      onSave={handleSave}
      onDelete={handleDelete}
      onCancel={handleCancel}
      activeTab={search.tab}
      onTabChange={handleTabChange}
    />
  )
}
