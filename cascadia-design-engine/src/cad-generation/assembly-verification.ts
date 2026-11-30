// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Cascadia PLM LLC

/**
 * What is wrong with an assembly plan, in words the planner can act on.
 *
 * A plan is checked two ways before it is rendered: the resolver reports what
 * it could not turn into a placement, and the worker — which has the real
 * solids — reports what collides and where everything landed. This module
 * turns both into findings for a revision round, scores a plan so the best
 * of several can be kept, and carries a composed assembly's unconsumed
 * interface frames up to its parent.
 */

import { placeFrame, toRigid } from './mate-solver'
import type { AssemblyChildData } from './assembly-planner'
import type { AssemblyCheckResult } from './assembly-render'
import type { Frame } from './mate-solver'
import type { AssemblyPlan, BoundingBox3D } from './types'
import type { AssemblyInterference } from '@/jobs/definitions/assembly-composition/types'

/** Revision rounds after the first plan. Each is one model call and one check. */
export const MAX_PLAN_REVISIONS = 2

/** A part further than this from every other part is reported as floating. */
const FLOATING_GAP_MM = 1.5
/** Frames a composed assembly offers its parent, at most. */
const MAX_EXPOSED_FRAMES = 40

export interface PlanVerification {
  /** Lower is better; used only to choose between candidate plans. */
  score: number
  /** Problems worth a revision round, most serious first. */
  findings: Array<string>
  interferences: Array<AssemblyInterference>
  interferenceVolumeMm3: number
  /** False when no worker check ran (no item or branch to run it against). */
  checked: boolean
  revisions: number
}

const round = (value: number, places = 1) =>
  Math.round(value * 10 ** places) / 10 ** places

function boxText(box: BoundingBox3D): string {
  return `x ${round(box.minX)}..${round(box.maxX)}, y ${round(box.minY)}..${round(box.maxY)}, z ${round(box.minZ)}..${round(box.maxZ)}`
}

/** Gap between two boxes: 0 when they touch or overlap. */
function boxGap(a: BoundingBox3D, b: BoundingBox3D): number {
  const dx = Math.max(0, a.minX - b.maxX, b.minX - a.maxX)
  const dy = Math.max(0, a.minY - b.maxY, b.minY - a.maxY)
  const dz = Math.max(0, a.minZ - b.maxZ, b.minZ - a.maxZ)
  return Math.sqrt(dx * dx + dy * dy + dz * dz)
}

export function summarizeVerification(
  plan: AssemblyPlan,
  check: AssemblyCheckResult | null,
  /**
   * Children that an interface mapping ties to another child with geometry
   * in this same assembly. Only these are expected to touch something here:
   * a grouping assembly — four feet, a pair of end stops — holds parts that
   * each mount to something in a sibling assembly, and reporting them as
   * "floating" bought revision rounds that could not fix anything.
   */
  expectedConnected?: ReadonlySet<string>,
): PlanVerification {
  const findings: Array<string> = [...(plan.resolutionIssues ?? [])]
  const interferences = check?.interferences ?? []
  const interferenceVolumeMm3 = interferences.reduce(
    (sum, item) => sum + item.volumeMm3,
    0,
  )

  for (const item of interferences.slice(0, 8)) {
    const where = item.boundingBox
      ? ` in the region ${boxText(item.boundingBox)}`
      : ''
    findings.push(
      `"${item.aName}" and "${item.bName}" overlap by ${round(item.volumeMm3)} mm³ (${round(item.fractionOfSmaller * 100)}% of the smaller part)${where}. Parts may touch but not pass through each other — move one, flip a mate's facing, or add a gap.`,
    )
  }
  if (interferences.length > 8) {
    findings.push(`…and ${interferences.length - 8} more overlapping pair(s).`)
  }

  // A part that touches nothing is almost always a wrong mate or a guessed
  // transform: assemblies are connected.
  let floating = 0
  const placed = check?.placedParts ?? []
  if (placed.length > 1) {
    for (const part of placed) {
      if (expectedConnected && !expectedConnected.has(part.tempId)) continue
      let nearest = Infinity
      for (const other of placed) {
        if (other === part) continue
        nearest = Math.min(nearest, boxGap(part.boundingBox, other.boundingBox))
      }
      if (nearest > FLOATING_GAP_MM) {
        floating++
        findings.push(
          `"${part.partName}" (now at ${boxText(part.boundingBox)}) is ${round(nearest)} mm from the nearest other part — it is not attached to anything. Mate it to the part it mounts on.`,
        )
      }
    }
  }

  const unresolved = plan.resolutionIssues?.length ?? 0
  return {
    // Unresolved placements dominate, then floating parts, then overlap.
    score: unresolved * 1e9 + floating * 1e6 + interferenceVolumeMm3,
    findings,
    interferences,
    interferenceVolumeMm3,
    checked: check !== null,
    revisions: 0,
  }
}

/**
 * The plan back in the shape the planner writes, so a revision edits what it
 * said rather than re-deriving it from prose.
 */
export function planToPlannerJson(plan: AssemblyPlan): string {
  return JSON.stringify(
    {
      reasoning: plan.reasoning,
      placements: [
        ...(plan.omitted ?? []).map((o) => ({
          tempId: o.tempId,
          mode: 'omit',
          reason: o.reason,
        })),
        ...plan.placements.map((p) =>
          p.source?.kind === 'mate'
            ? {
                tempId: p.tempId,
                instance: p.instance ?? 1,
                mode: 'mate',
                interfaceId: p.source.interfaceId,
                to: {
                  tempId: p.source.toTempId,
                  instance: p.source.toInstance,
                  interfaceId: p.source.toInterfaceId,
                },
                facing: p.source.facing,
                twistDeg: p.source.twistDeg,
                gapMm: p.source.gapMm,
                resolvedTransform: p.transform,
              }
            : {
                tempId: p.tempId,
                instance: p.instance ?? 1,
                mode: 'fixed',
                transform: p.transform,
              },
        ),
      ],
    },
    null,
    1,
  )
}

/**
 * The frames a composed assembly offers its parent: each child frame, moved
 * to where the child was placed, except the ones this assembly's own mates
 * used up. Ids are `<child name>/<interface id>` (with `#n` for instances
 * past the first) so the parent's planner can tell them apart.
 */
export function computeExposedFrames(
  plan: AssemblyPlan,
  childData: Array<AssemblyChildData>,
): Array<{ id: string } & Frame> {
  const childById = new Map(childData.map((c) => [c.tempId, c]))
  const consumed = new Set<string>()
  const mark = (tempId: string, instance: number, interfaceId: string) =>
    consumed.add(`${tempId}#${instance}/${interfaceId}`)
  for (const p of plan.placements) {
    if (p.source?.kind !== 'mate') continue
    mark(p.tempId, p.instance ?? 1, p.source.interfaceId)
    mark(p.source.toTempId, p.source.toInstance, p.source.toInterfaceId)
  }

  const out: Array<{ id: string } & Frame> = []
  for (const p of plan.placements) {
    const child = childById.get(p.tempId)
    if (!child?.frames) continue
    const instance = p.instance ?? 1
    const pose = toRigid(p.transform)
    for (const frame of child.frames) {
      if (consumed.has(`${p.tempId}#${instance}/${frame.id}`)) continue
      const placed = placeFrame(pose, frame)
      out.push({
        id: `${child.name}${instance > 1 ? `#${instance}` : ''}/${frame.id}`,
        origin: placed.origin,
        axis: placed.axis,
        xAxis: placed.xAxis ?? null,
      })
      if (out.length >= MAX_EXPOSED_FRAMES) return out
    }
  }
  return out
}
