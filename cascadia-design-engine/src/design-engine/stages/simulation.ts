// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Cascadia PLM LLC

/**
 * Simulation stage: validate the design against its requirements by running
 * real analysis on it — mechanical, electrical and software.
 *
 * Two generators, with the user between them. `runSimulationPlanStage` works
 * out which checks the design gets and stops: every check is ticked, and the
 * user unticks the ones they do not want to wait for. `runSimulationRunStage`
 * then runs what is ticked and rolls the results up to a verdict per
 * requirement.
 *
 * Two rules hold throughout. A check that was not run verifies nothing: an
 * unticked check is recorded as skipped and leaves its requirements
 * `not_run`. And a check that could not run is not a failed design: a worker
 * that cannot be reached makes an `error` result with the reason, the run
 * carries on with the rest, and the correction loop — which acts on failures
 * — is given nothing to chase.
 */

import { DesignSessionService } from '../session-service'
import { activeRequirements } from '../types'
import { mergePlan, planSimulation } from '../simulation/planner'
import { executeCheck } from '../simulation/check-specs'
import {
  rollUpVerification,
  summarizeVerification,
} from '../simulation/verification'
import type { DesignSession } from '../session-service'
import type {
  SimulationArtifacts,
  SimulationCheck,
  SimulationDiscipline,
} from '../multidomain-types'
import type {
  DesignArtifacts,
  DesignSessionStage,
  DesignSessionStatus,
  StageEvent,
} from '../types'
import type { CheckOutcome, RunJob } from '../simulation/check-specs'
import type { ToolPass } from '../simulation/planner'
import { UsageAccumulator, recordLlmUsage } from '@/ai/usage'

/** The session writes a stage makes. Tests substitute an in-memory one. */
export interface SessionStore {
  updateArtifacts: (id: string, artifacts: DesignArtifacts) => Promise<void>
  updateStage: (id: string, stage: DesignSessionStage) => Promise<void>
  updateStatus: (
    id: string,
    status: DesignSessionStatus,
    errorMessage?: string,
  ) => Promise<void>
}

export const sessionStore: SessionStore = {
  updateArtifacts: (id, artifacts) =>
    DesignSessionService.updateArtifacts(id, artifacts),
  updateStage: (id, stage) => DesignSessionService.updateStage(id, stage),
  updateStatus: (id, status, errorMessage) =>
    DesignSessionService.updateStatus(id, status, errorMessage),
}

export interface SimulationStageDeps {
  store?: SessionStore
  /** The planner's model call. */
  toolPass?: ToolPass
  /** `runWorkerJob`, or a stand-in. */
  runJob?: RunJob
  recordUsage?: typeof recordLlmUsage
  /** Checks run at once. The workers are shared; a few is plenty. */
  concurrency?: number
}

const DEFAULT_CONCURRENCY = 3

const DISCIPLINES: Array<SimulationDiscipline> = [
  'mechanical',
  'electrical',
  'software',
]

function recomputeVerification(
  artifacts: DesignArtifacts,
  simulation: SimulationArtifacts,
): void {
  simulation.verification = rollUpVerification(
    activeRequirements(artifacts.requirements).map((r) => r.tempId),
    simulation.checks,
  )
}

/**
 * Tick or untick checks. For the route the review panel calls; the caller
 * persists. Unknown ids are ignored.
 */
export function setCheckSelection(
  simulation: SimulationArtifacts,
  selection: Record<string, boolean>,
): void {
  for (const check of simulation.checks) {
    const selected = selection[check.id]
    if (selected !== undefined) check.selected = selected
  }
}

/**
 * Forget the results of every check that exercises one of these nodes, for
 * when a part, board or firmware unit is changed outside the correction loop
 * (a manual regeneration, say). The next run then repeats them.
 */
export function markChecksStale(
  simulation: SimulationArtifacts,
  changedNodeTempIds: ReadonlySet<string>,
): Array<string> {
  const stale: Array<string> = []
  for (const check of simulation.checks) {
    if (!check.nodeTempIds.some((tempId) => changedNodeTempIds.has(tempId))) {
      continue
    }
    if (check.status === 'planned' || check.status === 'skipped') continue
    check.status = 'planned'
    check.measurements = undefined
    check.summary = undefined
    check.detail = undefined
    check.reportFileId = undefined
    stale.push(check.id)
  }
  return stale
}

// ============================================================================
// Plan
// ============================================================================

export async function* runSimulationPlanStage(
  session: DesignSession,
  signal?: AbortSignal,
  deps: SimulationStageDeps = {},
): AsyncGenerator<StageEvent> {
  const store = deps.store ?? sessionStore
  const artifacts = session.artifacts
  if (!artifacts?.bom) {
    yield { type: 'error', message: 'No BOM found to plan simulation for' }
    return
  }

  if (session.stage !== 'simulation') {
    yield { type: 'stage_change', stage: 'simulation' }
    await store.updateStage(session.id, 'simulation')
  }
  yield { type: 'progress', text: 'Planning the simulation checks…' }

  const usage = new UsageAccumulator()
  const startedAt = Date.now()
  let resolved: { provider: string | null; model: string | null } | null = null

  try {
    // The planner runs as one promise; what it tried is collected and shown
    // once it settles, rejected checks included — a plan with a check
    // missing should say why.
    const attempts: Array<StageEvent> = []
    const plan = await planSimulation({
      artifacts,
      programId: session.programId,
      signal,
      usage,
      onProviderResolved: (r) => {
        resolved = r
      },
      toolPass: deps.toolPass,
      onToolResult: (toolName, input, result) => {
        const title =
          input && typeof input === 'object' && 'title' in input
            ? String(input.title)
            : undefined
        attempts.push(
          { type: 'tool_call', toolName, args: title ? { title } : {} },
          { type: 'tool_result', toolName, result },
        )
      },
    })
    for (const event of attempts) yield event
    if (signal?.aborted) return

    const simulation: SimulationArtifacts = {
      checks: mergePlan(artifacts.simulation?.checks, plan.checks),
      verification: {},
    }
    recomputeVerification(artifacts, simulation)
    artifacts.simulation = simulation
    await store.updateArtifacts(session.id, artifacts)
    yield { type: 'artifact_update', artifacts: { simulation } }

    if (plan.modelError) {
      yield {
        type: 'llm_text',
        text: `The checks that need engineering judgement (structural, motion, mass, calculations, emulation) could not be planned: ${plan.modelError}. The checks below are the ones that follow from the design itself; plan again to add the rest.\n`,
      }
    } else if (plan.summary) {
      yield { type: 'llm_text', text: `${plan.summary}\n` }
    }

    const counts = DISCIPLINES.map((discipline) => {
      const n = simulation.checks.filter(
        (c) => c.discipline === discipline,
      ).length
      return n > 0 ? `${n} ${discipline}` : null
    }).filter(Boolean)
    const uncovered = Object.values(simulation.verification).filter(
      (v) => v.verdict === 'not_covered',
    ).length
    const seconds = simulation.checks.reduce(
      (sum, c) => sum + c.estimatedSeconds,
      0,
    )
    yield {
      type: 'stage_complete',
      stage: 'simulation',
      summary:
        simulation.checks.length === 0
          ? 'No simulation checks apply to this design.'
          : `Planned ${simulation.checks.length} check${simulation.checks.length === 1 ? '' : 's'} (${counts.join(', ')}), about ${Math.max(1, Math.round(seconds / 60))} min in all${uncovered > 0 ? `; ${uncovered} requirement${uncovered === 1 ? ' has' : 's have'} no check tied to ${uncovered === 1 ? 'it' : 'them'}` : ''}. Every check is selected — untick any you do not want, then run.`,
    }
  } catch (error) {
    const message =
      error instanceof Error ? error.message : 'Simulation planning failed'
    yield { type: 'error', message }
    await store.updateStatus(session.id, 'failed', message)
  } finally {
    await writeUsage(session, usage, resolved, startedAt, deps)
  }
}

async function writeUsage(
  session: DesignSession,
  usage: UsageAccumulator,
  resolved: { provider: string | null; model: string | null } | null,
  startedAt: number,
  deps: Pick<SimulationStageDeps, 'recordUsage'>,
): Promise<void> {
  // Null until a model call actually resolved a provider: a plan made of
  // deterministic checks alone asked nothing, and must write no usage row.
  if (!resolved) return
  const totals = usage.totals
  await (deps.recordUsage ?? recordLlmUsage)({
    userId: session.userId,
    sessionId: session.aiChatSessionId ?? null,
    programId: session.programId,
    provider: resolved.provider,
    model: resolved.model,
    inputTokens: totals.inputTokens,
    outputTokens: totals.outputTokens,
    durationMs: Date.now() - startedAt,
  })
}

// ============================================================================
// Run
// ============================================================================

export interface SimulationRunOptions {
  /**
   * Run exactly these checks, whatever their current result, and leave the
   * stage where it is. The correction loop's entry: it names the checks a
   * change made stale.
   */
  onlyCheckIds?: Array<string>
  /** The correction-loop iteration whose design these results are for. */
  iteration?: number
  /**
   * Have the planner set up again, once, the checks that could not run as
   * specified, and run the new versions. A model call, so opt-in.
   */
  repairSpecs?: boolean
}

/** Kinds whose spec the planner wrote, and so can write again. */
const RESPECIFIABLE: ReadonlySet<SimulationCheck['kind']> = new Set([
  'structural_fea',
  'motion_interference',
  'mass_properties',
  'engineering_calculation',
  'spice',
  'firmware_emulation',
])

type Settled =
  | { check: SimulationCheck; outcome: CheckOutcome }
  | { check: SimulationCheck; error: unknown }

function recordOutcome(
  check: SimulationCheck,
  outcome: CheckOutcome,
  iteration: number,
): void {
  check.status = outcome.status
  check.measurements = outcome.measurements
  check.summary = outcome.summary
  check.detail = outcome.detail
  check.reportFileId = outcome.reportFileId
  check.iteration = iteration
}

function disciplineSummary(checks: Array<SimulationCheck>): string {
  return DISCIPLINES.map((discipline) => {
    const mine = checks.filter((c) => c.discipline === discipline)
    if (mine.length === 0) return null
    const count = (status: SimulationCheck['status']) =>
      mine.filter((c) => c.status === status).length
    const parts = [`${count('passed')}/${mine.length} passed`]
    if (count('failed') > 0) parts.push(`${count('failed')} failed`)
    if (count('error') > 0) parts.push(`${count('error')} could not run`)
    if (count('skipped') > 0) parts.push(`${count('skipped')} skipped`)
    return `${discipline} ${parts.join(', ')}`
  })
    .filter(Boolean)
    .join('; ')
}

export async function* runSimulationRunStage(
  session: DesignSession,
  signal?: AbortSignal,
  options: SimulationRunOptions = {},
  deps: SimulationStageDeps = {},
): AsyncGenerator<StageEvent> {
  const store = deps.store ?? sessionStore
  const artifacts = session.artifacts
  const simulation = artifacts?.simulation
  if (!artifacts || !simulation) {
    yield {
      type: 'error',
      message: 'No simulation plan found. Plan the checks before running them.',
    }
    return
  }

  const targeted = options.onlyCheckIds
    ? new Set(options.onlyCheckIds)
    : undefined
  const iteration =
    options.iteration ?? artifacts.iteration?.iterations.length ?? 0

  try {
    if (!targeted) {
      if (session.stage !== 'simulation') {
        yield { type: 'stage_change', stage: 'simulation' }
        await store.updateStage(session.id, 'simulation')
      }
      // An unticked check is recorded as skipped, with nothing left over from
      // an earlier run that could read as evidence.
      for (const check of simulation.checks) {
        if (check.selected) continue
        check.status = 'skipped'
        check.measurements = undefined
        check.summary = undefined
        check.reportFileId = undefined
        check.detail = 'Not selected for this run.'
      }
    }

    const limit = Math.max(1, deps.concurrency ?? DEFAULT_CONCURRENCY)
    // Checks that ran and answered "this cannot be run as specified", as
    // opposed to a worker that could not be reached.
    const unrunnable = new Set<SimulationCheck>()

    const drain = async function* (
      queue: Array<SimulationCheck>,
    ): AsyncGenerator<StageEvent> {
      const total = queue.length
      const running = new Map<string, Promise<Settled>>()
      let finished = 0

      while (queue.length > 0 || running.size > 0) {
        while (!signal?.aborted && running.size < limit && queue.length > 0) {
          const check = queue.shift()
          if (!check) break
          check.status = 'running'
          running.set(
            check.id,
            executeCheck(check, {
              sessionId: session.id,
              userId: session.userId,
              artifacts,
              signal,
              runJob: deps.runJob,
            }).then(
              (outcome) => ({ check, outcome }),
              (error: unknown) => ({ check, error }),
            ),
          )
          yield { type: 'progress', text: `Running: ${check.title}…` }
        }
        if (running.size === 0) break

        const settled = await Promise.race(running.values())
        const check = settled.check
        running.delete(check.id)
        finished++

        if ('outcome' in settled) {
          recordOutcome(check, settled.outcome, iteration)
          if (settled.outcome.status === 'error') unrunnable.add(check)
        } else if (signal?.aborted) {
          // Cancelled, not failed: leave it to be run again.
          check.status = 'planned'
        } else {
          // The worker could not be reached or broke. That is not a finding.
          recordOutcome(
            check,
            {
              status: 'error',
              measurements: [],
              summary: 'The check could not be run.',
              detail:
                settled.error instanceof Error
                  ? settled.error.message
                  : String(settled.error),
            },
            iteration,
          )
        }

        // Persisted as each one lands, so an interrupted run resumes with the
        // finished checks finished.
        await store.updateArtifacts(session.id, artifacts)
        if (check.status !== 'planned') {
          yield {
            type: 'llm_text',
            text: `[${finished}/${total}] ${check.title}: ${check.status === 'error' ? `could not run — ${check.detail ?? check.summary}` : `${check.status} — ${check.summary}`}\n`,
          }
        }
        yield { type: 'artifact_update', artifacts: { simulation } }
      }
    }

    yield* drain(
      simulation.checks.filter((check) =>
        targeted
          ? targeted.has(check.id)
          : check.selected && check.status !== 'passed',
      ),
    )

    // One repair round: a check that could not run as written is set up
    // again by the planner and run once more. Its second failure stands.
    const broken = [...unrunnable].filter(
      (c) => c.status === 'error' && RESPECIFIABLE.has(c.kind),
    )
    if (options.repairSpecs && !signal?.aborted && broken.length > 0) {
      yield {
        type: 'progress',
        text: `Setting up ${broken.length} check${broken.length === 1 ? '' : 's'} again that could not run as specified…`,
      }
      const usage = new UsageAccumulator()
      const startedAt = Date.now()
      let resolved: { provider: string | null; model: string | null } | null =
        null
      try {
        const kept = new Set(simulation.checks)
        const plan = await planSimulation({
          artifacts,
          programId: session.programId,
          signal,
          usage,
          onProviderResolved: (r) => {
            resolved = r
          },
          toolPass: deps.toolPass,
          repair: { existing: simulation.checks, broken },
        })
        const fresh = plan.checks.filter((c) => !kept.has(c))
        if (!signal?.aborted && fresh.length > 0) {
          // A rewritten check takes the place of the one it rewrites; one
          // the planner left out keeps its "could not run" as the record.
          const replaced = new Set(fresh.map((c) => c.id))
          simulation.checks = [
            ...simulation.checks.filter((c) => !replaced.has(c.id)),
            ...fresh,
          ]
          yield {
            type: 'llm_text',
            text: `Set up again: ${fresh.map((c) => c.title).join('; ')}.${plan.summary ? ` ${plan.summary}` : ''}\n`,
          }
          await store.updateArtifacts(session.id, artifacts)
          yield* drain(fresh.slice())
        }
      } finally {
        await writeUsage(session, usage, resolved, startedAt, deps)
      }
    }

    if (signal?.aborted) {
      for (const check of simulation.checks) {
        if (check.status === 'running') check.status = 'planned'
      }
      await store.updateArtifacts(session.id, artifacts)
      return
    }

    recomputeVerification(artifacts, simulation)
    simulation.lastRunAt = new Date().toISOString()
    await store.updateArtifacts(session.id, artifacts)
    yield { type: 'artifact_update', artifacts: { simulation } }

    const verdicts = summarizeVerification(simulation.verification)
    const requirementLine = `Requirements: ${verdicts.verified} verified, ${verdicts.failed} failed, ${verdicts.notRun} not run, ${verdicts.notCovered} not covered by any check.`

    if (targeted) {
      const rerun = simulation.checks.filter((c) => targeted.has(c.id))
      yield {
        type: 'llm_text',
        text: `Re-ran ${rerun.length} check${rerun.length === 1 ? '' : 's'}: ${rerun.filter((c) => c.status === 'passed').length} passed, ${rerun.filter((c) => c.status === 'failed').length} failed, ${rerun.filter((c) => c.status === 'error').length} could not run. ${requirementLine}\n`,
      }
      return
    }

    yield { type: 'stage_change', stage: 'simulation_review' }
    await store.updateStage(session.id, 'simulation_review')
    yield {
      type: 'stage_complete',
      stage: 'simulation_review',
      summary: `Simulation complete — ${disciplineSummary(simulation.checks) || 'no checks ran'}. ${requirementLine}`,
    }
  } catch (error) {
    const message =
      error instanceof Error ? error.message : 'Simulation stage failed'
    yield { type: 'error', message }
    await store.updateStatus(session.id, 'failed', message)
  }
}
