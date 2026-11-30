// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Cascadia PLM LLC

/**
 * The rules of the correction loop: when it may go round again, what it may
 * change on its own, and what a change makes stale.
 *
 * Simulation can send a design back to an earlier stage — a bracket that
 * yields needs more material, which is a CAD change, or a different
 * material, which is a BOM change. Left to itself that is a machine for
 * spending tokens: it can chase a number that is not improving, undo its own
 * last change, or rebuild an entire design to move one wall. So the loop is
 * a policy, written down here with no model and no I/O in it, and the stage
 * that drives it asks this module at every step. Three things bound it:
 *
 * - **Budget.** A cap on rounds per session and on attempts at any one
 *   failing check.
 * - **Progress.** A round that leaves a failing number no better than it was
 *   does not earn another round on that check.
 * - **Authority.** Only changes that stay inside a part's own geometry or
 *   inside the firmware apply without the user. Anything that alters what is
 *   bought, what the circuit is, or what was required waits for approval.
 */

import { AUTO_APPLICABLE_CHANGES } from '../multidomain-types'
import { shortfall } from '../simulation/verification'
import type {
  DesignChange,
  DesignChangeKind,
  DesignIteration,
  IterationArtifacts,
  SimulationCheck,
} from '../multidomain-types'

/** A failing number must improve by at least this fraction to count as progress. */
const MIN_IMPROVEMENT = 0.05

export function isAutoApplicable(kind: DesignChangeKind): boolean {
  return AUTO_APPLICABLE_CHANGES.has(kind)
}

/** How many iterations have already tried to fix this check. */
export function attemptsOn(
  checkId: string,
  iterations: Array<DesignIteration>,
): number {
  return iterations.filter((iteration) =>
    iteration.changes.some(
      (change) =>
        change.findingCheckIds.includes(checkId) &&
        (change.status === 'applied' || change.status === 'failed'),
    ),
  ).length
}

export type LoopDecision =
  /** Go round again, on these failing checks. */
  | { action: 'iterate'; checkIds: Array<string> }
  /** Nothing is failing. */
  | { action: 'resolved' }
  /** Stop and hand what is left to the user, with why. */
  | {
      action: 'stop'
      reason: 'loop_limit' | 'no_eligible_findings'
      open: Array<{ checkId: string; reason: string }>
    }

/**
 * Decide what the loop does next, given the checks as they now stand.
 *
 * `previousShortfalls` holds each check's shortfall before the last round,
 * so a check that was attempted and did not improve can be retired instead
 * of retried.
 */
export function decideNextStep(
  checks: Array<SimulationCheck>,
  iteration: IterationArtifacts,
  previousShortfalls: ReadonlyMap<string, number | null> = new Map(),
): LoopDecision {
  const failing = checks.filter(
    (check) => check.selected && check.status === 'failed',
  )
  if (failing.length === 0) return { action: 'resolved' }

  const open: Array<{ checkId: string; reason: string }> = []
  const eligible: Array<string> = []

  for (const check of failing) {
    const attempts = attemptsOn(check.id, iteration.iterations)
    if (attempts >= iteration.limits.maxAttemptsPerFinding) {
      open.push({
        checkId: check.id,
        reason: `still failing after ${attempts} attempt${attempts === 1 ? '' : 's'}`,
      })
      continue
    }
    if (attempts > 0 && previousShortfalls.has(check.id)) {
      const before = previousShortfalls.get(check.id) ?? null
      const now = shortfall(check)
      // Both measurable and not meaningfully better: the last change did not
      // work, and one like it is unlikely to.
      if (
        before !== null &&
        now !== null &&
        now > before * (1 - MIN_IMPROVEMENT)
      ) {
        open.push({
          checkId: check.id,
          reason: 'the last change did not improve it',
        })
        continue
      }
    }
    eligible.push(check.id)
  }

  if (iteration.iterations.length >= iteration.limits.maxLoops) {
    return {
      action: 'stop',
      reason: 'loop_limit',
      open: [
        ...open,
        ...eligible.map((checkId) => ({
          checkId,
          reason: `the limit of ${iteration.limits.maxLoops} correction rounds was reached`,
        })),
      ],
    }
  }
  if (eligible.length === 0) {
    return { action: 'stop', reason: 'no_eligible_findings', open }
  }
  return { action: 'iterate', checkIds: eligible }
}

/**
 * Whether a proposed change reverses one already applied to the same target
 * — the loop arguing with itself. Judged on the target and kind only: two
 * changes of the same kind to the same node in consecutive rounds, the later
 * answering a check the earlier one was meant to fix or one it broke.
 */
export function isOscillation(
  change: Pick<DesignChange, 'kind' | 'targetTempId'>,
  iterations: Array<DesignIteration>,
): boolean {
  let hits = 0
  for (const iteration of iterations) {
    if (
      iteration.changes.some(
        (earlier) =>
          earlier.status === 'applied' &&
          earlier.kind === change.kind &&
          earlier.targetTempId === change.targetTempId,
      )
    ) {
      hits++
    }
  }
  // A second pass at a part is normal; a third is a loop.
  return hits >= 2
}

/** Split proposed changes into those the loop applies now and those that wait. */
export function partitionChanges(changes: Array<DesignChange>): {
  auto: Array<DesignChange>
  needsApproval: Array<DesignChange>
} {
  const auto: Array<DesignChange> = []
  const needsApproval: Array<DesignChange> = []
  for (const change of changes) {
    if (change.autoApplicable && isAutoApplicable(change.kind))
      auto.push(change)
    else needsApproval.push(change)
  }
  return { auto, needsApproval }
}

/**
 * The checks that must run again after changes to the given nodes: every
 * selected check that exercises one of them. That includes checks that had
 * passed — a thicker wall can fix a stress and cause an interference — which
 * is what makes a correction a regression test and not just a retry.
 */
export function checksToRerun(
  checks: Array<SimulationCheck>,
  changedNodeTempIds: ReadonlySet<string>,
): Array<string> {
  return checks
    .filter(
      (check) =>
        check.selected &&
        check.nodeTempIds.some((tempId) => changedNodeTempIds.has(tempId)),
    )
    .map((check) => check.id)
}
