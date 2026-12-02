// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Cascadia PLM LLC

/**
 * Turn the planner's answer into placements.
 *
 * The planner describes each child instance either outright (`fixed`: here is
 * its transform) or relationally (`mate`: this interface of mine meets that
 * interface of a part already placed). This module resolves the relational
 * ones with the mate solver, in dependency order, and reports — rather than
 * guesses — whatever it cannot resolve: an interface with no frame, a mate to
 * a part that is never placed, a cycle.
 *
 * Nothing here calls a model or a worker; it is arithmetic over the plan.
 */

import { placeFrame, solveMate, toRigid, toTransform3D } from './mate-solver'
import type { Frame, RigidTransform, Vec3 } from './mate-solver'
import type { AssemblyChildPlacement, AssemblyPlan, Transform3D } from './types'

/** What the resolver knows about one child of the assembly. */
export interface ResolverChild {
  tempId: string
  name: string
  stepFileKey: string
  /** How many of this child the assembly holds. */
  quantity: number
  /** Interface frames in the child's own coordinates, by interface id. */
  frames: Map<string, Frame>
}

/** One instance as the planner wrote it, before resolution. */
export type RawPlacement =
  | {
      /** Deliberately not placed: listed under the assembly, not part of it. */
      mode: 'omit'
      tempId: string
      instance: number
      reason: string
    }
  | {
      mode: 'fixed'
      tempId: string
      instance: number
      transform: Transform3D
    }
  | {
      mode: 'mate'
      tempId: string
      instance: number
      interfaceId: string
      to: { tempId: string; instance: number; interfaceId: string }
      facing: 'opposed' | 'aligned'
      twistDeg: number
      gapMm: number
      /** Extra shift in assembly coordinates, applied after the mate. */
      offset: Vec3
    }

const ZERO: Vec3 = { x: 0, y: 0, z: 0 }
const IDENTITY_TRANSFORM: Transform3D = { translation: ZERO, rotation: ZERO }

function finite(value: unknown, fallback = 0): number {
  return typeof value === 'number' && Number.isFinite(value) ? value : fallback
}

function vec(value: unknown): Vec3 {
  const v = (value ?? {}) as Partial<Vec3>
  return { x: finite(v.x), y: finite(v.y), z: finite(v.z) }
}

function instanceNumber(value: unknown): number {
  const n = Math.round(finite(value, 1))
  return n >= 1 ? n : 1
}

/**
 * Read the planner's JSON into raw placements, tolerating the shapes a model
 * actually produces: a missing `mode` is inferred from which fields are
 * present, and the legacy format (a bare `transform`) reads as `fixed`.
 */
export function parseRawPlacements(placements: unknown): Array<RawPlacement> {
  if (!Array.isArray(placements)) return []
  const out: Array<RawPlacement> = []
  for (const entry of placements) {
    if (!entry || typeof entry !== 'object') continue
    const p = entry as Record<string, unknown>
    if (typeof p.tempId !== 'string') continue
    const instance = instanceNumber(p.instance)
    if (p.mode === 'omit') {
      out.push({
        mode: 'omit',
        tempId: p.tempId,
        instance,
        reason: typeof p.reason === 'string' ? p.reason : '',
      })
      continue
    }
    const to = p.to as Record<string, unknown> | undefined
    const isMate =
      (p.mode === 'mate' || (p.mode === undefined && to !== undefined)) &&
      typeof p.interfaceId === 'string' &&
      !!to &&
      typeof to.tempId === 'string' &&
      typeof to.interfaceId === 'string'

    if (isMate) {
      out.push({
        mode: 'mate',
        tempId: p.tempId,
        instance,
        interfaceId: p.interfaceId as string,
        to: {
          tempId: to.tempId as string,
          instance: instanceNumber(to.instance),
          interfaceId: to.interfaceId as string,
        },
        facing: p.facing === 'aligned' ? 'aligned' : 'opposed',
        twistDeg: finite(p.twistDeg),
        gapMm: finite(p.gapMm),
        offset: vec(p.offset),
      })
      continue
    }

    const transform = (p.transform ?? {}) as Partial<Transform3D>
    out.push({
      mode: 'fixed',
      tempId: p.tempId,
      instance,
      transform: {
        translation: vec(transform.translation),
        rotation: vec(transform.rotation),
      },
    })
  }
  return out
}

const key = (tempId: string, instance: number) => `${tempId}#${instance}`

/**
 * Resolve raw placements against the children's interface frames.
 *
 * Always returns a plan: an instance that cannot be resolved is left at the
 * identity transform and named in `resolutionIssues`, so the caller can show
 * the planner exactly what to fix instead of failing the whole assembly.
 */
export function resolveAssemblyPlan(
  assemblyTempId: string,
  reasoning: string,
  raw: Array<RawPlacement>,
  children: Array<ResolverChild>,
): AssemblyPlan {
  const childById = new Map(children.map((c) => [c.tempId, c]))
  const issues: Array<string> = []

  // Drop placements for unknown children and repeated (tempId, instance).
  const wanted: Array<RawPlacement> = []
  const seen = new Set<string>()
  for (const placement of raw) {
    const child = childById.get(placement.tempId)
    if (!child) {
      issues.push(
        `A placement names tempId "${placement.tempId}", which is not a child of this assembly — dropped.`,
      )
      continue
    }
    const id = key(placement.tempId, placement.instance)
    if (seen.has(id)) {
      issues.push(
        `"${child.name}" instance ${placement.instance} is placed more than once — kept the first.`,
      )
      continue
    }
    seen.add(id)
    wanted.push(placement)
  }

  // An omitted child accounts for all of its instances and is not rendered.
  const omitted = new Map<string, string>()
  for (const placement of wanted) {
    if (placement.mode === 'omit' && !omitted.has(placement.tempId)) {
      omitted.set(placement.tempId, placement.reason)
    }
  }

  const resolved = new Map<string, RigidTransform>()
  const sources = new Map<string, AssemblyChildPlacement['source']>()

  for (const placement of wanted) {
    if (placement.mode === 'fixed') {
      resolved.set(
        key(placement.tempId, placement.instance),
        toRigid(placement.transform),
      )
      sources.set(key(placement.tempId, placement.instance), { kind: 'fixed' })
    }
  }

  // Mates resolve once the part they attach to has a pose. Repeat until a
  // pass makes no progress; whatever is left is a cycle or a dead reference.
  let pending = wanted.filter(
    (p): p is Extract<RawPlacement, { mode: 'mate' }> => p.mode === 'mate',
  )
  while (pending.length > 0) {
    const next: typeof pending = []
    let progressed = false

    for (const placement of pending) {
      const id = key(placement.tempId, placement.instance)
      const child = childById.get(placement.tempId)
      const anchorChild = childById.get(placement.to.tempId)
      if (!child) continue
      const label = `"${child.name}" instance ${placement.instance}`

      if (!anchorChild) {
        issues.push(
          `${label} mates to tempId "${placement.to.tempId}", which is not a child of this assembly — left at the origin.`,
        )
        progressed = true
        continue
      }
      const childFrame = child.frames.get(placement.interfaceId)
      const anchorLocal = anchorChild.frames.get(placement.to.interfaceId)
      if (!childFrame || !anchorLocal) {
        const missing = !childFrame
          ? `"${child.name}" has no frame for interface "${placement.interfaceId}"`
          : `"${anchorChild.name}" has no frame for interface "${placement.to.interfaceId}"`
        issues.push(
          `${label}: ${missing} — use one of the listed interface ids, or place it with mode "fixed". Left at the origin.`,
        )
        progressed = true
        continue
      }

      const anchorPose = resolved.get(
        key(placement.to.tempId, placement.to.instance),
      )
      if (!anchorPose) {
        next.push(placement)
        continue
      }

      const solved = solveMate(
        placeFrame(anchorPose, anchorLocal),
        childFrame,
        {
          facing: placement.facing,
          twistDeg: placement.twistDeg,
          gapMm: placement.gapMm,
        },
      )
      if (!solved) {
        issues.push(
          `${label}: the mate could not be solved (a degenerate interface axis) — left at the origin.`,
        )
        progressed = true
        continue
      }
      solved.translation = {
        x: solved.translation.x + placement.offset.x,
        y: solved.translation.y + placement.offset.y,
        z: solved.translation.z + placement.offset.z,
      }
      resolved.set(id, solved)
      sources.set(id, {
        kind: 'mate',
        interfaceId: placement.interfaceId,
        toTempId: placement.to.tempId,
        toInstance: placement.to.instance,
        toInterfaceId: placement.to.interfaceId,
        facing: placement.facing,
        twistDeg: placement.twistDeg,
        gapMm: placement.gapMm,
      })
      progressed = true
    }

    if (!progressed) {
      for (const placement of next) {
        const child = childById.get(placement.tempId)
        const anchor = childById.get(placement.to.tempId)
        issues.push(
          `"${child?.name ?? placement.tempId}" instance ${placement.instance} mates to "${anchor?.name ?? placement.to.tempId}" instance ${placement.to.instance}, which is never placed (or the mates form a cycle) — left at the origin. Give one part of every chain a "fixed" placement.`,
        )
      }
      break
    }
    pending = next
  }

  // Every instance the BOM calls for should be placed exactly once.
  for (const child of children) {
    if (omitted.has(child.tempId)) continue
    const placedCount = wanted.filter((p) => p.tempId === child.tempId).length
    if (placedCount === 0) {
      issues.push(
        `"${child.name}" (${child.tempId}) has no placement — every child must be placed.`,
      )
    } else if (placedCount < child.quantity) {
      issues.push(
        `"${child.name}" has quantity ${child.quantity} but only ${placedCount} placement(s) — add one placement per instance (instance 1..${child.quantity}).`,
      )
    } else if (placedCount > child.quantity) {
      issues.push(
        `"${child.name}" has quantity ${child.quantity} but ${placedCount} placements.`,
      )
    }
  }

  const rendered = wanted.filter(
    (placement) => placement.mode !== 'omit' && !omitted.has(placement.tempId),
  )
  const placements: Array<AssemblyChildPlacement> = rendered.map(
    (placement) => {
      const child = childById.get(placement.tempId)!
      const id = key(placement.tempId, placement.instance)
      const pose = resolved.get(id)
      return {
        tempId: placement.tempId,
        partName: child.name,
        stepFileKey: child.stepFileKey,
        transform: pose ? toTransform3D(pose) : IDENTITY_TRANSFORM,
        quantity: 1,
        instance: placement.instance,
        instanceLabel:
          child.quantity > 1 ? `#${placement.instance}` : undefined,
        source: sources.get(id) ?? { kind: 'fixed' },
      }
    },
  )

  return {
    assemblyTempId,
    reasoning,
    placements,
    resolutionIssues: issues.length > 0 ? issues : undefined,
    omitted:
      omitted.size > 0
        ? [...omitted].map(([tempId, reason]) => ({
            tempId,
            partName: childById.get(tempId)?.name ?? tempId,
            reason,
          }))
        : undefined,
  }
}
