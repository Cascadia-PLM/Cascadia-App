// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Cascadia PLM LLC

/**
 * Which stage a session enters next.
 *
 * `DESIGN_SESSION_STAGE_ORDER` is every stage a session can be in; this
 * module is which of them a given session actually visits. The two differ
 * because some stages only apply to some designs — a bracket has no
 * electronics to lay out and no firmware to write — and because the stages
 * for those domains are added one at a time: until a stage has an
 * implementation, a session that stopped there would have nothing to run and
 * no way forward.
 *
 * So every transition between stages asks `nextStageAfter` rather than
 * naming its successor. The stage keys were once hard-coded at each call
 * site, which is how materialization came to be wired between the BOM and
 * CAD in five separate places.
 *
 * Pure, and free of server imports: the workspace reads it too.
 */

import {
  isEcadBoard,
  isFabricatedPart,
  needsGeneratedCad,
} from './bom-structure'
import { DESIGN_SESSION_STAGE_ORDER } from './types'
import type { BomNodeDraft, DesignArtifacts, DesignSessionStage } from './types'

/** Decides, from a session's artifacts, whether it visits a stage. */
export type StageApplicability = (artifacts: DesignArtifacts) => boolean

/**
 * The stages a module must opt a session into. A drafting stage and its
 * review gate are one unit: a session enters both or neither, so both keys
 * answer to the drafting stage's registration.
 */
const OPTIONAL_STAGE_UNIT: Partial<
  Record<DesignSessionStage, OptionalStageKey>
> = {
  electronics_drafting: 'electronics_drafting',
  electronics_review: 'electronics_drafting',
  firmware_drafting: 'firmware_drafting',
  firmware_review: 'firmware_drafting',
  simulation: 'simulation',
  simulation_review: 'simulation',
  work_instructions_drafting: 'work_instructions_drafting',
  work_instructions_review: 'work_instructions_drafting',
}

/** The key each optional stage unit registers under: its first stage. */
export type OptionalStageKey =
  | 'electronics_drafting'
  | 'firmware_drafting'
  | 'simulation'
  | 'work_instructions_drafting'

const applicability = new Map<OptionalStageKey, StageApplicability>()

/**
 * Opt sessions into an optional stage unit. Call it once, where the stage's
 * implementation registers (`register.server.ts`, and `register.client.ts`
 * if the workspace is to predict the same path), with a predicate over the
 * session's artifacts — "the BOM has a board", "there is a firmware unit".
 *
 * Unregistered means skipped, for every session. Registering replaces any
 * earlier registration for the same key.
 */
export function registerStageApplicability(
  stage: OptionalStageKey,
  applies: StageApplicability,
): void {
  applicability.set(stage, applies)
}

/** Remove a registration. For tests, which must not leak one into the next. */
export function unregisterStageApplicability(stage: OptionalStageKey): void {
  applicability.delete(stage)
}

/**
 * Whether the BOM holds anything the engine would generate geometry for.
 * The same walk `collectCadParts` does, without importing the generator: a
 * fabricated part's children are its stock, never parts of their own.
 */
export function bomNeedsCad(artifacts: DesignArtifacts): boolean {
  const walk = (node: BomNodeDraft): boolean => {
    if (node.mechanismTemplate) return true
    if (needsGeneratedCad(node)) return true
    if (isFabricatedPart(node) || isEcadBoard(node)) return false
    return node.children.some(walk)
  }
  return artifacts.bom ? walk(artifacts.bom.rootAssembly) : false
}

/**
 * Whether a session with these artifacts visits `stage`.
 *
 * - Optional units: only when registered, and the registration says so.
 * - CAD and assembly: only when the BOM has geometry to generate. A design
 *   made wholly of reused and off-the-shelf parts goes from BOM review to
 *   materialization.
 * - Materialization: once. A session that already carries a result — every
 *   session materialized under the old order, which ran CAD afterwards — is
 *   not sent back through it when its assembly review is confirmed.
 */
export function stageApplies(
  stage: DesignSessionStage,
  artifacts: DesignArtifacts,
): boolean {
  const unit = OPTIONAL_STAGE_UNIT[stage]
  if (unit) return applicability.get(unit)?.(artifacts) ?? false

  switch (stage) {
    case 'cad_generation':
    case 'cad_review':
    case 'assembly_composition':
    case 'assembly_review':
      return bomNeedsCad(artifacts)
    case 'materialization':
      return artifacts.materializationResult === undefined
    default:
      return true
  }
}

/**
 * The stage a session moves to when it leaves `stage`: the first later stage
 * in the canonical order that applies to it.
 *
 * `error` is not a destination — nothing advances into it — so the walk ends
 * at `complete`.
 */
export function nextStageAfter(
  stage: DesignSessionStage,
  artifacts: DesignArtifacts,
): DesignSessionStage {
  const from = DESIGN_SESSION_STAGE_ORDER.indexOf(stage)
  for (const candidate of DESIGN_SESSION_STAGE_ORDER.slice(from + 1)) {
    if (candidate === 'complete') return 'complete'
    if (candidate === 'error') break
    if (stageApplies(candidate, artifacts)) return candidate
  }
  return 'complete'
}
