// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Cascadia PLM LLC

/**
 * AssemblyReviewPanel - Review composed assemblies
 */

import { AlertCircle, Check, Layers, RefreshCw } from 'lucide-react'
import type { BomNodeDraft } from '@/design-engine/types'
import { isAssemblyNode } from '@/design-engine/bom-structure'
import { Button } from '@/components/ui/Button'
import { Badge } from '@/components/ui/Badge'
import { cn } from '@/utils'

interface AssemblyReviewPanelProps {
  rootAssembly: BomNodeDraft
  onConfirmAssembly: () => void
  onRecompose?: () => void
  /**
   * The session was materialized before its CAD ran (the old stage order),
   * so confirming here finishes it. Otherwise materialization comes next.
   */
  alreadyMaterialized?: boolean
  className?: string
}

export function AssemblyReviewPanel({
  rootAssembly,
  onConfirmAssembly,
  onRecompose,
  alreadyMaterialized,
  className,
}: AssemblyReviewPanelProps) {
  const assemblies = collectAssemblies(rootAssembly)
  const completedAssemblies = assemblies.filter(
    (a) => a.assemblyComposition?.status === 'complete',
  )
  const failedAssemblies = assemblies.filter(
    (a) => a.assemblyComposition?.status === 'failed',
  )
  const staleAssemblies = assemblies.filter(
    (a) => a.assemblyComposition?.status === 'pending',
  )

  return (
    <div className={cn('space-y-4', className)}>
      <div className="flex items-center justify-between">
        <h3 className="text-sm font-semibold text-slate-700 dark:text-slate-300">
          Assembly Review
        </h3>
        <Badge variant="outline" className="text-xs">
          {completedAssemblies.length}/{assemblies.length} composed
        </Badge>
      </div>

      <div className="border border-slate-200 dark:border-slate-700 rounded-lg divide-y divide-slate-100 dark:divide-slate-800">
        {assemblies.map((asm) => {
          const composition = asm.assemblyComposition
          const verification = composition?.verification
          const findings = verification?.findings ?? []
          const placements = countPlacements(composition?.assemblyPlan)
          return (
            <div key={asm.tempId} className="px-3 py-2 text-sm">
              <div className="flex items-center gap-2">
                {composition?.status === 'complete' ? (
                  <Check className="h-4 w-4 text-green-500 flex-shrink-0" />
                ) : composition?.status === 'failed' ? (
                  <AlertCircle className="h-4 w-4 text-red-500 flex-shrink-0" />
                ) : (
                  <Layers className="h-4 w-4 text-slate-400 flex-shrink-0" />
                )}
                <span className="flex-1 truncate text-slate-700 dark:text-slate-300">
                  {asm.name}
                </span>
                {placements && (
                  <span className="text-[11px] text-slate-400 whitespace-nowrap">
                    {placements.total} placed
                    {placements.mated > 0
                      ? ` · ${placements.mated} by mate`
                      : ''}
                  </span>
                )}
                {composition?.status === 'pending' && (
                  <Badge
                    variant="outline"
                    className="text-[9px] px-1 py-0 text-amber-600 dark:text-amber-400 border-amber-300 dark:border-amber-700"
                  >
                    stale
                  </Badge>
                )}
                {composition?.status === 'code_only' && (
                  <Badge variant="outline" className="text-[9px] px-1 py-0">
                    plan only
                  </Badge>
                )}
                {verification?.checked && findings.length === 0 && (
                  <Badge
                    variant="outline"
                    className="text-[9px] px-1 py-0 text-green-700 dark:text-green-400 border-green-300 dark:border-green-800"
                  >
                    no interference
                  </Badge>
                )}
                {findings.length > 0 && (
                  <Badge
                    variant="outline"
                    className="text-[9px] px-1 py-0 text-amber-600 dark:text-amber-400 border-amber-300 dark:border-amber-700"
                  >
                    {findings.length} to check
                  </Badge>
                )}
              </div>
              {composition?.status === 'failed' && composition.errorMessage && (
                <p className="mt-1 ml-6 text-xs text-red-600 dark:text-red-400">
                  {composition.errorMessage}
                </p>
              )}
              {findings.length > 0 && (
                <details className="mt-1 ml-6 text-xs text-slate-600 dark:text-slate-400">
                  <summary className="cursor-pointer select-none">
                    Measured on the placed parts
                    {verification && verification.revisions > 0
                      ? ` (after ${verification.revisions} revision${verification.revisions === 1 ? '' : 's'})`
                      : ''}
                  </summary>
                  <ul className="mt-1 list-disc pl-4 space-y-0.5">
                    {findings.map((finding, index) => (
                      <li key={index}>{finding}</li>
                    ))}
                  </ul>
                </details>
              )}
            </div>
          )
        })}
      </div>

      {staleAssemblies.length > 0 && onRecompose && (
        <Button
          variant="outline"
          onClick={onRecompose}
          className="w-full gap-2"
          size="sm"
        >
          <RefreshCw className="h-3 w-3" />
          Recompose {staleAssemblies.length} stale assembl
          {staleAssemblies.length === 1 ? 'y' : 'ies'}
        </Button>
      )}

      {failedAssemblies.length > 0 && (
        <p className="text-xs text-amber-600 dark:text-amber-400">
          {failedAssemblies.length} assembl
          {failedAssemblies.length === 1 ? 'y' : 'ies'} failed composition.
        </p>
      )}

      <Button
        variant="default"
        onClick={onConfirmAssembly}
        className="w-full"
        disabled={completedAssemblies.length === 0}
      >
        <Check className="h-4 w-4 mr-2" />
        {alreadyMaterialized
          ? 'Confirm & Complete'
          : 'Confirm & Proceed to Materialization'}
      </Button>
    </div>
  )
}

function collectAssemblies(node: BomNodeDraft): Array<BomNodeDraft> {
  const assemblies: Array<BomNodeDraft> = []

  function walk(n: BomNodeDraft) {
    // A part cut from purchased stock has a child and is not an assembly.
    if (isAssemblyNode(n)) {
      assemblies.push(n)
    }
    for (const child of n.children) {
      walk(child)
    }
  }

  walk(node)
  return assemblies
}

/** How many instances a stored plan places, and how many of those by mate. */
function countPlacements(
  planJson: string | undefined,
): { total: number; mated: number } | null {
  if (!planJson) return null
  try {
    const plan = JSON.parse(planJson) as {
      placements?: Array<{ source?: { kind?: string } }>
    }
    const placements = plan.placements ?? []
    return {
      total: placements.length,
      mated: placements.filter((p) => p.source?.kind === 'mate').length,
    }
  } catch {
    return null
  }
}
