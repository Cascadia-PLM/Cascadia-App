// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Cascadia PLM LLC

/**
 * Apply one change to the design, and say what it made stale.
 *
 * Every change is carried out by the stage that authored the thing in the
 * first place, through that stage's revise entry point: a part's geometry by
 * the CAD stage's regeneration, firmware by the Firmware stage, a circuit by
 * the Electronics stage. Nothing here writes geometry, source or a netlist of
 * its own — a correction is the same act as the original authoring, with the
 * simulation's finding as the feedback.
 *
 * Two rules keep a failed attempt from costing the design anything:
 *
 * - A revision that does not produce a good result is undone. The authoring
 *   stages replace what they revise even when the revision fails (a part
 *   whose regeneration failed is left with no STEP); here the last good
 *   version is put back, so a failed correction leaves the design exactly as
 *   the simulation last saw it.
 * - Changes to the BOM or the requirements are not made here at all. They
 *   alter what every later stage was built from, so the outcome names the
 *   stage to re-enter and leaves the re-entry to the engine.
 */

import { findBoardNodes } from '../electronics/board-brief'
import { PIN_HEADER_PATH, pinHeader } from '../firmware/firmware-agent'
import { findBomNode } from '../simulation/world-placements'
import { runAssemblyCompositionStage } from '../stages/assembly-composition'
import { regeneratePartCad } from '../stages/cad-generation'
import { runElectronicsStage } from '../stages/electronics'
import { runFirmwareStage } from '../stages/firmware'
import { sessionStore } from '../stages/simulation'
import type { DesignSession } from '../session-service'
import type {
  BoardDesign,
  DesignChange,
  FirmwareUnit,
  WiringDesign,
} from '../multidomain-types'
import type {
  BomNodeDraft,
  DesignArtifacts,
  DesignSessionStage,
  StageEvent,
} from '../types'
import type { SessionStore } from '../stages/simulation'
import {
  findAffectedAssemblies,
  markAssembliesStale,
} from '@/cad-generation/cascade-recompose'
import { usesParametricTemplate } from '@/cad-generation/part-generator'

export interface ApplyOutcome {
  /** The design now differs from the one the simulation last saw. */
  applied: boolean
  /** Nodes whose simulation results no longer describe the design. */
  changedNodeTempIds: Array<string>
  /** One line for the change's `resultNote` and the activity feed. */
  note: string
  /**
   * Set for a change this module does not make: the stage the engine must
   * re-enter, with the change's instruction as guidance, to carry it out.
   */
  reentryStage?: 'bom_drafting' | 'requirements_drafting'
}

/** The authoring stages a change is carried out by. Tests substitute fakes. */
export interface ApplyDeps {
  regeneratePart?: typeof regeneratePartCad
  runAssembly?: typeof runAssemblyCompositionStage
  runFirmware?: typeof runFirmwareStage
  runElectronics?: typeof runElectronicsStage
  store?: SessionStore
  /**
   * Mark the assemblies above a changed part stale and leave recomposing
   * them to the caller (`recomposeStaleAssemblies`). A round that changes
   * three parts of one product then recomposes the product once, not three
   * times — and recomposing is the slow part of a correction.
   */
  deferRecompose?: boolean
}

/** Firmware units that run on a board. */
function unitsOn(
  artifacts: DesignArtifacts,
  board: BoardDesign,
): Array<FirmwareUnit> {
  return (artifacts.firmware?.units ?? []).filter(
    (unit) =>
      unit.boardTempId === board.boardTempId ||
      unit.softwareTempId === board.firmwareTempId,
  )
}

function unitsOnWiring(
  artifacts: DesignArtifacts,
  wiring: WiringDesign,
): Array<FirmwareUnit> {
  return (artifacts.firmware?.units ?? []).filter(
    (unit) =>
      unit.boardTempId === wiring.controllerTempId ||
      unit.softwareTempId === wiring.firmwareTempId,
  )
}

/**
 * The nodes a change makes stale, from the change and the design alone. It
 * is what `applyDesignChange` reports for an applied change, and — because
 * it needs nothing from the run that applied it — what a resumed loop uses
 * to work out which checks an already-applied change still owes a re-run.
 */
export function staleNodesFor(
  change: Pick<DesignChange, 'kind' | 'targetTempId'>,
  artifacts: DesignArtifacts,
): Array<string> {
  const root = artifacts.bom?.rootAssembly
  const ancestors = root
    ? findAffectedAssemblies(change.targetTempId, root)
    : []
  switch (change.kind) {
    case 'part_geometry':
      // A reshaped part moves nothing else, but every assembly above it is
      // recomposed around it.
      return [change.targetTempId, ...ancestors]
    case 'firmware':
      return [change.targetTempId]
    case 'circuit': {
      const board = artifacts.electronics?.boards.find(
        (b) => b.boardTempId === change.targetTempId,
      )
      const wiring = artifacts.electronics?.wirings?.find(
        (w) => w.controllerTempId === change.targetTempId,
      )
      // Rewiring moves no geometry: only the firmware on it goes stale.
      if (!board && wiring) {
        return [
          change.targetTempId,
          ...unitsOnWiring(artifacts, wiring).map((u) => u.softwareTempId),
        ]
      }
      return [
        change.targetTempId,
        ...ancestors,
        // The pin map may have changed under the firmware.
        ...(board
          ? unitsOn(artifacts, board).map((u) => u.softwareTempId)
          : []),
      ]
    }
    case 'bom':
    case 'requirement':
      return []
  }
}

/**
 * Forward an authoring stage's events, minus the ones that only make sense
 * when that stage is the session's current one. A correction borrows the
 * stage; it must not move the session into it, complete it, or stop it to
 * ask the user a question. Failures are collected rather than raised: the
 * caller decides what a failed revision means.
 */
async function* relay(
  inner: AsyncIterable<StageEvent>,
  problems: Array<string>,
  errored: { value: boolean },
): AsyncGenerator<StageEvent> {
  for await (const event of inner) {
    switch (event.type) {
      case 'stage_change':
      case 'stage_complete':
      case 'paused':
        continue
      case 'error':
        errored.value = true
        problems.push(event.message)
        yield { type: 'llm_text', text: `${event.message}\n` }
        continue
      case 'clarification_needed':
        problems.push(`it needs an answer first: ${event.question}`)
        continue
      default:
        yield event
    }
  }
}

/**
 * Recompose whatever assemblies were marked stale, by running the assembly
 * stage — which skips every assembly that is still complete. The session is
 * handed over as if it were already in that stage, so the stage resumes
 * rather than enters, and its stage is put back afterwards.
 */
/** Whether any assembly is waiting to be recomposed. */
export function hasStaleAssemblies(artifacts: DesignArtifacts): boolean {
  const walk = (node: BomNodeDraft): boolean =>
    node.assemblyComposition?.status === 'pending' || node.children.some(walk)
  const root = artifacts.bom?.rootAssembly
  return !!root && walk(root)
}

/**
 * Recompose every assembly left stale by changes applied with
 * `deferRecompose`. Returns what the assembly stage reported as wrong.
 */
export async function* recomposeStaleAssemblies(
  session: DesignSession,
  signal?: AbortSignal,
  deps: ApplyDeps = {},
): AsyncGenerator<StageEvent, Array<string>> {
  const problems: Array<string> = []
  yield* recompose(session, signal, deps, problems)
  return problems
}

async function* recompose(
  session: DesignSession,
  signal: AbortSignal | undefined,
  deps: ApplyDeps,
  problems: Array<string>,
): AsyncGenerator<StageEvent> {
  const store = deps.store ?? sessionStore
  const artifacts = session.artifacts
  const errored = { value: false }
  yield* relay(
    (deps.runAssembly ?? runAssemblyCompositionStage)(
      { ...session, stage: 'assembly_composition' },
      signal,
      { unattended: true },
    ),
    problems,
    errored,
  )
  // The planner is run unattended and cannot ask; this clears a question a
  // substituted stage (or an older one) left behind all the same.
  if (artifacts?.pendingClarification) {
    artifacts.pendingClarification = undefined
    artifacts.pendingClarificationId = undefined
    await store.updateArtifacts(session.id, artifacts)
  }
  await store.updateStage(session.id, session.stage as DesignSessionStage)
  if (errored.value) await store.updateStatus(session.id, 'active')
}

const unchanged = (note: string): ApplyOutcome => ({
  applied: false,
  changedNodeTempIds: [],
  note,
})

/**
 * Apply one change. The caller has already established that it may be
 * applied — approved by the user, or of a kind that needs no approval; this
 * function does not ask again.
 *
 * Yields the borrowed stage's events and returns the outcome.
 */
export async function* applyDesignChange(
  session: DesignSession,
  change: DesignChange,
  signal?: AbortSignal,
  deps: ApplyDeps = {},
): AsyncGenerator<StageEvent, ApplyOutcome> {
  const store = deps.store ?? sessionStore
  const artifacts = session.artifacts
  const root = artifacts?.bom?.rootAssembly
  if (!artifacts || !root) return unchanged('The design has no BOM.')

  const problems: Array<string> = []
  const errored = { value: false }
  const why = () => problems[0] ?? 'no reason was given'

  switch (change.kind) {
    case 'part_geometry': {
      const node = findBomNode(root, change.targetTempId)
      if (!node?.cadGeneration?.stepFileKey) {
        return unchanged(
          `"${change.targetName}" has no generated geometry to revise.`,
        )
      }
      if (usesParametricTemplate(node)) {
        // Regenerating a template part re-runs the same template with the
        // same parameters: the instruction would be silently ignored.
        return unchanged(
          `"${node.name}" is a parametric template whose dimensions are BOM data; its shape can only change through a BOM change.`,
        )
      }
      const previous = structuredClone(node.cadGeneration)
      yield* relay(
        (deps.regeneratePart ?? regeneratePartCad)(
          session,
          node.tempId,
          change.instruction,
          signal,
        ),
        problems,
        errored,
      )
      const now = node.cadGeneration
      if (
        now.status !== 'complete' ||
        !now.stepFileKey ||
        now.stepFileKey === previous.stepFileKey
      ) {
        node.cadGeneration = previous
        await store.updateArtifacts(session.id, artifacts)
        if (errored.value) await store.updateStatus(session.id, 'active')
        return unchanged(
          `"${node.name}" could not be regenerated (${now.errorMessage ?? why()}); its previous geometry was kept.`,
        )
      }

      const ancestors = findAffectedAssemblies(node.tempId, root)
      if (ancestors.length > 0) {
        markAssembliesStale(root, ancestors)
        await store.updateArtifacts(session.id, artifacts)
        if (!deps.deferRecompose) {
          yield* recompose(session, signal, deps, problems)
        }
      }
      const above = `${ancestors.length} assembl${ancestors.length === 1 ? 'y' : 'ies'} above it`
      return {
        applied: true,
        changedNodeTempIds: staleNodesFor(change, artifacts),
        note: `"${node.name}" regenerated${ancestors.length === 0 ? '' : deps.deferRecompose ? `; ${above} will be recomposed` : ` and ${above} recomposed`}${problems.length > 0 ? `; recomposition reported: ${why()}` : ''}.`,
      }
    }

    case 'firmware': {
      const units = artifacts.firmware?.units ?? []
      const index = units.findIndex(
        (u) => u.softwareTempId === change.targetTempId,
      )
      const existing = units[index]
      if (!existing) {
        return unchanged(
          `Firmware "${change.targetName}" has not been written.`,
        )
      }
      const previous = structuredClone(existing)
      yield* relay(
        (deps.runFirmware ?? runFirmwareStage)(session, signal, {
          softwareTempId: change.targetTempId,
          feedback: change.instruction,
        }),
        problems,
        errored,
      )
      const now = artifacts.firmware?.units.find(
        (u) => u.softwareTempId === change.targetTempId,
      )
      if (now?.status !== 'built') {
        const list = artifacts.firmware?.units
        const at = list?.findIndex(
          (u) => u.softwareTempId === change.targetTempId,
        )
        if (list && at !== undefined && at >= 0) list[at] = previous
        await store.updateArtifacts(session.id, artifacts)
        if (errored.value) await store.updateStatus(session.id, 'active')
        return unchanged(
          `The revised firmware did not build and pass its tests (${now?.issues?.[0] ?? now?.build?.errors?.[0]?.message ?? why()}); the previous firmware was kept.`,
        )
      }
      return {
        applied: true,
        changedNodeTempIds: staleNodesFor(change, artifacts),
        note: `Firmware "${now.name}" revised: builds for ${now.platformBoard}, ${now.unitTests?.passed ?? 0} unit tests pass.`,
      }
    }

    case 'circuit': {
      const wirings = artifacts.electronics?.wirings ?? []
      const wiringAt = wirings.findIndex(
        (w) => w.controllerTempId === change.targetTempId,
      )
      const wiringBefore = wirings[wiringAt]
      if (wiringBefore) {
        const previous = structuredClone(wiringBefore)
        yield* relay(
          (deps.runElectronics ?? runElectronicsStage)(session, signal, {
            boardTempId: change.targetTempId,
            feedback: change.instruction,
          }),
          problems,
          errored,
        )
        const now = wirings[wiringAt]
        if (now?.status !== 'wired') {
          wirings[wiringAt] = previous
          await store.updateArtifacts(session.id, artifacts)
          if (errored.value) await store.updateStatus(session.id, 'active')
          return unchanged(
            `The revised wiring did not pass its checks (${now?.issues?.[0] ?? why()}); the previous wiring was kept.`,
          )
        }
        // The firmware's pin numbers come from a header generated from the
        // pin map: regenerate it, as for a revised board.
        const header = pinHeader(now.pinMap)
        const rebased: Array<string> = []
        for (const unit of unitsOnWiring(artifacts, now)) {
          const file = unit.files.find((f) => f.path === PIN_HEADER_PATH)
          if (file && file.content !== header) {
            file.content = header
            rebased.push(unit.name)
          }
        }
        await store.updateArtifacts(session.id, artifacts)
        return {
          applied: true,
          changedNodeTempIds: staleNodesFor(change, artifacts),
          note: `Wiring of "${now.name}" revised: ${now.nets.length} nets, consistent with the pinouts${rebased.length > 0 ? `; pin map changed, so ${rebased.join(', ')} will be rebuilt against it` : ''}.`,
        }
      }

      const boards = artifacts.electronics?.boards ?? []
      const existing = boards.find((b) => b.boardTempId === change.targetTempId)
      const node = findBoardNodes(root).find(
        (n) => n.tempId === change.targetTempId,
      )
      if (!existing || !node) {
        return unchanged(`Board "${change.targetName}" has not been designed.`)
      }
      const previous = structuredClone(existing)
      const previousGeometry = structuredClone(node.cadGeneration)
      yield* relay(
        (deps.runElectronics ?? runElectronicsStage)(session, signal, {
          boardTempId: change.targetTempId,
          feedback: change.instruction,
        }),
        problems,
        errored,
      )
      const list = artifacts.electronics?.boards ?? []
      const at = list.findIndex((b) => b.boardTempId === change.targetTempId)
      const now = list[at]
      if (now?.status !== 'board_ok' || !now.files?.step) {
        if (at >= 0) list[at] = previous
        node.cadGeneration = previousGeometry
        await store.updateArtifacts(session.id, artifacts)
        if (errored.value) await store.updateStatus(session.id, 'active')
        return unchanged(
          `The revised board did not pass its checks (${now?.issues?.[0] ?? why()}); the previous design was kept.`,
        )
      }

      // The firmware's pin numbers come from a header generated from the pin
      // map. Regenerate it so the firmware is rebuilt against the board as it
      // now is; whether the firmware still makes sense on it is exactly what
      // the build and pin-compatibility checks then establish.
      const header = pinHeader(now.pinMap)
      const rebased: Array<string> = []
      for (const unit of unitsOn(artifacts, now)) {
        const file = unit.files.find((f) => f.path === PIN_HEADER_PATH)
        if (file && file.content !== header) {
          file.content = header
          rebased.push(unit.name)
        }
      }

      const ancestors = findAffectedAssemblies(node.tempId, root)
      if (ancestors.length > 0) markAssembliesStale(root, ancestors)
      await store.updateArtifacts(session.id, artifacts)
      if (ancestors.length > 0 && !deps.deferRecompose) {
        yield* recompose(session, signal, deps, problems)
      }
      return {
        applied: true,
        changedNodeTempIds: staleNodesFor(change, artifacts),
        note: `Board "${now.name}" revised: ERC clean, ${now.circuit.components.length} components${rebased.length > 0 ? `; pin map changed, so ${rebased.join(', ')} will be rebuilt against it` : ''}${problems.length > 0 ? `; recomposition reported: ${why()}` : ''}.`,
      }
    }

    case 'bom':
      return {
        applied: false,
        changedNodeTempIds: [],
        note: `Recorded as approved guidance for the BOM stage: re-enter BOM drafting to change "${change.targetName}", then regenerate what depends on it and simulate again.`,
        reentryStage: 'bom_drafting',
      }

    case 'requirement':
      return {
        applied: false,
        changedNodeTempIds: [],
        note: `Recorded as approved guidance for the requirements stage: re-enter requirements drafting to revise "${change.targetName}"; everything downstream follows from it.`,
        reentryStage: 'requirements_drafting',
      }
  }
}
