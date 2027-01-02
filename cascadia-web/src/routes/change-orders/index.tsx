// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Cascadia PLM LLC

import { Link, createFileRoute, useNavigate } from '@tanstack/react-router'
import { Plus } from 'lucide-react'
import { useTranslation } from 'react-i18next'
import { z } from 'zod'
import { changeOrdersList_i18n_namespace } from './index.i18n'
import type { ChangeOrder } from '@cascadia/commons/items/types/change-order'
import type { ItemFilters } from '@/query'
import { PageContainer, PageHeader } from '@/components/layout'
import { ChangeOrderTable } from '@/components/change-orders/ChangeOrderTable'
import { useServerDataGrid } from '@/hooks/useServerDataGrid'
import { Button } from '@/components/ui'
import { useAlertDialog } from '@/hooks/useAlertDialog'
import { useErrorHandler } from '@/hooks/useErrorHandler'
import {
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

// The states behind the stat cards, counted in one request rather than one
// probe request each.
// Search schema for URL validation. The grid params are validated here too —
// anything the schema drops is a param `useServerDataGrid` cannot round-trip
// through the URL.
const changeOrdersSearchSchema = z.object({
  search: z.coerce.string().optional(),
  sortBy: z.string().optional(),
  sortOrder: z.enum(['asc', 'desc']).optional(),
  page: z.coerce.number().int().positive().optional(),
  pageSize: z.coerce.number().int().positive().optional(),
  // One per filterable column of the table: a key the schema drops is a
  // filter that cannot round-trip through the URL.
  filter_itemNumber: z.coerce.string().optional(),
  filter_name: z.coerce.string().optional(),
  filter_changeType: z.coerce.string().optional(),
  filter_priority: z.coerce.string().optional(),
  filter_state: z.coerce.string().optional(),
  filter_riskLevel: z.coerce.string().optional(),
  programId: z.string().uuid().optional(),
  designId: z.string().uuid().optional(),
  createNew: z.boolean().optional(),
})

type ChangeOrdersSearch = z.infer<typeof changeOrdersSearchSchema>

// Shared by the loader and the component so both key on identical filters.
function changeOrderFilters(search: ChangeOrdersSearch): ItemFilters {
  return {
    itemType: 'ChangeOrder',
    programId: search.programId,
    designId: search.designId,
  }
}

export const Route = createFileRoute('/change-orders/')({
  validateSearch: changeOrdersSearchSchema,
  component: ChangeOrdersListPage,
  // The whole search object, so the loader can derive the very same grid
  // params the component derives — same params, same query key, one fetch.
  loaderDeps: ({ search }) => search,
  loader: async ({ context: { queryClient }, deps }) => {
    const filters = changeOrderFilters(deps)
    await Promise.all([
      queryClient.ensureQueryData(
        itemListQuery<ChangeOrder>(filters, gridParamsFromSearch(deps)),
      ),
      (async () => {
        const lifecycle = await queryClient.ensureQueryData(
          lifecycleByItemTypeQuery('ChangeOrder'),
        )
        await queryClient.ensureQueryData(
          itemCountsQuery(
            filters,
            lifecycle.states.map((state) => state.id),
          ),
        )
      })(),
    ])
  },
})

function ChangeOrdersListPage() {
  const { t } = useTranslation(changeOrdersList_i18n_namespace)
  const { t: tc } = useTranslation(common_i18n_namespace)
  const navigate = useNavigate()
  const { confirm } = useAlertDialog()
  const { handleError, showSuccess } = useErrorHandler()
  const invalidate = useInvalidateResources()
  const searchParams = Route.useSearch()

  const filters = changeOrderFilters(searchParams)

  const { items: changeOrders, dataGridProps } = useServerDataGrid<ChangeOrder>(
    {
      query: itemGridQuery<ChangeOrder>(filters),
    },
  )

  // Navigate to detail page for editing
  const handleEditChangeOrder = (changeOrder: ChangeOrder) => {
    if (changeOrder.id) {
      navigate({ to: '/change-orders/$id', params: { id: changeOrder.id } })
    }
  }

  const handleDeleteChangeOrder = (changeOrder: ChangeOrder) => {
    if (!changeOrder.id) return

    confirm({
      title: t('deleteTitle'),
      description: t('deleteDescription', {
        itemNumber: changeOrder.itemNumber,
      }),
      actionLabel: tc('delete'),
      cancelLabel: tc('cancel'),
      variant: 'destructive',
      onConfirm: async () => {
        try {
          await apiFetch(`/api/v1/change-orders/${changeOrder.id}`, {
            method: 'DELETE',
          })

          showSuccess(
            t('deletedTitle'),
            t('deletedDescription', { itemNumber: changeOrder.itemNumber }),
          )
          await invalidate('change-orders')
        } catch (error) {
          handleError(error, { title: t('deleteFailed') })
        }
      },
    })
  }

  return (
    <PageContainer>
      <PageHeader title={tc('changeOrders')}>
        <Link to="/change-orders/new">
          <Button>
            <Plus className="h-4 w-4 mr-2" />
            {t('createChangeOrder')}
          </Button>
        </Link>
      </PageHeader>

      {/* One chip per lifecycle state that has rows, from configuration */}
      <LifecycleStateChips
        itemType="ChangeOrder"
        filters={filters}
        selected={selectedStateIds(dataGridProps.columnFilters)}
        onSelectedChange={(stateIds) =>
          dataGridProps.onColumnFiltersChange(
            withSelectedStateIds(dataGridProps.columnFilters, stateIds),
          )
        }
      />

      <ChangeOrderTable
        items={changeOrders}
        onEdit={handleEditChangeOrder}
        onDelete={handleDeleteChangeOrder}
        grid={dataGridProps}
      />
    </PageContainer>
  )
}
