// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Cascadia PLM LLC

import { Check, ExternalLink, Minus, Plus } from 'lucide-react'
import { useNavigate } from '@tanstack/react-router'
import { useTranslation } from 'react-i18next'
import { formatRevision } from '@cascadia/commons/types/lifecycle'
import { changeOrderTreeTable_i18n_namespace } from './ChangeOrderTreeTable.i18n'
import type { BOMTreeNode } from '@/components/bom/types'
import type { ColumnDefinition } from '@/components/bom/BomTreeView'
import { Badge } from '@/components/ui'
import { BomTreeView } from '@/components/bom/BomTreeView'
import { getItemDetailPath } from '@/items/item-type-ui'
import { StateBadge } from '@/components/items/StateBadge'
import { common_i18n_namespace } from '@/i18n/common.i18n'
import {
  ContextMenuItem,
  ContextMenuSeparator,
} from '@/components/ui/ContextMenu'

export type { BOMTreeNode }

interface ChangeOrderTreeTableProps {
  nodes: Array<BOMTreeNode>
  expandedNodes: Set<string>
  onToggle: (itemId: string) => void
  onAddToChangeOrder: (node: BOMTreeNode) => void
  onAddChild?: (node: BOMTreeNode) => void
  readOnly?: boolean
  branchId?: string

  // Selection props (optional)
  showCheckboxes?: boolean
  selectedIds?: Set<string>
  onSelectionClick?: (
    itemId: string,
    event: { shiftKey: boolean; ctrlKey: boolean; metaKey: boolean },
  ) => void
  onCheckboxChange?: (itemId: string) => void
  isItemSelectable?: (node: BOMTreeNode) => boolean
  onSelectAll?: () => void
  isAllSelected?: boolean
  isIndeterminate?: boolean

  // Column filter props (optional)
  columnFilters?: Record<string, unknown>
  onColumnFilterChange?: (columnId: string, value: unknown) => void
}

// Get change action badge variant and label
function getChangeActionDisplay(
  action: string | null | undefined,
  isInEco: boolean | undefined,
) {
  if (!isInEco) {
    return { variant: 'outline' as const, label: '—', icon: null }
  }

  switch (action) {
    case 'release':
      return {
        variant: 'success' as const,
        label: 'Release',
        icon: <Check className="h-3 w-3" />,
      }
    case 'revise':
      return {
        variant: 'default' as const,
        label: 'Revise',
        icon: <Check className="h-3 w-3" />,
      }
    case 'obsolete':
      return {
        variant: 'destructive' as const,
        label: 'Obsolete',
        icon: <Minus className="h-3 w-3" />,
      }
    case 'promote':
      return {
        variant: 'warning' as const,
        label: 'Promote',
        icon: <Check className="h-3 w-3" />,
      }
    default:
      return {
        variant: 'success' as const,
        label: 'In change order',
        icon: <Check className="h-3 w-3" />,
      }
  }
}

export function ChangeOrderTreeTable({
  nodes,
  expandedNodes,
  onToggle,
  onAddToChangeOrder: onAddToChangeOrder,
  onAddChild,
  readOnly = false,
  branchId,
  showCheckboxes,
  selectedIds,
  onSelectionClick,
  onCheckboxChange,
  isItemSelectable,
  onSelectAll,
  isAllSelected,
  isIndeterminate,
  columnFilters,
  onColumnFilterChange,
}: ChangeOrderTreeTableProps) {
  const { t } = useTranslation(changeOrderTreeTable_i18n_namespace)
  const { t: tc } = useTranslation(common_i18n_namespace)
  const navigate = useNavigate()

  const columns: Array<ColumnDefinition> = [
    {
      id: 'item',
      label: tc('item'),
      width: 'flex-[2] min-w-[200px]',
      filterType: 'text',
      filterPlaceholder: t('filterByItemNumber'),
      renderCell: (node) => (
        <>
          <span className="font-mono text-xs font-medium text-fg truncate">
            {node.itemNumber}
          </span>
          {node.isExternal && node.designCode && (
            <Badge
              variant="outline"
              className="font-mono text-xs text-warning-fg border-warning-border flex-shrink-0"
              title={t('fromDesign', {
                design: node.designName || node.designCode,
              })}
            >
              {node.designCode}
            </Badge>
          )}
          {node.quantity && node.quantity > 1 && (
            <span className="text-xs text-fg-subtle flex-shrink-0">
              x{node.quantity}
            </span>
          )}
        </>
      ),
    },
    {
      id: 'name',
      label: tc('name'),
      width: 'flex-[2] min-w-[150px]',
      filterType: 'text',
      filterPlaceholder: t('filterByName'),
      renderCell: (node) => (
        <span className="truncate text-fg-secondary">{node.name}</span>
      ),
    },
    {
      id: 'rev',
      label: tc('revision'),
      width: 'w-16 flex-shrink-0',
      align: 'center',
      filterType: 'text',
      filterPlaceholder: t('filterByRev'),
      renderCell: (node) => (
        <span className="font-mono text-xs text-fg-secondary">
          {formatRevision(node.revision)}
        </span>
      ),
    },
    {
      id: 'state',
      label: tc('lifecycleState'),
      width: 'w-24 flex-shrink-0',
      align: 'center',
      // The tree spans item types, each with its own lifecycle: a free text
      // filter rather than one type's state list
      filterType: 'text',
      renderCell: (node) => (
        <StateBadge
          itemType={node.itemType}
          state={node.state}
          className="text-xs"
        />
      ),
    },
    {
      id: 'action',
      label: tc('action'),
      width: 'w-28 flex-shrink-0',
      align: 'center',
      filterType: 'multiSelect',
      filterOptions: [
        { label: 'Release', value: 'release' },
        { label: 'Revise', value: 'revise' },
        { label: 'Obsolete', value: 'obsolete' },
        { label: 'In change order', value: '__in_eco__' },
        { label: 'Not in change order', value: '__not_in_eco__' },
      ],
      renderCell: (node) => {
        const actionDisplay = getChangeActionDisplay(
          node.changeAction,
          node.isInEco,
        )
        if (node.isInEco) {
          return (
            <Badge variant={actionDisplay.variant} className="text-xs gap-1">
              {actionDisplay.icon}
              {actionDisplay.label}
            </Badge>
          )
        }
        return <span className="text-fg-subtle text-xs">—</span>
      },
    },
  ]

  const renderContextMenu = (node: BOMTreeNode) => {
    const route = getItemDetailPath(node.itemType, node.itemId)
    // The add dialog resolves the configured lifecycle action on the server.
    const isEligibleForAdd = !node.isInEco
    const showAddChild =
      !readOnly && onAddChild && node.itemType === 'Part' && !node.isExternal
    const showAddToChangeOrder = !readOnly && isEligibleForAdd

    return (
      <>
        {route && (
          <ContextMenuItem
            onClick={() =>
              navigate({
                to: route,
                search: branchId ? { branch: branchId } : {},
              } as any)
            }
          >
            <ExternalLink className="mr-1.5 h-3.5 w-3.5" />
            {tc('view')}
          </ContextMenuItem>
        )}
        {(showAddChild || showAddToChangeOrder) && <ContextMenuSeparator />}
        {showAddChild && (
          <ContextMenuItem onClick={() => onAddChild(node)}>
            <Plus className="mr-1.5 h-3.5 w-3.5" />
            {t('addChild')}
          </ContextMenuItem>
        )}
        {showAddToChangeOrder && (
          <ContextMenuItem onClick={() => onAddToChangeOrder(node)}>
            <Plus className="mr-1.5 h-3.5 w-3.5" />
            {t('addToEco')}
          </ContextMenuItem>
        )}
      </>
    )
  }

  return (
    <BomTreeView
      nodes={nodes}
      expandedNodes={expandedNodes}
      onToggle={onToggle}
      layout="grid"
      columns={columns}
      renderContextMenu={renderContextMenu}
      readOnly={readOnly}
      showCheckboxes={showCheckboxes}
      selectedIds={selectedIds}
      onSelectionClick={onSelectionClick}
      onCheckboxChange={onCheckboxChange}
      isItemSelectable={isItemSelectable}
      onSelectAll={onSelectAll}
      isAllSelected={isAllSelected}
      isIndeterminate={isIndeterminate}
      columnFilters={columnFilters}
      onColumnFilterChange={onColumnFilterChange}
    />
  )
}
