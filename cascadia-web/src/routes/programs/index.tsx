// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Cascadia PLM LLC

import { Link, createFileRoute, useNavigate } from '@tanstack/react-router'
import { useQuery } from '@tanstack/react-query'
import { Plus } from 'lucide-react'
import { useTranslation } from 'react-i18next'
import { z } from 'zod'
import { programsList_i18n_namespace } from './programs.i18n'
import type { Program } from '@cascadia/commons/types/program'
import type { GridParams } from '@/query'
import { common_i18n_namespace } from '@/i18n/common.i18n'
import { PageContainer } from '@/components/layout'
import { ProgramTable } from '@/components/programs/ProgramTable'
import { deleteProgramWarning } from '@/components/programs/delete-program-warning'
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
  gridParamsFromSearch,
  programCountsQuery,
  programGridQuery,
  useInvalidateResources,
} from '@/query'
import { apiFetch } from '@/api/client'

// Search schema for URL validation
const programsSearchSchema = z.object({
  search: z.coerce.string().optional(),
  sortBy: z.string().optional(),
  sortOrder: z.enum(['asc', 'desc']).optional(),
  page: z.coerce.number().int().positive().optional(),
  pageSize: z.coerce.number().int().positive().optional(),
  filter_status: z.coerce.string().optional(),
})

export const Route = createFileRoute('/programs/')({
  validateSearch: programsSearchSchema,
  component: ProgramsListPage,
  // The whole search object, so the loader can derive the very same grid
  // params the component derives — same params, same query key, one fetch.
  loaderDeps: ({ search }) => search,
  loader: async ({ context: { queryClient }, deps }) => {
    await Promise.all([
      queryClient.ensureQueryData(programGridQuery(gridParamsFromSearch(deps))),
      queryClient.ensureQueryData(programCountsQuery()),
    ])
  },
})

function ProgramsListPage() {
  const navigate = useNavigate()
  const { confirm } = useAlertDialog()
  const { handleError, showSuccess } = useErrorHandler()
  const invalidate = useInvalidateResources()
  const { t } = useTranslation(programsList_i18n_namespace)
  const { t: tc } = useTranslation(common_i18n_namespace)

  const { data: counts } = useQuery(programCountsQuery())

  // Server-side DataGrid with URL state sync
  const {
    items: programs,
    total,
    dataGridProps,
  } = useServerDataGrid<Program>({
    query: (grid: GridParams) => programGridQuery(grid),
  })

  // Navigate to detail page for editing
  const handleEditProgram = (program: Program) => {
    if (program.id) {
      navigate({ to: '/programs/$id', params: { id: program.id } })
    }
  }

  const handleDeleteProgram = (program: Program) => {
    confirm({
      title: t('deleteProgram'),
      description: deleteProgramWarning(program.code),
      actionLabel: tc('delete'),
      cancelLabel: tc('cancel'),
      variant: 'destructive',
      onConfirm: async () => {
        try {
          await apiFetch(`/api/v1/programs/${program.id}`, {
            method: 'DELETE',
          })

          showSuccess(
            t('programDeleted'),
            t('programDeletedDescription', { code: program.code }),
          )
          await invalidate('programs')
        } catch (error) {
          handleError(error, { title: t('failedToDeleteProgram') })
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
        <Link to="/programs/new">
          <Button>
            <Plus className="h-4 w-4 mr-2" />
            {t('createProgram')}
          </Button>
        </Link>
      </div>

      {/* Stats */}
      <div className="grid grid-cols-1 md:grid-cols-4 gap-4">
        <Card>
          <CardHeader className="pb-3">
            <CardDescription>{t('totalPrograms')}</CardDescription>
            <CardTitle className="text-3xl">{total}</CardTitle>
          </CardHeader>
        </Card>
        <Card>
          <CardHeader className="pb-3">
            <CardDescription>{t('statusActive')}</CardDescription>
            <CardTitle className="text-3xl text-success-fg">
              {counts?.active ?? 0}
            </CardTitle>
          </CardHeader>
        </Card>
        <Card>
          <CardHeader className="pb-3">
            <CardDescription>{t('statusOnHold')}</CardDescription>
            <CardTitle className="text-3xl text-warning-fg">
              {counts?.onHold ?? 0}
            </CardTitle>
          </CardHeader>
        </Card>
        <Card>
          <CardHeader className="pb-3">
            <CardDescription>{t('statusCompleted')}</CardDescription>
            <CardTitle className="text-3xl text-fg-secondary">
              {counts?.completed ?? 0}
            </CardTitle>
          </CardHeader>
        </Card>
      </div>

      {/* Programs Table */}
      <Card>
        <CardHeader>
          <CardTitle>{t('allPrograms')}</CardTitle>
          <CardDescription>
            {t('programCount', { count: total })}
          </CardDescription>
        </CardHeader>
        <CardContent>
          <ProgramTable
            items={programs}
            onEdit={handleEditProgram}
            onDelete={handleDeleteProgram}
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
