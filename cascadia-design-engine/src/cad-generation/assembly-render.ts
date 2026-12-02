// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Cascadia PLM LLC

/**
 * Assembly Render
 *
 * Submits a `generation.cad.assemble` job to the CadQuery/OCCT worker, which
 * imports each child STEP from the vault's storage (a child may be a vault
 * file or a file staged on a session), applies the plan's placement
 * transforms (rotateX → rotateY → rotateZ about the global origin, in
 * degrees, then translate — the same convention assembly-script.ts serializes),
 * and exports one structured STEP assembly, registered against the target.
 *
 * The same job, run with `checkOnly`, places the parts and reports where
 * each landed and which pairs of solids overlap, storing nothing. That is how
 * a plan is verified before it is rendered: the worker has the real geometry
 * and this process does not.
 */

import { fileTargetPayload } from './types'
import type { AssemblyPlan, BoundingBox3D, GeneratedFileTarget } from './types'
import type {
  AssemblyInterference,
  AssemblyPlacedPart,
} from '@/jobs/definitions/assembly-composition/types'

export interface AssemblyRenderChild {
  tempId: string
  name: string
  stepFileKey: string
}

export interface AssemblyRenderResult {
  vaultFileId: string
  fileName: string
  boundingBox?: BoundingBox3D
  placedParts: Array<AssemblyPlacedPart>
  interferences: Array<AssemblyInterference>
  uncheckedPairs: Array<string>
}

/** What a `checkOnly` run reports: the placement's consequences, no file. */
export type AssemblyCheckResult = Omit<
  AssemblyRenderResult,
  'vaultFileId' | 'fileName'
>

interface AssemblyJobOptions {
  plan: AssemblyPlan
  assemblyName: string
  /** Children with geometry — the source of truth for STEP file keys */
  children: Array<AssemblyRenderChild>
  /**
   * Where the rendered STEP is registered. A check stores nothing and needs
   * none; a render without one is refused before a job is submitted.
   */
  target?: GeneratedFileTarget
  userId: string
  signal?: AbortSignal
  maxWaitMs?: number
}

interface RawAssemblyResult {
  vaultFileId?: string | null
  fileName?: string | null
  boundingBox?: BoundingBox3D | null
  placedParts?: Array<AssemblyPlacedPart>
  interferences?: Array<AssemblyInterference>
  uncheckedPairs?: Array<string>
}

async function runAssemblyJob(
  options: AssemblyJobOptions,
  checkOnly: boolean,
): Promise<RawAssemblyResult> {
  const childByTempId = new Map(options.children.map((c) => [c.tempId, c]))

  // Re-key stepFileKeys from our own child data — the plan's keys are
  // LLM-echoed and must not be trusted. Placements for unknown tempIds
  // are dropped. A child placed several times (quantity > 1) appears as
  // several placements; each is one instance.
  const placements = options.plan.placements.flatMap((p) => {
    const child = childByTempId.get(p.tempId)
    if (!child) return []
    return [
      {
        tempId: p.tempId,
        partName: p.instanceLabel
          ? `${child.name} ${p.instanceLabel}`
          : child.name,
        stepFileKey: child.stepFileKey,
        transform: p.transform,
        quantity: 1,
      },
    ]
  })

  if (placements.length === 0) {
    throw new Error('Assembly plan has no placements matching known children')
  }
  if (!checkOnly && !options.target) {
    throw new Error('Assembly render needs an item or a session to store into')
  }

  // Dynamic import keeps the DB out of the client bundle
  const { JobService } = await import('@/jobs/JobService')

  const job = await JobService.submit(
    'generation.cad.assemble',
    {
      assemblyTempId: options.plan.assemblyTempId,
      assemblyName: options.assemblyName,
      ...(options.target ? fileTargetPayload(options.target) : {}),
      userId: options.userId,
      placements,
      ...(checkOnly ? { checkOnly: true } : {}),
    },
    options.userId,
    options.target && 'itemId' in options.target
      ? { priority: 'high', itemId: options.target.itemId }
      : { priority: 'high' },
  )

  const maxWaitMs = options.maxWaitMs ?? 180_000
  const pollIntervalMs = 500
  const startTime = Date.now()

  while (Date.now() - startTime < maxWaitMs) {
    if (options.signal?.aborted) {
      throw new Error('Assembly render aborted')
    }
    const current = await JobService.get(job.id)
    if (!current) break

    if (current.status === 'completed' && current.result) {
      return current.result
    }

    if (current.status === 'failed') {
      throw new Error(current.error ?? 'Assembly render job failed')
    }

    await new Promise((resolve) => setTimeout(resolve, pollIntervalMs))
  }

  throw new Error(`Assembly render timed out after ${maxWaitMs}ms`)
}

/**
 * Render an assembly plan to a STEP file via the worker. Throws on job
 * failure, timeout, or abort — callers treat any throw as a failed
 * composition for this node.
 */
export async function renderAssemblyStep(
  options: AssemblyJobOptions,
): Promise<AssemblyRenderResult> {
  const result = await runAssemblyJob(options, false)
  if (!result.vaultFileId || !result.fileName) {
    throw new Error('Assembly render job returned no file')
  }
  return {
    vaultFileId: result.vaultFileId,
    fileName: result.fileName,
    boundingBox: result.boundingBox ?? undefined,
    placedParts: result.placedParts ?? [],
    interferences: result.interferences ?? [],
    uncheckedPairs: result.uncheckedPairs ?? [],
  }
}

/**
 * Place a plan's parts and report bounds and interference without storing a
 * file. Same failure contract as `renderAssemblyStep`.
 */
export async function checkAssemblyPlan(
  options: AssemblyJobOptions,
): Promise<AssemblyCheckResult> {
  const result = await runAssemblyJob(options, true)
  return {
    boundingBox: result.boundingBox ?? undefined,
    placedParts: result.placedParts ?? [],
    interferences: result.interferences ?? [],
    uncheckedPairs: result.uncheckedPairs ?? [],
  }
}
