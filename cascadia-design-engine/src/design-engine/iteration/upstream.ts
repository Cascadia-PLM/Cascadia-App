// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Cascadia PLM LLC

/**
 * Carrying an approved BOM or requirement change back to its stage.
 *
 * The correction loop never edits the BOM or the requirements itself. When
 * the user approves such a change the loop hands it back, and the session
 * goes to the stage that owns that artifact with the change's instruction as
 * guidance — the same path a comment typed at the review gate takes. The
 * user then confirms each gate again on the way back down to simulation.
 *
 * What makes that cheap is that every generating stage skips work that is
 * already done. So the one thing this module must get right is which work is
 * no longer done: at re-entry it records a fingerprint of every BOM node,
 * and when the BOM gate is confirmed again it compares. A node whose
 * definition changed loses its geometry (and its board or firmware), every
 * assembly above it is recomposed, and nothing else is touched.
 */

import {
  findAffectedAssemblies,
  markAssembliesStale,
} from '../../cad-generation/cascade-recompose'
import type { BomNodeDraft, DesignArtifacts } from '../types'

export type UpstreamStage = 'bom_drafting' | 'requirements_drafting'

/** What defines a node to the stages that generate from it. */
export function fingerprint(node: BomNodeDraft): string {
  return JSON.stringify([
    node.name,
    node.partType,
    node.material,
    node.quantity,
    node.cadGenerationHint,
    node.parametricSpec,
    node.interfaces,
    node.manufacturingConstraints,
    node.mechanismTemplate,
    node.selectedStockSize,
    node.catalogComponentId,
    node.existingItemId,
    node.children.map((child) => [child.tempId, child.quantity]),
    // Last, and absent on a part never revised: fingerprints taken before
    // this field existed must still compare equal.
    ...(node.definitionRevision ? [node.definitionRevision] : []),
  ])
}

export function nodeFingerprints(root: BomNodeDraft): Record<string, string> {
  const out: Record<string, string> = {}
  const walk = (node: BomNodeDraft) => {
    out[node.tempId] = fingerprint(node)
    node.children.forEach(walk)
  }
  walk(root)
  return out
}

/**
 * Hand the approved BOM and requirement changes to their stage. Returns the
 * earliest stage to re-enter, or null when there is nothing to hand back.
 *
 * Each change becomes a user message (the guidance the drafting stage reads)
 * and is marked applied — applied here means "handed to its stage", which is
 * all the loop can know; whether it fixed the finding is what the next
 * simulation run establishes. Every check result is forgotten, because a
 * changed BOM can move any number.
 */
export function beginUpstreamReentry(
  artifacts: DesignArtifacts,
): UpstreamStage | null {
  const loop = artifacts.iteration
  if (!loop) return null
  const changes = loop.iterations.flatMap((round) =>
    round.changes.filter(
      (change) =>
        change.status === 'approved' &&
        (change.kind === 'bom' || change.kind === 'requirement'),
    ),
  )
  if (changes.length === 0) return null

  const stage: UpstreamStage = changes.some((c) => c.kind === 'requirement')
    ? 'requirements_drafting'
    : 'bom_drafting'

  const now = new Date().toISOString()
  for (const change of changes) {
    artifacts.userMessages.push({
      id: crypto.randomUUID(),
      text: `Approved correction after a failed simulation — ${change.kind === 'bom' ? 'change the BOM' : 'revise the requirement'} "${change.targetName}": ${change.instruction} (Expected effect: ${change.expectedEffect}) Change only what this needs; leave the rest of the design as it is.`,
      createdAt: now,
      stage,
    })
    change.status = 'applied'
    change.resultNote = `Handed to ${stage === 'bom_drafting' ? 'the BOM stage' : 'the requirements stage'}.`
  }

  if (artifacts.bom) {
    loop.upstreamBaseline = nodeFingerprints(artifacts.bom.rootAssembly)
  }
  for (const check of artifacts.simulation?.checks ?? []) {
    if (check.status === 'skipped') continue
    check.status = 'planned'
    check.measurements = undefined
    check.summary = undefined
    check.detail = undefined
    check.reportFileId = undefined
  }
  loop.state = 'idle'
  return stage
}

/**
 * At the BOM gate after a re-entry: drop what the BOM change invalidated.
 * Returns the names of the nodes that will be regenerated; a no-op, and an
 * empty list, when the session is not coming back from a correction.
 */
export function settleUpstreamReentry(
  artifacts: DesignArtifacts,
): Array<string> {
  const baseline = artifacts.iteration?.upstreamBaseline
  const root = artifacts.bom?.rootAssembly
  if (!artifacts.iteration || !baseline || !root) return []
  artifacts.iteration.upstreamBaseline = undefined

  const changed: Array<BomNodeDraft> = []
  const walk = (node: BomNodeDraft) => {
    const before = baseline[node.tempId]
    if (before !== undefined && before !== fingerprint(node)) changed.push(node)
    node.children.forEach(walk)
  }
  walk(root)

  invalidateChangedNodes(artifacts, changed)
  return changed.map((node) => node.name)
}

/**
 * Drop what a changed definition invalidated: the geometry of each changed
 * node, the board or firmware generated for it, and the composition of every
 * assembly above it. Nothing else is touched, which is the whole point —
 * the generating stages then redo exactly this and skip the rest.
 */
export function invalidateChangedNodes(
  artifacts: DesignArtifacts,
  changed: ReadonlyArray<BomNodeDraft>,
): void {
  const root = artifacts.bom?.rootAssembly
  if (!root || changed.length === 0) return
  const stale = new Set<string>()
  for (const node of changed) {
    for (const tempId of findAffectedAssemblies(node.tempId, root)) {
      stale.add(tempId)
    }
    if (node.cadGeneration) node.cadGeneration = undefined
    if (node.assemblyComposition) stale.add(node.tempId)
    if (artifacts.electronics) {
      artifacts.electronics.boards = artifacts.electronics.boards.filter(
        (board) => board.boardTempId !== node.tempId,
      )
    }
    if (artifacts.firmware) {
      artifacts.firmware.units = artifacts.firmware.units.filter(
        (unit) => unit.softwareTempId !== node.tempId,
      )
    }
  }
  // A changed module, or a changed controller, undoes the wiring planned
  // around it: it is planned again when the Electronics stage next runs.
  if (artifacts.electronics?.wirings) {
    const changedIds = new Set(changed.map((n) => n.tempId))
    artifacts.electronics.wirings = artifacts.electronics.wirings.filter(
      (wiring) =>
        !changedIds.has(wiring.controllerTempId) &&
        !wiring.modules.some(
          (m) => m.bomTempId !== undefined && changedIds.has(m.bomTempId),
        ),
    )
  }
  // A changed component on a board changes the board: its fingerprint holds
  // only its children's ids, so look one level up for soldered parts.
  if (artifacts.electronics) {
    const changedIds = new Set(changed.map((n) => n.tempId))
    const boardHas = (node: BomNodeDraft): boolean =>
      node.children.some((c) => changedIds.has(c.tempId) || boardHas(c))
    const find = (node: BomNodeDraft, tempId: string): BomNodeDraft | null => {
      if (node.tempId === tempId) return node
      for (const child of node.children) {
        const hit = find(child, tempId)
        if (hit) return hit
      }
      return null
    }
    artifacts.electronics.boards = artifacts.electronics.boards.filter(
      (board) => {
        const node = find(root, board.boardTempId)
        if (!node) return false
        if (!boardHas(node)) return true
        node.cadGeneration = undefined
        for (const tempId of findAffectedAssemblies(node.tempId, root)) {
          stale.add(tempId)
        }
        return false
      },
    )
  }
  if (stale.size > 0) markAssembliesStale(root, [...stale])
}
