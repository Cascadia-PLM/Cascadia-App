// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Cascadia PLM LLC

import {
  parseRawPlacements,
  resolveAssemblyPlan,
} from './assembly-plan-resolver'
import { applyRigid, placeFrame, toRigid } from './mate-solver'
import type { ResolverChild } from './assembly-plan-resolver'
import type { Frame } from './mate-solver'

const frame = (
  origin: [number, number, number],
  axis: [number, number, number],
): Frame => ({
  origin: { x: origin[0], y: origin[1], z: origin[2] },
  axis: { x: axis[0], y: axis[1], z: axis[2] },
})

function child(
  tempId: string,
  frames: Record<string, Frame>,
  quantity = 1,
): ResolverChild {
  return {
    tempId,
    name: `Part ${tempId}`,
    stepFileKey: `vault-${tempId}`,
    quantity,
    frames: new Map(Object.entries(frames)),
  }
}

// A plate lying on Z=0, 4 thick; a post that stands on it; a cap on the post.
const plate = child('plate', { top: frame([0, 0, 4], [0, 0, 1]) })
const post = child('post', {
  foot: frame([0, 0, 0], [0, 0, -1]),
  head: frame([0, 0, 30], [0, 0, 1]),
})
const cap = child('cap', { seat: frame([0, 0, 0], [0, 0, -1]) })

const fixed = (tempId: string) => ({
  tempId,
  instance: 1,
  mode: 'fixed',
  transform: {
    translation: { x: 0, y: 0, z: 0 },
    rotation: { x: 0, y: 0, z: 0 },
  },
})
const mate = (
  tempId: string,
  interfaceId: string,
  toTempId: string,
  toInterfaceId: string,
  extra: Record<string, unknown> = {},
) => ({
  tempId,
  instance: 1,
  mode: 'mate',
  interfaceId,
  to: { tempId: toTempId, instance: 1, interfaceId: toInterfaceId },
  ...extra,
})

function resolve(placements: Array<unknown>, children: Array<ResolverChild>) {
  return resolveAssemblyPlan(
    'asm',
    '',
    parseRawPlacements(placements),
    children,
  )
}

describe('resolveAssemblyPlan', () => {
  it('resolves a chain of mates regardless of the order they were written in', () => {
    // cap → post → plate, listed leaf-first: the cap cannot resolve until the
    // post has, and the post until the plate has.
    const plan = resolve(
      [
        mate('cap', 'seat', 'post', 'head'),
        mate('post', 'foot', 'plate', 'top'),
        fixed('plate'),
      ],
      [plate, post, cap],
    )
    expect(plan.resolutionIssues).toBeUndefined()

    const pose = (tempId: string) =>
      toRigid(plan.placements.find((p) => p.tempId === tempId)!.transform)
    // The post's foot sits on the plate's top face, the cap on the post's head.
    expect(
      placeFrame(pose('post'), post.frames.get('foot')!).origin.z,
    ).toBeCloseTo(4)
    expect(
      placeFrame(pose('cap'), cap.frames.get('seat')!).origin.z,
    ).toBeCloseTo(34)
    expect(
      plan.placements.find((p) => p.tempId === 'cap')!.source,
    ).toMatchObject({
      kind: 'mate',
      toTempId: 'post',
    })
  })

  it('applies an offset after the mate, so pattern instances land on their own positions', () => {
    const screw = child('screw', { tip: frame([0, 0, 0], [0, 0, -1]) }, 2)
    const plan = resolve(
      [
        fixed('plate'),
        {
          ...mate('screw', 'tip', 'plate', 'top', {
            offset: { x: 10, y: 0, z: 0 },
          }),
          instance: 1,
        },
        {
          ...mate('screw', 'tip', 'plate', 'top', {
            offset: { x: -10, y: 0, z: 0 },
          }),
          instance: 2,
        },
      ],
      [plate, screw],
    )
    expect(plan.resolutionIssues).toBeUndefined()
    const xs = plan.placements
      .filter((p) => p.tempId === 'screw')
      .map((p) => applyRigid(toRigid(p.transform), { x: 0, y: 0, z: 0 }).x)
    expect(xs.map((x) => Math.round(x))).toEqual([10, -10])
    expect(
      plan.placements
        .filter((p) => p.tempId === 'screw')
        .map((p) => p.instanceLabel),
    ).toEqual(['#1', '#2'])
  })

  it('names what it could not resolve instead of guessing', () => {
    const plan = resolve(
      [
        fixed('plate'),
        mate('post', 'no_such_interface', 'plate', 'top'),
        mate('ghost', 'x', 'plate', 'top'),
      ],
      [plate, post, cap],
    )
    const issues = plan.resolutionIssues ?? []
    // A bad interface id, an unknown child, and a child never placed at all.
    expect(issues.some((i) => i.includes('no_such_interface'))).toBe(true)
    expect(issues.some((i) => i.includes('ghost'))).toBe(true)
    expect(
      issues.some((i) => i.includes('Part cap') && i.includes('no placement')),
    ).toBe(true)
    // The unresolvable instance is still present, at the origin, so the plan renders.
    expect(
      plan.placements.find((p) => p.tempId === 'post')!.transform.translation,
    ).toEqual({ x: 0, y: 0, z: 0 })
  })

  it('reports a mate cycle rather than looping', () => {
    const plan = resolve(
      [
        mate('post', 'foot', 'cap', 'seat'),
        mate('cap', 'seat', 'post', 'head'),
      ],
      [post, cap],
    )
    expect(
      (plan.resolutionIssues ?? []).filter((i) => i.includes('never placed'))
        .length,
    ).toBe(2)
  })

  it('reports a quantity that was not fully placed', () => {
    const screw = child('screw', { tip: frame([0, 0, 0], [0, 0, -1]) }, 4)
    const plan = resolve(
      [fixed('plate'), mate('screw', 'tip', 'plate', 'top')],
      [plate, screw],
    )
    expect(
      (plan.resolutionIssues ?? []).some((i) => i.includes('quantity 4')),
    ).toBe(true)
  })

  it('leaves an omitted child out of the model without calling it unplaced', () => {
    const coupon = child('coupon', {})
    const plan = resolve(
      [
        fixed('plate'),
        {
          tempId: 'coupon',
          mode: 'omit',
          reason: 'test coupon, not part of the product',
        },
      ],
      [plate, coupon],
    )
    expect(plan.resolutionIssues).toBeUndefined()
    expect(plan.placements.map((p) => p.tempId)).toEqual(['plate'])
    expect(plan.omitted).toEqual([
      {
        tempId: 'coupon',
        partName: 'Part coupon',
        reason: 'test coupon, not part of the product',
      },
    ])
  })

  it('reads the legacy shape (a bare transform) as a fixed placement', () => {
    const plan = resolve(
      [
        {
          tempId: 'plate',
          transform: {
            translation: { x: 5, y: 0, z: 0 },
            rotation: { x: 0, y: 0, z: 0 },
          },
          quantity: 1,
        },
      ],
      [plate],
    )
    expect(plan.resolutionIssues).toBeUndefined()
    expect(plan.placements[0]!.transform.translation.x).toBe(5)
  })
})
