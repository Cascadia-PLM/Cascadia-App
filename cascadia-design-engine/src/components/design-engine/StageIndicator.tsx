// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Cascadia PLM LLC

/**
 * StageIndicator - Visual stepper for design engine stages
 *
 * Completed toolset/requirements/BOM steps become clickable when `onReopen`
 * is provided, letting the user reopen a confirmed review gate.
 *
 * The steps follow the session's own path: Electronics, Firmware and Simulate
 * appear only for a session that visits them (see `stageApplies`), so a
 * mechanical-only design is not shown three steps it will never take.
 */

import { Check, Circle } from 'lucide-react'
import type {
  DesignArtifacts,
  DesignSessionStage,
  ReopenableStage,
} from '@/design-engine/types'
import { stageApplies } from '@/design-engine/stage-flow'
import { cn } from '@/utils'

interface StageGroup {
  key: string
  label: string
  /** The session stages this step stands for, in order. */
  stages: Array<DesignSessionStage>
  reopenTarget?: ReopenableStage
  /** Shown only when the session visits it. */
  optional?: boolean
}

/** In pipeline order: materialization is the last step, the commit. */
const STAGES: Array<StageGroup> = [
  {
    key: 'toolset',
    label: 'Toolset',
    stages: ['toolset_establishment', 'toolset_review'],
    reopenTarget: 'toolset_review',
  },
  {
    key: 'requirements',
    label: 'Requirements',
    stages: ['requirements_drafting', 'requirements_review'],
    reopenTarget: 'requirements_review',
  },
  {
    key: 'bom',
    label: 'BOM',
    stages: ['bom_drafting', 'bom_review'],
    reopenTarget: 'bom_review',
  },
  {
    key: 'electronics',
    label: 'Electronics',
    stages: ['electronics_drafting', 'electronics_review'],
    optional: true,
  },
  {
    key: 'cad',
    label: 'CAD',
    stages: ['cad_generation', 'cad_review'],
  },
  {
    key: 'assembly',
    label: 'Assembly',
    stages: ['assembly_composition', 'assembly_review'],
  },
  {
    key: 'firmware',
    label: 'Firmware',
    stages: ['firmware_drafting', 'firmware_review'],
    optional: true,
  },
  {
    key: 'simulate',
    label: 'Simulate',
    stages: ['simulation', 'simulation_review'],
    optional: true,
  },
  {
    key: 'instructions',
    label: 'Instructions',
    stages: ['work_instructions_drafting', 'work_instructions_review'],
    optional: true,
  },
  {
    key: 'materialize',
    label: 'Materialize',
    stages: ['materialization'],
  },
]

interface StageIndicatorProps {
  currentStage: DesignSessionStage
  /** Decides which optional steps this session shows. */
  artifacts?: DesignArtifacts
  /**
   * The session has created its PLM items. Marks Materialize done wherever
   * the session is — a session from when materialization came straight after
   * the BOM is materialized while still on its CAD steps.
   */
  materialized?: boolean
  className?: string
  /** When set, completed reopenable stages render as clickable buttons. */
  onReopen?: (targetStage: ReopenableStage) => void
  /** Disables reopen clicks (e.g. while streaming or after materialization). */
  reopenDisabled?: boolean
}

export function StageIndicator({
  currentStage,
  artifacts,
  materialized,
  className,
  onReopen,
  reopenDisabled,
}: StageIndicatorProps) {
  const visible = STAGES.filter((group) => {
    if (!group.optional) return true
    if (group.stages.includes(currentStage)) return true
    const first = group.stages[0]
    return !!artifacts && !!first && stageApplies(first, artifacts)
  })
  // Past the last step once complete; before the first while idle.
  const currentIndex =
    currentStage === 'complete'
      ? visible.length
      : visible.findIndex((group) => group.stages.includes(currentStage))

  return (
    <div className={cn('flex items-center gap-2', className)}>
      {visible.map((stage, index) => {
        const isCompleted =
          currentIndex > index ||
          (stage.key === 'materialize' && !!materialized)
        const isActive = !isCompleted && stage.stages.includes(currentStage)
        const reopenTarget = stage.reopenTarget
        const canReopen =
          isCompleted &&
          !reopenDisabled &&
          reopenTarget !== undefined &&
          onReopen !== undefined

        const content = (
          <>
            {isCompleted ? (
              <div className="flex h-5 w-5 items-center justify-center rounded-full bg-accent text-white">
                <Check className="h-3 w-3" />
              </div>
            ) : (
              <div
                className={cn(
                  'flex h-5 w-5 items-center justify-center rounded-full',
                  isActive
                    ? 'bg-accent-soft text-accent-fg ring-2 ring-ring'
                    : 'bg-surface-strong text-fg-subtle',
                )}
              >
                <Circle className="h-2 w-2 fill-current" />
              </div>
            )}
            <span
              className={cn(
                'text-xs font-medium',
                isActive
                  ? 'text-accent-fg'
                  : isCompleted
                    ? 'text-fg-secondary'
                    : 'text-fg-subtle',
              )}
            >
              {stage.label}
            </span>
          </>
        )

        return (
          <div key={stage.key} className="flex items-center gap-2">
            {index > 0 && (
              <div
                className={cn(
                  // Narrower once the optional steps join, so the stepper
                  // still fits the top bar.
                  visible.length > 6 ? 'h-0.5 w-4' : 'h-0.5 w-8',
                  isCompleted ? 'bg-accent' : 'bg-surface-stronger',
                )}
              />
            )}
            {canReopen ? (
              <button
                type="button"
                onClick={() => onReopen(reopenTarget)}
                title={`Reopen ${stage.label} review`}
                className="flex items-center gap-1.5 rounded px-1 py-0.5 -mx-1 hover:bg-accent-soft cursor-pointer"
              >
                {content}
              </button>
            ) : (
              <div className="flex items-center gap-1.5">{content}</div>
            )}
          </div>
        )
      })}
    </div>
  )
}
