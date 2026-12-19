// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Cascadia PLM LLC

import type { InstructionExecution } from '@/items/types/work-order'
import type {
  StepContent,
  StepContentBlock,
} from '@/items/types/work-instruction'

import {
  Badge,
  Card,
  CardContent,
  CardHeader,
  CardTitle,
} from '@/components/ui'
import { cn } from '@/utils'

/**
 * Step shape shared by traveler snapshots and live template steps — the
 * view only needs order, title, and content blocks.
 */
export interface ExecutionStepShape {
  id: string
  orderIndex: number
  title?: string | null
  content: StepContent
}

interface ExecutionDetailViewProps {
  execution: InstructionExecution
  steps: Array<ExecutionStepShape>
}

function CapturedFieldValue({
  block,
  value,
}: {
  block: StepContentBlock
  value: unknown
}) {
  switch (block.fieldType) {
    case 'passFail':
      return (
        <span
          className={cn(
            'px-3 py-1 rounded-md text-sm font-semibold',
            value === 'pass'
              ? 'bg-success-soft text-success-fg'
              : value === 'fail'
                ? 'bg-danger-soft text-danger-fg'
                : 'bg-surface-muted text-fg-muted',
          )}
        >
          {value === 'pass' ? 'Pass' : value === 'fail' ? 'Fail' : 'N/A'}
        </span>
      )
    case 'checkbox':
      return (
        <span
          className={cn(
            'text-sm font-medium',
            value ? 'text-success-fg' : 'text-fg-subtle',
          )}
        >
          {value ? 'Checked' : 'Unchecked'}
        </span>
      )
    case 'numeric':
      return (
        <span className="text-lg font-semibold tabular-nums">
          {value != null ? String(value) : '—'}
        </span>
      )
    default:
      return (
        <span className="text-lg">{value != null ? String(value) : '—'}</span>
      )
  }
}

export function ExecutionDetailView({
  execution,
  steps,
}: ExecutionDetailViewProps) {
  const sortedSteps = [...steps].sort((a, b) => a.orderIndex - b.orderIndex)
  const stepData = execution.stepData

  return (
    <div className="space-y-6">
      {/* Summary */}
      <div className="grid grid-cols-2 md:grid-cols-4 gap-4">
        <div>
          <span className="text-xs text-fg-muted block">Status</span>
          <Badge
            variant="secondary"
            className={cn(
              'font-medium mt-1',
              execution.status === 'Complete' || execution.status === 'Approved'
                ? 'bg-success-soft text-success-fg'
                : execution.status === 'Incomplete' ||
                    execution.status === 'Rejected'
                  ? 'bg-danger-soft text-danger-fg'
                  : execution.status === 'Pending Approval'
                    ? 'bg-warning-soft text-warning-fg'
                    : 'bg-warning-soft text-warning-fg',
            )}
          >
            {execution.status}
          </Badge>
        </div>
        <div>
          <span className="text-xs text-fg-muted block">Started</span>
          <span className="text-sm font-medium">
            {new Date(execution.startedAt).toLocaleString()}
          </span>
        </div>
        <div>
          <span className="text-xs text-fg-muted block">Duration</span>
          <span className="text-sm font-medium tabular-nums">
            {execution.duration
              ? execution.duration < 60
                ? `${execution.duration}s`
                : `${Math.floor(execution.duration / 60)}m ${execution.duration % 60}s`
              : '—'}
          </span>
        </div>
        <div>
          <span className="text-xs text-fg-muted block">
            {execution.unitLabel ? 'Unit' : 'Data Fields'}
          </span>
          <span className="text-sm font-medium">
            {execution.unitLabel ?? `${Object.keys(stepData).length} captured`}
          </span>
        </div>
      </div>

      {execution.notes && (
        <Card>
          <CardHeader className="pb-2">
            <CardTitle className="text-sm">Notes</CardTitle>
          </CardHeader>
          <CardContent>
            <p className="text-fg-secondary whitespace-pre-wrap">
              {execution.notes}
            </p>
          </CardContent>
        </Card>
      )}

      {/* Step-by-step data */}
      {sortedSteps.map((step, index) => {
        const dataFields = step.content.blocks.filter(
          (b) => b.type === 'dataField',
        )
        const capturedData = dataFields.flatMap((block) => {
          const entry = stepData[block.id]
          return entry ? [{ block, entry }] : []
        })

        if (capturedData.length === 0) return null

        return (
          <Card key={step.id}>
            <CardHeader className="pb-3">
              <CardTitle className="text-base flex items-center gap-2">
                <span className="flex items-center justify-center h-7 w-7 rounded-full bg-surface-muted text-fg-secondary text-sm font-medium">
                  {index + 1}
                </span>
                {step.title || `Step ${index + 1}`}
              </CardTitle>
            </CardHeader>
            <CardContent>
              <div className="space-y-3">
                {capturedData.map(({ block, entry }) => (
                  <div
                    key={block.id}
                    className="flex items-center justify-between py-2 border-b last:border-0"
                  >
                    <span className="text-sm text-fg-secondary">
                      {block.fieldLabel || 'Field'}
                    </span>
                    <CapturedFieldValue block={block} value={entry.value} />
                  </div>
                ))}
              </div>
            </CardContent>
          </Card>
        )
      })}

      {Object.keys(stepData).length === 0 && (
        <p className="text-fg-muted text-center py-8">
          No data was captured during this execution.
        </p>
      )}
    </div>
  )
}
