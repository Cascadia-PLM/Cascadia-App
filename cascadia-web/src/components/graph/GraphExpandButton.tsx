// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Cascadia PLM LLC

import { useTranslation } from 'react-i18next'
import { ChevronDown, ChevronUp, Loader2, Plus } from 'lucide-react'
import { common_i18n_namespace } from '@/i18n/common.i18n'

export type ExpandDirection = 'expanded' | 'collapsed' | 'leaf'

export interface NodeExpandState {
  upstream: ExpandDirection
  downstream: ExpandDirection
}

/**
 * Per-direction expand/collapse button rendered above/below a graph node.
 * Shared by GraphItemNode (item relationship graphs) and GraphScopeNode
 * (program/design scope graphs).
 */
export function GraphExpandButton({
  direction,
  state,
  isExpanding,
  onClick,
}: {
  direction: 'upstream' | 'downstream'
  state: ExpandDirection
  isExpanding: boolean
  onClick: () => void
}) {
  const { t } = useTranslation(common_i18n_namespace)
  if (state === 'leaf') return null

  const isTop = direction === 'upstream'
  const isExpanded = state === 'expanded'

  return (
    <button
      type="button"
      onClick={(e) => {
        e.stopPropagation()
        onClick()
      }}
      disabled={isExpanding}
      className={`
        nopan nodrag absolute z-10
        flex items-center justify-center
        w-5 h-5 rounded-full
        border border-border-strong
        bg-surface
        text-fg-muted
        hover:bg-surface-muted
        hover:border-accent hover:text-accent-fg
        transition-all shadow-sm
        disabled:opacity-50 disabled:cursor-not-allowed
        ${isTop ? '-top-3 left-1/2 -translate-x-1/2' : '-bottom-3 left-1/2 -translate-x-1/2'}
      `}
      title={t(
        isExpanded
          ? direction === 'upstream'
            ? 'collapseUpstream'
            : 'collapseDownstream'
          : direction === 'upstream'
            ? 'expandUpstream'
            : 'expandDownstream',
      )}
    >
      {isExpanding ? (
        <Loader2 className="h-3 w-3 animate-spin" />
      ) : isExpanded ? (
        isTop ? (
          <ChevronUp className="h-3 w-3" />
        ) : (
          <ChevronDown className="h-3 w-3" />
        )
      ) : (
        <Plus className="h-3 w-3" />
      )}
    </button>
  )
}
