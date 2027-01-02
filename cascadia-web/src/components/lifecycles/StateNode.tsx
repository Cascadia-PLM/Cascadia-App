// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Cascadia PLM LLC

import { memo } from 'react'
import { Handle, Position } from '@xyflow/react'
import { Circle, Edit2, Flag, Play, Trash2 } from 'lucide-react'
import { useTranslation } from 'react-i18next'
import { stateNode_i18n_namespace } from './StateNode.i18n'
import type { Node, NodeProps } from '@xyflow/react'
import type { LifecycleState } from '@cascadia/commons/lifecycles/types'
import { Badge } from '@/components/ui/Badge'
import { common_i18n_namespace } from '@/i18n/common.i18n'

interface StateNodeData extends Record<string, unknown> {
  state: LifecycleState
  isSelected?: boolean
  /**
   * The state a lifecycle *instance* currently sits in. Definition editors
   * leave this unset — a definition has no position on its own graph.
   */
  isCurrent?: boolean
  onEdit?: (state: LifecycleState) => void
  onDelete?: (stateId: string) => void
  /** Hide connection handles (for Driven lifecycles) */
  hideHandles?: boolean
}

export type StateNodeType = Node<StateNodeData, 'stateNode'>

const grayStateColors = {
  bg: 'bg-surface-muted',
  border: 'border-border-strong',
  text: 'text-fg-secondary',
}

const stateColors: Record<
  string,
  { bg: string; border: string; text: string }
> = {
  gray: grayStateColors,
  blue: {
    bg: 'bg-accent-soft',
    border: 'border-accent',
    text: 'text-accent-fg',
  },
  green: {
    bg: 'bg-success-soft',
    border: 'border-success-border',
    text: 'text-success-fg',
  },
  yellow: {
    bg: 'bg-warning-soft',
    border: 'border-warning-border',
    text: 'text-warning-fg',
  },
  orange: {
    bg: 'bg-warning-soft',
    border: 'border-warning-border',
    text: 'text-warning-fg',
  },
  red: {
    bg: 'bg-danger-soft',
    border: 'border-danger-border',
    text: 'text-danger-fg',
  },
  purple: {
    bg: 'bg-purple-100 dark:bg-purple-900/50',
    border: 'border-purple-300 dark:border-purple-700',
    text: 'text-purple-700 dark:text-purple-300',
  },
  cyan: {
    bg: 'bg-accent-soft',
    border: 'border-accent',
    text: 'text-accent-fg',
  },
}

function getColorClasses(color?: string) {
  // Handle hex colors or named colors
  if (color?.startsWith('#')) {
    // Map common hex colors to names
    const hexToName: Record<string, string> = {
      '#gray': 'gray',
      '#blue': 'blue',
      '#green': 'green',
      '#yellow': 'yellow',
      '#orange': 'orange',
      '#red': 'red',
      '#purple': 'purple',
      '#cyan': 'cyan',
    }
    color = hexToName[color] || 'gray'
  }
  return stateColors[color ?? 'gray'] ?? grayStateColors
}

function StateNodeComponent({ data, selected }: NodeProps<StateNodeType>) {
  const { t } = useTranslation(stateNode_i18n_namespace)
  const { t: tc } = useTranslation(common_i18n_namespace)
  const { state, isCurrent, onEdit, onDelete, hideHandles } = data
  const colors = getColorClasses(state.color)

  return (
    <div
      className={`
        relative min-w-[160px] max-w-[200px] rounded-lg border-2
        transition-all duration-200
        ${colors.bg} ${colors.border}
        ${isCurrent ? 'shadow-lg shadow-accent/30' : 'shadow-sm'}
        ${
          selected || isCurrent
            ? 'ring-2 ring-ring ring-offset-2 ring-offset-surface'
            : ''
        }
      `}
    >
      {/* Connection handles (hidden for Driven lifecycles) */}
      {!hideHandles && (
        <>
          <Handle
            type="target"
            position={Position.Top}
            className="!w-3 !h-3 !bg-surface-stronger !border-2 !border-surface"
          />
          <Handle
            type="source"
            position={Position.Bottom}
            className="!w-3 !h-3 !bg-surface-stronger !border-2 !border-surface"
          />
        </>
      )}

      {/* State content */}
      <div className="p-3">
        {/* Header with state type indicators */}
        <div className="flex items-center justify-between mb-1">
          <div className="flex items-center gap-1">
            {state.isInitial && (
              <span className="text-success-fg" title={t('initialState')}>
                <Play className="h-3 w-3" />
              </span>
            )}
            {state.isFinal && (
              <span className="text-danger-fg" title={t('finalState')}>
                <Flag className="h-3 w-3" />
              </span>
            )}
            {!state.isInitial && !state.isFinal && (
              <Circle className={`h-3 w-3 ${colors.text}`} />
            )}
            {isCurrent && (
              <Badge
                variant="default"
                className="px-1.5 py-0 text-[10px]"
                title={t('currentStateTitle')}
              >
                {tc('current')}
              </Badge>
            )}
          </div>

          {/* Action buttons */}
          <div className="flex items-center gap-1 opacity-0 group-hover:opacity-100 transition-opacity">
            {onEdit && (
              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation()
                  onEdit(state)
                }}
                className="p-1 rounded hover:bg-white/50 dark:hover:bg-black/20 text-fg-muted hover:text-accent-fg"
                title={t('editState')}
              >
                <Edit2 className="h-3 w-3" />
              </button>
            )}
            {onDelete && (
              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation()
                  onDelete(state.id)
                }}
                className="p-1 rounded hover:bg-white/50 dark:hover:bg-black/20 text-fg-muted hover:text-danger-fg"
                title={t('deleteState')}
              >
                <Trash2 className="h-3 w-3" />
              </button>
            )}
          </div>
        </div>

        {/* State name */}
        <h3 className={`font-semibold text-sm ${colors.text}`}>{state.name}</h3>

        {/* Description */}
        {state.description && (
          <p className="mt-1 text-xs text-fg-muted line-clamp-2">
            {state.description}
          </p>
        )}
      </div>
    </div>
  )
}

export const StateNode = memo(StateNodeComponent)
