// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Cascadia PLM LLC

import { Link, createFileRoute, useNavigate } from '@tanstack/react-router'
import { Plus } from 'lucide-react'
import { z } from 'zod'
import type { TestPlan } from '@/items/types/testplan'
import type { ItemFilters } from '@/query'
import { PageContainer, PageHeader } from '@/components/layout'
import { TestPlanTable } from '@/components/tests'
import { useVersionContext } from '@/hooks/useVersionContext'
import { useServerDataGrid } from '@/hooks/useServerDataGrid'
import { Badge, Button, Card, CardContent } from '@/components/ui'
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

// The states behind the stat cards, counted in one request rather than one
// probe request each.
const testPlansSearchSchema = z.object({
  search: z.coerce.string().optional(),
  sortBy: z.string().optional(),
  sortOrder: z.enum(['asc', 'desc']).optional(),
  page: z.coerce.number().int().positive().optional(),
  pageSize: z.coerce.number().int().positive().optional(),
  // One per filterable column of the table: a key the schema drops is a
  // filter that cannot round-trip through the URL.
  filter_itemNumber: z.coerce.string().optional(),
  filter_name: z.coerce.string().optional(),
  filter_environment: z.coerce.string().optional(),
  filter_state: z.coerce.string().optional(),
  programId: z.string().uuid().optional(),
  designId: z.string().uuid().optional(),
  // Version context params
  branch: z.string().uuid().optional(),
  tag: z.string().uuid().optional(),
  commit: z.string().uuid().optional(),
})

type TestPlansSearch = z.infer<typeof testPlansSearchSchema>

// Shared by the loader and the component so both key on identical filters.
function testPlanFilters(search: TestPlansSearch): ItemFilters {
  return {
    itemType: 'TestPlan',
    programId: search.programId,
    designId: search.designId,
    branch: search.branch,
    tag: search.tag,
    commit: search.commit,
  }
}

export const Route = createFileRoute('/test-plans/')({
  validateSearch: testPlansSearchSchema,
  component: TestPlansListPage,
  // The whole search object, so the loader can derive the very same grid
  // params the component derives — same params, same query key, one fetch.
  loaderDeps: ({ search }) => search,
  loader: async ({ context: { queryClient }, deps }) => {
    const filters = testPlanFilters(deps)
    await Promise.all([
      queryClient.ensureQueryData(
        itemListQuery<TestPlan>(filters, gridParamsFromSearch(deps)),
      ),
      (async () => {
        const lifecycle = await queryClient.ensureQueryData(
          lifecycleByItemTypeQuery('TestPlan'),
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

function TestPlansListPage() {
  const navigate = useNavigate()
  const { confirm } = useAlertDialog()
  const { handleError, showSuccess } = useErrorHandler()
  const invalidate = useInvalidateResources()
  const searchParams = Route.useSearch()

  const filters = testPlanFilters(searchParams)

  const { items: testPlans, dataGridProps } = useServerDataGrid<TestPlan>({
    query: itemGridQuery<TestPlan>(filters),
  })

  const selectedDesignId = searchParams.designId

  const { context, contextLabel, isEditable } =
    useVersionContext(selectedDesignId)

  const handleEditTestPlan = (testPlan: TestPlan) => {
    if (testPlan.id) {
      navigate({ to: '/test-plans/$id', params: { id: testPlan.id } })
    }
  }

  const handleDeleteTestPlan = (testPlan: TestPlan) => {
    if (!testPlan.id) return

    confirm({
      title: 'Delete Test Plan',
      description: `Are you sure you want to delete ${testPlan.itemNumber}? This action cannot be undone.`,
      actionLabel: 'Delete',
      cancelLabel: 'Cancel',
      variant: 'destructive',
      onConfirm: async () => {
        try {
          await apiFetch(`/api/v1/items/${testPlan.id}`, { method: 'DELETE' })

          showSuccess(
            'Test plan deleted',
            `${testPlan.itemNumber} has been deleted`,
          )
          await invalidate('test-plans')
        } catch (error) {
          handleError(error, { title: 'Failed to delete test plan' })
        }
      },
    })
  }

  const getContextBadgeVariant = () => {
    switch (context.type) {
      case 'main':
        return 'default'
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
        title="Test Plans"
        badge={
          selectedDesignId && (
            <Badge variant={getContextBadgeVariant()} className="text-sm">
              {contextLabel}
            </Badge>
          )
        }
      >
        <Link
          to="/test-plans/new"
          search={selectedDesignId ? { designId: selectedDesignId } : undefined}
        >
          <Button disabled={!isEditable && context.type !== 'main'}>
            <Plus className="h-4 w-4 mr-2" />
            Create Test Plan
          </Button>
        </Link>
      </PageHeader>

      {/* One chip per lifecycle state that has rows, from configuration */}
      <LifecycleStateChips
        itemType="TestPlan"
        filters={filters}
        selected={selectedStateIds(dataGridProps.columnFilters)}
        onSelectedChange={(stateIds) =>
          dataGridProps.onColumnFiltersChange(
            withSelectedStateIds(dataGridProps.columnFilters, stateIds),
          )
        }
      />

      {/* Table */}
      <Card>
        <CardContent className="pt-6">
          <TestPlanTable
            testPlans={testPlans}
            onEdit={handleEditTestPlan}
            onDelete={handleDeleteTestPlan}
            grid={dataGridProps}
          />
        </CardContent>
      </Card>
    </PageContainer>
  )
}
