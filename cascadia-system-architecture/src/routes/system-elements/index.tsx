// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Cascadia PLM LLC
import { Link, createFileRoute, useNavigate } from '@tanstack/react-router'
import { Plus } from 'lucide-react'
import { z } from 'zod'
import type { SystemElement } from '@/items/types/system-element'
import type { ItemFilters } from '@/query'
import { PageContainer, PageHeader } from '@/components/layout'
import { SystemElementTable } from '@/components/system-elements/SystemElementTable'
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
const systemElementsSearchSchema = z.object({
  search: z.coerce.string().optional(),
  sortBy: z.string().optional(),
  sortOrder: z.enum(['asc', 'desc']).optional(),
  page: z.coerce.number().int().positive().optional(),
  pageSize: z.coerce.number().int().positive().optional(),
  // One per filterable column of the table: a key the schema drops is a
  // filter that cannot round-trip through the URL.
  filter_itemNumber: z.coerce.string().optional(),
  filter_name: z.coerce.string().optional(),
  filter_elementKind: z.coerce.string().optional(),
  filter_state: z.coerce.string().optional(),
  programId: z.string().uuid().optional(),
  designId: z.string().uuid().optional(),
  // Version context params
  branch: z.string().uuid().optional(),
  tag: z.string().uuid().optional(),
  commit: z.string().uuid().optional(),
})

type SystemElementsSearch = z.infer<typeof systemElementsSearchSchema>

// Shared by the loader and the component so both key on identical filters.
function elementFilters(search: SystemElementsSearch): ItemFilters {
  return {
    itemType: 'SystemElement',
    programId: search.programId,
    designId: search.designId,
    branch: search.branch,
    tag: search.tag,
    commit: search.commit,
  }
}

export const Route = createFileRoute('/system-elements/')({
  validateSearch: systemElementsSearchSchema,
  component: SystemElementsListPage,
  loaderDeps: ({ search }) => search,
  loader: async ({ context: { queryClient }, deps }) => {
    const filters = elementFilters(deps)
    await Promise.all([
      queryClient.ensureQueryData(
        itemListQuery<SystemElement>(filters, gridParamsFromSearch(deps)),
      ),
      (async () => {
        const lifecycle = await queryClient.ensureQueryData(
          lifecycleByItemTypeQuery('SystemElement'),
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

function SystemElementsListPage() {
  const navigate = useNavigate()
  const { confirm } = useAlertDialog()
  const { handleError, showSuccess } = useErrorHandler()
  const invalidate = useInvalidateResources()
  const searchParams = Route.useSearch()
  const filters = elementFilters(searchParams)

  const { items: elements, dataGridProps } = useServerDataGrid<SystemElement>({
    query: itemGridQuery<SystemElement>(filters),
  })

  const selectedDesignId = searchParams.designId
  const { context, contextLabel, isEditable } =
    useVersionContext(selectedDesignId)

  const handleEdit = (element: SystemElement) => {
    if (element.id) {
      navigate({ to: '/system-elements/$id', params: { id: element.id } })
    }
  }

  const handleDelete = (element: SystemElement) => {
    if (!element.id) return
    confirm({
      title: 'Delete System Element',
      description: `Are you sure you want to delete ${element.itemNumber}? This action cannot be undone.`,
      actionLabel: 'Delete',
      cancelLabel: 'Cancel',
      variant: 'destructive',
      onConfirm: async () => {
        try {
          await apiFetch(`/api/v1/system-elements/${element.id}`, {
            method: 'DELETE',
          })
          showSuccess(
            'System element deleted',
            `${element.itemNumber} has been deleted`,
          )
          await invalidate('system-elements')
        } catch (error) {
          handleError(error, { title: 'Failed to delete system element' })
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
      default:
        return 'default'
    }
  }

  return (
    <PageContainer>
      <PageHeader
        title="System Elements"
        badge={
          selectedDesignId && (
            <Badge variant={getContextBadgeVariant()} className="text-sm">
              {contextLabel}
            </Badge>
          )
        }
      >
        <Link
          to="/system-elements/new"
          search={selectedDesignId ? { designId: selectedDesignId } : {}}
        >
          <Button disabled={!isEditable && context.type !== 'main'}>
            <Plus className="h-4 w-4 mr-2" />
            Create System Element
          </Button>
        </Link>
      </PageHeader>

      {/* One chip per lifecycle state that has rows, from configuration */}
      <LifecycleStateChips
        itemType="SystemElement"
        filters={filters}
        selected={selectedStateIds(dataGridProps.columnFilters)}
        onSelectedChange={(stateIds) =>
          dataGridProps.onColumnFiltersChange(
            withSelectedStateIds(dataGridProps.columnFilters, stateIds),
          )
        }
      />

      <SystemElementTable
        elements={elements}
        onEdit={handleEdit}
        onDelete={handleDelete}
        grid={dataGridProps}
      />
    </PageContainer>
  )
}
