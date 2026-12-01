// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Cascadia PLM LLC

import { describe, expect, it } from 'vitest'
import {
  describeContents,
  describeSurroundings,
  transformBox,
} from './assembly-surroundings'
import { toRigid } from './mate-solver'
import type { AssemblyPlan } from './types'
import type { BomNodeDraft } from '@/design-engine/types'

const box = (
  minX: number,
  minY: number,
  minZ: number,
  maxX: number,
  maxY: number,
  maxZ: number,
) => ({ minX, minY, minZ, maxX, maxY, maxZ })

function part(
  tempId: string,
  name: string,
  bounds: ReturnType<typeof box>,
): BomNodeDraft {
  return {
    tempId,
    name,
    partType: 'Manufacture',
    quantity: 1,
    isNew: true,
    children: [],
    cadGeneration: {
      status: 'complete',
      stepFileKey: `step-${tempId}`,
      boundingBox: bounds,
    },
  } as unknown as BomNodeDraft
}

const placement = (
  tempId: string,
  instance: number,
  translation: { x: number; y: number; z: number },
  rotationZ = 0,
) => ({
  tempId,
  partName: tempId,
  stepFileKey: `step-${tempId}`,
  transform: { translation, rotation: { x: 0, y: 0, z: rotationZ } },
  quantity: 1,
  instance,
  source: { kind: 'fixed' as const },
})

function assembly(
  tempId: string,
  name: string,
  children: Array<BomNodeDraft>,
  plan: AssemblyPlan,
): BomNodeDraft {
  return {
    tempId,
    name,
    partType: 'Phantom',
    quantity: 1,
    isNew: true,
    children,
    assemblyComposition: {
      status: 'complete',
      assemblyPlan: JSON.stringify(plan),
      assemblyStepFileKey: `asm-${tempId}`,
    },
  } as unknown as BomNodeDraft
}

const near = (a: number, b: number) => expect(a).toBeCloseTo(b, 6)

describe('transformBox', () => {
  it('keeps the box a part occupies after a quarter turn and a move', () => {
    const moved = transformBox(
      box(0, 0, 0, 100, 10, 5),
      toRigid({
        translation: { x: 1000, y: 0, z: 50 },
        rotation: { x: 0, y: 0, z: 90 },
      }),
    )
    // The long side, along X in the part, lies along Y once turned.
    near(moved.maxY - moved.minY, 100)
    near(moved.maxX - moved.minX, 10)
    near(moved.minZ, 50)
    near(moved.maxZ, 55)
    near(moved.maxX, 1000)
  })
})

describe('describeSurroundings', () => {
  const rail = part('rail', 'Frame Rail', box(0, -10, 0, 1000, 10, 20))
  const hub = part('hub', 'Wheel Hub', box(-20, -20, -20, 20, 20, 20))
  const axle = assembly('axle', 'Rear Axle', [hub], {
    assemblyTempId: 'axle',
    reasoning: '',
    placements: [
      placement('hub', 1, { x: 0, y: 400, z: 0 }),
      placement('hub', 2, { x: 0, y: -400, z: 0 }),
    ],
  })
  const kart = assembly('kart', 'Kart', [rail, axle], {
    assemblyTempId: 'kart',
    reasoning: '',
    placements: [
      placement('rail', 1, { x: 0, y: 0, z: 100 }),
      placement('axle', 1, { x: 50, y: 0, z: 140 }),
    ],
  })
  const plan = JSON.parse(
    kart.assemblyComposition?.assemblyPlan ?? '{}',
  ) as AssemblyPlan

  it('places every part of a sub-assembly where the parent put it', () => {
    const { landmarks } = describeSurroundings(kart, plan)
    expect(landmarks).toHaveLength(3)
    const first = landmarks.find((l) => l.name.startsWith('Wheel Hub #1'))
    const second = landmarks.find((l) => l.name.startsWith('Wheel Hub #2'))
    // Each hub is where its own placement and the axle's put it together.
    near(first?.box.minX ?? NaN, 30)
    near(first?.box.minY ?? NaN, 380)
    near(first?.box.minZ ?? NaN, 120)
    near(second?.box.maxY ?? NaN, -380)
    const railMark = landmarks.find((l) => l.name === 'Frame Rail')
    near(railMark?.box.minZ ?? NaN, 100)
  })

  it('lists a sub-assembly’s contents in its own coordinates', () => {
    const { landmarks } = describeContents(axle)
    expect(landmarks.map((l) => l.box.minY).sort((a, b) => a - b)).toEqual([
      -420, 380,
    ])
    // A single part has nothing inside it to list.
    expect(describeContents(rail).landmarks).toEqual([])
  })
})
