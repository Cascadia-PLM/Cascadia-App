// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Cascadia PLM LLC

/**
 * SimulationPanel — choose which checks to run, and read what they found.
 *
 * One panel for both halves of the stage, because they are the same list:
 * before a run each check is a row with a checkbox (all ticked by default,
 * grouped by discipline, with its rough run time so a slow one can be
 * skipped knowingly); after a run the same row carries its verdict and its
 * numbers against their limits. Below it, what the checks mean for the
 * requirements, and — when something failed — the changes the engine
 * proposes, with the ones that need the user's approval.
 */

import {
  AlertCircle,
  Check,
  CircleDashed,
  Cpu,
  Loader2,
  MinusCircle,
  Play,
  Wrench,
  Zap,
} from 'lucide-react'
import type {
  DesignChange,
  IterationArtifacts,
  SimulationArtifacts,
  SimulationCheck,
  SimulationDiscipline,
} from '@/design-engine/multidomain-types'
import type { RequirementDraft } from '@/design-engine/types'
import { Button } from '@/components/ui/Button'
import { Badge } from '@/components/ui/Badge'
import { cn } from '@/utils'

interface SimulationPanelProps {
  simulation: SimulationArtifacts | undefined
  iteration: IterationArtifacts | undefined
  requirements: Array<RequirementDraft>
  isStreaming: boolean
  /** True once a run has produced results for the current design. */
  hasRun: boolean
  onToggleCheck: (checkId: string, selected: boolean) => void
  onToggleDiscipline: (
    discipline: SimulationDiscipline,
    selected: boolean,
  ) => void
  onRun: () => void
  onDecideChange: (changeId: string, decision: 'approved' | 'rejected') => void
  onContinueCorrection: () => void
  onConfirm: () => void
  className?: string
}

const DISCIPLINES: Array<{
  key: SimulationDiscipline
  label: string
  icon: typeof Wrench
}> = [
  { key: 'mechanical', label: 'Mechanical', icon: Wrench },
  { key: 'electrical', label: 'Electrical', icon: Zap },
  { key: 'software', label: 'Software', icon: Cpu },
]

function formatDuration(seconds: number): string {
  if (seconds < 60) return `~${Math.max(1, Math.round(seconds))}s`
  return `~${Math.round(seconds / 60)} min`
}

function StatusIcon({ status }: { status: SimulationCheck['status'] }) {
  if (status === 'passed')
    return <Check className="h-4 w-4 text-green-500 flex-shrink-0" />
  if (status === 'failed')
    return <AlertCircle className="h-4 w-4 text-red-500 flex-shrink-0" />
  if (status === 'running')
    return (
      <Loader2 className="h-4 w-4 text-cyan-500 animate-spin flex-shrink-0" />
    )
  if (status === 'error')
    return <AlertCircle className="h-4 w-4 text-amber-500 flex-shrink-0" />
  if (status === 'skipped')
    return <MinusCircle className="h-4 w-4 text-slate-400 flex-shrink-0" />
  return <CircleDashed className="h-4 w-4 text-slate-400 flex-shrink-0" />
}

export function SimulationPanel({
  simulation,
  iteration,
  requirements,
  isStreaming,
  hasRun,
  onToggleCheck,
  onToggleDiscipline,
  onRun,
  onDecideChange,
  onContinueCorrection,
  onConfirm,
  className,
}: SimulationPanelProps) {
  const checks = simulation?.checks ?? []
  const selected = checks.filter((c) => c.selected)
  const totalSeconds = selected.reduce((s, c) => s + c.estimatedSeconds, 0)
  const failed = checks.filter((c) => c.status === 'failed')

  const verification = simulation?.verification ?? {}
  const verdictCounts = { verified: 0, failed: 0, not_run: 0, not_covered: 0 }
  for (const entry of Object.values(verification)) {
    verdictCounts[entry.verdict]++
  }
  const requirementName = new Map(requirements.map((r) => [r.tempId, r.name]))

  const pendingChanges: Array<DesignChange> =
    iteration?.iterations.flatMap((i) =>
      i.changes.filter((c) => c.status === 'proposed'),
    ) ?? []

  return (
    <div className={cn('space-y-4', className)}>
      <div className="flex items-center justify-between">
        <h3 className="text-sm font-semibold text-slate-700 dark:text-slate-300">
          Simulation
        </h3>
        {checks.length > 0 && (
          <Badge variant="outline" className="text-xs">
            {selected.length}/{checks.length} selected
            {!hasRun && selected.length > 0
              ? ` · ${formatDuration(totalSeconds)}`
              : ''}
          </Badge>
        )}
      </div>

      {checks.length === 0 && (
        <p className="text-sm text-slate-500 dark:text-slate-400">
          {isStreaming
            ? 'Planning the checks for this design…'
            : 'No checks planned yet.'}
        </p>
      )}

      {DISCIPLINES.map(({ key, label, icon: Icon }) => {
        const group = checks.filter((c) => c.discipline === key)
        if (group.length === 0) return null
        const allSelected = group.every((c) => c.selected)
        return (
          <div
            key={key}
            className="border border-slate-200 dark:border-slate-700 rounded-lg"
          >
            <label className="flex items-center gap-2 px-3 py-2 border-b border-slate-100 dark:border-slate-800 text-sm font-medium text-slate-700 dark:text-slate-300">
              <input
                type="checkbox"
                className="h-3.5 w-3.5"
                checked={allSelected}
                disabled={isStreaming}
                onChange={(e) => onToggleDiscipline(key, e.target.checked)}
              />
              <Icon className="h-4 w-4 text-slate-400" />
              {label}
              <span className="ml-auto text-[11px] font-normal text-slate-400">
                {group.filter((c) => c.status === 'passed').length} passed ·{' '}
                {group.filter((c) => c.status === 'failed').length} failed
              </span>
            </label>
            <div className="divide-y divide-slate-100 dark:divide-slate-800">
              {group.map((check) => (
                <div key={check.id} className="px-3 py-2 text-sm">
                  <div className="flex items-start gap-2">
                    <input
                      type="checkbox"
                      className="h-3.5 w-3.5 mt-1"
                      checked={check.selected}
                      disabled={isStreaming}
                      aria-label={`Run ${check.title}`}
                      onChange={(e) =>
                        onToggleCheck(check.id, e.target.checked)
                      }
                    />
                    <StatusIcon status={check.status} />
                    <div className="flex-1 min-w-0">
                      <div className="flex items-center gap-2">
                        <span className="text-slate-700 dark:text-slate-300">
                          {check.title}
                        </span>
                        <span className="text-[11px] text-slate-400 whitespace-nowrap">
                          {formatDuration(check.estimatedSeconds)}
                        </span>
                      </div>
                      <p className="text-xs text-slate-500 dark:text-slate-400">
                        {check.summary ?? check.description}
                      </p>
                      {check.detail && (
                        <p className="text-xs text-amber-600 dark:text-amber-400">
                          {check.detail}
                        </p>
                      )}
                      {check.measurements && check.measurements.length > 0 && (
                        <ul className="mt-1 text-xs space-y-0.5">
                          {check.measurements.map((m) => (
                            <li
                              key={m.name}
                              className={cn(
                                m.pass
                                  ? 'text-slate-600 dark:text-slate-400'
                                  : 'text-red-600 dark:text-red-400',
                              )}
                            >
                              {m.name}: {Number(m.value.toPrecision(4))}
                              {m.unit ? ` ${m.unit}` : ''}
                              {m.min !== undefined ? ` (min ${m.min})` : ''}
                              {m.max !== undefined ? ` (max ${m.max})` : ''}
                            </li>
                          ))}
                        </ul>
                      )}
                      {check.requirementTempIds.length > 0 && (
                        <p className="mt-1 text-[11px] text-slate-400 truncate">
                          Verifies:{' '}
                          {check.requirementTempIds
                            .map((id) => requirementName.get(id) ?? id)
                            .join(', ')}
                        </p>
                      )}
                    </div>
                  </div>
                </div>
              ))}
            </div>
          </div>
        )
      })}

      {hasRun && Object.keys(verification).length > 0 && (
        <div className="text-xs text-slate-600 dark:text-slate-400 border border-slate-200 dark:border-slate-700 rounded-lg px-3 py-2">
          <span className="font-medium text-slate-700 dark:text-slate-300">
            Requirements:
          </span>{' '}
          {verdictCounts.verified} verified · {verdictCounts.failed} failed ·{' '}
          {verdictCounts.not_run} not run · {verdictCounts.not_covered} with no
          check
        </div>
      )}

      {pendingChanges.length > 0 && (
        <div className="border border-amber-300 dark:border-amber-700 rounded-lg px-3 py-2 space-y-2">
          <p className="text-sm font-medium text-slate-700 dark:text-slate-300">
            Proposed changes that need your approval
          </p>
          {pendingChanges.map((change) => (
            <div key={change.id} className="text-xs space-y-1">
              <p className="text-slate-700 dark:text-slate-300">
                <Badge variant="outline" className="text-[9px] px-1 py-0 mr-1">
                  {change.kind.replace('_', ' ')}
                </Badge>
                {change.targetName}: {change.instruction}
              </p>
              <p className="text-slate-500 dark:text-slate-400">
                Expected: {change.expectedEffect}
              </p>
              <div className="flex gap-2">
                <Button
                  size="sm"
                  variant="outline"
                  disabled={isStreaming}
                  onClick={() => onDecideChange(change.id, 'approved')}
                >
                  Approve
                </Button>
                <Button
                  size="sm"
                  variant="ghost"
                  disabled={isStreaming}
                  onClick={() => onDecideChange(change.id, 'rejected')}
                >
                  Reject
                </Button>
              </div>
            </div>
          ))}
        </div>
      )}

      {iteration && iteration.iterations.length > 0 && (
        <details className="text-xs text-slate-600 dark:text-slate-400">
          <summary className="cursor-pointer select-none">
            Correction rounds: {iteration.iterations.length} of{' '}
            {iteration.limits.maxLoops} ({iteration.state.replace('_', ' ')})
          </summary>
          <ul className="mt-1 list-disc pl-4 space-y-0.5">
            {iteration.iterations.map((round) => (
              <li key={round.index}>
                Round {round.index}: {round.changes.length} change
                {round.changes.length === 1 ? '' : 's'}
                {round.outcome ? ` — ${round.outcome.replace('_', ' ')}` : ''}
                {round.note ? `. ${round.note}` : ''}
              </li>
            ))}
            {(iteration.openFindings ?? []).map((finding) => (
              <li key={finding.checkId}>
                Left open:{' '}
                {checks.find((c) => c.id === finding.checkId)?.title ??
                  finding.checkId}{' '}
                — {finding.reason}
              </li>
            ))}
          </ul>
        </details>
      )}

      {!hasRun ? (
        <Button
          variant="default"
          className="w-full gap-2"
          disabled={isStreaming || selected.length === 0}
          onClick={onRun}
        >
          <Play className="h-4 w-4" />
          Run {selected.length} selected check
          {selected.length === 1 ? '' : 's'}
        </Button>
      ) : (
        <div className="space-y-2">
          {failed.length > 0 &&
            iteration?.state !== 'exhausted' &&
            pendingChanges.length === 0 && (
              <Button
                variant="outline"
                className="w-full gap-2"
                disabled={isStreaming}
                onClick={onContinueCorrection}
              >
                <Wrench className="h-4 w-4" />
                Let the engine correct {failed.length} failing check
                {failed.length === 1 ? '' : 's'}
              </Button>
            )}
          <Button
            variant="default"
            className="w-full"
            disabled={isStreaming || pendingChanges.length > 0}
            onClick={onConfirm}
          >
            <Check className="h-4 w-4 mr-2" />
            {failed.length > 0
              ? 'Accept with open findings & continue'
              : 'Confirm simulation & continue'}
          </Button>
        </div>
      )}
    </div>
  )
}
