// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Cascadia PLM LLC

/**
 * World placements — complex-algorithm gate.
 *
 * Every position-dependent simulation (mass, tip-over, swept joints) is run
 * on what this flattening produces, so a transform composed in the wrong
 * order is a design verified in a pose it is never in. The cases below pin
 * the composition against values worked out by hand.
 *
 * Run: npx vitest run cascadia-design-engine/src/design-engine/simulation/world-placements.test.ts
 */

import { describe, expect, it } from 'vitest'
import {
  composeRigid,
  flattenWorldPlacements,
  worldInterfaceFrame,
} from './world-placements'
import type { BomNodeDraft } from '../types'
import type { Mat3 } from '@/cad-generation/mate-solver'
import type { Transform3D } from '@/cad-generation/types'
import {
  applyRigid,
  eulerToMatrix,
  multiply,
  toRigid,
} from '@/cad-generation/mate-solver'

const at = (
  x: number,
  y: number,
  z: number,
  rx = 0,
  ry = 0,
  rz = 0,
): Transform3D => ({
  translation: { x, y, z },
  rotation: { x: rx, y: ry, z: rz },
})

function part(tempId: string, extra: Partial<BomNodeDraft> = {}): BomNodeDraft {
  return {
    tempId,
    name: tempId,
    isNew: true,
    quantity: 1,
    children: [],
    requirementTempIds: [],
    partType: 'Manufacture',
    rationale: '',
    confidence: 1,
    cadGeneration: { status: 'complete', stepFileKey: `step-${tempId}` },
    ...extra,
  }
}

function assembly(
  tempId: string,
  placed: Array<{
    node: BomNodeDraft
    transform: Transform3D
    instance?: number
  }>,
  extra: Partial<BomNodeDraft> = {},
): BomNodeDraft {
  const children = [...new Set(placed.map((p) => p.node))]
  return {
    tempId,
    name: tempId,
    isNew: true,
    quantity: 1,
    children,
    requirementTempIds: [],
    partType: 'Phantom',
    rationale: '',
    confidence: 1,
    assemblyComposition: {
      status: 'complete',
      // A composed sub-assembly has a STEP of its own. It must not be used.
      assemblyStepFileKey: `fused-${tempId}`,
      assemblyPlan: JSON.stringify({
        assemblyTempId: tempId,
        reasoning: '',
        placements: placed.map((p) => ({
          tempId: p.node.tempId,
          partName: p.node.name,
          stepFileKey: 'ignored',
          quantity: 1,
          instance: p.instance ?? 1,
          transform: p.transform,
        })),
      }),
    },
    ...extra,
  }
}

function expectVec(
  actual: { x: number; y: number; z: number },
  expected: [number, number, number],
) {
  expect(actual.x).toBeCloseTo(expected[0], 6)
  expect(actual.y).toBeCloseTo(expected[1], 6)
  expect(actual.z).toBeCloseTo(expected[2], 6)
}

function expectMatrix(actual: Mat3, expected: Mat3) {
  for (const i of [0, 1, 2] as const) {
    for (const j of [0, 1, 2] as const) {
      expect(actual[i][j]).toBeCloseTo(expected[i][j], 6)
    }
  }
}

describe('composeRigid', () => {
  it('applies the child first and the parent second', () => {
    const parent = toRigid(at(100, 0, 0, 0, 0, 90))
    const child = toRigid(at(10, 0, 0, 90, 0, 0))
    const composed = composeRigid(parent, child)

    // Composition must agree with applying the two in turn, for any point.
    for (const p of [
      { x: 0, y: 0, z: 0 },
      { x: 1, y: 2, z: 3 },
      { x: -7, y: 0.5, z: 11 },
    ]) {
      const stepwise = applyRigid(parent, applyRigid(child, p))
      expectVec(applyRigid(composed, p), [stepwise.x, stepwise.y, stepwise.z])
    }
    // And it is not commutative: the other order lands somewhere else.
    const swapped = applyRigid(composeRigid(child, parent), {
      x: 0,
      y: 0,
      z: 0,
    })
    expect(Math.abs(swapped.x - composed.translation.x)).toBeGreaterThan(1)
  })
})

describe('flattenWorldPlacements', () => {
  const bracket = part('bracket', {
    material: 'PETG',
    cadGeneration: {
      status: 'complete',
      stepFileKey: 'step-bracket',
      interfaceFrames: [
        {
          id: 'tip',
          origin: { x: 0, y: 0, z: 5 },
          axis: { x: 0, y: 0, z: 1 },
        },
      ],
    },
  })
  // The bracket sits in the arm turned 90° about X; the arm sits in the
  // product turned 90° about Z and moved 100 along X.
  const arm = assembly('arm', [{ node: bracket, transform: at(10, 0, 0, 90) }])
  const base = part('base')
  const root = assembly('root', [
    { node: base, transform: at(0, 0, 0) },
    { node: arm, transform: at(100, 0, 0, 0, 0, 90) },
  ])

  it('places a nested part in the root frame, down to the leaf', () => {
    const { placements, issues } = flattenWorldPlacements(root)
    expect(issues).toEqual([])
    // Leaves only: the arm's fused STEP is not a placement.
    expect(placements.map((p) => p.tempId).sort()).toEqual(['base', 'bracket'])
    expect(placements.some((p) => p.stepFileKey.startsWith('fused-'))).toBe(
      false,
    )

    const placed = placements.find((p) => p.tempId === 'bracket')
    if (!placed) throw new Error('bracket not placed')
    // Rz(90)·(10,0,0) + (100,0,0)
    expectVec(placed.transform.translation, [100, 10, 0])
    expect(placed.ancestorTempIds).toEqual(['root', 'arm'])
    expect(placed.material).toBe('PETG')
    expect(placed.instancePath).toBe('root/arm#1/bracket#1')
  })

  it('survives the round trip through Euler angles', () => {
    const { placements } = flattenWorldPlacements(root)
    const placed = placements.find((p) => p.tempId === 'bracket')
    if (!placed) throw new Error('bracket not placed')
    // The stored transform is Euler angles; turned back into a matrix it
    // must be the product of the two rotations, parent on the left.
    expectMatrix(
      toRigid(placed.transform).rotation,
      multiply(
        eulerToMatrix({ x: 0, y: 0, z: 90 }),
        eulerToMatrix({ x: 90, y: 0, z: 0 }),
      ),
    )
  })

  it('survives the round trip at gimbal lock', () => {
    const tilted = assembly('tilted', [
      { node: part('p'), transform: at(0, 0, 0, 30, 0, 45) },
    ])
    const top = assembly('top', [
      { node: tilted, transform: at(5, 6, 7, 0, 90, 0) },
    ])
    const [placed] = flattenWorldPlacements(top).placements
    if (!placed) throw new Error('p not placed')
    expectMatrix(
      toRigid(placed.transform).rotation,
      multiply(
        eulerToMatrix({ x: 0, y: 90, z: 0 }),
        eulerToMatrix({ x: 30, y: 0, z: 45 }),
      ),
    )
    expectVec(placed.transform.translation, [5, 6, 7])
  })

  it('maps an interface frame of a placed part into world coordinates', () => {
    const { placements } = flattenWorldPlacements(root)
    const placed = placements.find((p) => p.tempId === 'bracket')
    if (!placed) throw new Error('bracket not placed')
    const frame = worldInterfaceFrame(root, placed, 'tip')
    if (!frame) throw new Error('frame not found')
    // (0,0,5) —Rx90→ (0,-5,0) —Rz90→ (5,0,0), plus the part's (100,10,0).
    expectVec(frame.origin, [105, 10, 0])
    // (0,0,1) —Rx90→ (0,-1,0) —Rz90→ (1,0,0)
    expectVec(frame.axis, [1, 0, 0])
    expect(worldInterfaceFrame(root, placed, 'no-such-frame')).toBeNull()
  })

  it('gives every instance of a repeated part its own id and position', () => {
    const wheel = part('wheel')
    const axle = assembly('axle', [
      { node: wheel, transform: at(0, -40, 0), instance: 1 },
      { node: wheel, transform: at(0, 40, 0), instance: 2 },
    ])
    const cart = assembly('cart', [
      { node: axle, transform: at(-100, 0, 0), instance: 1 },
      { node: axle, transform: at(100, 0, 0), instance: 2 },
    ])
    const { placements } = flattenWorldPlacements(cart)
    expect(placements).toHaveLength(4)
    expect(new Set(placements.map((p) => p.instanceId)).size).toBe(4)
    expect(
      placements
        .map((p) => `${p.transform.translation.x},${p.transform.translation.y}`)
        .sort(),
    ).toEqual(['-100,-40', '-100,40', '100,-40', '100,40'])
  })

  it('reports an assembly whose placements cannot be trusted', () => {
    const stale = assembly('stale', [
      { node: part('a'), transform: at(0, 0, 0) },
    ])
    if (stale.assemblyComposition) stale.assemblyComposition.status = 'pending'
    const unplanned = assembly('unplanned', [
      { node: part('b'), transform: at(0, 0, 0) },
    ])
    unplanned.assemblyComposition = { status: 'failed' }
    const top = assembly('top', [
      { node: stale, transform: at(0, 0, 0) },
      { node: unplanned, transform: at(0, 0, 0) },
    ])
    const { placements, issues } = flattenWorldPlacements(top)
    // The stale plan is still used, but flagged; the missing one places nothing.
    expect(placements.map((p) => p.tempId)).toEqual(['a'])
    expect(issues).toHaveLength(2)
  })
})
