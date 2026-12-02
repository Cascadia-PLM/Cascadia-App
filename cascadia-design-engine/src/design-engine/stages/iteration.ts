// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Cascadia PLM LLC

/**
 * The correction loop: a failed simulation feeds back into the design.
 *
 * One round is: decide whether another round is allowed, ask what to change,
 * apply what may be applied, re-run what the changes made stale, and record
 * what that did to the numbers. Every decision is `loop-policy.ts`'s — this
 * module is only the driver, and its job is to carry those decisions out in
 * an order that can be interrupted at any point and picked up again.
 *
 * That is why the iteration record is written after every step. A round that
 * was interrupted is found again by its missing outcome and resumed where it
 * stopped: changes already applied are not applied again, and a check is
 * re-run only if its result was invalidated and not yet replaced. The same
 * mechanism is how the loop waits for the user — a round with changes that
 * need approval is simply a round interrupted on purpose.
 *
 * It cannot run away. The policy caps rounds and attempts per finding and
 * retires a check that is not improving; on top of that, the driver refuses
 * to open a round beyond the limit whatever the policy says, clamps limits
 * it reads from the session to a hard ceiling, bounds its own loop, applies
 * a change only when its status permits, and stops at the first abort.
 */

import { DEFAULT_ITERATION_LIMITS } from '../multidomain-types'
import {
  applyDesignChange,
  hasStaleAssemblies,
  recomposeStaleAssemblies,
  staleNodesFor,
} from '../iteration/apply'
import {
  checksToRerun,
  decideNextStep,
  isAutoApplicable,
  partitionChanges,
} from '../iteration/loop-policy'
import { proposeChanges } from '../iteration/proposer'
import { planSimulation } from '../simulation/planner'
import { shortfall } from '../simulation/verification'
import { runSimulationRunStage, sessionStore } from './simulation'
import type { ApplyDeps, ApplyOutcome } from '../iteration/apply'
import type { RecordedIteration } from '../iteration/proposer'
import type { DesignSession } from '../session-service'
import type {
  DesignChange,
  IterationArtifacts,
  IterationLimits,
  SimulationArtifacts,
  SimulationCheck,
} from '../multidomain-types'
import type { DesignArtifacts, StageEvent } from '../types'
import type { SimulationStageDeps } from './simulation'
import { UsageAccumulator, recordLlmUsage } from '@/ai/usage'

/** Ceilings no stored limit can exceed, however the session came by it. */
const HARD_MAX_LOOPS = 10
const HARD_MAX_ATTEMPTS = 5
/** Mirrors the policy's threshold for calling a change in a number progress. */
const MIN_IMPROVEMENT = 0.05

export interface CorrectionLoopDeps extends SimulationStageDeps, ApplyDeps {
  propose?: typeof proposeChanges
  apply?: typeof applyDesignChange
  runChecks?: typeof runSimulationRunStage
  respecify?: typeof planSimulation
}

/**
 * The limits a calculation is held to. A calculation rewritten for a changed
 * part must keep them: the loop may change the design, never the bar.
 */
export function assertionsOf(check: SimulationCheck): string {
  const spec = check.spec as { assertions?: unknown }
  if (!Array.isArray(spec.assertions)) return 'null'
  // The same limits written in another order, or with keys in another
  // order, are the same limits.
  return JSON.stringify(
    spec.assertions
      .map((assertion: unknown) =>
        JSON.stringify(
          Object.entries(assertion as Record<string, unknown>)
            .filter(([, value]) => value !== undefined && value !== null)
            .sort(([a], [b]) => a.localeCompare(b)),
        ),
      )
      .sort(),
  )
}

function boundedLimits(limits: Partial<IterationLimits>): IterationLimits {
  const bound = (value: unknown, fallback: number, ceiling: number) =>
    typeof value === 'number' && Number.isFinite(value)
      ? Math.min(Math.max(Math.floor(value), 0), ceiling)
      : fallback
  return {
    maxLoops: bound(
      limits.maxLoops,
      DEFAULT_ITERATION_LIMITS.maxLoops,
      HARD_MAX_LOOPS,
    ),
    maxAttemptsPerFinding: bound(
      limits.maxAttemptsPerFinding,
      DEFAULT_ITERATION_LIMITS.maxAttemptsPerFinding,
      HARD_MAX_ATTEMPTS,
    ),
  }
}

/** The loop's record on a session, created on first use. */
export function ensureIterationArtifacts(
  artifacts: DesignArtifacts,
): IterationArtifacts {
  artifacts.iteration ??= {
    limits: { ...DEFAULT_ITERATION_LIMITS },
    iterations: [],
    state: 'idle',
  }
  return artifacts.iteration
}

/** The round still in progress: the last one, if it has not been closed. */
function openRound(
  iterations: Array<RecordedIteration>,
): RecordedIteration | undefined {
  const last = iterations[iterations.length - 1]
  return last &&
    (last.outcome === undefined || last.outcome === 'awaiting_approval')
    ? last
    : undefined
}

/**
 * The only test of whether a change may be applied: the user approved it, or
 * it is still as proposed and of a kind that needs no approval. A rejected,
 * failed or already-applied change is never applied (again).
 */
export function mayApply(change: DesignChange): boolean {
  if (change.status === 'approved') return true
  return (
    change.status === 'proposed' &&
    change.autoApplicable &&
    isAutoApplicable(change.kind)
  )
}

/** Changes of the open round that are waiting on the user. */
export function pendingApprovals(
  iteration: IterationArtifacts | undefined,
): Array<DesignChange> {
  const round = openRound(iteration?.iterations ?? [])
  if (!round) return []
  return round.changes.filter(
    (change) => change.status === 'proposed' && !mayApply(change),
  )
}

/**
 * Record the user's decisions on changes awaiting approval. Only a change
 * that is waiting can be decided — an applied or already-decided one is left
 * alone and reported back in `ignored`. The caller persists the artifacts
 * and then calls `runCorrectionLoop`, which applies the approved changes.
 */
export function decideProposedChanges(
  iteration: IterationArtifacts,
  decisions: Array<{ changeId: string; approved: boolean; note?: string }>,
): { approved: number; rejected: number; ignored: Array<string> } {
  const waiting = new Map(
    pendingApprovals(iteration).map((change) => [change.id, change]),
  )
  const result = { approved: 0, rejected: 0, ignored: [] as Array<string> }
  for (const decision of decisions) {
    const change = waiting.get(decision.changeId)
    if (!change) {
      result.ignored.push(decision.changeId)
      continue
    }
    change.status = decision.approved ? 'approved' : 'rejected'
    if (decision.note) change.resultNote = decision.note
    if (decision.approved) result.approved++
    else result.rejected++
    waiting.delete(decision.changeId)
  }
  return result
}

/**
 * Approved BOM and requirement changes the loop handed back: the engine
 * re-enters the named stage with each instruction as guidance.
 */
export function upstreamGuidance(
  iteration: IterationArtifacts | undefined,
): Array<{
  stage: 'bom_drafting' | 'requirements_drafting'
  change: DesignChange
}> {
  return (iteration?.iterations ?? []).flatMap((round) =>
    round.changes
      .filter(
        (change) =>
          change.status === 'approved' &&
          (change.kind === 'bom' || change.kind === 'requirement'),
      )
      .map((change) => ({
        stage:
          change.kind === 'bom'
            ? ('bom_drafting' as const)
            : ('requirements_drafting' as const),
        change,
      })),
  )
}

/**
 * How far each check the last round acted on had missed going into it, for
 * the policy to judge progress against. Only checks a change was actually
 * applied for: a finding nothing was tried on has not failed to improve.
 */
function shortfallsBeforeLastRound(
  iterations: Array<RecordedIteration>,
): Map<string, number | null> {
  const last = iterations[iterations.length - 1]
  const before = new Map<string, number | null>()
  if (!last?.shortfallsBefore) return before
  const acted = new Set(
    last.changes
      .filter((c) => c.status === 'applied' || c.status === 'failed')
      .flatMap((c) => c.findingCheckIds),
  )
  for (const [checkId, miss] of Object.entries(last.shortfallsBefore)) {
    if (acted.has(checkId)) before.set(checkId, miss)
  }
  return before
}

/** Drop the results a change made stale, so nothing reads them as current. */
function invalidate(
  simulation: SimulationArtifacts,
  change: DesignChange,
  artifacts: DesignArtifacts,
): void {
  const stale = new Set([
    ...checksToRerun(
      simulation.checks,
      new Set(staleNodesFor(change, artifacts)),
    ),
    // The findings a change answers are re-run even when the check names no
    // node the change touched — a calculation, say.
    ...change.findingCheckIds,
  ])
  for (const check of simulation.checks) {
    if (!stale.has(check.id) || !check.selected) continue
    check.status = 'planned'
    check.measurements = undefined
    check.summary = undefined
    check.detail = undefined
    check.reportFileId = undefined
  }
}

function describeChange(change: DesignChange): string {
  return `${change.kind.replace('_', ' ')} change to "${change.targetName}" — ${change.instruction}`
}

export async function* runCorrectionLoop(
  session: DesignSession,
  signal?: AbortSignal,
  deps: CorrectionLoopDeps = {},
): AsyncGenerator<StageEvent> {
  const store = deps.store ?? sessionStore
  const artifacts = session.artifacts
  const simulation = artifacts?.simulation
  if (!artifacts || !simulation) {
    yield {
      type: 'error',
      message: 'No simulation results found. Run the simulation first.',
    }
    return
  }

  const loop = ensureIterationArtifacts(artifacts)
  loop.limits = boundedLimits(loop.limits)
  const rounds = loop.iterations as Array<RecordedIteration>
  const { maxLoops } = loop.limits

  const persist = () => store.updateArtifacts(session.id, artifacts)
  const say = (text: string): StageEvent => ({
    type: 'llm_text',
    text: `${text}\n`,
  })
  const update = (): StageEvent => ({
    type: 'artifact_update',
    artifacts: { iteration: loop, simulation },
  })
  const titleOf = (checkId: string) =>
    simulation.checks.find((c) => c.id === checkId)?.title ?? checkId
  const stillFailing = () =>
    simulation.checks.filter((c) => c.selected && c.status === 'failed')

  const usage = new UsageAccumulator()
  const startedAt = Date.now()
  let resolved: { provider: string | null; model: string | null } | null = null

  loop.state = 'running'
  loop.openFindings = undefined
  await persist()

  try {
    // Each pass closes a round or returns, and no more than `maxLoops`
    // rounds can exist — so this bound is never the one that stops the loop.
    // It is here so that nothing else has to be right for the loop to end.
    for (let pass = 0; pass < maxLoops + 2; pass++) {
      if (signal?.aborted) break

      let round = openRound(rounds)

      // ---- Open a round -------------------------------------------------
      if (!round) {
        const decision = decideNextStep(
          simulation.checks,
          loop,
          shortfallsBeforeLastRound(rounds),
        )

        if (decision.action === 'resolved') {
          // Nothing is failing — but a check that could not run has not
          // passed, and the user should not be told the design is clean.
          const unrun = simulation.checks.filter(
            (c) => c.selected && c.status === 'error',
          )
          if (unrun.length > 0) {
            loop.state = 'exhausted'
            loop.openFindings = unrun.map((c) => ({
              checkId: c.id,
              reason: `could not be run: ${c.detail ?? c.summary ?? 'no reason recorded'}`,
            }))
            await persist()
            yield say(
              `No check is failing, but ${unrun.length} could not be run and establish nothing: ${unrun.map((c) => c.title).join('; ')}.`,
            )
          } else {
            loop.state = 'resolved'
            await persist()
            yield say(
              rounds.length > 0
                ? `Every selected check now passes after ${rounds.length} correction round${rounds.length === 1 ? '' : 's'}.`
                : 'No selected check is failing; there is nothing to correct.',
            )
          }
          yield update()
          return
        }

        if (decision.action === 'stop' || rounds.length >= maxLoops) {
          loop.state = 'exhausted'
          loop.openFindings =
            decision.action === 'stop'
              ? decision.open
              : decision.checkIds.map((checkId) => ({
                  checkId,
                  reason: `the limit of ${maxLoops} correction rounds was reached`,
                }))
          await persist()
          yield say(
            `Stopping the correction loop. Left for you to decide:\n${loop.openFindings.map((f) => `- ${titleOf(f.checkId)}: ${f.reason}`).join('\n')}`,
          )
          yield update()
          return
        }

        const index = rounds.length + 1
        const findings = simulation.checks.filter((c) =>
          decision.checkIds.includes(c.id),
        )
        yield say(
          `Correction round ${index} of ${maxLoops}: ${findings.length} failing check${findings.length === 1 ? '' : 's'} — ${findings.map((c) => `${c.title} (${c.summary ?? 'failed'})`).join('; ')}`,
        )
        yield { type: 'progress', text: 'Working out what to change…' }

        let proposal: Awaited<ReturnType<typeof proposeChanges>>
        try {
          proposal = await (deps.propose ?? proposeChanges)({
            artifacts,
            failingCheckIds: decision.checkIds,
            iteration: loop,
            round: index,
            programId: session.programId,
            signal,
            usage,
            onProviderResolved: (r) => {
              resolved = r
            },
            toolPass: deps.toolPass,
          })
        } catch (error) {
          // Nothing was recorded, so nothing is half-done: the loop can
          // simply be started again.
          loop.state = 'idle'
          await persist()
          yield say(
            `Could not work out a correction: ${error instanceof Error ? error.message : String(error)}`,
          )
          yield update()
          return
        }
        if (signal?.aborted) break

        for (const refused of proposal.dropped) {
          yield say(
            `Not attempting a ${refused.kind} change: ${refused.reason}.`,
          )
        }

        round = {
          index,
          startedAt: new Date().toISOString(),
          failingCheckIds: decision.checkIds,
          // Authority is re-derived here too: a change is auto-applicable
          // because of its kind, whoever built the proposal.
          changes: proposal.changes.map((change) => ({
            ...change,
            status: 'proposed' as const,
            autoApplicable: isAutoApplicable(change.kind),
          })),
          shortfallsBefore: Object.fromEntries(
            findings.map((c) => [c.id, shortfall(c)]),
          ),
        }
        rounds.push(round)

        if (round.changes.length === 0) {
          round.outcome = 'stopped'
          round.note = 'No applicable change was proposed.'
          loop.state = 'exhausted'
          loop.openFindings = decision.checkIds.map((checkId) => ({
            checkId,
            reason: 'no change that could fix it was proposed',
          }))
          await persist()
          yield say(
            `No change was proposed that could fix ${findings.length === 1 ? 'it' : 'them'}${proposal.summary ? `: ${proposal.summary}` : '.'} Left for you to decide.`,
          )
          yield update()
          return
        }

        await persist()
        if (proposal.summary) yield say(proposal.summary)
        for (const change of round.changes) {
          yield say(
            `Proposed ${describeChange(change)} Expected: ${change.expectedEffect}${mayApply(change) ? '' : ' (needs your approval)'}`,
          )
        }
        yield update()
      } else {
        yield say(`Resuming correction round ${round.index}.`)
      }

      // ---- Apply what may be applied --------------------------------------
      // Approved changes first: the user has been waiting on those.
      const ordered = [
        ...round.changes.filter((c) => c.status === 'approved'),
        ...round.changes.filter((c) => c.status === 'proposed'),
      ]
      const handedBack: Array<{ change: DesignChange; stage: string }> = []
      for (const change of ordered) {
        if (signal?.aborted) break
        if (!mayApply(change)) continue

        yield say(`Applying ${describeChange(change)}`)
        let outcome: ApplyOutcome
        try {
          outcome = yield* (deps.apply ?? applyDesignChange)(
            session,
            change,
            signal,
            // Every change of the round first, then the assemblies once.
            { ...deps, deferRecompose: true },
          )
        } catch (error) {
          outcome = {
            applied: false,
            changedNodeTempIds: [],
            note: error instanceof Error ? error.message : String(error),
          }
        }
        // Interrupted before it took effect: leave it to be applied on resume.
        if (signal?.aborted && !outcome.applied) break

        change.resultNote = outcome.note
        if (outcome.reentryStage) {
          handedBack.push({ change, stage: outcome.reentryStage })
        } else if (outcome.applied) {
          change.status = 'applied'
          invalidate(simulation, change, artifacts)
        } else {
          change.status = 'failed'
        }
        await persist()
        yield say(outcome.note)
        yield update()
      }
      // Also true on resuming a round interrupted between a change and its
      // recomposition, which is why it asks the design and not a flag.
      if (!signal?.aborted && hasStaleAssemblies(artifacts)) {
        yield say('Recomposing the assemblies above the changed parts.')
        const problems = yield* recomposeStaleAssemblies(session, signal, deps)
        if (problems.length > 0) {
          yield say(
            `Recomposition reported: ${problems.slice(0, 3).join('; ')}`,
          )
        }
        await persist()
        yield update()
      }
      if (signal?.aborted) break

      // ---- Wait for the user, if anything needs them ----------------------
      const waiting = partitionChanges(
        round.changes.filter((c) => c.status === 'proposed'),
      ).needsApproval
      if (waiting.length > 0) {
        round.outcome = 'awaiting_approval'
        loop.state = 'awaiting_approval'
        await persist()
        yield update()
        yield {
          type: 'paused',
          reason: `${waiting.length} proposed change${waiting.length === 1 ? ' needs' : 's need'} your approval before the design is corrected further: ${waiting.map((c) => `${c.kind.replace('_', ' ')} — ${c.targetName}`).join('; ')}. Approve or reject each to continue.`,
        }
        return
      }
      round.outcome = undefined

      if (handedBack.length > 0) {
        const stages = [...new Set(handedBack.map((h) => h.stage))]
        round.outcome = 'stopped'
        round.note = `Approved changes need ${stages.join(' and ')} to be re-entered.`
        loop.state = 'idle'
        await persist()
        yield update()
        yield {
          type: 'paused',
          reason: `${handedBack.length} approved change${handedBack.length === 1 ? ' goes' : 's go'} back to an earlier stage (${stages.join(', ')}): ${handedBack.map((h) => h.change.targetName).join('; ')}. The design is regenerated from there and simulated again.`,
        }
        return
      }

      // ---- Re-run what the changes made stale -----------------------------
      const applied = round.changes.filter((c) => c.status === 'applied')
      if (applied.length === 0) {
        const rejected = round.changes.filter((c) => c.status === 'rejected')
        round.outcome = 'no_progress'
        round.note =
          rejected.length === round.changes.length
            ? 'Every proposed change was rejected.'
            : 'No proposed change could be applied.'
        await persist()
        yield say(`Round ${round.index}: ${round.note}`)
        yield update()
        continue
      }

      // A calculation carries its inputs in its script, so one that sent a
      // part or the firmware back would be re-run on the design as it was
      // and report the same number for ever. It is written again from every
      // change made to that target, with its limits held fixed.
      const reshaped = applied.filter(
        (c) => c.kind === 'part_geometry' || c.kind === 'firmware',
      )
      const outdated = simulation.checks.filter(
        (c) =>
          c.kind === 'engineering_calculation' &&
          c.selected &&
          c.status === 'planned' &&
          reshaped.some((change) => change.findingCheckIds.includes(c.id)),
      )
      if (outdated.length > 0 && !signal?.aborted) {
        const revised: Record<string, string> = {}
        for (const check of outdated) {
          const targets = new Set(
            reshaped
              .filter((change) => change.findingCheckIds.includes(check.id))
              .map((change) => change.targetTempId),
          )
          revised[check.id] = rounds
            .flatMap((r) => r.changes)
            .filter(
              (change) =>
                (change.kind === 'part_geometry' ||
                  change.kind === 'firmware') &&
                change.status === 'applied' &&
                targets.has(change.targetTempId),
            )
            .map(
              (change, n) =>
                `(${n + 1}) "${change.targetName}": ${change.instruction}`,
            )
            .join(' ')
        }
        yield say(
          `Updating ${outdated.length} calculation${outdated.length === 1 ? '' : 's'} to what changed: ${outdated.map((c) => c.title).join('; ')}`,
        )
        try {
          const kept = new Set(simulation.checks)
          const plan = await (deps.respecify ?? planSimulation)({
            artifacts,
            programId: session.programId,
            signal,
            usage,
            onProviderResolved: (r) => {
              resolved = r
            },
            toolPass: deps.toolPass,
            repair: { existing: simulation.checks, broken: outdated, revised },
          })
          const was = new Map(outdated.map((c) => [c.id, c]))
          const refused: Array<string> = plan.modelError
            ? [`the planner stopped: ${plan.modelError}`]
            : []
          const fresh = plan.checks.filter((c) => {
            if (kept.has(c)) return false
            const old = was.get(c.id)
            if (!old || c.kind !== old.kind) {
              refused.push(`"${c.title}" is not one of the calculations`)
              return false
            }
            if (assertionsOf(c) !== assertionsOf(old)) {
              refused.push(`"${c.title}" came back with different limits`)
              return false
            }
            return true
          })
          if (!signal?.aborted && fresh.length > 0) {
            const replaced = new Set(fresh.map((c) => c.id))
            simulation.checks = simulation.checks.map((c) =>
              replaced.has(c.id)
                ? {
                    ...(fresh.find((f) => f.id === c.id) ?? c),
                    requirementTempIds: c.requirementTempIds,
                    selected: c.selected,
                  }
                : c,
            )
            await persist()
          }
          const stale = outdated.filter(
            (c) => !fresh.some((f) => f.id === c.id),
          )
          if (stale.length > 0) {
            yield say(
              `Not updated, so still describing the design before the change: ${stale.map((c) => c.title).join('; ')}${refused.length > 0 ? ` (${refused.join('; ')})` : ''}`,
            )
          }
        } catch (error) {
          // The old calculation still runs; it just cannot show the change.
          yield say(
            `The calculations could not be updated (${error instanceof Error ? error.message : String(error)}).`,
          )
        }
      }
      if (signal?.aborted) break

      // Whatever an applied change invalidated and nothing has since
      // replaced. On a resumed round that is exactly the checks still owed.
      const owed = simulation.checks
        .filter(
          (c) =>
            c.selected && (c.status === 'planned' || c.status === 'running'),
        )
        .filter((c) => {
          const changed = new Set(
            applied.flatMap((change) => staleNodesFor(change, artifacts)),
          )
          return (
            c.nodeTempIds.some((tempId) => changed.has(tempId)) ||
            applied.some((change) => change.findingCheckIds.includes(c.id))
          )
        })
        .map((c) => c.id)

      if (owed.length > 0) {
        yield say(
          `Re-running ${owed.length} check${owed.length === 1 ? '' : 's'} on what changed: ${owed.map(titleOf).join('; ')}`,
        )
        yield* (deps.runChecks ?? runSimulationRunStage)(
          session,
          signal,
          { onlyCheckIds: owed, iteration: round.index },
          deps,
        )
        if (signal?.aborted) break
      }

      // ---- Record what the round did --------------------------------------
      const before = round.shortfallsBefore ?? {}
      const progressed = (check: SimulationCheck | undefined) => {
        if (!check) return false
        if (check.status === 'passed') return true
        if (check.status !== 'failed') return false
        const was = before[check.id] ?? null
        const now = shortfall(check)
        return (
          was !== null && now !== null && now <= was * (1 - MIN_IMPROVEMENT)
        )
      }
      const findings = round.failingCheckIds.map((id) =>
        simulation.checks.find((c) => c.id === id),
      )
      const allFixed = findings.every((c) => !c || c.status === 'passed')
      round.outcome =
        allFixed && stillFailing().length === 0
          ? 'resolved'
          : findings.some(progressed)
            ? 'improved'
            : 'no_progress'
      const regressions = stillFailing().filter(
        (c) => !round.failingCheckIds.includes(c.id),
      )
      round.note =
        [
          ...findings.map((c) =>
            c
              ? `${c.title}: ${c.status === 'passed' ? 'now passes' : c.status === 'failed' ? `still failing — ${c.summary ?? ''}` : `could not be re-run — ${c.detail ?? c.summary ?? ''}`}`
              : '',
          ),
          ...regressions.map(
            (c) => `${c.title}: newly failing — ${c.summary ?? ''}`,
          ),
        ]
          .filter(Boolean)
          .join(' | ') || undefined
      await persist()
      yield say(
        `Round ${round.index} ${round.outcome === 'resolved' ? 'resolved every finding' : round.outcome === 'improved' ? 'made progress' : 'made no progress'}. ${round.note ?? ''}`,
      )
      yield update()
    }

    // Reached by an abort, or — never, by construction — by the pass bound.
    if (signal?.aborted) {
      loop.state = 'idle'
      await persist()
      yield say('Correction loop stopped; it resumes where it left off.')
    } else {
      loop.state = 'exhausted'
      loop.openFindings = stillFailing().map((c) => ({
        checkId: c.id,
        reason: 'the correction loop reached its bound',
      }))
      await persist()
    }
    yield update()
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
