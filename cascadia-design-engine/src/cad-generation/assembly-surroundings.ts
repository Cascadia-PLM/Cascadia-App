// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Cascadia PLM LLC

/**
 * Assembly Surroundings
 *
 * Where things are, said in words the planner can use.
 *
 * A planner placing a sub-assembly is shown that sub-assembly's bounding box
 * and whatever frames it exposes — which is enough to bolt a gearbox to a
 * plate and nothing like enough to hang padding on a roll cage: the cage is
 * one box 1.5 m long, and the roof bar the padding goes on is somewhere
 * inside it. `describeContents` lists what a composed sub-assembly holds and
 * where each piece ended up, in that sub-assembly's own coordinates.
 *
 * `describeSurroundings` is the same list for a whole assembly as planned so
 * far, in the assembly's coordinates. It is what a *deferred group* is
 * planned against: a grouping whose members mount to parts outside it —
 * wheels that go on two different axles, a seat and pedals that bolt to the
 * frame — cannot be composed on its own, because nothing in it says where
 * anything goes. It is composed after its siblings instead, with them in
 * view, in its parent's coordinates, and then dropped in without being moved.
 *
 * Pure, and free of server imports.
 */

import { applyRigid, placeFrame, toRigid } from './mate-solver'
import type { Frame, RigidTransform } from './mate-solver'
import type { AssemblyPlan, BoundingBox3D } from './types'
import type { BomNodeDraft } from '@/design-engine/types'
import { nodeBoundingBox } from '@/design-engine/bom-structure'
import {
  composeRigid,
  flattenWorldPlacements,
} from '@/design-engine/simulation/world-placements'

/** One placed piece: what it is and the box it occupies. */
export interface Landmark {
  /** The piece, and the sub-assembly it belongs to when there is one. */
  name: string
  box: BoundingBox3D
}

export interface Surroundings {
  landmarks: Array<Landmark>
  /** Interface frames of the placed pieces, in the same coordinates. */
  frames: Array<{ owner: string; id: string } & Frame>
  /** How many landmarks were left out to keep the list readable. */
  omitted: number
}

/** More than this and the list stops being read; the largest are kept. */
const MAX_LANDMARKS = 120

/** The axis-aligned box a box occupies after a rigid move. */
export function transformBox(
  box: BoundingBox3D,
  rigid: RigidTransform,
): BoundingBox3D {
  const out = {
    minX: Infinity,
    minY: Infinity,
    minZ: Infinity,
    maxX: -Infinity,
    maxY: -Infinity,
    maxZ: -Infinity,
  }
  for (const x of [box.minX, box.maxX]) {
    for (const y of [box.minY, box.maxY]) {
      for (const z of [box.minZ, box.maxZ]) {
        const p = applyRigid(rigid, { x, y, z })
        out.minX = Math.min(out.minX, p.x)
        out.minY = Math.min(out.minY, p.y)
        out.minZ = Math.min(out.minZ, p.z)
        out.maxX = Math.max(out.maxX, p.x)
        out.maxY = Math.max(out.maxY, p.y)
        out.maxZ = Math.max(out.maxZ, p.z)
      }
    }
  }
  return out
}

const volume = (box: BoundingBox3D) =>
  (box.maxX - box.minX) * (box.maxY - box.minY) * (box.maxZ - box.minZ)

function findNode(root: BomNodeDraft, tempId: string): BomNodeDraft | null {
  if (root.tempId === tempId) return root
  for (const child of root.children) {
    const found = findNode(child, tempId)
    if (found) return found
  }
  return null
}

/**
 * Every piece of geometry at or under `node`, moved by `outer`. A leaf is one
 * landmark; a composed sub-assembly is one per part it holds, however deep.
 */
function landmarksOf(
  node: BomNodeDraft,
  outer: RigidTransform,
  label: string,
): Array<Landmark> {
  if (node.cadGeneration?.stepFileKey) {
    const box = nodeBoundingBox(node)
    return box ? [{ name: label, box: transformBox(box, outer) }] : []
  }
  const placements = flattenWorldPlacements(node).placements
  // Instance numbers only where a part repeats: "#1" on a one-off is noise.
  const totals = new Map<string, number>()
  for (const placed of placements) {
    totals.set(placed.tempId, (totals.get(placed.tempId) ?? 0) + 1)
  }
  const out: Array<Landmark> = []
  const seen = new Map<string, number>()
  for (const placed of placements) {
    const part = findNode(node, placed.tempId)
    const box = part ? nodeBoundingBox(part) : undefined
    if (!box) continue
    const n = (seen.get(placed.tempId) ?? 0) + 1
    seen.set(placed.tempId, n)
    const repeats = (totals.get(placed.tempId) ?? 0) > 1
    out.push({
      name: `${placed.name}${repeats ? ` #${n}` : ''}${label ? ` (in ${label})` : ''}`,
      box: transformBox(box, composeRigid(outer, toRigid(placed.transform))),
    })
  }
  return out
}

function capped(landmarks: Array<Landmark>): {
  landmarks: Array<Landmark>
  omitted: number
} {
  if (landmarks.length <= MAX_LANDMARKS) return { landmarks, omitted: 0 }
  const keep = new Set(
    [...landmarks]
      .sort((a, b) => volume(b.box) - volume(a.box))
      .slice(0, MAX_LANDMARKS),
  )
  return {
    landmarks: landmarks.filter((l) => keep.has(l)),
    omitted: landmarks.length - MAX_LANDMARKS,
  }
}

const IDENTITY_RIGID = toRigid({
  translation: { x: 0, y: 0, z: 0 },
  rotation: { x: 0, y: 0, z: 0 },
})

/**
 * What a composed sub-assembly holds, in its own coordinates. Empty for a
 * single part, whose bounding box already says all there is.
 */
export function describeContents(node: BomNodeDraft): {
  landmarks: Array<Landmark>
  omitted: number
} {
  if (node.cadGeneration?.stepFileKey) return { landmarks: [], omitted: 0 }
  return capped(landmarksOf(node, IDENTITY_RIGID, ''))
}

/**
 * Everything `plan` places, in the coordinates of the assembly it plans.
 * `assembly` is that assembly's BOM node.
 */
export function describeSurroundings(
  assembly: BomNodeDraft,
  plan: AssemblyPlan,
): Surroundings {
  const landmarks: Array<Landmark> = []
  const frames: Surroundings['frames'] = []
  const instances = new Map<string, number>()
  for (const placement of plan.placements) {
    const child = assembly.children.find((c) => c.tempId === placement.tempId)
    if (!child) continue
    const total = plan.placements.filter(
      (p) => p.tempId === placement.tempId,
    ).length
    const n = (instances.get(child.tempId) ?? 0) + 1
    instances.set(child.tempId, n)
    const owner = total > 1 ? `${child.name} #${n}` : child.name
    const rigid = toRigid(placement.transform)
    landmarks.push(
      ...landmarksOf(
        child,
        rigid,
        child.cadGeneration?.stepFileKey ? owner : child.name,
      ),
    )
    const childFrames =
      child.cadGeneration?.interfaceFrames ??
      child.assemblyComposition?.exposedFrames ??
      []
    for (const frame of childFrames) {
      frames.push({
        owner,
        id: frame.id,
        ...placeFrame(rigid, {
          origin: frame.origin,
          axis: frame.axis,
          xAxis: frame.xAxis ?? null,
        }),
      })
    }
  }
  return { ...capped(landmarks), frames }
}
