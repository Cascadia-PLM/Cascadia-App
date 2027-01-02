// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Cascadia PLM LLC
import { useTranslation } from 'react-i18next'

import { useCallback, useMemo, useState } from 'react'
import {
  ChevronDown,
  ExternalLink,
  Pencil,
  Plus,
  Table as TableIcon,
  Trash2,
} from 'lucide-react'
import {
  conditionMatches,
  formatOptionText,
  formatPartDesignation,
} from '@cascadia/commons/types/variants'
import { relationshipTableView_i18n_namespace } from './TableView.i18n'
import type { Row } from '@tanstack/react-table'
import type { DataGridColumn } from '@/components/ui/DataGrid'
import type { Relationship } from './types'
import type { Make, OptionModel } from '@cascadia/commons/types/variants'
import { common_i18n_namespace } from '@/i18n/common.i18n'
import {
  Badge,
  Button,
  Card,
  CardContent,
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui'
import { DataGrid } from '@/components/ui/DataGrid'
import { ContextMenuItem } from '@/components/ui/ContextMenu'
import { ItemLink } from '@/components/items/ItemLink'
import { StateBadge } from '@/components/items/StateBadge'
import { OptionConditionChips } from '@/components/variants/OptionConditionChips'
import { OptionConditionPopover } from '@/components/variants/OptionConditionPopover'
import { BOM_RELATIONSHIP_TYPE } from '@/components/items/bom-target-scope'
import { getItemDetailPath } from '@/items/item-type-ui'

/**
 * The relationships table: one collapsible DataGrid per relationship type.
 *
 * Owns its column definitions and filter options, which nothing outside it
 * reads. Selection, editing and removal are the panel's — they open dialogs
 * the panel renders — so they arrive as callbacks.
 */
export function TableView({
  grouped,
  relationships,
  readOnly,
  collapsedTypes,
  onToggleType,
  onAddToType,
  onAddNewType,
  onEdit,
  onRemove,
  parentPart,
}: {
  grouped: Record<string, Array<Relationship>>
  relationships: Array<Relationship>
  readOnly: boolean
  /**
   * The item whose lines these are, when it is a Part: its option model is
   * the vocabulary for BOM line conditions. Absent for other item types.
   */
  parentPart?: {
    id: string
    optionModel?: OptionModel | null
    makes?: Array<Make> | null
  }
  collapsedTypes: Set<string>
  onToggleType: (type: string) => void
  onAddToType: (type: string) => void
  onAddNewType: () => void
  onEdit: (relationship: Relationship) => void
  onRemove: (relationshipId: string) => void
}) {
  const { t } = useTranslation(relationshipTableView_i18n_namespace)
  const { t: tc } = useTranslation(common_i18n_namespace)
  const isTypeExpanded = (type: string) => !collapsedTypes.has(type)
  const toggleType = onToggleType
  const handleAddToExistingType = onAddToType
  const setEditingRelationship = onEdit
  const handleRemoveRelationship = onRemove

  // Product variants: view the BOM as one make would resolve it, or the
  // fixed lines only. Other relationship types are never filtered.
  const makes = parentPart?.makes ?? []
  const [viewMake, setViewMake] = useState<'all' | 'fixed' | string>('all')
  const groupedRelationships = useMemo(() => {
    if (viewMake === 'all') return grouped
    const make = makes.find((m) => m.code === viewMake)
    const selections = viewMake === 'fixed' ? {} : (make?.selections ?? {})
    return Object.fromEntries(
      Object.entries(grouped).map(([type, rels]) => [
        type,
        type === BOM_RELATIONSHIP_TYPE
          ? rels.filter((r) => conditionMatches(r.option, selections))
          : rels,
      ]),
    )
  }, [grouped, viewMake, makes])

  // Get unique states for filter options
  const stateOptions = useMemo(() => {
    const states = new Set(relationships.map((r) => r.targetItem.state))
    return Array.from(states).map((state) => ({ label: state, value: state }))
  }, [relationships])

  // Get unique item types for filter options
  const itemTypeOptions = useMemo(() => {
    const types = new Set(relationships.map((r) => r.targetItem.itemType))
    return Array.from(types).map((type) => ({ label: type, value: type }))
  }, [relationships])

  // Product variants: the Option column appears once anything on this part
  // is conditioned or the part declares option families. A design with no
  // variants never sees it.
  const optionModel = parentPart?.optionModel ?? null
  const showOption = useMemo(
    () => Boolean(optionModel) || relationships.some((r) => r.option),
    [optionModel, relationships],
  )
  const optionFilterOptions = useMemo(() => {
    const texts = new Set<string>()
    for (const r of relationships) {
      texts.add(r.option ? formatOptionText(r.option) : '')
    }
    return [...texts].sort().map((text) => ({
      label: text || t('fixed'),
      value: text || '__fixed__',
    }))
  }, [relationships])

  // Get URL for relationship row
  const getRowUrl = useCallback(
    (row: Relationship) =>
      getItemDetailPath(row.targetItem.itemType, row.targetItem.id) ??
      undefined,
    [],
  )

  // Context menu items
  const renderContextMenuItems = useCallback(
    (row: Row<Relationship>) => {
      if (readOnly) return null
      return (
        <>
          <ContextMenuItem onClick={() => setEditingRelationship(row.original)}>
            <Pencil className="mr-2 h-4 w-4" />
            {tc('edit')}
          </ContextMenuItem>
          <ContextMenuItem
            onClick={() => handleRemoveRelationship(row.original.id)}
            className="text-danger-fg focus:text-danger-fg"
          >
            <Trash2 className="mr-2 h-4 w-4" />
            {tc('remove')}
          </ContextMenuItem>
        </>
      )
    },
    [readOnly, handleRemoveRelationship, setEditingRelationship, t],
  )

  // Table columns
  const columns: Array<DataGridColumn<Relationship>> = useMemo(
    () => [
      {
        id: 'findNumber',
        header: t('findNumber'),
        accessorFn: (row) => row.findNumber,
        enableSorting: true,
        enableFiltering: true,
        filterType: 'range' as const,
        meta: { width: '70px', align: 'center' as const },
        cell: ({ getValue }) => {
          const value = getValue() as number | null
          return value ?? '-'
        },
      },
      {
        id: 'itemNumber',
        header: t('itemNumber'),
        accessorFn: (row) => row.targetItem.itemNumber,
        enableSorting: true,
        enableFiltering: true,
        filterType: 'text' as const,
        filterPlaceholder: t('filterItemNumber'),
        cell: ({ row }) => {
          const rel = row.original
          return (
            <ItemLink
              itemType={rel.targetItem.itemType}
              itemId={rel.targetItem.id}
              className="font-medium text-accent-fg hover:text-accent-fg hover:underline flex items-center gap-1"
            >
              {rel.targetMakeCode
                ? formatPartDesignation({
                    itemNumber: rel.targetItem.itemNumber,
                    revision: rel.targetItem.revision,
                    makeCode: rel.targetMakeCode,
                  })
                : rel.targetItem.itemNumber}
              <ExternalLink className="h-3 w-3" />
            </ItemLink>
          )
        },
      },
      {
        id: 'revision',
        header: t('revision'),
        accessorFn: (row) => row.targetItem.revision,
        enableSorting: true,
        enableFiltering: false,
        meta: { width: '60px', align: 'center' as const },
        cell: ({ getValue }) => (
          <Badge variant="outline" className="text-xs">
            {getValue() as string}
          </Badge>
        ),
      },
      {
        id: 'targetMakeCode',
        header: t('execution'),
        accessorFn: (row) => row.targetMakeCode,
        enableSorting: true,
        enableFiltering: true,
        filterType: 'text' as const,
        meta: { width: '90px', align: 'center' as const },
        cell: ({ getValue }) => {
          const value = getValue() as string | null
          return value ? (
            <Badge variant="outline" className="font-mono text-xs">
              {value}
            </Badge>
          ) : (
            '—'
          )
        },
      },
      {
        id: 'name',
        header: tc('name'),
        accessorFn: (row) => row.targetItem.name,
        enableSorting: true,
        enableFiltering: true,
        filterType: 'text' as const,
        filterPlaceholder: t('filterName'),
        cell: ({ getValue }) => {
          const value = getValue() as string | null
          return <span className="text-fg-secondary">{value || '-'}</span>
        },
      },
      {
        id: 'itemType',
        header: tc('type'),
        accessorFn: (row) => row.targetItem.itemType,
        enableSorting: true,
        enableFiltering: true,
        filterType: 'multiSelect' as const,
        filterOptions: itemTypeOptions,
        meta: { width: '90px' },
        cell: ({ getValue }) => (
          <Badge variant="outline" className="text-xs">
            {getValue() as string}
          </Badge>
        ),
      },
      {
        id: 'state',
        header: t('state'),
        accessorFn: (row) => row.targetItem.state,
        enableSorting: true,
        enableFiltering: true,
        filterType: 'multiSelect' as const,
        filterOptions: stateOptions,
        meta: { width: '100px' },
        cell: ({ row, getValue }) => (
          <StateBadge
            itemType={row.original.targetItem.itemType}
            state={getValue() as string}
            className="text-xs"
          />
        ),
      },
      {
        id: 'quantity',
        header: t('qty'),
        accessorFn: (row) => (row.quantity ? parseFloat(row.quantity) : null),
        enableSorting: true,
        enableFiltering: true,
        filterType: 'range' as const,
        meta: { width: '70px', align: 'right' as const },
        cell: ({ row }) => {
          const qty = row.original.quantity
          return qty ?? '-'
        },
      },
      {
        id: 'referenceDesignator',
        header: t('refDesignator'),
        accessorFn: (row) => row.referenceDesignator,
        enableSorting: true,
        enableFiltering: true,
        filterType: 'text' as const,
        filterPlaceholder: t('filterRefDes'),
        cell: ({ getValue }) => {
          const value = getValue() as string | null
          return (
            <span className="font-mono text-sm text-fg-secondary">
              {value || '-'}
            </span>
          )
        },
      },
      ...(showOption
        ? [
            {
              id: 'option',
              header: t('option'),
              accessorFn: (row: Relationship) =>
                row.option ? formatOptionText(row.option) : '__fixed__',
              enableSorting: true,
              enableFiltering: true,
              filterType: 'multiSelect' as const,
              filterOptions: optionFilterOptions,
              meta: { width: '160px' },
              cell: ({ row }: { row: Row<Relationship> }) => (
                <OptionConditionChips
                  condition={row.original.option}
                  model={optionModel}
                  fixedLabel={
                    row.original.relationshipType === BOM_RELATIONSHIP_TYPE
                      ? t('fixedLabel')
                      : undefined
                  }
                />
              ),
            } satisfies DataGridColumn<Relationship>,
          ]
        : []),
      {
        id: 'actions',
        header: '',
        enableSorting: false,
        enableFiltering: false,
        meta: { width: '112px', align: 'center' as const },
        cell: ({ row }) => {
          if (readOnly) return null
          return (
            <div className="flex items-center justify-center gap-0.5">
              {parentPart &&
                row.original.relationshipType === BOM_RELATIONSHIP_TYPE && (
                  <OptionConditionPopover
                    relationshipId={row.original.id}
                    option={row.original.option}
                    parent={parentPart}
                  />
                )}
              <Button
                type="button"
                variant="ghost"
                size="icon"
                onClick={() => setEditingRelationship(row.original)}
                aria-label={t('editRelationship')}
              >
                <Pencil className="h-4 w-4 text-fg-secondary" />
              </Button>
              <Button
                type="button"
                variant="ghost"
                size="icon"
                onClick={() => handleRemoveRelationship(row.original.id)}
                aria-label={t('removeRelationship')}
              >
                <Trash2 className="h-4 w-4 text-danger-fg" />
              </Button>
            </div>
          )
        },
      },
    ],
    [
      stateOptions,
      itemTypeOptions,
      readOnly,
      parentPart,
      showOption,
      optionModel,
      optionFilterOptions,
      t,
    ],
  )

  return (
    <Card>
      <CardContent className="pt-6">
        {Object.keys(groupedRelationships).length === 0 ? (
          <div className="text-center py-8">
            <TableIcon className="h-12 w-12 mx-auto mb-4 opacity-50 text-fg-subtle" />
            <p className="text-fg-muted mb-4">{t('noRelationships')}</p>
            {!readOnly && (
              <Button variant="outline" size="sm" onClick={onAddNewType}>
                <Plus className="h-4 w-4 mr-1" />
                {t('addFirst')}
              </Button>
            )}
          </div>
        ) : (
          <div className="space-y-4">
            {showOption && (
              <div className="flex items-center gap-2 text-sm">
                <span className="text-fg-muted">{t('showBomAs')}</span>
                <Select value={viewMake} onValueChange={setViewMake}>
                  <SelectTrigger
                    aria-label={t('showBomAs')}
                    className="h-8 w-48 text-sm"
                  >
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="all">{t('allLines')}</SelectItem>
                    <SelectItem value="fixed">{t('fixedLines')}</SelectItem>
                    {makes
                      .filter((m) => m.active)
                      .map((m) => (
                        <SelectItem key={m.code} value={m.code}>
                          {m.code}
                          {m.name ? ` — ${m.name}` : ''}
                        </SelectItem>
                      ))}
                  </SelectContent>
                </Select>
              </div>
            )}
            {Object.entries(groupedRelationships).map(([type, rels]) => (
              <div key={type} className="border rounded-lg overflow-hidden">
                <div className="bg-surface-muted px-4 py-3 flex items-center justify-between">
                  <button
                    type="button"
                    onClick={() => toggleType(type)}
                    className="flex items-center gap-2 text-sm font-medium hover:text-accent-fg transition-colors"
                  >
                    <div
                      className={`chevron-rotate ${isTypeExpanded(type) ? 'chevron-rotate-down' : 'chevron-rotate-right'}`}
                    >
                      <ChevronDown className="h-4 w-4" />
                    </div>
                    {type}
                    <Badge variant="secondary" className="animate-badge-pulse">
                      {rels.length}
                    </Badge>
                  </button>
                  {!readOnly && (
                    <Button
                      type="button"
                      variant="ghost"
                      size="sm"
                      onClick={() => handleAddToExistingType(type)}
                    >
                      <Plus className="h-4 w-4 mr-1" />
                      {tc('add')}
                    </Button>
                  )}
                </div>

                {isTypeExpanded(type) && (
                  <div className="p-4 tree-expand-enter">
                    <DataGrid
                      data={rels}
                      columns={columns}
                      getRowId={(row) => row.id}
                      enablePagination={rels.length > 10}
                      defaultPageSize={10}
                      enableGlobalFilter={rels.length > 5}
                      enableContextMenu
                      getRowUrl={getRowUrl}
                      renderContextMenuItems={renderContextMenuItems}
                      emptyMessage={t('emptyMessage')}
                      emptyDescription={t('emptyDescription')}
                      exportFilename={`relationships-${type.toLowerCase()}`}
                    />
                  </div>
                )}
              </div>
            ))}
          </div>
        )}
      </CardContent>
    </Card>
  )
}
