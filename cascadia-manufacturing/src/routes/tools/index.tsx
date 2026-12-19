// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Cascadia PLM LLC

import { Link, createFileRoute, useNavigate } from '@tanstack/react-router'
import { Plus } from 'lucide-react'
import { z } from 'zod'
import type { Tool } from '@/items/types/tool'
import type { ItemFilters } from '@/query'
import { PageContainer, PageHeader } from '@/components/layout'
import { ToolTable } from '@/components/tools/ToolTable'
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
import {
  LifecycleStateChips,
  selectedStateIds,
  withSelectedStateIds,
} from '@/components/items/LifecycleStateChips'

// Search schema for URL validation (drives useServerDataGrid state sync)
const toolsSearchSchema = z.object({
  search: z.coerce.string().optional(),
  sortBy: z.string().optional(),
  sortOrder: z.enum(['asc', 'desc']).optional(),
  page: z.coerce.number().int().positive().optional(),
  pageSize: z.coerce.number().int().positive().optional(),
  // One per filterable column of the table: a key the schema drops is a
  // filter that cannot round-trip through the URL.
  filter_itemNumber: z.coerce.string().optional(),
  filter_name: z.coerce.string().optional(),
  filter_toolType: z.coerce.string().optional(),
  filter_manufacturer: z.coerce.string().optional(),
  filter_model: z.coerce.string().optional(),
  filter_state: z.coerce.string().optional(),
  filter_location: z.coerce.string().optional(),
})

const TOOL_FILTERS: ItemFilters = { itemType: 'Tool' }
export const Route = createFileRoute('/tools/')({
  validateSearch: toolsSearchSchema,
  component: ToolsListPage,
  loaderDeps: ({ search }) => search,
  loader: async ({ context: { queryClient }, deps }) => {
    const grid = gridParamsFromSearch(deps)
    await Promise.all([
      queryClient.ensureQueryData(itemListQuery<Tool>(TOOL_FILTERS, grid)),
      (async () => {
        const lifecycle = await queryClient.ensureQueryData(
          lifecycleByItemTypeQuery('Tool'),
        )
        await queryClient.ensureQueryData(
          itemCountsQuery(
            TOOL_FILTERS,
            lifecycle.states.map((state) => state.id),
          ),
        )
      })(),
    ])
  },
})

function ToolsListPage() {
  const navigate = useNavigate()
  const { confirm } = useAlertDialog()
  const { handleError, showSuccess } = useErrorHandler()
  const invalidate = useInvalidateResources()

  // Server-side DataGrid with URL state sync
  const { items: tools, dataGridProps } = useServerDataGrid<Tool>({
    query: itemGridQuery<Tool>(TOOL_FILTERS),
  })

  const handleEditTool = (tool: Tool) => {
    if (tool.id) {
      navigate({ to: '/tools/$id', params: { id: tool.id } })
    }
  }

  const handleDeleteTool = (tool: Tool) => {
    if (!tool.id) return

    confirm({
      title: 'Delete Tool',
      description: `Are you sure you want to delete ${tool.itemNumber}? This action cannot be undone.`,
      actionLabel: 'Delete',
      cancelLabel: 'Cancel',
      variant: 'destructive',
      onConfirm: async () => {
        try {
          await apiFetch(`/api/v1/tools/${tool.id}`, {
            method: 'DELETE',
          })

          showSuccess('Tool deleted', `${tool.itemNumber} has been deleted`)
          await invalidate('tools')
        } catch (error) {
          handleError(error, { title: 'Failed to delete tool' })
        }
      },
    })
  }

  return (
    <PageContainer>
      <PageHeader title="Tools">
        <Link to="/tools/new">
          <Button>
            <Plus className="h-4 w-4 mr-2" />
            Create Tool
          </Button>
        </Link>
      </PageHeader>

      {/* One chip per lifecycle state that has rows, from configuration */}
      <LifecycleStateChips
        itemType="Tool"
        filters={TOOL_FILTERS}
        selected={selectedStateIds(dataGridProps.columnFilters)}
        onSelectedChange={(stateIds) =>
          dataGridProps.onColumnFiltersChange(
            withSelectedStateIds(dataGridProps.columnFilters, stateIds),
          )
        }
      />

      <ToolTable
        items={tools}
        onEdit={handleEditTool}
        onDelete={handleDeleteTool}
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
