// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Cascadia PLM LLC

/**
 * What the simulation checks say about each requirement.
 *
 * A requirement is verified by evidence, and the evidence here is the set of
 * checks tied to it. The roll-up is deliberately conservative: one failing
 * check fails the requirement, and a requirement is `verified` only when
 * every check tied to it ran and passed. A check the user unticked, or one
 * that could not run, leaves the requirement `not_run` — never verified by
 * omission — and a requirement no check is tied to is `not_covered`, which
 * is a statement about the plan, not about the design.
 */

import type {
  RequirementVerdict,
  SimulationArtifacts,
  SimulationCheck,
} from '../multidomain-types'

export function verdictFor(checks: Array<SimulationCheck>): RequirementVerdict {
  if (checks.length === 0) return 'not_covered'
  if (checks.some((check) => check.status === 'failed')) return 'failed'
  if (checks.every((check) => check.status === 'passed')) return 'verified'
  return 'not_run'
}

/** Recompute the per-requirement verdicts from the checks as they stand. */
export function rollUpVerification(
  requirementTempIds: Array<string>,
  checks: Array<SimulationCheck>,
): SimulationArtifacts['verification'] {
  const verification: SimulationArtifacts['verification'] = {}
  for (const requirementTempId of requirementTempIds) {
    const tied = checks.filter((check) =>
      check.requirementTempIds.includes(requirementTempId),
    )
    verification[requirementTempId] = {
      verdict: verdictFor(tied),
      checkIds: tied.map((check) => check.id),
    }
  }
  return verification
}

export interface VerificationSummary {
  verified: number
  failed: number
  notRun: number
  notCovered: number
}

export function summarizeVerification(
  verification: SimulationArtifacts['verification'],
): VerificationSummary {
  const summary: VerificationSummary = {
    verified: 0,
    failed: 0,
    notRun: 0,
    notCovered: 0,
  }
  for (const entry of Object.values(verification)) {
    if (entry.verdict === 'verified') summary.verified++
    else if (entry.verdict === 'failed') summary.failed++
    else if (entry.verdict === 'not_run') summary.notRun++
    else summary.notCovered++
  }
  return summary
}

/**
 * The single number that says how badly a failed check missed, as a fraction
 * of its limit: 0 is exactly on the limit, 0.5 is 50% beyond it. Used by the
 * correction loop to tell progress from thrashing. `null` when the check has
 * no failing measurement with a limit to miss — a compile error, say — in
 * which case progress is judged by pass/fail alone.
 */
export function shortfall(check: SimulationCheck): number | null {
  let worst: number | null = null
  for (const m of check.measurements ?? []) {
    if (m.pass) continue
    let miss: number | null = null
    if (m.min !== undefined && m.value < m.min) {
      miss = (m.min - m.value) / Math.max(Math.abs(m.min), 1e-9)
    } else if (m.max !== undefined && m.value > m.max) {
      miss = (m.value - m.max) / Math.max(Math.abs(m.max), 1e-9)
    }
    if (miss !== null && (worst === null || miss > worst)) worst = miss
  }
  return worst
}
