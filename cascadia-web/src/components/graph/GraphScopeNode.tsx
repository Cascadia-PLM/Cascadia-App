// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Cascadia PLM LLC

import { memo } from 'react'
import { useTranslation } from 'react-i18next'
import { Handle, Position } from '@xyflow/react'
import { Link } from '@tanstack/react-router'
import { Box, FolderKanban } from 'lucide-react'
import { GraphExpandButton } from './GraphExpandButton'
import type { NodeExpandState } from './GraphExpandButton'
import { common_i18n_namespace } from '@/i18n/common.i18n'

export type ScopeNodeKind = 'program' | 'design'

interface GraphScopeNodeProps {
  data: {
    kind: ScopeNodeKind
    entityId: string
    code: string
    name: string
    /** Program status ('Active', …) or design type ('Engineering', …) */
    subtype: string
    level: number
    // Expand/collapse state (injected by ScopeGraphView)
    expandState?: NodeExpandState
    expandingDirection?: 'upstream' | 'downstream' | null
    onExpand?: (nodeId: string, direction: 'upstream' | 'downstream') => void
    onCollapse?: (nodeId: string, direction: 'upstream' | 'downstream') => void
  }
}

/**
 * React Flow node for Program and Design nodes in the scope graph
 * (Program → Design → Item drill-down). Item nodes in the same graph render
 * with GraphItemNode; this component covers the two container kinds.
 */
export const GraphScopeNode = memo(({ data }: GraphScopeNodeProps) => {
  const { t } = useTranslation(common_i18n_namespace)
  const {
    kind,
    entityId,
    code,
    name,
    subtype,
    expandState,
    expandingDirection,
    onExpand,
    onCollapse,
  } = data

  // Node id used in the graph caches: `program:<uuid>` / `design:<uuid>`
  const nodeId = `${kind}:${entityId}`

  const isProgram = kind === 'program'
  const containerClass = isProgram
    ? 'bg-accent-soft border-accent'
    : 'bg-violet-100 dark:bg-violet-950 border-violet-500'
  const kindBadgeClass = isProgram
    ? 'bg-accent-soft text-accent-fg'
    : 'bg-violet-200 text-violet-800 dark:bg-violet-900 dark:text-violet-300'
  const route = isProgram ? `/programs/${entityId}` : `/designs/${entityId}`
  const Icon = isProgram ? FolderKanban : Box

  const handleUpstreamClick = () => {
    if (!expandState) return
    if (expandState.upstream === 'expanded') {
      onCollapse?.(nodeId, 'upstream')
    } else {
      onExpand?.(nodeId, 'upstream')
    }
  }

  const handleDownstreamClick = () => {
    if (!expandState) return
    if (expandState.downstream === 'expanded') {
      onCollapse?.(nodeId, 'downstream')
    } else {
      onExpand?.(nodeId, 'downstream')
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
          ${containerClass}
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

        {/* Header: icon + code */}
        <div className="flex items-center gap-2 mb-2">
          <Icon className="h-4 w-4 shrink-0 text-fg-secondary" />
          <Link
            to={route}
            className="font-semibold text-sm text-fg hover:text-accent-fg transition-colors"
          >
            {code}
          </Link>
        </div>

        {/* Name */}
        {name && (
          <div className="text-xs text-fg-secondary mb-2 line-clamp-2">
            {name}
          </div>
        )}

        {/* Badges */}
        <div className="flex flex-wrap gap-1">
          <span className={`text-xs px-2 py-0.5 rounded ${kindBadgeClass}`}>
            {isProgram ? t('program') : t('design')}
          </span>
          <span className="text-xs px-2 py-0.5 rounded bg-surface-strong text-fg-secondary">
            {subtype}
          </span>
        </div>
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

GraphScopeNode.displayName = 'GraphScopeNode'
