// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Cascadia PLM LLC

import { Link, createFileRoute, useNavigate } from '@tanstack/react-router'
import { useTranslation } from 'react-i18next'
import { Plus } from 'lucide-react'
import { z } from 'zod'
import { softwareIndex_i18n_namespace } from './index.i18n'
import type { Software } from '@cascadia/commons/items/types/software'
import type { ItemFilters } from '@/query'
import { PageContainer, PageHeader } from '@/components/layout'
import { SoftwareTable } from '@/components/software/SoftwareTable'
import { useVersionContext } from '@/hooks/useVersionContext'
import { useServerDataGrid } from '@/hooks/useServerDataGrid'
import { Badge, Button } from '@/components/ui'
import { useAlertDialog } from '@/hooks/useAlertDialog'
import { useErrorHandler } from '@/hooks/useErrorHandler'
import {
  designListQuery,
  gridParamsFromSearch,
  itemCountsQuery,
  itemGridQuery,
  itemListQuery,
  lifecycleByItemTypeQuery,
  useInvalidateResources,
} from '@/query'
import { apiFetch } from '@/api/client'
import { common_i18n_namespace } from '@/i18n/common.i18n'
import {
  LifecycleStateChips,
  selectedStateIds,
  withSelectedStateIds,
} from '@/components/items/LifecycleStateChips'

// Search schema for URL validation (drives useServerDataGrid state sync)
const softwareSearchSchema = z.object({
  search: z.coerce.string().optional(),
  sortBy: z.string().optional(),
  sortOrder: z.enum(['asc', 'desc']).optional(),
  page: z.coerce.number().int().positive().optional(),
  pageSize: z.coerce.number().int().positive().optional(),
  // One per filterable column of the table: a key the schema drops is a
  // filter that cannot round-trip through the URL.
  filter_itemNumber: z.coerce.string().optional(),
  filter_name: z.coerce.string().optional(),
  filter_softwareType: z.coerce.string().optional(),
  filter_version: z.coerce.string().optional(),
  filter_targetHardware: z.coerce.string().optional(),
  filter_sourceMode: z.coerce.string().optional(),
  filter_state: z.coerce.string().optional(),
  programId: z.string().uuid().optional(),
  designId: z.string().uuid().optional(),
  branch: z.string().uuid().optional(),
  tag: z.string().uuid().optional(),
  commit: z.string().uuid().optional(),
})

type SoftwareSearch = z.infer<typeof softwareSearchSchema>

function softwareFilters(search: SoftwareSearch): ItemFilters {
  return {
    itemType: 'Software',
    programId: search.programId,
    designId: search.designId,
    branch: search.branch,
    tag: search.tag,
    commit: search.commit,
  }
}
export const Route = createFileRoute('/software/')({
  validateSearch: softwareSearchSchema,
  component: SoftwareListPage,
  loaderDeps: ({ search }) => search,
  loader: async ({ context: { queryClient }, deps }) => {
    const filters = softwareFilters(deps)
    const grid = gridParamsFromSearch(deps)
    await Promise.all([
      queryClient.ensureQueryData(itemListQuery<Software>(filters, grid)),
      (async () => {
        const lifecycle = await queryClient.ensureQueryData(
          lifecycleByItemTypeQuery('Software'),
        )
        await queryClient.ensureQueryData(
          itemCountsQuery(
            filters,
            lifecycle.states.map((state) => state.id),
          ),
        )
      })(),
      queryClient.ensureQueryData(designListQuery()),
    ])
  },
})

function SoftwareListPage() {
  const { t } = useTranslation(softwareIndex_i18n_namespace)
  const { t: tc } = useTranslation(common_i18n_namespace)
  const navigate = useNavigate()
  const { confirm } = useAlertDialog()
  const { handleError, showSuccess } = useErrorHandler()
  const invalidate = useInvalidateResources()
  const searchParams = Route.useSearch()
  const filters = softwareFilters(searchParams)
  const selectedDesignId = searchParams.designId
  const { context, contextLabel, isEditable } =
    useVersionContext(selectedDesignId)

  const { items: softwareItems, dataGridProps } = useServerDataGrid<Software>({
    query: itemGridQuery<Software>(filters),
  })

  const handleEdit = (sw: Software) => {
    if (sw.id) {
      navigate({ to: '/software/$id', params: { id: sw.id } })
    }
  }

  const handleDelete = (sw: Software) => {
    if (!sw.id) return

    confirm({
      title: t('deleteTitle'),
      description: t('deleteDescription', { itemNumber: sw.itemNumber }),
      actionLabel: tc('delete'),
      cancelLabel: tc('cancel'),
      variant: 'destructive',
      onConfirm: async () => {
        try {
          await apiFetch(`/api/v1/software/${sw.id}`, {
            method: 'DELETE',
          })

          showSuccess(
            t('deletedTitle'),
            t('deletedDescription', { itemNumber: sw.itemNumber }),
          )
          await invalidate('software')
        } catch (error) {
          handleError(error, { title: t('deleteFailed') })
        }
      },
    })
  }

  const getContextBadgeVariant = () => {
    switch (context.type) {
      case 'branch':
        return 'secondary'
      case 'tag':
      case 'commit':
        return 'outline'
      case 'main':
      default:
        return 'default'
    }
  }

  return (
    <PageContainer>
      <PageHeader
        title={t('title')}
        badge={
          selectedDesignId && (
            <Badge variant={getContextBadgeVariant()} className="text-sm">
              {contextLabel}
            </Badge>
          )
        }
      >
        <Link
          to="/software/new"
          search={selectedDesignId ? { designId: selectedDesignId } : undefined}
        >
          <Button disabled={!isEditable && context.type !== 'main'}>
            <Plus className="h-4 w-4 mr-2" />
            {t('createSoftware')}
          </Button>
        </Link>
      </PageHeader>

      {/* One chip per lifecycle state that has rows, from configuration */}
      <LifecycleStateChips
        itemType="Software"
        filters={filters}
        selected={selectedStateIds(dataGridProps.columnFilters)}
        onSelectedChange={(stateIds) =>
          dataGridProps.onColumnFiltersChange(
            withSelectedStateIds(dataGridProps.columnFilters, stateIds),
          )
        }
      />

      <SoftwareTable
        items={softwareItems}
        onEdit={handleEdit}
        onDelete={handleDelete}
        serverSidePagination={dataGridProps.serverSidePagination}
        serverSideOperations={dataGridProps.serverSideOperations}
        totalRows={dataGridProps.totalRows}
        isLoading={dataGridProps.isLoading}
        sorting={dataGridProps.sorting}
        onSortingChange={dataGridProps.onSortingChange}
        columnFilters={dataGridProps.columnFilters}
        onColumnFiltersChange={dataGridProps.onColumnFiltersChange}
        globalFilter={dataGridProps.globalFilter}
        onGlobalFilterChange={dataGridProps.onGlobalFilterChange}
        pagination={dataGridProps.pagination}
        onPaginationChange={dataGridProps.onPaginationChange}
        onPageChange={dataGridProps.onPageChange}
      />
    </PageContainer>
  )
}
