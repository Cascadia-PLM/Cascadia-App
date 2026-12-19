// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Cascadia PLM LLC

import { useLifecyclePhases } from '@/hooks/useLifecyclePhases'
import { cn } from '@/utils'

interface PhaseBadgeProps {
  itemType: string
  state: string
  className?: string
}

const phaseColorMap: Record<string, string> = {
  gray: 'bg-surface-strong text-fg-secondary',
  blue: 'bg-accent-soft text-accent-fg',
  green: 'bg-success-soft text-success-fg',
  yellow: 'bg-warning-soft text-warning-fg',
  orange: 'bg-warning-soft text-warning-fg',
  red: 'bg-danger-soft text-danger-fg',
  purple:
    'bg-purple-100 text-purple-700 dark:bg-purple-900/50 dark:text-purple-300',
  cyan: 'bg-accent-soft text-accent-fg',
}

export function PhaseBadge({ itemType, state, className }: PhaseBadgeProps) {
  const { resolvePhase, loading } = useLifecyclePhases(itemType)

  if (loading) {
    return (
      <span
        className={cn(
          'inline-block h-5 w-16 rounded-full bg-surface-strong animate-pulse',
          className,
        )}
      />
    )
  }

  const phase = resolvePhase(state)
  if (!phase) return null

  const colorClasses =
    phaseColorMap[phase.color ?? 'gray'] ?? phaseColorMap.gray

  return (
    <span
      className={cn(
        'inline-flex items-center rounded-full px-2 py-0.5 text-xs font-medium',
        colorClasses,
        className,
      )}
    >
      {phase.name}
    </span>
  )
}
