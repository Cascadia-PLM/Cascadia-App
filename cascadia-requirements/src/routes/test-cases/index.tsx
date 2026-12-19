// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Cascadia PLM LLC

import { Link, createFileRoute, useNavigate } from '@tanstack/react-router'
import { Plus } from 'lucide-react'
import { z } from 'zod'
import type { TestCase } from '@/items/types/testcase'
import type { ItemFilters } from '@/query'
import { PageContainer, PageHeader } from '@/components/layout'
import { TestCaseTable } from '@/components/tests'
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
const testCasesSearchSchema = z.object({
  search: z.coerce.string().optional(),
  sortBy: z.string().optional(),
  sortOrder: z.enum(['asc', 'desc']).optional(),
  page: z.coerce.number().int().positive().optional(),
  pageSize: z.coerce.number().int().positive().optional(),
  // One per filterable column of the table: a key the schema drops is a
  // filter that cannot round-trip through the URL.
  filter_itemNumber: z.coerce.string().optional(),
  filter_name: z.coerce.string().optional(),
  filter_testType: z.coerce.string().optional(),
  filter_executionStatus: z.coerce.string().optional(),
  filter_state: z.coerce.string().optional(),
  programId: z.string().uuid().optional(),
  designId: z.string().uuid().optional(),
  // Version context params
  branch: z.string().uuid().optional(),
  tag: z.string().uuid().optional(),
  commit: z.string().uuid().optional(),
})

type TestCasesSearch = z.infer<typeof testCasesSearchSchema>

// Shared by the loader and the component so both key on identical filters.
function testCaseFilters(search: TestCasesSearch): ItemFilters {
  return {
    itemType: 'TestCase',
    programId: search.programId,
    designId: search.designId,
    branch: search.branch,
    tag: search.tag,
    commit: search.commit,
  }
}

export const Route = createFileRoute('/test-cases/')({
  validateSearch: testCasesSearchSchema,
  component: TestCasesListPage,
  // The whole search object, so the loader can derive the very same grid
  // params the component derives — same params, same query key, one fetch.
  loaderDeps: ({ search }) => search,
  loader: async ({ context: { queryClient }, deps }) => {
    const filters = testCaseFilters(deps)
    await Promise.all([
      queryClient.ensureQueryData(
        itemListQuery<TestCase>(filters, gridParamsFromSearch(deps)),
      ),
      (async () => {
        const lifecycle = await queryClient.ensureQueryData(
          lifecycleByItemTypeQuery('TestCase'),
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

function TestCasesListPage() {
  const navigate = useNavigate()
  const { confirm } = useAlertDialog()
  const { handleError, showSuccess } = useErrorHandler()
  const invalidate = useInvalidateResources()
  const searchParams = Route.useSearch()

  const filters = testCaseFilters(searchParams)

  const { items: testCases, dataGridProps } = useServerDataGrid<TestCase>({
    query: itemGridQuery<TestCase>(filters),
  })

  const selectedDesignId = searchParams.designId

  const { context, contextLabel, isEditable } =
    useVersionContext(selectedDesignId)

  const handleEditTestCase = (testCase: TestCase) => {
    if (testCase.id) {
      navigate({ to: '/test-cases/$id', params: { id: testCase.id } })
    }
  }

  const handleDeleteTestCase = (testCase: TestCase) => {
    if (!testCase.id) return

    confirm({
      title: 'Delete Test Case',
      description: `Are you sure you want to delete ${testCase.itemNumber}? This action cannot be undone.`,
      actionLabel: 'Delete',
      cancelLabel: 'Cancel',
      variant: 'destructive',
      onConfirm: async () => {
        try {
          await apiFetch(`/api/v1/items/${testCase.id}`, { method: 'DELETE' })

          showSuccess(
            'Test case deleted',
            `${testCase.itemNumber} has been deleted`,
          )
          await invalidate('test-cases')
        } catch (error) {
          handleError(error, { title: 'Failed to delete test case' })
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
        title="Test Cases"
        badge={
          selectedDesignId && (
            <Badge variant={getContextBadgeVariant()} className="text-sm">
              {contextLabel}
            </Badge>
          )
        }
      >
        <Link
          to="/test-cases/new"
          search={selectedDesignId ? { designId: selectedDesignId } : undefined}
        >
          <Button disabled={!isEditable && context.type !== 'main'}>
            <Plus className="h-4 w-4 mr-2" />
            Create Test Case
          </Button>
        </Link>
      </PageHeader>

      {/* One chip per lifecycle state that has rows, from configuration */}
      <LifecycleStateChips
        itemType="TestCase"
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
          <TestCaseTable
            testCases={testCases}
            onEdit={handleEditTestCase}
            onDelete={handleDeleteTestCase}
            grid={dataGridProps}
          />
        </CardContent>
      </Card>
    </PageContainer>
  )
}
