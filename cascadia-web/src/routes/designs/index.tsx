// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Cascadia PLM LLC

import { Link, createFileRoute, useNavigate } from '@tanstack/react-router'
import { useQuery } from '@tanstack/react-query'
import { useMemo } from 'react'
import { Plus } from 'lucide-react'
import { useTranslation } from 'react-i18next'
import { z } from 'zod'
import { designsList_i18n_namespace } from './index.i18n'
import type { Design } from '@cascadia/commons/types/design'
import type { GridParams } from '@/query'
import { common_i18n_namespace } from '@/i18n/common.i18n'
import { PageContainer } from '@/components/layout'
import { DesignTable } from '@/components/designs/DesignTable'
import {
  Button,
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from '@/components/ui'
import { useAlertDialog } from '@/hooks/useAlertDialog'
import { useErrorHandler } from '@/hooks/useErrorHandler'
import { useServerDataGrid } from '@/hooks/useServerDataGrid'
import {
  designCountsQuery,
  designGridQuery,
  gridParamsFromSearch,
  programListQuery,
  useInvalidateResources,
} from '@/query'
import { apiFetch } from '@/api/client'

// Search schema for URL validation
const designsSearchSchema = z.object({
  search: z.coerce.string().optional(),
  sortBy: z.string().optional(),
  sortOrder: z.enum(['asc', 'desc']).optional(),
  page: z.coerce.number().int().positive().optional(),
  pageSize: z.coerce.number().int().positive().optional(),
  filter_designType: z.coerce.string().optional(),
  programId: z.string().optional(),
})

type DesignWithProgram = Design & { programCode?: string; programName?: string }

export const Route = createFileRoute('/designs/')({
  validateSearch: designsSearchSchema,
  component: DesignsListPage,
  // The whole search object, so the loader can derive the very same grid
  // params the component derives — same params, same query key, one fetch.
  loaderDeps: ({ search }) => search,
  loader: async ({ context: { queryClient }, deps }) => {
    const grid = gridParamsFromSearch(deps)
    await Promise.all([
      queryClient.ensureQueryData(designGridQuery(grid, deps.programId)),
      queryClient.ensureQueryData(designCountsQuery(deps.programId)),
      queryClient.ensureQueryData(programListQuery()),
    ])
  },
})

function DesignsListPage() {
  const { t } = useTranslation(designsList_i18n_namespace)
  const { t: tc } = useTranslation(common_i18n_namespace)
  const navigate = useNavigate()
  const { confirm } = useAlertDialog()
  const { handleError, showSuccess } = useErrorHandler()
  const invalidate = useInvalidateResources()
  const searchParams = Route.useSearch()

  const { data: programs = [] } = useQuery(programListQuery())
  const { data: counts } = useQuery(designCountsQuery(searchParams.programId))

  const {
    items: pagedDesigns,
    total,
    dataGridProps,
  } = useServerDataGrid<Design>({
    query: (grid: GridParams) => designGridQuery(grid, searchParams.programId),
  })

  // The designs endpoint returns `programId` only; the table renders the
  // program's code and name, so join them from the programs list here.
  const designs = useMemo<Array<DesignWithProgram>>(() => {
    const byId = new Map(programs.map((p) => [p.id, p]))
    return pagedDesigns.map((design) => {
      const program = design.programId ? byId.get(design.programId) : undefined
      return {
        ...design,
        programCode: program?.code,
        programName: program?.name,
      }
    })
  }, [pagedDesigns, programs])

  // Navigate to detail page for editing
  const handleEditDesign = (design: Design) => {
    if (design.id) {
      navigate({ to: '/designs/$id', params: { id: design.id } })
    }
  }

  const handleArchiveDesign = (design: Design) => {
    confirm({
      title: t('archiveTitle'),
      description: t('archiveDescription', { code: design.code }),
      actionLabel: t('archive'),
      cancelLabel: tc('cancel'),
      variant: 'destructive',
      onConfirm: async () => {
        try {
          await apiFetch(`/api/v1/designs/${design.id}/archive`, {
            method: 'POST',
          })

          showSuccess(
            t('archivedTitle'),
            t('archivedDescription', { code: design.code }),
          )
          await invalidate('designs')
        } catch (error) {
          handleError(error, { title: t('archiveFailed') })
        }
      },
    })
  }

  return (
    <PageContainer>
      {/* Header */}
      <div className="flex items-center justify-between">
        <div>
          <h1 className="text-xl font-semibold text-fg">{t('title')}</h1>
          <p className="text-sm text-fg-muted mt-0.5">{t('subtitle')}</p>
        </div>
        <Link
          to="/designs/new"
          search={
            searchParams.programId
              ? { programId: searchParams.programId }
              : undefined
          }
        >
          <Button>
            <Plus className="h-4 w-4 mr-2" />
            {t('createDesign')}
          </Button>
        </Link>
      </div>

      {/* Stats */}
      <div className="grid grid-cols-1 md:grid-cols-4 gap-4">
        <Card>
          <CardHeader className="pb-3">
            <CardDescription>{t('total')}</CardDescription>
            <CardTitle className="text-3xl">{total}</CardTitle>
          </CardHeader>
        </Card>
        <Card>
          <CardHeader className="pb-3">
            <CardDescription>{tc('designTypeEngineering')}</CardDescription>
            <CardTitle className="text-3xl text-accent-fg">
              {counts?.design ?? 0}
            </CardTitle>
          </CardHeader>
        </Card>
        <Card>
          <CardHeader className="pb-3">
            <CardDescription>{t('families')}</CardDescription>
            <CardTitle className="text-3xl text-warning-fg">
              {counts?.family ?? 0}
            </CardTitle>
          </CardHeader>
        </Card>
        <Card>
          <CardHeader className="pb-3">
            <CardDescription>{tc('designLibraries')}</CardDescription>
            <CardTitle className="text-3xl text-purple-600 dark:text-purple-400">
              {counts?.library ?? 0}
            </CardTitle>
          </CardHeader>
        </Card>
      </div>

      {/* Designs Table */}
      <Card>
        <CardHeader>
          <CardTitle>
            {searchParams.programId
              ? t('programDesigns', {
                  program:
                    programs.find((p) => p.id === searchParams.programId)
                      ?.name ?? t('programFallback'),
                })
              : t('allDesigns')}
          </CardTitle>
          <CardDescription>
            {searchParams.programId
              ? t('designsInProgram', { count: total })
              : t('designsInSystem', { count: total })}
          </CardDescription>
        </CardHeader>
        <CardContent>
          <DesignTable
            items={designs}
            onEdit={handleEditDesign}
            onArchive={handleArchiveDesign}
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
        </CardContent>
      </Card>
    </PageContainer>
  )
}
