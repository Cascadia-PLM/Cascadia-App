// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Cascadia PLM LLC

import { Link, createFileRoute } from '@tanstack/react-router'
import { useQuery } from '@tanstack/react-query'
import { useMemo } from 'react'
import { useTranslation } from 'react-i18next'
import { z } from 'zod'
import { search_i18n_namespace } from './search.i18n'
import type { DataGridColumn } from '@/components/ui'
import type { SearchResultRow } from '@/query'
import { common_i18n_namespace } from '@/i18n/common.i18n'
import { useEnabledItemTypeOptions } from '@/hooks/useFeatureModules'
import { PageContainer } from '@/components/layout'
import {
  Badge,
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
  DataGrid,
} from '@/components/ui'
import { getStateBadgeVariant } from '@/components/bom/helpers'
import {
  getItemDetailPath,
  getItemTypeIcon,
  getItemTypeLabel,
  getItemTypeOptions,
} from '@/items/item-type-ui'
import { useItemStateOptions } from '@/hooks/useItemStateOptions'
import { useServerDataGrid } from '@/hooks/useServerDataGrid'
import {
  designListQuery,
  gridParamsFromSearch,
  programListQuery,
  searchResultsGridQuery,
} from '@/query'

// Search schema for URL validation. `search` doubles as the search term the
// header search box hands off (and the grid's global filter input).
const searchPageSchema = z.object({
  search: z.coerce.string().optional(),
  sortBy: z.string().optional(),
  sortOrder: z.enum(['asc', 'desc']).optional(),
  page: z.coerce.number().int().positive().optional(),
  pageSize: z.coerce.number().int().positive().optional(),
  filter_itemType: z.coerce.string().optional(),
  filter_itemNumber: z.coerce.string().optional(),
  filter_name: z.coerce.string().optional(),
  filter_state: z.coerce.string().optional(),
  filter_program: z.coerce.string().optional(),
  filter_design: z.coerce.string().optional(),
})

export const Route = createFileRoute('/search')({
  validateSearch: searchPageSchema,
  component: SearchResultsPage,
  // The whole search object, so the loader can derive the very same grid
  // params the component derives — same params, same query key, one fetch.
  loaderDeps: ({ search }) => search,
  loader: async ({ context: { queryClient }, deps }) => {
    const grid = gridParamsFromSearch(deps)
    await Promise.all([
      queryClient.ensureQueryData(searchResultsGridQuery(grid)),
      queryClient.ensureQueryData(programListQuery()),
      queryClient.ensureQueryData(designListQuery()),
    ])
  },
})

function SearchResultsPage() {
  const { t } = useTranslation(search_i18n_namespace)
  const { t: tc } = useTranslation(common_i18n_namespace)
  const searchParams = Route.useSearch()

  const { data: programs = [] } = useQuery(programListQuery())
  const { data: designs = [] } = useQuery(designListQuery())
  // From the lifecycle definitions, so the filter offers exactly the states
  // an item can hold
  const stateOptions = useItemStateOptions()
  const itemTypeOptions = useEnabledItemTypeOptions(getItemTypeOptions())

  const {
    items: results,
    total,
    dataGridProps,
  } = useServerDataGrid<SearchResultRow>({
    query: searchResultsGridQuery,
  })

  const columns = useMemo<Array<DataGridColumn<SearchResultRow>>>(
    () => [
      {
        id: 'itemType',
        header: tc('type'),
        accessorKey: 'itemType',
        enableFiltering: true,
        filterType: 'multiSelect',
        filterOptions: itemTypeOptions,
        meta: { width: '160px' },
        cell: ({ row }) => {
          const Icon = getItemTypeIcon(row.original.itemType)
          return (
            <span className="flex items-center gap-2 text-sm">
              <Icon size={16} className="text-fg-muted shrink-0" />
              {getItemTypeLabel(row.original.itemType)}
            </span>
          )
        },
      },
      {
        id: 'itemNumber',
        header: t('itemNumber'),
        accessorKey: 'itemNumber',
        enableFiltering: true,
        filterType: 'text',
        filterPlaceholder: tc('filterPlaceholder'),
        cell: ({ row }) => {
          const path = getItemDetailPath(row.original.itemType, row.original.id)
          return path ? (
            <Link
              to={path}
              className="font-medium text-accent-fg hover:text-accent-fg hover:underline"
            >
              {row.original.itemNumber}
            </Link>
          ) : (
            <span className="font-medium">{row.original.itemNumber}</span>
          )
        },
      },
      {
        id: 'revision',
        header: t('revision'),
        accessorKey: 'revision',
        enableFiltering: false,
        meta: { width: '64px' },
        cell: ({ getValue }) => (getValue() as string | null) || '-',
      },
      {
        id: 'name',
        header: tc('name'),
        accessorKey: 'name',
        enableFiltering: true,
        filterType: 'text',
        filterPlaceholder: tc('filterPlaceholder'),
        cell: ({ getValue }) => (getValue() as string | null) || '-',
      },
      {
        id: 'state',
        header: t('state'),
        accessorKey: 'state',
        enableFiltering: true,
        filterType: 'multiSelect',
        filterOptions: stateOptions,
        cell: ({ getValue }) => {
          const value = getValue() as string | null
          if (!value) return '-'
          return <Badge variant={getStateBadgeVariant(value)}>{value}</Badge>
        },
      },
      {
        id: 'program',
        header: t('program'),
        accessorFn: (row) => row.programName,
        enableFiltering: true,
        filterType: 'select',
        filterOptions: programs.map((p) => ({ label: p.name, value: p.id })),
        cell: ({ row }) => row.original.programName ?? '-',
      },
      {
        id: 'design',
        header: t('design'),
        accessorFn: (row) => row.designCode,
        enableFiltering: true,
        filterType: 'select',
        filterOptions: designs.map((d) => ({
          label: `${d.code} — ${d.name}`,
          value: d.id,
        })),
        cell: ({ row }) =>
          row.original.designCode ? (
            <span className="text-sm">
              <span className="font-mono">{row.original.designCode}</span>
              {row.original.designName && (
                <span className="text-fg-muted">
                  {' '}
                  · {row.original.designName}
                </span>
              )}
            </span>
          ) : (
            '-'
          ),
      },
      {
        id: 'modifiedAt',
        header: t('modified'),
        accessorKey: 'modifiedAt',
        enableFiltering: false,
        meta: { width: '110px' },
        cell: ({ getValue }) => {
          const value = getValue() as string | null
          return value ? new Date(value).toLocaleDateString() : '-'
        },
      },
    ],
    [programs, designs, stateOptions, itemTypeOptions, t],
  )

  const term = searchParams.search?.trim()

  return (
    <PageContainer>
      <div>
        <h1 className="text-xl font-semibold text-fg">{t('title')}</h1>
        <p className="text-sm text-fg-muted mt-0.5">
          {term ? t('matching', { term }) : t('defaultSubtitle')}
        </p>
      </div>

      <Card>
        <CardHeader>
          <CardTitle>{t('results')}</CardTitle>
          <CardDescription>{t('found', { count: total })}</CardDescription>
        </CardHeader>
        <CardContent>
          <DataGrid
            data={results}
            columns={columns}
            getRowId={(row) => row.id}
            enableGlobalFilter
            enableContextMenu
            getRowUrl={(row) =>
              getItemDetailPath(row.itemType, row.id) ?? undefined
            }
            emptyMessage={term ? t('noResultsFor', { term }) : t('noResults')}
            emptyDescription={t('emptyDescription')}
            {...dataGridProps}
          />
        </CardContent>
      </Card>
    </PageContainer>
  )
}
