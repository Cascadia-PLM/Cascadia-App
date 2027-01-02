// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Cascadia PLM LLC

import { useMemo } from 'react'
import { useTranslation } from 'react-i18next'
import { libraryItemsTab_i18n_namespace } from './LibraryItemsTab.i18n'
import type { VersionContext } from '@/hooks/useVersionContext'
import type { DataGridColumn } from '@/components/ui/DataGrid'
import type { DesignItem, GridParams } from '@/query'
import { common_i18n_namespace } from '@/i18n/common.i18n'
import { useEnabledItemTypeOptions } from '@/hooks/useFeatureModules'
import { useServerDataGrid } from '@/hooks/useServerDataGrid'
import { designItemsGridQuery } from '@/query'
import { Badge } from '@/components/ui'
import { DataGrid } from '@/components/ui/DataGrid'
import { StateBadge } from '@/components/items/StateBadge'
import { ItemLink } from '@/components/items/ItemLink'
import { getItemDetailPath } from '@/items/item-type-ui'

interface LibraryItemsTabProps {
  designId: string
  versionContext: VersionContext
  isHistoricalView: boolean
}

const getTypeBadgeVariant = (itemType: string) => {
  switch (itemType) {
    case 'Part':
      return 'default' as const
    case 'Document':
      return 'secondary' as const
    case 'Requirement':
      return 'outline' as const
    default:
      return 'default' as const
  }
}

const LIBRARY_ITEM_TYPE_OPTIONS = [
  { label: 'Part', value: 'Part' },
  { label: 'Document', value: 'Document' },
  { label: 'Requirement', value: 'Requirement' },
]

function makeColumns(
  t: (key: string) => string,
  tc: (key: string) => string,
  itemTypeOptions: Array<{ label: string; value: string }>,
): Array<DataGridColumn<DesignItem>> {
  return [
    {
      id: 'itemNumber',
      header: t('itemNumber'),
      accessorKey: 'itemNumber',
      enableFiltering: true,
      filterType: 'text',
      filterPlaceholder: tc('filterPlaceholder'),
      cell: ({ row }) => (
        <ItemLink
          itemType={row.original.itemType}
          itemId={row.original.id}
          className="text-accent-fg hover:text-accent-fg font-medium"
        >
          {row.original.itemNumber}
        </ItemLink>
      ),
    },
    {
      id: 'itemType',
      header: tc('type'),
      accessorKey: 'itemType',
      enableFiltering: true,
      filterType: 'multiSelect',
      filterOptions: itemTypeOptions,
      cell: ({ getValue }) => (
        <Badge
          variant={getTypeBadgeVariant(getValue() as string)}
          className="text-xs"
        >
          {getValue() as string}
        </Badge>
      ),
    },
    {
      id: 'name',
      header: tc('name'),
      accessorKey: 'name',
      enableFiltering: true,
      filterType: 'text',
      filterPlaceholder: tc('filterPlaceholder'),
    },
    {
      id: 'revision',
      header: t('revision'),
      accessorKey: 'revision',
      meta: { align: 'center' },
    },
    {
      id: 'state',
      header: t('state'),
      accessorKey: 'state',
      enableFiltering: true,
      // Library items span item types, each with its own lifecycle — a free
      // text filter rather than one type's state list
      filterType: 'text',
      filterPlaceholder: t('filterStatePlaceholder'),
      cell: ({ row, getValue }) => (
        <StateBadge
          itemType={row.original.itemType}
          state={getValue() as string}
          className="text-xs"
        />
      ),
    },
    {
      id: 'modifiedAt',
      header: t('modified'),
      accessorKey: 'modifiedAt',
      cell: ({ getValue }) => {
        const val = getValue() as string
        return (
          <span className="text-fg-secondary">
            {val ? new Date(val).toLocaleDateString() : '-'}
          </span>
        )
      },
    },
  ]
}

export function LibraryItemsTab({
  designId,
  versionContext,
  isHistoricalView,
}: LibraryItemsTabProps) {
  const { t } = useTranslation(libraryItemsTab_i18n_namespace)
  const { t: tc } = useTranslation(common_i18n_namespace)
  // The type filter offers only the types this deployment runs.
  const itemTypeOptions = useEnabledItemTypeOptions(LIBRARY_ITEM_TYPE_OPTIONS)
  const visibleColumns = useMemo(
    () =>
      makeColumns(
        (key) => t(key as never),
        (key) => tc(key as never),
        itemTypeOptions,
      ),
    [t, tc, itemTypeOptions],
  )
  const { items, dataGridProps } = useServerDataGrid<DesignItem>({
    query: (grid: GridParams) =>
      designItemsGridQuery(designId, grid, {
        branch: versionContext.branchId,
        tag: versionContext.tagId,
        commit: versionContext.commitId,
      }),
  })

  return (
    <DataGrid
      data={items}
      columns={visibleColumns}
      getRowId={(row) => row.id}
      getRowUrl={(row) => getItemDetailPath(row.itemType, row.id) ?? undefined}
      emptyMessage={isHistoricalView ? t('noItemsHistorical') : t('noItems')}
      emptyDescription={t('emptyDescription')}
      exportFilename="library-items"
      defaultSorting={[{ id: 'itemNumber', desc: false }]}
      {...dataGridProps}
    />
  )
}
