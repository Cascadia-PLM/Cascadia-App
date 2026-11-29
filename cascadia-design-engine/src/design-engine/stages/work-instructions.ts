// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Cascadia PLM LLC

/**
 * Work Instructions stage: write the procedures that build the design.
 *
 * The last authoring stage, after the design has been simulated and
 * corrected, because a procedure describes the design as it will be built:
 * one instruction per assembly, deepest first (an assembly is built from
 * sub-assemblies that already exist), and one per firmware unit to load it
 * and prove it on the bench.
 *
 * An assembly's sequence is planned by the model and then held to the
 * geometry: every part it adds is swept along its approach against what the
 * earlier steps installed, and a part that would pass through another goes
 * back to be re-ordered, a bounded number of times. What is still wrong
 * after that is shown on the instruction, never hidden.
 *
 * Nothing here writes to PLM. The instructions are drafts on the session;
 * materialization creates the items, with the parts they build.
 */

import { DesignSessionService } from '../session-service'
import { runWorkerJob } from '../worker-job'
import { planInstruction } from '../work-instructions/planner'
import {
  instancesOf,
  instructionTargets,
  parseAssemblyPlan,
  pathCollisions,
  pathSweeps,
  validateSequence,
} from '../work-instructions/sequence'
import { simMotionResultSchema } from '../../jobs/definitions/simulation/types'
import { boardFor } from './firmware'
import type { DesignSession } from '../session-service'
import type {
  WorkInstructionArtifacts,
  WorkInstructionDraft,
} from '../multidomain-types'
import type { DesignArtifacts, StageEvent } from '../types'
import type { SimMotionResult } from '../../jobs/definitions/simulation/types'
import type { InstructionTarget } from '../work-instructions/sequence'
import { UsageAccumulator, recordLlmUsage } from '@/ai/usage'

/** Planning passes per instruction: the first, and two to fix what it got wrong. */
export const MAX_PLANNING_PASSES = 3

export interface WorkInstructionsStageDeps {
  plan?: typeof planInstruction
  runJob?: typeof runWorkerJob
  store?: Pick<
    typeof DesignSessionService,
    'updateArtifacts' | 'updateStage' | 'updateStatus'
  >
  recordUsage?: typeof recordLlmUsage
}

type Target = InstructionTarget

/** Whether a session has anything for this stage to write. */
export function hasWorkInstructions(
  artifacts: DesignArtifacts | null,
): boolean {
  return !!artifacts && instructionTargets(artifacts).length > 0
}

const draftIdFor = (target: Target) => `${target.kind}:${target.node.tempId}`

export async function* runWorkInstructionsStage(
  session: DesignSession,
  signal?: AbortSignal,
  revise?: { instructionId: string; feedback: string },
  deps: WorkInstructionsStageDeps = {},
): AsyncGenerator<StageEvent> {
  const store = deps.store ?? DesignSessionService
  const artifacts = session.artifacts
  if (!artifacts?.bom) {
    yield { type: 'error', message: 'No BOM found for work instructions' }
    return
  }

  if (!revise && session.stage !== 'work_instructions_drafting') {
    yield { type: 'stage_change', stage: 'work_instructions_drafting' }
    await store.updateStage(session.id, 'work_instructions_drafting')
  }

  const targets = instructionTargets(artifacts)
  const workInstructions: WorkInstructionArtifacts =
    artifacts.workInstructions ?? { instructions: [] }
  artifacts.workInstructions = workInstructions
  // Instructions for things the design no longer has are dropped; the rest
  // keep their place so a re-run only writes what is missing.
  const wanted = new Set(targets.map(draftIdFor))
  workInstructions.instructions = workInstructions.instructions.filter((d) =>
    wanted.has(d.id),
  )

  const usage = new UsageAccumulator()
  const startedAt = Date.now()
  let resolved: { provider: string | null; model: string | null } | null = null
  let written = 0
  let attention = 0

  try {
    for (const target of targets) {
      if (signal?.aborted) break
      const id = draftIdFor(target)
      if (revise && id !== revise.instructionId) continue
      const existing = workInstructions.instructions.find((d) => d.id === id)
      if (!revise && existing && existing.status === 'drafted') {
        written++
        continue
      }

      yield {
        type: 'llm_text',
        text: `${revise ? 'Revising' : 'Writing'} the ${target.kind === 'assembly' ? 'assembly' : 'firmware'} instruction for "${target.node.name}"...\n`,
      }

      const notes: Array<string> = []
      const draft = await writeOne(target, {
        session,
        artifacts,
        previous: existing,
        reviewerNote: revise?.feedback,
        signal,
        usage,
        deps,
        note: (text) => notes.push(text),
        onProviderResolved: (r) => {
          resolved = r
        },
      })
      for (const note of notes) yield { type: 'llm_text', text: `${note}\n` }

      const index = workInstructions.instructions.findIndex((d) => d.id === id)
      if (index >= 0) workInstructions.instructions[index] = draft
      else workInstructions.instructions.push(draft)
      if (draft.status === 'drafted') written++
      else attention++

      yield {
        type: 'llm_text',
        text:
          draft.status === 'failed'
            ? `"${draft.name}" could not be written: ${draft.issues?.[0] ?? 'no steps were recorded'}\n`
            : `"${draft.name}": ${draft.steps.length} step${draft.steps.length === 1 ? '' : 's'}${draft.status === 'needs_attention' ? `, ${draft.issues?.length ?? 0} thing${draft.issues?.length === 1 ? '' : 's'} to look at` : ''}.\n`,
      }

      await store.updateArtifacts(session.id, artifacts)
      yield { type: 'artifact_update', artifacts: { workInstructions } }
    }

    if (signal?.aborted || revise) return

    yield { type: 'stage_change', stage: 'work_instructions_review' }
    await store.updateStage(session.id, 'work_instructions_review')
    yield {
      type: 'stage_complete',
      stage: 'work_instructions_review',
      summary: `Work instructions written: ${written} of ${targets.length} ready${attention > 0 ? `, ${attention} need attention` : ''}. Review each procedure, then confirm to materialize the design with them.`,
    }
  } catch (error) {
    const message =
      error instanceof Error ? error.message : 'Work instructions stage failed'
    yield { type: 'error', message }
    await store.updateStatus(session.id, 'failed', message)
  } finally {
    const provider = resolved as {
      provider: string | null
      model: string | null
    } | null
    if (provider) {
      const totals = usage.totals
      await (deps.recordUsage ?? recordLlmUsage)({
        userId: session.userId,
        sessionId: session.aiChatSessionId ?? null,
        programId: session.programId,
        provider: provider.provider,
        model: provider.model,
        inputTokens: totals.inputTokens,
        outputTokens: totals.outputTokens,
        durationMs: Date.now() - startedAt,
      })
    }
  }
}

interface WriteContext {
  session: DesignSession
  artifacts: DesignArtifacts
  previous?: WorkInstructionDraft
  reviewerNote?: string
  signal?: AbortSignal
  usage: UsageAccumulator
  deps: WorkInstructionsStageDeps
  note: (text: string) => void
  onProviderResolved: (r: {
    provider: string | null
    model: string | null
  }) => void
}

async function writeOne(
  target: Target,
  context: WriteContext,
): Promise<WorkInstructionDraft> {
  const { session, artifacts, deps, signal } = context
  const { node, kind } = target
  const plan = kind === 'assembly' ? parseAssemblyPlan(node) : null
  const instances = plan ? instancesOf(node, plan) : []
  const unit = artifacts.firmware?.units.find(
    (u) => u.softwareTempId === node.tempId,
  )

  const draft: WorkInstructionDraft = {
    id: draftIdFor(target),
    kind,
    outputTempId: node.tempId,
    name:
      kind === 'assembly'
        ? `Assemble ${node.name}`
        : `Load and bring up ${node.name}`,
    description: '',
    instances,
    steps: [],
    status: 'failed',
    attempts: 0,
  }

  let previous: Pick<WorkInstructionDraft, 'steps'> | undefined =
    context.previous && context.reviewerNote ? context.previous : undefined
  let feedback: Array<string> = []
  let reviewerNote = context.reviewerNote

  for (let pass = 1; pass <= MAX_PLANNING_PASSES; pass++) {
    if (signal?.aborted) break
    draft.attempts = pass
    const planned = await (deps.plan ?? planInstruction)({
      kind,
      node,
      artifacts,
      plan,
      instances,
      unit,
      board: kind === 'firmware' ? boardFor(artifacts, node) : undefined,
      previous,
      feedback,
      reviewerNote,
      programId: session.programId,
      signal,
      usage: context.usage,
      onProviderResolved: context.onProviderResolved,
    })

    draft.steps = planned.steps
    if (planned.overview) {
      draft.description = planned.overview.description
      draft.estimatedTimeMin = planned.overview.estimatedTimeMin
      draft.difficulty = planned.overview.difficulty
      draft.safetyNotes = planned.overview.safetyNotes
      draft.requiredTools = planned.overview.requiredTools
    }

    if (planned.steps.length === 0) {
      draft.status = 'failed'
      draft.issues = [planned.modelError ?? 'The model recorded no steps.']
      return draft
    }

    const issues: Array<string> = planned.modelError
      ? [`The model stopped before finishing: ${planned.modelError}`]
      : []
    if (kind === 'assembly') {
      issues.push(...validateSequence(instances, draft.steps, plan))
      // A sequence that does not install everything is not worth sweeping:
      // what each step meets on the way in depends on the steps before it.
      if (issues.length === 0) {
        issues.push(...(await checkPaths(draft, context)))
      }
    }

    draft.issues = issues.length > 0 ? issues : undefined
    draft.status = issues.length > 0 ? 'needs_attention' : 'drafted'
    if (issues.length === 0 || planned.modelError) return draft
    if (pass < MAX_PLANNING_PASSES) {
      context.note(
        `"${node.name}": the sequence has ${issues.length} problem${issues.length === 1 ? '' : 's'} (${issues[0]}); planning it again.`,
      )
      previous = { steps: draft.steps }
      feedback = issues
      reviewerNote = context.reviewerNote
    }
  }
  return draft
}

/**
 * Sweep every part the sequence adds along its approach and record, on each
 * step, whether it gets there. Returns the collisions, as findings.
 *
 * A sweep that cannot be run — the worker is away, a model is missing —
 * leaves the step `unchecked` with the reason. That is not a finding: the
 * sequence is not wrong, it is unverified, and the review says so.
 */
async function checkPaths(
  draft: WorkInstructionDraft,
  context: WriteContext,
): Promise<Array<string>> {
  const run = context.deps.runJob ?? runWorkerJob
  const findings: Array<string> = []
  const sweeps = pathSweeps(draft)
  const swept = new Set(sweeps.map((s) => s.stepId))
  for (const step of draft.steps) {
    step.pathCheck =
      step.adds.length > 0 && !swept.has(step.id)
        ? {
            status: 'clear',
            detail: 'Nothing was in the way to check against.',
          }
        : undefined
  }

  let unavailable: string | null = null
  for (const sweep of sweeps) {
    if (context.signal?.aborted) break
    const step = draft.steps.find((s) => s.id === sweep.stepId)
    if (!step) continue
    if (unavailable) {
      step.pathCheck = { status: 'unchecked', detail: unavailable }
      continue
    }
    let result: SimMotionResult
    try {
      result = await run({
        type: 'sim.motion',
        payload: sweep.payload,
        resultSchema: simMotionResultSchema,
        userId: context.session.userId,
        signal: context.signal,
        service: 'Simulation worker',
        maxWaitMs: 300_000,
      })
    } catch (error) {
      unavailable = `The path could not be checked: ${error instanceof Error ? error.message : String(error)}`
      step.pathCheck = { status: 'unchecked', detail: unavailable }
      context.note(unavailable)
      continue
    }
    const hits = pathCollisions(result)
    const number = draft.steps.indexOf(step) + 1
    if (hits.length > 0) {
      step.pathCheck = { status: 'collides', detail: hits.join('; ') }
      findings.push(
        ...hits.map((hit) => `Step ${number} "${step.title}": ${hit}.`),
      )
    } else if (step.pathCheck?.status !== 'collides') {
      step.pathCheck =
        result.issues && result.issues.length > 0
          ? { status: 'unchecked', detail: result.issues.join('; ') }
          : { status: 'clear' }
    }
  }
  return findings
}
