// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Cascadia PLM LLC

import { memo } from 'react'
import { useTranslation } from 'react-i18next'
import { Handle, Position } from '@xyflow/react'
import { Link } from '@tanstack/react-router'
import { graphItemNode_i18n_namespace } from './GraphItemNode.i18n'
import type { ExpandDirection } from '@/components/graph/GraphExpandButton'
import { GraphExpandButton } from '@/components/graph/GraphExpandButton'
import { useLifecycleState } from '@/components/items/StateBadge'
import { getItemDetailPath, getItemTypeLabel } from '@/items/item-type-ui'
import { common_i18n_namespace } from '@/i18n/common.i18n'

interface GraphItemNodeProps {
  data: {
    itemId: string
    itemNumber: string
    revision: string
    itemType: string
    name: string
    state: string
    level: number
    // Definition/Usage pattern fields
    isDefinition: boolean
    isUsage: boolean
    usageCount?: number
    definitionItemNumber?: string
    isCrossDesign?: boolean
    designCodes?: Array<string>
    // Expand/collapse state
    expandState?: {
      upstream: ExpandDirection
      downstream: ExpandDirection
    }
    expandingDirection?: 'upstream' | 'downstream' | null
    onExpand?: (nodeId: string, direction: 'upstream' | 'downstream') => void
    onCollapse?: (nodeId: string, direction: 'upstream' | 'downstream') => void
  }
}

export const GraphItemNode = memo(({ data }: GraphItemNodeProps) => {
  const { t } = useTranslation(graphItemNode_i18n_namespace)
  const { t: tc } = useTranslation(common_i18n_namespace)
  const {
    itemId,
    itemNumber,
    revision,
    itemType,
    name,
    state,
    level,
    isCrossDesign,
    designCodes,
    expandState,
    expandingDirection,
    onExpand,
    onCollapse,
  } = data

  const stateStyle = useLifecycleState(itemType, state)
  const itemTypeLabel = getItemTypeLabel(itemType)

  // Color coding by level
  const levelColors = {
    0: 'bg-accent-soft border-accent', // Center item
    1: 'bg-surface-muted border-border-strong', // Direct relations
    2: 'bg-surface-muted border-border-strong', // Second-level
  }

  const typeColors: Record<string, string> = {
    Part: 'bg-accent-soft text-accent-fg',
    Document:
      'bg-purple-100 dark:bg-purple-900/30 text-purple-700 dark:text-purple-300',
    ChangeOrder: 'bg-warning-soft text-warning-fg',
    WorkOrder: 'bg-warning-soft text-warning-fg',
    PhysicalPart: 'bg-success-soft text-success-fg',
  }

  const baseLevelClass =
    levelColors[level as keyof typeof levelColors] || levelColors[2]
  // null when no detail page exists for the type
  const itemRoute = getItemDetailPath(itemType, itemId)

  const handleUpstreamClick = () => {
    if (!expandState) return
    if (expandState.upstream === 'expanded') {
      onCollapse?.(itemId, 'upstream')
    } else {
      onExpand?.(itemId, 'upstream')
    }
  }

  const handleDownstreamClick = () => {
    if (!expandState) return
    if (expandState.downstream === 'expanded') {
      onCollapse?.(itemId, 'downstream')
    } else {
      onExpand?.(itemId, 'downstream')
    }
  }

  return (
    <div className="relative">
      {/* Upstream expand/collapse button */}
      {expandState && onExpand && onCollapse && (
        <GraphExpandButton
          direction="upstream"
          state={expandState.upstream}
          isExpanding={expandingDirection === 'upstream'}
          onClick={handleUpstreamClick}
        />
      )}

      <div
        className={`
          px-4 py-3 rounded-lg border-2 shadow-md min-w-[200px] max-w-[280px]
          ${baseLevelClass}
          ${isCrossDesign ? 'ring-2 ring-offset-1 ring-warning' : ''}
          transition-all hover:shadow-lg
        `}
      >
        {/* Handles for connections */}
        <Handle
          type="target"
          position={Position.Top}
          className="!bg-surface-stronger"
        />
        <Handle
          type="source"
          position={Position.Bottom}
          className="!bg-surface-stronger"
        />
        <Handle
          type="target"
          position={Position.Left}
          className="!bg-surface-stronger"
        />
        <Handle
          type="source"
          position={Position.Right}
          className="!bg-surface-stronger"
        />

        {/* Item header */}
        <div className="flex items-center justify-between gap-2 mb-2">
          {itemRoute ? (
            <Link
              to={itemRoute}
              className="font-semibold text-sm text-fg hover:text-accent-fg transition-colors"
            >
              {itemNumber}
            </Link>
          ) : (
            <span className="font-semibold text-sm text-fg">{itemNumber}</span>
          )}
          <span className="text-xs px-1.5 py-0.5 rounded bg-surface-strong text-fg-secondary">
            {revision}
          </span>
        </div>

        {/* Item name */}
        {name && (
          <div className="text-xs text-fg-secondary mb-2 line-clamp-2">
            {name}
          </div>
        )}

        {/* Badges */}
        <div className="flex flex-wrap gap-1">
          <span
            className={`text-xs px-2 py-0.5 rounded ${typeColors[itemType] || 'bg-surface-muted text-fg-secondary'}`}
          >
            {itemTypeLabel}
          </span>
          <span
            className={`text-xs px-2 py-0.5 rounded ${stateStyle.className}`}
          >
            {stateStyle.label}
          </span>
          {/* Cross-design indicator */}
          {isCrossDesign && designCodes && designCodes.length > 0 && (
            <span className="text-xs px-2 py-0.5 rounded bg-warning-soft text-warning-fg">
              {t('designCodes', {
                codes: designCodes.join(tc('listSeparator')),
              })}
            </span>
          )}
        </div>

        {/* Level indicator (for debugging, can be removed) */}
        {level === 0 && (
          <div className="mt-2 text-xs font-semibold text-accent-fg">
            {t('currentItem')}
          </div>
        )}
      </div>

      {/* Downstream expand/collapse button */}
      {expandState && onExpand && onCollapse && (
        <GraphExpandButton
          direction="downstream"
          state={expandState.downstream}
          isExpanding={expandingDirection === 'downstream'}
          onClick={handleDownstreamClick}
        />
      )}
    </div>
  )
})

GraphItemNode.displayName = 'GraphItemNode'
