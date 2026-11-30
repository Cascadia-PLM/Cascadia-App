// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Cascadia PLM LLC

/**
 * What the server and the viewer both have to agree on about an assembly
 * step block: which parts it names, and where an arriving part starts.
 *
 * Pure arithmetic on the stored shape — no three.js, no database — so the
 * endpoint that resolves models and the canvas that draws them read one
 * definition instead of two that drift.
 */

import type {
  AssemblyStepPart,
  AssemblyStepVec3,
  StepContent,
} from './types/work-instruction-content'

/** One part's current viewable model, as the resolve-models endpoints report it. */
export interface ResolvedAssemblyModel {
  /** Vault file id; fetch it from `/api/v1/files/{fileId}/download`. */
  fileId: string
  fileName: string
  /** Lower-case extension without the dot: `glb`, `gltf`, `stl` or `obj`. */
  fileType: string
}

/**
 * `partId` → model for every part an instruction's assembly blocks name.
 * `null` means the part has no model the caller can be shown: it has none, it
 * is gone, or it sits somewhere the caller may not read.
 */
export type ResolvedAssemblyModels = Record<
  string,
  ResolvedAssemblyModel | null
>

/** Every distinct part id named by an assembly block in these steps. */
export function collectAssemblyPartIds(
  steps: ReadonlyArray<{ content: unknown }>,
): Array<string> {
  const ids = new Set<string>()
  for (const step of steps) {
    const content = step.content as Partial<StepContent> | null | undefined
    for (const block of content?.blocks ?? []) {
      if (block.type !== 'assembly') continue
      for (const part of block.assembly?.parts ?? []) {
        if (part.partId) ids.add(part.partId)
      }
    }
  }
  return [...ids]
}

/** True when any of these steps carries an assembly block with parts in it. */
export function hasAssemblyBlocks(
  steps: ReadonlyArray<{ content: unknown }>,
): boolean {
  return collectAssemblyPartIds(steps).length > 0
}

/**
 * `v` scaled to length one, or null when it has no direction to speak of.
 * Stored approach vectors are meant to be unit already; a hand-edited or
 * generated one that is not must not change how far the part travels.
 */
export function normalizeVec3(v: AssemblyStepVec3): AssemblyStepVec3 | null {
  const length = Math.hypot(v.x, v.y, v.z)
  if (!Number.isFinite(length) || length < 1e-9) return null
  return { x: v.x / length, y: v.y / length, z: v.z / length }
}

/**
 * The offset from a part's final position to where it starts, in mm and in
 * the assembly's frame: `distance` back along `approach`. Null for a part
 * that does not travel — an installed one, or an adding one with no approach
 * or no distance, which simply appears.
 */
export function approachStartOffset(
  part: Pick<AssemblyStepPart, 'role' | 'approach' | 'distance'>,
): AssemblyStepVec3 | null {
  if (part.role !== 'adding' || !part.approach) return null
  const distance = part.distance ?? 0
  if (!(distance > 0)) return null
  const direction = normalizeVec3(part.approach)
  if (!direction) return null
  return {
    x: -direction.x * distance,
    y: -direction.y * distance,
    z: -direction.z * distance,
  }
}
