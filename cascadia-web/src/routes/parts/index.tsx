// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Cascadia PLM LLC
import { useTranslation } from 'react-i18next'
import { partsList_i18n_namespace } from './index.i18n'
import { common_i18n_namespace } from '@/i18n/common.i18n'


import { Link, createFileRoute, useNavigate } from '@tanstack/react-router'
import { Plus } from 'lucide-react'
import { z } from 'zod'
import type { Part } from '@cascadia/commons/items/types/part'
import type { ItemFilters } from '@/query'
import { PageContainer, PageHeader } from '@/components/layout'
import { PartTable } from '@/components/parts/PartTable'
import { ImportButton } from '@/components/import'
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
import {
  LifecycleStateChips,
  selectedStateIds,
  withSelectedStateIds,
} from '@/components/items/LifecycleStateChips'

// Search schema for URL validation
const partsSearchSchema = z.object({
  search: z.coerce.string().optional(),
  sortBy: z.string().optional(),
  sortOrder: z.enum(['asc', 'desc']).optional(),
  page: z.coerce.number().int().positive().optional(),
  pageSize: z.coerce.number().int().positive().optional(),
  // One per filterable column of the table: a key the schema drops is a
  // filter that cannot round-trip through the URL.
  filter_itemNumber: z.coerce.string().optional(),
  filter_name: z.coerce.string().optional(),
  filter_configurable: z.coerce.string().optional(),
  filter_partType: z.coerce.string().optional(),
  filter_material: z.coerce.string().optional(),
  filter_state: z.coerce.string().optional(),
  filter_cost: z.coerce.string().optional(),
  programId: z.string().uuid().optional(),
  designId: z.string().uuid().optional(),
  // Version context params
  branch: z.string().uuid().optional(),
  tag: z.string().uuid().optional(),
  commit: z.string().uuid().optional(),
})

type PartsSearch = z.infer<typeof partsSearchSchema>

// Built from the URL by both the loader and the page, so the two derive the
// same query key and share one fetch.
function partFilters(search: PartsSearch): ItemFilters {
  return {
    itemType: 'Part',
    programId: search.programId,
    designId: search.designId,
    branch: search.branch,
    tag: search.tag,
    commit: search.commit,
  }
}

export const Route = createFileRoute('/parts/')({
  validateSearch: partsSearchSchema,
  component: PartsListPage,
  loaderDeps: ({ search }) => search,
  loader: async ({ context: { queryClient }, deps }) => {
    const filters = partFilters(deps)
    const grid = gridParamsFromSearch(deps)
    await Promise.all([
      queryClient.ensureQueryData(itemListQuery<Part>(filters, grid)),
      (async () => {
        const lifecycle = await queryClient.ensureQueryData(
          lifecycleByItemTypeQuery('Part'),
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

function PartsListPage() {
  const { t } = useTranslation(partsList_i18n_namespace)
  const { t: tc } = useTranslation(common_i18n_namespace)
  const navigate = useNavigate()
  const { confirm } = useAlertDialog()
  const { handleError, showSuccess } = useErrorHandler()
  const invalidate = useInvalidateResources()
  const searchParams = Route.useSearch()

  const filters = partFilters(searchParams)

  // Get selected design from URL
  const selectedDesignId = searchParams.designId

  // Version context management
  const { context, contextLabel, isEditable } =
    useVersionContext(selectedDesignId)

  // Server-side DataGrid with URL state sync
  const { items: parts, dataGridProps } = useServerDataGrid<Part>({
    query: itemGridQuery<Part>(filters),
  })

  // Navigate to detail page for editing
  const handleEditPart = (part: Part) => {
    if (part.id) {
      navigate({ to: '/parts/$id', params: { id: part.id } })
    }
  }

  const handleDeletePart = (part: Part) => {
    if (!part.id) return

    confirm({
      title: t('deleteTitle'),
      description: t('deleteDescription', { number: part.itemNumber }),
      actionLabel: tc('delete'),
      cancelLabel: tc('cancel'),
      variant: 'destructive',
      onConfirm: async () => {
        try {
          await apiFetch(`/api/v1/parts/${part.id}`, {
            method: 'DELETE',
          })

          showSuccess(
            t('deletedTitle'),
            t('deletedDescription', { number: part.itemNumber }),
          )
          await invalidate('parts')
        } catch (error) {
          handleError(error, { title: t('deleteFailed') })
        }
      },
    })
  }

  // Get context badge variant
  const getContextBadgeVariant = () => {
    switch (context.type) {
      case 'main':
        return 'default'
      case 'branch':
        return 'secondary'
      case 'tag':
        return 'outline'
      case 'commit':
        return 'outline'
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
        <ImportButton
          designId={selectedDesignId}
          onImportComplete={() => {
            void invalidate('parts')
          }}
        />
        <Link
          to="/parts/new"
          search={selectedDesignId ? { designId: selectedDesignId } : undefined}
          data-testid="create-part-link"
        >
          <Button
            disabled={!isEditable && context.type !== 'main'}
            data-testid="create-part-button"
          >
            <Plus className="h-4 w-4 mr-2" />
            {t('createPart')}
          </Button>
        </Link>
      </PageHeader>

      {/* One chip per lifecycle state that has rows, from configuration */}
      <LifecycleStateChips
        itemType="Part"
        filters={filters}
        selected={selectedStateIds(dataGridProps.columnFilters)}
        onSelectedChange={(stateIds) =>
          dataGridProps.onColumnFiltersChange(
            withSelectedStateIds(dataGridProps.columnFilters, stateIds),
          )
        }
      />

      <PartTable
        items={parts}
        onEdit={handleEditPart}
        onDelete={handleDeletePart}
        // Server-side operations with URL state sync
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
