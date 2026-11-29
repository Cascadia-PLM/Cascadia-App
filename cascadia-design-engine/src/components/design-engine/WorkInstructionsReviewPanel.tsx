// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Cascadia PLM LLC

/**
 * WorkInstructionsReviewPanel — the procedures written for the design: one
 * per assembly, deepest first, and one per firmware unit. Shows each step,
 * what it adds and uses, what is checked, and whether the parts it adds were
 * found to reach their place.
 *
 * The animated 3D view of a step exists once the design is materialized —
 * it draws the parts' models, which are made from their items — so this
 * review is of the sequence and the words.
 */

import { useState } from 'react'
import {
  AlertCircle,
  Check,
  ChevronDown,
  ChevronRight,
  ClipboardCheck,
  RefreshCw,
} from 'lucide-react'
import type {
  WorkInstructionArtifacts,
  WorkInstructionDraft,
  WorkInstructionDraftStep,
} from '@/design-engine/multidomain-types'
import { Button } from '@/components/ui/Button'
import { Badge } from '@/components/ui/Badge'
import { cn } from '@/utils'

interface WorkInstructionsReviewPanelProps {
  workInstructions: WorkInstructionArtifacts | undefined
  isStreaming: boolean
  onRevise?: (instructionId: string, feedback: string) => void
  onConfirm: () => void
  className?: string
}

const PATH_BADGE: Record<
  NonNullable<WorkInstructionDraftStep['pathCheck']>['status'],
  { label: string; className: string }
> = {
  clear: {
    label: 'Path clear',
    className:
      'text-green-700 dark:text-green-400 border-green-300 dark:border-green-800',
  },
  collides: {
    label: 'Path blocked',
    className:
      'text-red-600 dark:text-red-400 border-red-300 dark:border-red-800',
  },
  unchecked: {
    label: 'Path not checked',
    className:
      'text-amber-700 dark:text-amber-400 border-amber-300 dark:border-amber-800',
  },
}

function StepRow({
  step,
  index,
  nameOf,
}: {
  step: WorkInstructionDraftStep
  index: number
  nameOf: (instanceKey: string) => string
}) {
  const path = step.pathCheck ? PATH_BADGE[step.pathCheck.status] : null
  return (
    <li className="py-2 border-t border-slate-100 dark:border-slate-800 first:border-t-0">
      <div className="flex items-start gap-2">
        <span className="mt-0.5 w-5 flex-shrink-0 text-right text-[11px] font-mono text-slate-400">
          {index + 1}
        </span>
        <div className="min-w-0 flex-1 space-y-1">
          <div className="flex flex-wrap items-center gap-1.5">
            <span className="text-xs font-medium text-slate-700 dark:text-slate-300">
              {step.title}
            </span>
            {path && (
              <Badge
                variant="outline"
                className={cn('text-[10px] px-1.5 py-0', path.className)}
                title={step.pathCheck?.detail}
              >
                {path.label}
              </Badge>
            )}
          </div>
          <p className="text-xs text-slate-600 dark:text-slate-400 whitespace-pre-wrap">
            {step.text}
          </p>
          {step.pathCheck?.status !== 'clear' && step.pathCheck?.detail && (
            <p className="text-[11px] text-red-600 dark:text-red-400">
              {step.pathCheck.detail}
            </p>
          )}
          {step.adds.length > 0 && (
            <p className="text-[11px] text-slate-500 dark:text-slate-400">
              <span className="font-medium">Adds:</span>{' '}
              {step.adds
                .map(
                  (a) =>
                    `${nameOf(a.instanceKey)}${a.flexible ? ' (flexible, path not checked)' : ''}`,
                )
                .join(', ')}
            </p>
          )}
          {step.consumes.length > 0 && (
            <p className="text-[11px] text-slate-500 dark:text-slate-400">
              <span className="font-medium">Uses:</span>{' '}
              {step.consumes.map((c) => `${c.quantity} × ${c.name}`).join('; ')}
            </p>
          )}
          {step.tools.length > 0 && (
            <p className="text-[11px] text-slate-500 dark:text-slate-400">
              <span className="font-medium">Tools:</span>{' '}
              {step.tools.join(', ')}
            </p>
          )}
          {step.checks.length > 0 && (
            <ul className="text-[11px] text-slate-500 dark:text-slate-400">
              {step.checks.map((check, n) => (
                <li key={n}>
                  <span className="font-medium">Check:</span> {check.label}
                  {check.kind === 'numeric' &&
                  (check.min !== undefined || check.max !== undefined)
                    ? ` (${check.min ?? '…'} to ${check.max ?? '…'})`
                    : ''}
                </li>
              ))}
            </ul>
          )}
          {step.caution && (
            <p className="text-[11px] text-amber-700 dark:text-amber-400">
              <span className="font-medium">Caution:</span> {step.caution}
            </p>
          )}
        </div>
      </div>
    </li>
  )
}

function InstructionCard({
  draft,
  isStreaming,
  onRevise,
}: {
  draft: WorkInstructionDraft
  isStreaming: boolean
  onRevise?: (instructionId: string, feedback: string) => void
}) {
  const [open, setOpen] = useState(draft.status !== 'drafted')
  const names = new Map(draft.instances.map((i) => [i.key, i.name]))
  const operations: Array<{
    title: string
    steps: Array<{ step: WorkInstructionDraftStep; index: number }>
  }> = []
  draft.steps.forEach((step, index) => {
    let operation = operations.at(-1)
    if (!operation || operation.title !== step.operation) {
      operation = { title: step.operation, steps: [] }
      operations.push(operation)
    }
    operation.steps.push({ step, index })
  })

  return (
    <div className="border border-slate-200 dark:border-slate-700 rounded-lg">
      <button
        type="button"
        onClick={() => setOpen(!open)}
        className="flex w-full items-center gap-2 px-3 py-2 text-left"
      >
        {open ? (
          <ChevronDown className="h-4 w-4 text-slate-400 flex-shrink-0" />
        ) : (
          <ChevronRight className="h-4 w-4 text-slate-400 flex-shrink-0" />
        )}
        {draft.status === 'drafted' ? (
          <Check className="h-4 w-4 text-green-500 flex-shrink-0" />
        ) : draft.status === 'failed' ? (
          <AlertCircle className="h-4 w-4 text-red-500 flex-shrink-0" />
        ) : (
          <AlertCircle className="h-4 w-4 text-amber-500 flex-shrink-0" />
        )}
        <span className="flex-1 truncate text-sm font-medium text-slate-700 dark:text-slate-300">
          {draft.name}
        </span>
        <span className="text-[11px] text-slate-400 whitespace-nowrap">
          {draft.steps.length} step{draft.steps.length === 1 ? '' : 's'}
          {draft.estimatedTimeMin ? ` · ${draft.estimatedTimeMin} min` : ''}
          {draft.difficulty ? ` · ${draft.difficulty}` : ''}
        </span>
      </button>

      {open && (
        <div className="px-3 pb-3 space-y-2 border-t border-slate-100 dark:border-slate-800">
          {draft.description && (
            <p className="pt-2 text-xs text-slate-600 dark:text-slate-400">
              {draft.description}
            </p>
          )}
          {draft.requiredTools && (
            <p className="text-[11px] text-slate-500 dark:text-slate-400">
              <span className="font-medium">Tools:</span> {draft.requiredTools}
            </p>
          )}
          {draft.safetyNotes && (
            <p className="text-[11px] text-amber-700 dark:text-amber-400">
              <span className="font-medium">Safety:</span> {draft.safetyNotes}
            </p>
          )}
          {draft.issues && draft.issues.length > 0 && (
            <ul className="list-disc pl-4 text-xs text-red-600 dark:text-red-400 space-y-0.5">
              {draft.issues.slice(0, 10).map((issue, index) => (
                <li key={index}>{issue}</li>
              ))}
            </ul>
          )}

          {operations.map((operation, n) => (
            <div key={n}>
              <h4 className="mt-2 text-[11px] font-semibold uppercase tracking-wide text-slate-500 dark:text-slate-400">
                {operation.title}
              </h4>
              <ol>
                {operation.steps.map(({ step, index }) => (
                  <StepRow
                    key={step.id}
                    step={step}
                    index={index}
                    nameOf={(key) => names.get(key) ?? key}
                  />
                ))}
              </ol>
            </div>
          ))}

          {onRevise && (
            <Button
              size="sm"
              variant="outline"
              className="gap-1"
              disabled={isStreaming}
              onClick={() => {
                const feedback = window.prompt(
                  `What should change in "${draft.name}"?`,
                )
                if (feedback?.trim()) onRevise(draft.id, feedback.trim())
              }}
            >
              <RefreshCw className="h-3 w-3" />
              Revise
            </Button>
          )}
        </div>
      )}
    </div>
  )
}

export function WorkInstructionsReviewPanel({
  workInstructions,
  isStreaming,
  onRevise,
  onConfirm,
  className,
}: WorkInstructionsReviewPanelProps) {
  const instructions = workInstructions?.instructions ?? []
  const ready = instructions.filter((d) => d.status === 'drafted')

  return (
    <div className={cn('space-y-4', className)}>
      <div className="flex items-center justify-between">
        <h3 className="flex items-center gap-2 text-sm font-semibold text-slate-700 dark:text-slate-300">
          <ClipboardCheck className="h-4 w-4" />
          Work Instructions Review
        </h3>
        <Badge variant="outline" className="text-xs">
          {ready.length}/{instructions.length} ready
        </Badge>
      </div>

      <p className="text-xs text-slate-500 dark:text-slate-400">
        One procedure per assembly, in the order they are built, and one per
        firmware unit. Each becomes a work instruction on the part it builds
        when the design is materialized; the animated 3D view of each step is
        available there.
      </p>

      {instructions.length === 0 && (
        <p className="text-sm text-slate-500 dark:text-slate-400">
          {isStreaming
            ? 'Writing the work instructions…'
            : 'No work instructions have been written yet.'}
        </p>
      )}

      {instructions.map((draft) => (
        <InstructionCard
          key={draft.id}
          draft={draft}
          isStreaming={isStreaming}
          onRevise={onRevise}
        />
      ))}

      <Button
        variant="default"
        className="w-full"
        disabled={isStreaming}
        onClick={onConfirm}
      >
        <Check className="h-4 w-4 mr-2" />
        {instructions.some((d) => d.status !== 'drafted')
          ? 'Accept as they are & proceed to materialization'
          : 'Confirm work instructions & proceed to materialization'}
      </Button>
    </div>
  )
}
