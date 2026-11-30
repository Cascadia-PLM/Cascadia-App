// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Cascadia PLM LLC

/**
 * FirmwareReviewPanel — the firmware written for each programmable device:
 * whether it builds for its target, how its unit tests did, how much of the
 * MCU it uses, and the source itself.
 */

import { useState } from 'react'
import { AlertCircle, Check, Cpu, RefreshCw } from 'lucide-react'
import type {
  FirmwareArtifacts,
  FirmwareUnit,
} from '@/design-engine/multidomain-types'
import { Button } from '@/components/ui/Button'
import { Badge } from '@/components/ui/Badge'
import { cn } from '@/utils'

interface FirmwareReviewPanelProps {
  firmware: FirmwareArtifacts | undefined
  isStreaming: boolean
  onRevise?: (softwareTempId: string, feedback: string) => void
  onConfirm: () => void
  className?: string
}

function UnitFiles({ unit }: { unit: FirmwareUnit }) {
  const [open, setOpen] = useState<string | null>(null)
  const file = unit.files.find((f) => f.path === open)
  return (
    <div>
      <div className="flex flex-wrap gap-1">
        {unit.files.map((f) => (
          <button
            key={f.path}
            type="button"
            onClick={() => setOpen(open === f.path ? null : f.path)}
            className={cn(
              'font-mono text-[11px] px-1.5 py-0.5 rounded border',
              open === f.path
                ? 'border-cyan-500 text-cyan-700 dark:text-cyan-300'
                : 'border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-400',
            )}
          >
            {f.path}
          </button>
        ))}
      </div>
      {file && (
        <pre className="mt-2 max-h-80 overflow-auto rounded bg-slate-50 dark:bg-slate-950 p-2 text-[11px] leading-snug text-slate-800 dark:text-slate-200">
          {file.content}
        </pre>
      )}
    </div>
  )
}

export function FirmwareReviewPanel({
  firmware,
  isStreaming,
  onRevise,
  onConfirm,
  className,
}: FirmwareReviewPanelProps) {
  const units = firmware?.units ?? []
  const built = units.filter((u) => u.status === 'built')

  return (
    <div className={cn('space-y-4', className)}>
      <div className="flex items-center justify-between">
        <h3 className="text-sm font-semibold text-slate-700 dark:text-slate-300">
          Firmware Review
        </h3>
        <Badge variant="outline" className="text-xs">
          {built.length}/{units.length} building
        </Badge>
      </div>

      {units.length === 0 && (
        <p className="text-sm text-slate-500 dark:text-slate-400">
          {isStreaming
            ? 'Writing the firmware…'
            : 'This design has no firmware.'}
        </p>
      )}

      {units.map((unit) => (
        <div
          key={unit.softwareTempId}
          className="border border-slate-200 dark:border-slate-700 rounded-lg"
        >
          <div className="flex items-center gap-2 px-3 py-2 border-b border-slate-100 dark:border-slate-800">
            {unit.status === 'built' ? (
              <Check className="h-4 w-4 text-green-500 flex-shrink-0" />
            ) : unit.status === 'failed' ? (
              <AlertCircle className="h-4 w-4 text-red-500 flex-shrink-0" />
            ) : (
              <Cpu className="h-4 w-4 text-slate-400 flex-shrink-0" />
            )}
            <span className="flex-1 truncate text-sm font-medium text-slate-700 dark:text-slate-300">
              {unit.name}
            </span>
            <span className="text-[11px] text-slate-400 whitespace-nowrap">
              {unit.platformBoard} · {unit.files.length} files
            </span>
          </div>

          <div className="px-3 py-2 space-y-2 text-xs text-slate-600 dark:text-slate-400">
            <div className="flex flex-wrap gap-1.5">
              {unit.build && (
                <Badge
                  variant="outline"
                  className={cn(
                    'text-[10px] px-1.5 py-0',
                    unit.build.ok
                      ? 'text-green-700 dark:text-green-400 border-green-300 dark:border-green-800'
                      : 'text-red-600 dark:text-red-400 border-red-300 dark:border-red-800',
                  )}
                >
                  {unit.build.ok
                    ? 'Builds'
                    : `${unit.build.errors?.length ?? 0} compile errors`}
                </Badge>
              )}
              {unit.unitTests && (
                <Badge
                  variant="outline"
                  className={cn(
                    'text-[10px] px-1.5 py-0',
                    unit.unitTests.ok
                      ? 'text-green-700 dark:text-green-400 border-green-300 dark:border-green-800'
                      : 'text-red-600 dark:text-red-400 border-red-300 dark:border-red-800',
                  )}
                >
                  Tests {unit.unitTests.passed} passed
                  {unit.unitTests.failed > 0
                    ? `, ${unit.unitTests.failed} failed`
                    : ''}
                </Badge>
              )}
              {unit.build?.flashPercent !== undefined && (
                <Badge variant="outline" className="text-[10px] px-1.5 py-0">
                  Flash {Math.round(unit.build.flashPercent)}%
                </Badge>
              )}
              {unit.build?.ramPercent !== undefined && (
                <Badge variant="outline" className="text-[10px] px-1.5 py-0">
                  RAM {Math.round(unit.build.ramPercent)}%
                </Badge>
              )}
            </div>

            {unit.issues && unit.issues.length > 0 && (
              <ul className="list-disc pl-4 text-red-600 dark:text-red-400 space-y-0.5">
                {unit.issues.slice(0, 8).map((issue, index) => (
                  <li key={index}>{issue}</li>
                ))}
              </ul>
            )}
            {unit.build?.errors && unit.build.errors.length > 0 && (
              <ul className="list-disc pl-4 text-red-600 dark:text-red-400 space-y-0.5">
                {unit.build.errors.slice(0, 6).map((error, index) => (
                  <li key={index} className="font-mono">
                    {error.file}:{error.line}: {error.message}
                  </li>
                ))}
              </ul>
            )}

            <UnitFiles unit={unit} />

            {onRevise && (
              <Button
                size="sm"
                variant="outline"
                className="gap-1"
                disabled={isStreaming}
                onClick={() => {
                  const feedback = window.prompt(
                    `What should change in "${unit.name}"?`,
                  )
                  if (feedback?.trim())
                    onRevise(unit.softwareTempId, feedback.trim())
                }}
              >
                <RefreshCw className="h-3 w-3" />
                Revise
              </Button>
            )}
          </div>
        </div>
      ))}

      <Button
        variant="default"
        className="w-full"
        disabled={isStreaming || (units.length > 0 && built.length === 0)}
        onClick={onConfirm}
      >
        <Check className="h-4 w-4 mr-2" />
        Confirm firmware &amp; proceed to simulation
      </Button>
    </div>
  )
}
