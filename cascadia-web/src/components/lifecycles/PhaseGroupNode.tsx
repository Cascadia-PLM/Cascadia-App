// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Cascadia PLM LLC

import { memo } from 'react'
import { useTranslation } from 'react-i18next'
import { Edit2, RotateCcw, Trash2 } from 'lucide-react'
import { NO_REVISION_MARKER } from '@cascadia/commons/types/lifecycle'
import { phaseGroupNode_i18n_namespace } from './PhaseGroupNode.i18n'
import type { Node, NodeProps } from '@xyflow/react'
import type { LifecyclePhaseConfig } from '@cascadia/commons/types/lifecycle'

interface PhaseGroupNodeData extends Record<string, unknown> {
  phase: LifecyclePhaseConfig
  isSelected?: boolean
  onEdit?: (phase: LifecyclePhaseConfig) => void
  onDelete?: (phaseId: string) => void
}

export type PhaseGroupNodeType = Node<PhaseGroupNodeData, 'phaseGroup'>

const grayPhaseColors = {
  border: 'border-border-strong',
  bg: 'bg-surface-muted/50',
  headerBg: 'bg-surface-muted',
  text: 'text-fg-secondary',
}

const phaseColors: Record<
  string,
  { border: string; bg: string; headerBg: string; text: string }
> = {
  gray: grayPhaseColors,
  blue: {
    border: 'border-accent',
    bg: 'bg-accent-soft/30',
    headerBg: 'bg-accent-soft/60',
    text: 'text-accent-fg',
  },
  green: {
    border: 'border-success-border',
    bg: 'bg-success-soft/30',
    headerBg: 'bg-success-soft/60',
    text: 'text-success-fg',
  },
  yellow: {
    border: 'border-warning-border',
    bg: 'bg-warning-soft/30',
    headerBg: 'bg-warning-soft/60',
    text: 'text-warning-fg',
  },
  orange: {
    border: 'border-warning-border',
    bg: 'bg-warning-soft/30',
    headerBg: 'bg-warning-soft/60',
    text: 'text-warning-fg',
  },
  red: {
    border: 'border-danger-border',
    bg: 'bg-danger-soft/30',
    headerBg: 'bg-danger-soft/60',
    text: 'text-danger-fg',
  },
  purple: {
    border: 'border-purple-400 dark:border-purple-600',
    bg: 'bg-purple-50/30 dark:bg-purple-950/20',
    headerBg: 'bg-purple-100/60 dark:bg-purple-900/30',
    text: 'text-purple-700 dark:text-purple-300',
  },
  cyan: {
    border: 'border-accent',
    bg: 'bg-accent-soft/30',
    headerBg: 'bg-accent-soft/60',
    text: 'text-accent-fg',
  },
}

function getPhaseColors(color?: string) {
  return phaseColors[color ?? 'gray'] ?? grayPhaseColors
}

/** Short label for revision scheme type */
function revisionSchemeLabel(phase: LifecyclePhaseConfig): string | null {
  const scheme = phase.revisionScheme
  if (!scheme) return null
  switch (scheme.type) {
    case 'alpha':
      return 'A, B, C'
    case 'numeric':
      return '1, 2, 3'
    case 'prefixed-numeric':
      return `${scheme.prefix}1, ${scheme.prefix}2`
    case 'none':
      return NO_REVISION_MARKER
  }
}

function PhaseGroupNodeComponent({
  data,
  selected,
}: NodeProps<PhaseGroupNodeType>) {
  const { t } = useTranslation(phaseGroupNode_i18n_namespace)
  const { phase, onEdit, onDelete } = data
  const colors = getPhaseColors(phase.color)
  const revLabel = revisionSchemeLabel(phase)

  return (
    <div
      className={`
        group relative rounded-lg border-2 border-dashed
        ${colors.border} ${colors.bg}
        ${selected ? 'ring-2 ring-ring ring-offset-2 ring-offset-surface' : ''}
        min-w-[220px] min-h-[120px] w-full h-full
      `}
      style={{ pointerEvents: 'all' }}
    >
      {/* Header bar */}
      <div
        className={`
          flex items-center justify-between px-3 py-1.5 rounded-t-md
          ${colors.headerBg}
        `}
      >
        <div className="flex items-center gap-1.5">
          <span className={`font-semibold text-xs ${colors.text}`}>
            {phase.name}
          </span>
          {phase.resetRevisionOnEntry && (
            <span
              className="text-warning-fg"
              title={t('resetsRevisionOnEntry')}
            >
              <RotateCcw className="h-3 w-3" />
            </span>
          )}
        </div>
        <div className="flex items-center gap-1.5">
          {revLabel && (
            <span className="text-[10px] px-1.5 py-0.5 rounded bg-white/60 dark:bg-black/20 text-fg-secondary font-mono">
              {revLabel}
            </span>
          )}
          {/* Action buttons - visible on hover */}
          <div className="flex items-center gap-0.5 opacity-0 group-hover:opacity-100 transition-opacity">
            {onEdit && (
              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation()
                  onEdit(phase)
                }}
                className="p-0.5 rounded hover:bg-white/50 dark:hover:bg-black/20 text-fg-muted hover:text-accent-fg"
                title={t('editPhase')}
              >
                <Edit2 className="h-3 w-3" />
              </button>
            )}
            {onDelete && (
              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation()
                  onDelete(phase.id)
                }}
                className="p-0.5 rounded hover:bg-white/50 dark:hover:bg-black/20 text-fg-muted hover:text-danger-fg"
                title={t('deletePhase')}
              >
                <Trash2 className="h-3 w-3" />
              </button>
            )}
          </div>
        </div>
      </div>
    </div>
  )
}

export const PhaseGroupNode = memo(PhaseGroupNodeComponent)
