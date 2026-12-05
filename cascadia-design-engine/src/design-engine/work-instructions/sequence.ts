// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Cascadia PLM LLC

/**
 * The parts of a work instruction that are arithmetic rather than judgement:
 * which assemblies get one, what is placed in each, whether a planned
 * sequence installs everything once and in a possible order, and what to ask
 * the simulation worker to find out whether each part can reach its place.
 *
 * Pure: no model, no worker, no database. The planner supplies the order and
 * the approach directions; this module is what holds them to the geometry.
 */

import { isAssemblyNode } from '../bom-structure'
import { findSoftwareNodes } from '../electronics/board-brief'
import type {
  WorkInstructionDraft,
  WorkInstructionDraftStep,
  WorkInstructionInstance,
  WorkInstructionVec3,
} from '../multidomain-types'
import type { BomNodeDraft, DesignArtifacts } from '../types'
import type {
  SimMotionPayload,
  SimMotionResult,
} from '../../jobs/definitions/simulation/types'
import type { AssemblyPlan } from '@/cad-generation/types'

/** The sim worker's ceiling on parts in one sweep. */
const MAX_SWEEP_PARTS = 60
/** Positions sampled along an approach, both ends included. */
const SWEEP_STEPS = 13
/** Overlap, beyond what the seated parts already have, that counts as a hit. */
const COLLISION_MM3 = 2

export function parseAssemblyPlan(node: BomNodeDraft): AssemblyPlan | null {
  const raw = node.assemblyComposition?.assemblyPlan
  if (!raw) return null
  try {
    const plan = JSON.parse(raw) as AssemblyPlan
    return Array.isArray(plan.placements) ? plan : null
  } catch {
    return null
  }
}

/**
 * The assemblies that get an instruction, deepest first: an assembly is
 * built from sub-assemblies that must already exist, so its instruction
 * comes after theirs. An assembly with no composed placements has nothing a
 * sequence could be planned from and is left out.
 *
 * So is an assembly the session reuses rather than creates — one a variant
 * shares with the design it was derived from. It is an existing item that
 * already has its instruction, and nothing beneath it is new either.
 */
export function assemblyTargets(root: BomNodeDraft): Array<BomNodeDraft> {
  const found: Array<BomNodeDraft> = []
  const walk = (node: BomNodeDraft) => {
    if (!isAssemblyNode(node)) return
    if (!node.isNew && node.existingItemId) return
    node.children.forEach(walk)
    const plan = parseAssemblyPlan(node)
    if (plan && plan.placements.length > 0) found.push(node)
  }
  walk(root)
  return found
}

export interface InstructionTarget {
  kind: WorkInstructionDraft['kind']
  node: BomNodeDraft
}

/**
 * What a session writes instructions for, in the order it writes them: each
 * composed assembly, deepest first, then each firmware unit that builds.
 */
export function instructionTargets(
  artifacts: DesignArtifacts,
): Array<InstructionTarget> {
  const root = artifacts.bom?.rootAssembly
  if (!root) return []
  const built = new Set(
    (artifacts.firmware?.units ?? [])
      .filter((u) => u.status === 'built')
      .map((u) => u.softwareTempId),
  )
  return [
    ...assemblyTargets(root).map((node) => ({
      kind: 'assembly' as const,
      node,
    })),
    ...findSoftwareNodes(root)
      .filter((node) => built.has(node.tempId))
      .map((node) => ({ kind: 'firmware' as const, node })),
  ]
}

/** Every physical instance the assembly's plan places, in its own frame. */
export function instancesOf(
  node: BomNodeDraft,
  plan: AssemblyPlan,
): Array<WorkInstructionInstance> {
  const counts = new Map<string, number>()
  for (const p of plan.placements) {
    counts.set(p.tempId, (counts.get(p.tempId) ?? 0) + 1)
  }
  const seen = new Map<string, number>()
  return plan.placements.map((p) => {
    const n = (seen.get(p.tempId) ?? 0) + 1
    seen.set(p.tempId, n)
    const several = (counts.get(p.tempId) ?? 1) > 1
    const child = node.children.find((c) => c.tempId === p.tempId)
    const name = child?.name ?? p.partName
    return {
      key: several ? `${p.tempId}#${p.instance ?? n}` : p.tempId,
      tempId: p.tempId,
      name: several ? `${name} #${p.instance ?? n}` : name,
      stepFileKey: p.stepFileKey,
      transform: p.transform,
    }
  })
}

/**
 * The children that are in the assembly but not in its model: fasteners,
 * adhesive, cable ties, firmware. A step uses them; nothing draws them.
 * Children the planner left out on purpose (a jig, a spare) are not listed.
 */
export function looseLines(
  node: BomNodeDraft,
  plan: AssemblyPlan,
): Array<{ tempId: string; name: string; quantity: number; partType: string }> {
  const placed = new Set(plan.placements.map((p) => p.tempId))
  const omitted = new Set((plan.omitted ?? []).map((o) => o.tempId))
  return node.children
    .filter((c) => !placed.has(c.tempId) && !omitted.has(c.tempId))
    .map((c) => ({
      tempId: c.tempId,
      name: c.name,
      quantity: c.quantity,
      partType: c.partType ?? 'Purchase',
    }))
}

export function unitVector(v: WorkInstructionVec3): WorkInstructionVec3 | null {
  const length = Math.hypot(v.x, v.y, v.z)
  if (!Number.isFinite(length) || length < 1e-9) return null
  return { x: v.x / length, y: v.y / length, z: v.z / length }
}

/**
 * What is wrong with a sequence as a sequence, before any geometry is asked:
 * something never installed, installed twice, or installed before the part
 * it was mated to.
 */
export function validateSequence(
  instances: ReadonlyArray<WorkInstructionInstance>,
  steps: ReadonlyArray<WorkInstructionDraftStep>,
  plan?: AssemblyPlan | null,
): Array<string> {
  const issues: Array<string> = []
  const known = new Map(instances.map((i) => [i.key, i]))
  const addedAt = new Map<string, number>()
  steps.forEach((step, index) => {
    for (const add of step.adds) {
      if (!known.has(add.instanceKey)) {
        issues.push(
          `Step ${index + 1} adds "${add.instanceKey}", which is not an instance in this assembly.`,
        )
        continue
      }
      if (addedAt.has(add.instanceKey)) {
        issues.push(
          `"${known.get(add.instanceKey)?.name}" is installed twice (steps ${(addedAt.get(add.instanceKey) ?? 0) + 1} and ${index + 1}).`,
        )
        continue
      }
      addedAt.set(add.instanceKey, index)
      if (add.distanceMm > 0 && !unitVector(add.approach)) {
        issues.push(
          `Step ${index + 1} moves "${known.get(add.instanceKey)?.name}" ${add.distanceMm} mm along no direction.`,
        )
      }
    }
  })
  for (const instance of instances) {
    if (!addedAt.has(instance.key)) {
      issues.push(`"${instance.name}" is never installed.`)
    }
  }

  // A part placed by a mate sits on the part it was mated to: that part has
  // to be there first (or go in with it).
  if (plan) {
    const counts = new Map<string, number>()
    for (const p of plan.placements) {
      counts.set(p.tempId, (counts.get(p.tempId) ?? 0) + 1)
    }
    const keyOf = (tempId: string, instance: number) =>
      (counts.get(tempId) ?? 1) > 1 ? `${tempId}#${instance}` : tempId
    const seen = new Map<string, number>()
    for (const p of plan.placements) {
      const n = (seen.get(p.tempId) ?? 0) + 1
      seen.set(p.tempId, n)
      if (p.source?.kind !== 'mate') continue
      const mine = addedAt.get(keyOf(p.tempId, p.instance ?? n))
      const base = addedAt.get(keyOf(p.source.toTempId, p.source.toInstance))
      if (mine === undefined || base === undefined) continue
      if (base > mine) {
        issues.push(
          `"${known.get(keyOf(p.tempId, p.instance ?? n))?.name}" goes in at step ${mine + 1}, before "${known.get(keyOf(p.source.toTempId, p.source.toInstance))?.name}" (step ${base + 1}), which it mounts on.`,
        )
      }
    }
  }
  return issues
}

/** One sweep to run: the parts a step adds along one direction. */
export interface PathSweep {
  stepId: string
  /** Names of the parts travelling, for the finding. */
  moving: Array<string>
  payload: SimMotionPayload
}

const sameDirection = (a: WorkInstructionVec3, b: WorkInstructionVec3) =>
  Math.abs(a.x - b.x) + Math.abs(a.y - b.y) + Math.abs(a.z - b.z) < 1e-6

/**
 * The sweeps that test every step of a sequence: each group of parts a step
 * adds along one direction, moved from where it starts to where it seats,
 * against everything installed by the steps before it.
 *
 * Parts a step adds together do not collide with one another by travelling
 * together, so each group is swept against the earlier steps' parts only.
 * A step with nothing installed before it, or whose parts are simply set
 * down, has no path to test.
 */
export function pathSweeps(
  draft: Pick<WorkInstructionDraft, 'instances' | 'steps'>,
): Array<PathSweep> {
  const byKey = new Map(draft.instances.map((i) => [i.key, i]))
  const installed: Array<WorkInstructionInstance> = []
  const sweeps: Array<PathSweep> = []

  for (const step of draft.steps) {
    const groups: Array<{
      approach: WorkInstructionVec3
      distance: number
      movers: Array<WorkInstructionInstance>
    }> = []
    for (const add of step.adds) {
      const instance = byKey.get(add.instanceKey)
      const approach = unitVector(add.approach)
      // A belt or an O-ring is worked on, not slid in: its rigid model
      // would report a collision that is the technique, not a fault.
      if (!instance || !approach || add.distanceMm <= 0 || add.flexible) {
        continue
      }
      const group = groups.find(
        (g) =>
          sameDirection(g.approach, approach) && g.distance === add.distanceMm,
      )
      if (group) group.movers.push(instance)
      else
        groups.push({ approach, distance: add.distanceMm, movers: [instance] })
    }

    if (installed.length > 0) {
      for (const group of groups) {
        const room = MAX_SWEEP_PARTS - group.movers.length
        if (room < 1) continue
        // Nearest first: what a part can hit on the way in is what is near
        // where it ends up or along the few centimetres before it.
        const target = group.movers[0]?.transform.translation ?? {
          x: 0,
          y: 0,
          z: 0,
        }
        const fixed = [...installed]
          .sort(
            (a, b) =>
              distance(a.transform.translation, target) -
              distance(b.transform.translation, target),
          )
          .slice(0, room)
        sweeps.push({
          stepId: step.id,
          moving: group.movers.map((m) => m.name),
          payload: {
            parts: [
              ...fixed.map((p) => sweepPart(p, false)),
              ...group.movers.map((p) => sweepPart(p, true)),
            ],
            joint: {
              type: 'prismatic',
              origin: { x: 0, y: 0, z: 0 },
              axis: group.approach,
              min: -group.distance,
              max: 0,
              steps: SWEEP_STEPS,
            },
          },
        })
      }
    }

    for (const add of step.adds) {
      const instance = byKey.get(add.instanceKey)
      // Nor is anything checked against it: it gives way.
      if (instance && !add.flexible && !installed.includes(instance)) {
        installed.push(instance)
      }
    }
  }
  return sweeps
}

function distance(a: WorkInstructionVec3, b: WorkInstructionVec3): number {
  return Math.hypot(a.x - b.x, a.y - b.y, a.z - b.z)
}

function sweepPart(instance: WorkInstructionInstance, moving: boolean) {
  return {
    tempId: instance.key,
    name: instance.name,
    stepFileId: instance.stepFileKey,
    transform: instance.transform,
    moving,
  }
}

/**
 * What a part hit on its way in.
 *
 * Overlap between two parts once they are seated is the assembly stage's
 * finding, not this one's: a press fit or a thread modelled solid overlaps
 * by design. So a pair counts here only where it overlaps on the way by more
 * than it does at rest.
 */
export function pathCollisions(result: SimMotionResult): Array<string> {
  const seated = new Map<string, number>()
  const pairKey = (a: string, b: string) => [a, b].sort().join(' | ')
  const rest = result.steps.reduce<(typeof result.steps)[number] | null>(
    (best, s) =>
      best === null || Math.abs(s.value) < Math.abs(best.value) ? s : best,
    null,
  )
  for (const hit of rest?.interferences ?? []) {
    seated.set(pairKey(hit.aTempId, hit.bTempId), hit.volumeMm3)
  }

  const worst = new Map<
    string,
    { aName: string; bName: string; volume: number; value: number }
  >()
  for (const sample of result.steps) {
    if (sample === rest) continue
    for (const hit of sample.interferences) {
      const key = pairKey(hit.aTempId, hit.bTempId)
      const excess = hit.volumeMm3 - (seated.get(key) ?? 0)
      if (excess <= COLLISION_MM3) continue
      const known = worst.get(key)
      if (!known || hit.volumeMm3 > known.volume) {
        worst.set(key, {
          aName: hit.aName,
          bName: hit.bName,
          volume: hit.volumeMm3,
          value: sample.value,
        })
      }
    }
  }
  return [...worst.values()].map(
    (hit) =>
      `"${hit.aName}" passes through "${hit.bName}" ${round(Math.abs(hit.value))} mm before it is seated (${round(hit.volume)} mm³ of overlap)`,
  )
}

const round = (n: number) => Math.round(n * 10) / 10
