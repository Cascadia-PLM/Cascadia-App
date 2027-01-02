// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Cascadia PLM LLC

import { useMemo, useState } from 'react'
import {
  Cog,
  ExternalLink,
  Factory,
  FileText,
  FlaskConical,
  Package,
} from 'lucide-react'
import { useTranslation } from 'react-i18next'
import { ITEM_TYPE_DEFINITIONS } from '@cascadia/commons/items/item-type-definitions'
import { impactResultsTable_i18n_namespace } from './ImpactResultsTable.i18n'
import type { DataGridColumn } from '@/components/ui/DataGrid'
import type {
  ImpactSeverity,
  ImpactedItem,
} from '@cascadia/commons/services/types/impact-analysis'
import type { ThreadDomain } from '@cascadia/commons/thread/types'
import type { ItemTypeTextRef } from '@cascadia/commons/items/types/base'
import {
  useEnabledItemTypeOptions,
  useThreadDomainEnabled,
} from '@/hooks/useFeatureModules'
import { DataGrid } from '@/components/ui/DataGrid'
import { Badge, Checkbox } from '@/components/ui'
import { cn } from '@/utils'
import { ItemLink } from '@/components/items/ItemLink'
import { common_i18n_namespace } from '@/i18n/common.i18n'

interface ImpactResultsTableProps {
  items: Array<ImpactedItem>
  onSelectionChange?: (selectedIds: Array<string>) => void
  className?: string
}

const domainIcons: Record<ThreadDomain, typeof Cog> = {
  requirements: FileText,
  engineering: Cog,
  manufacturing: Factory,
  validation: FlaskConical,
  physical: Package,
}

const severityVariants: Record<
  ImpactSeverity,
  'destructive' | 'warning' | 'secondary' | 'outline'
> = {
  critical: 'destructive',
  high: 'warning',
  medium: 'secondary',
  low: 'outline',
}

const severityLabelKeys = {
  critical: 'critical',
  high: 'high',
  medium: 'medium',
  low: 'low',
} as const satisfies Record<ImpactSeverity, keyof I18nResources['common']>

const domainLabelKeys = {
  requirements: 'requirements',
  engineering: 'engineeringDomain',
  manufacturing: 'manufacturing',
  validation: 'validation',
  physical: 'physical',
} as const satisfies Record<ThreadDomain, keyof I18nResources['common']>

/**
 * Table showing detailed impact analysis results.
 * Supports filtering by domain and severity, and row selection for ECO creation.
 */
const IMPACT_ITEM_TYPES = [
  'Part',
  'Requirement',
  'Document',
  'TestCase',
] as const

const IMPACT_ITEM_TYPE_OPTIONS = IMPACT_ITEM_TYPES.map((value) => ({ value }))

type TranslateLabel = (key: string, options: { ns: string }) => string

function translateItemTypeLabel(t: unknown, ref: ItemTypeTextRef): string {
  return (t as TranslateLabel)(ref.key, { ns: ref.ns })
}

const IMPACT_DOMAIN_OPTIONS = [
  { label: 'Requirements', value: 'requirements' },
  { label: 'Engineering', value: 'engineering' },
  { label: 'Manufacturing', value: 'manufacturing' },
  { label: 'Validation', value: 'validation' },
]

export function ImpactResultsTable({
  items,
  onSelectionChange,
  className,
}: ImpactResultsTableProps) {
  const { t } = useTranslation(impactResultsTable_i18n_namespace)
  const { t: tc } = useTranslation(common_i18n_namespace)
  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set())
  // Filters offer only the types and lanes this deployment runs.
  const enabledItemTypes = useEnabledItemTypeOptions(IMPACT_ITEM_TYPE_OPTIONS)
  const itemTypeOptions = useMemo(
    () =>
      enabledItemTypes.flatMap(({ value }) => {
        const definition = ITEM_TYPE_DEFINITIONS[value]
        if (!definition) return []
        return [
          {
            value,
            label: translateItemTypeLabel(t, definition.label),
          },
        ]
      }),
    [enabledItemTypes, t],
  )
  const domainEnabled = useThreadDomainEnabled()
  const domainFilterOptions = useMemo(
    () =>
      IMPACT_DOMAIN_OPTIONS.filter((option) => domainEnabled(option.value)).map(
        (option) => ({
          ...option,
          label: tc(domainLabelKeys[option.value as ThreadDomain]),
        }),
      ),
    [domainEnabled, t, tc],
  )

  // Toggle selection of a single item
  const toggleSelection = (itemId: string) => {
    const newSelection = new Set(selectedIds)
    if (newSelection.has(itemId)) {
      newSelection.delete(itemId)
    } else {
      newSelection.add(itemId)
    }
    setSelectedIds(newSelection)
    onSelectionChange?.(Array.from(newSelection))
  }

  // Toggle all items
  const toggleAll = () => {
    if (selectedIds.size === items.length) {
      setSelectedIds(new Set())
      onSelectionChange?.([])
    } else {
      const allIds = new Set(items.map((item) => item.item.id))
      setSelectedIds(allIds)
      onSelectionChange?.(Array.from(allIds))
    }
  }

  // Define columns
  const columns = useMemo<Array<DataGridColumn<ImpactedItem>>>(
    () => [
      // Selection column
      {
        id: 'select',
        header: '',
        cell: ({ row }) => (
          <Checkbox
            checked={selectedIds.has(row.original.item.id)}
            onCheckedChange={() => toggleSelection(row.original.item.id)}
            aria-label={t('selectItem', {
              itemNumber: row.original.item.itemNumber,
            })}
          />
        ),
        enableSorting: false,
        enableFiltering: false,
        meta: { width: '40px' },
      },
      // Item Number
      {
        id: 'itemNumber',
        header: tc('itemNumber'),
        accessorFn: (row) => row.item.itemNumber,
        cell: ({ row }) => {
          const item = row.original.item
          return (
            <div className="flex items-center gap-2">
              <ItemLink
                itemType={item.itemType}
                itemId={item.id}
                className="text-accent-fg hover:underline font-medium"
              >
                {item.itemNumber}
              </ItemLink>
              <ItemLink
                itemType={item.itemType}
                itemId={item.id}
                target="_blank"
                className="text-fg-subtle hover:text-fg-secondary"
              >
                <ExternalLink className="h-3 w-3" />
              </ItemLink>
            </div>
          )
        },
        enableSorting: true,
        enableFiltering: true,
        filterType: 'text',
        filterPlaceholder: t('filterByItemNumber'),
      },
      // Name
      {
        id: 'name',
        header: tc('name'),
        accessorFn: (row) => row.item.name ?? '',
        cell: ({ row }) => (
          <span className="text-fg-secondary truncate max-w-[200px] block">
            {row.original.item.name || '-'}
          </span>
        ),
        enableSorting: true,
        enableFiltering: true,
        filterType: 'text',
      },
      // Type
      {
        id: 'itemType',
        header: tc('type'),
        accessorFn: (row) => row.item.itemType,
        cell: ({ row }) => (
          <span className="text-fg-secondary">
            {row.original.item.itemType}
          </span>
        ),
        enableSorting: true,
        enableFiltering: true,
        filterType: 'select',
        filterOptions: itemTypeOptions,
      },
      // Domain
      {
        id: 'domain',
        header: t('domain'),
        accessorFn: (row) => row.domain,
        cell: ({ row }) => {
          const domain = row.original.domain
          const Icon = domainIcons[domain]
          return (
            <div className="flex items-center gap-1.5 text-sm text-fg-secondary">
              <Icon className="h-3.5 w-3.5" />
              <span>{tc(domainLabelKeys[domain])}</span>
            </div>
          )
        },
        enableSorting: true,
        enableFiltering: true,
        filterType: 'multiSelect',
        filterOptions: domainFilterOptions,
      },
      // Severity
      {
        id: 'severity',
        header: t('severity'),
        accessorFn: (row) => row.severity,
        cell: ({ row }) => {
          const severity = row.original.severity
          return (
            <Badge variant={severityVariants[severity]}>
              {tc(severityLabelKeys[severity])}
            </Badge>
          )
        },
        enableSorting: true,
        enableFiltering: true,
        filterType: 'multiSelect',
        filterOptions: [
          { label: tc('critical'), value: 'critical' },
          { label: tc('high'), value: 'high' },
          { label: tc('medium'), value: 'medium' },
          { label: tc('low'), value: 'low' },
        ],
      },
      // Impact Path
      {
        id: 'impactPath',
        header: t('impactPath'),
        accessorFn: (row) => row.impactPath.join(' → '),
        cell: ({ row }) => (
          <span className="text-xs text-fg-muted font-mono">
            {row.original.impactPath.join(' → ')}
          </span>
        ),
        enableSorting: false,
        enableFiltering: false,
      },
      // Reason
      {
        id: 'reason',
        header: t('reason'),
        accessorFn: (row) => row.reason,
        cell: ({ row }) => (
          <span className="text-sm text-fg-secondary">
            {row.original.reason}
          </span>
        ),
        enableSorting: false,
        enableFiltering: false,
      },
      // Required Action
      {
        id: 'requiredAction',
        header: t('requiredAction'),
        accessorFn: (row) => row.requiredAction ?? '',
        cell: ({ row }) =>
          row.original.requiredAction ? (
            <span className="text-sm text-warning-fg">
              {row.original.requiredAction}
            </span>
          ) : (
            <span className="text-fg-subtle">-</span>
          ),
        enableSorting: false,
        enableFiltering: false,
      },
    ],
    [selectedIds, itemTypeOptions, domainFilterOptions, t, tc],
  )

  return (
    <div className={cn('space-y-3 w-full max-w-full min-w-0', className)}>
      {/* Selection Controls */}
      {onSelectionChange && (
        <div className="flex items-center gap-3">
          <Checkbox
            checked={selectedIds.size === items.length && items.length > 0}
            onCheckedChange={toggleAll}
            aria-label={t('selectAllItems')}
          />
          <span className="text-sm text-fg-muted">
            {selectedIds.size > 0
              ? t('selectedOfItems', {
                  selected: selectedIds.size,
                  total: items.length,
                })
              : t('itemCount', { count: items.length })}
          </span>
        </div>
      )}

      {/* Table */}
      <DataGrid
        data={items}
        columns={columns}
        getRowId={(row) => row.item.id}
        enablePagination={true}
        enableSorting={true}
        enableFiltering={true}
        enableGlobalFilter={true}
        enableExport={true}
        exportFilename="impact-analysis"
        defaultPageSize={20}
        pageSizeOptions={[10, 20, 50, 100]}
        emptyMessage={t('emptyMessage')}
        emptyDescription={t('emptyDescription')}
      />
    </div>
  )
}
