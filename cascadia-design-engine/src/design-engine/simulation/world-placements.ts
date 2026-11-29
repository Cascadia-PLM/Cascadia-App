// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Cascadia PLM LLC

/**
 * Where every part of the design is, in one coordinate system.
 *
 * The assembly stage stores a plan per assembly node: each child's transform
 * in that assembly's own coordinates. That is the right shape for composing
 * and rendering one level at a time, and the wrong one for simulating the
 * product — a mass roll-up, a tip-over margin or a swept joint needs every
 * solid placed in the same frame. This module walks the tree and composes the
 * transforms down it, so each leaf with geometry comes out once per physical
 * instance, in the root assembly's coordinates.
 *
 * A sub-assembly's own composed STEP is deliberately not used: it is one
 * fused shape, which would make a moving link indistinguishable from the
 * bracket it turns in, and give the whole thing a single density.
 *
 * Pure: no model, no worker, no database.
 */

import { isAssemblyNode } from '../bom-structure'
import type { BomNodeDraft } from '../types'
import type { Frame, RigidTransform, Vec3 } from '@/cad-generation/mate-solver'
import type { Transform3D } from '@/cad-generation/types'
import {
  IDENTITY,
  applyRotation,
  multiply,
  placeFrame,
  toRigid,
  toTransform3D,
} from '@/cad-generation/mate-solver'

/** One physical instance of a part, placed in the root assembly's coordinates. */
export interface WorldPlacement {
  tempId: string
  name: string
  /**
   * Unique among the placements: the tempId when the part occurs once, and
   * `tempId@n` when it occurs several times. Workers key their results by
   * the id they are given, so two instances may not share one.
   */
  instanceId: string
  /** Human-readable route from the root: `Arm/Forearm#1/Bracket#2`. */
  instancePath: string
  /** The assemblies it sits inside, root first. A moving assembly moves all of these. */
  ancestorTempIds: Array<string>
  stepFileKey: string
  /** World transform, in the convention every worker shares (see `mate-solver.ts`). */
  transform: Transform3D
  partType?: BomNodeDraft['partType']
  material?: string
}

export interface WorldPlacementResult {
  placements: Array<WorldPlacement>
  /**
   * Why the placements may not describe the design as it stands: an assembly
   * with geometry below it and no plan, or one whose plan predates a change
   * to its parts. A check that depends on positions must not pass over these.
   */
  issues: Array<string>
}

const ORIGIN: RigidTransform = {
  rotation: IDENTITY,
  translation: { x: 0, y: 0, z: 0 },
}

/**
 * `parent ∘ child`: the transform that applies `child` first and `parent`
 * second. A point p maps to Rp·(Rc·p + tc) + tp, so the rotation is Rp·Rc
 * and the translation is Rp·tc + tp.
 */
export function composeRigid(
  parent: RigidTransform,
  child: RigidTransform,
): RigidTransform {
  const moved = applyRotation(parent.rotation, child.translation)
  return {
    rotation: multiply(parent.rotation, child.rotation),
    translation: {
      x: moved.x + parent.translation.x,
      y: moved.y + parent.translation.y,
      z: moved.z + parent.translation.z,
    },
  }
}

export function findBomNode(
  root: BomNodeDraft,
  tempId: string,
): BomNodeDraft | undefined {
  if (root.tempId === tempId) return root
  for (const child of root.children) {
    const found = findBomNode(child, tempId)
    if (found) return found
  }
  return undefined
}

/** The material a part is made of, from the BOM line or its process settings. */
export function nodeMaterial(node: BomNodeDraft): string | undefined {
  const constraints = node.manufacturingConstraints
  return (
    node.material ??
    constraints?.fdm?.material ??
    constraints?.laserCut?.material ??
    constraints?.cnc?.material
  )
}

interface StoredPlacement {
  tempId: string
  instance: number
  transform: Transform3D
}

function finite(value: unknown): number {
  return typeof value === 'number' && Number.isFinite(value) ? value : 0
}

function readVec(value: unknown): Vec3 {
  const v = (value ?? {}) as Partial<Vec3>
  return { x: finite(v.x), y: finite(v.y), z: finite(v.z) }
}

/** The placements of a stored `AssemblyPlan`, or null when it does not parse. */
function readPlan(json: string | undefined): Array<StoredPlacement> | null {
  if (!json) return null
  let parsed: unknown
  try {
    parsed = JSON.parse(json)
  } catch {
    return null
  }
  const placements = (parsed as { placements?: unknown } | null)?.placements
  if (!Array.isArray(placements)) return null
  const out: Array<StoredPlacement> = []
  for (const entry of placements) {
    if (!entry || typeof entry !== 'object') continue
    const p = entry as Record<string, unknown>
    if (typeof p.tempId !== 'string') continue
    const transform = (p.transform ?? {}) as Record<string, unknown>
    out.push({
      tempId: p.tempId,
      instance:
        typeof p.instance === 'number' && p.instance >= 1 ? p.instance : 1,
      transform: {
        translation: readVec(transform.translation),
        rotation: readVec(transform.rotation),
      },
    })
  }
  return out
}

function hasGeometryBelow(node: BomNodeDraft): boolean {
  return node.children.some(
    (child) => !!child.cadGeneration?.stepFileKey || hasGeometryBelow(child),
  )
}

/**
 * Flatten the assembly tree under `root` to world coordinates.
 *
 * A node with its own part geometry is a leaf here whatever its children —
 * a part cut from stock, or a circuit board whose BOM lines are the parts
 * soldered to it, is one body. Everything else with children is an assembly
 * and is recursed into through its stored plan.
 */
export function flattenWorldPlacements(
  root: BomNodeDraft,
): WorldPlacementResult {
  const placements: Array<WorldPlacement> = []
  const issues: Array<string> = []

  const walk = (
    node: BomNodeDraft,
    world: RigidTransform,
    path: string,
    ancestors: Array<string>,
  ) => {
    const stepFileKey = node.cadGeneration?.stepFileKey
    if (stepFileKey) {
      placements.push({
        tempId: node.tempId,
        name: node.name,
        instanceId: node.tempId,
        instancePath: path,
        ancestorTempIds: ancestors,
        stepFileKey,
        transform: toTransform3D(world),
        partType: node.partType,
        material: nodeMaterial(node),
      })
      return
    }
    if (!isAssemblyNode(node) || !hasGeometryBelow(node)) return

    const composition = node.assemblyComposition
    const plan = readPlan(composition?.assemblyPlan)
    if (!plan) {
      issues.push(
        `Assembly "${node.name}" has parts with geometry but no placement plan, so they cannot be positioned.`,
      )
      return
    }
    if (
      composition?.status !== 'complete' &&
      composition?.status !== 'code_only'
    ) {
      issues.push(
        `Assembly "${node.name}" has not been recomposed since its parts changed (status ${composition?.status ?? 'unknown'}); its placements may be out of date.`,
      )
    }

    const below = [...ancestors, node.tempId]
    for (const placement of plan) {
      const child = node.children.find((c) => c.tempId === placement.tempId)
      if (!child) continue
      walk(
        child,
        composeRigid(world, toRigid(placement.transform)),
        `${path}/${child.name}#${placement.instance}`,
        below,
      )
    }
  }

  walk(root, ORIGIN, root.name, [])

  // Instances of one part share a tempId; give each a distinct id.
  const total = new Map<string, number>()
  for (const p of placements)
    total.set(p.tempId, (total.get(p.tempId) ?? 0) + 1)
  const seen = new Map<string, number>()
  for (const p of placements) {
    if ((total.get(p.tempId) ?? 0) < 2) continue
    const n = (seen.get(p.tempId) ?? 0) + 1
    seen.set(p.tempId, n)
    p.instanceId = `${p.tempId}@${n}`
  }

  return { placements, issues }
}

/** An interface frame of a part, in the part's own coordinates. */
export function partInterfaceFrame(
  node: BomNodeDraft,
  interfaceId: string,
): Frame | null {
  const frame = node.cadGeneration?.interfaceFrames?.find(
    (f) => f.id === interfaceId,
  )
  if (!frame) return null
  return { origin: frame.origin, axis: frame.axis, xAxis: frame.xAxis ?? null }
}

/**
 * An interface frame of a placed part instance, in world coordinates: the
 * part's own frame moved by the instance's world transform. Null when the
 * part declares no such frame.
 */
export function worldInterfaceFrame(
  root: BomNodeDraft,
  placement: Pick<WorldPlacement, 'tempId' | 'transform'>,
  interfaceId: string,
): Frame | null {
  const node = findBomNode(root, placement.tempId)
  const frame = node ? partInterfaceFrame(node, interfaceId) : null
  return frame ? placeFrame(toRigid(placement.transform), frame) : null
}
