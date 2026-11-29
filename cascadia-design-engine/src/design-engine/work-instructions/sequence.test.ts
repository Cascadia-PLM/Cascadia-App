// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Cascadia PLM LLC

import { describe, expect, it } from 'vitest'
import { assemblyParts, buildOperations } from './blocks'
import { pathCollisions, pathSweeps, validateSequence } from './sequence'
import type {
  WorkInstructionDraftStep,
  WorkInstructionInstance,
} from '../multidomain-types'
import type { SimMotionResult } from '../../jobs/definitions/simulation/types'
import type { AssemblyPlan } from '@/cad-generation/types'

const ZERO = { x: 0, y: 0, z: 0 }
const DOWN = { x: 0, y: 0, z: -1 }

const instance = (key: string, z = 0): WorkInstructionInstance => ({
  key,
  tempId: key.split('#')[0] ?? key,
  name: key,
  stepFileKey: `00000000-0000-4000-8000-00000000000${key.length}`,
  transform: { translation: { x: 0, y: 0, z }, rotation: ZERO },
})

const step = (
  id: string,
  adds: Array<[string, number]>,
  operation = 'Build',
): WorkInstructionDraftStep => ({
  id,
  operation,
  title: id,
  text: `Do ${id}.`,
  adds: adds.map(([instanceKey, distanceMm]) => ({
    instanceKey,
    approach: DOWN,
    distanceMm,
  })),
  consumes: [],
  tools: [],
  checks: [],
})

describe('validateSequence', () => {
  const instances = [instance('base'), instance('shaft'), instance('cover')]

  it('accepts a sequence that installs everything once', () => {
    expect(
      validateSequence(instances, [
        step('a', [['base', 0]]),
        step('b', [['shaft', 40]]),
        step('c', [['cover', 30]]),
      ]),
    ).toEqual([])
  })

  it('reports what is never installed and what is installed twice', () => {
    const issues = validateSequence(instances, [
      step('a', [['base', 0]]),
      step('b', [['base', 10]]),
    ])
    expect(issues.some((i) => i.includes('installed twice'))).toBe(true)
    expect(issues.filter((i) => i.includes('never installed'))).toHaveLength(2)
  })

  it('reports a part installed before the part it mounts on', () => {
    const plan = {
      assemblyTempId: 'asm',
      reasoning: '',
      placements: [
        {
          tempId: 'base',
          partName: 'base',
          stepFileKey: 'x',
          transform: { translation: ZERO, rotation: ZERO },
          quantity: 1,
          source: { kind: 'fixed' },
        },
        {
          tempId: 'shaft',
          partName: 'shaft',
          stepFileKey: 'x',
          transform: { translation: ZERO, rotation: ZERO },
          quantity: 1,
          source: {
            kind: 'mate',
            interfaceId: 'i',
            toTempId: 'base',
            toInstance: 1,
            toInterfaceId: 'j',
            facing: 'opposed',
            twistDeg: 0,
            gapMm: 0,
          },
        },
      ],
    } as AssemblyPlan
    const two = [instance('base'), instance('shaft')]
    expect(
      validateSequence(
        two,
        [step('a', [['shaft', 0]]), step('b', [['base', 20]])],
        plan,
      ).some((i) => i.includes('mounts on')),
    ).toBe(true)
    expect(
      validateSequence(
        two,
        [step('a', [['base', 0]]), step('b', [['shaft', 20]])],
        plan,
      ),
    ).toEqual([])
  })
})

describe('pathSweeps', () => {
  it('sweeps each added part against the earlier steps only', () => {
    const sweeps = pathSweeps({
      instances: [instance('base'), instance('shaft'), instance('cover')],
      steps: [
        step('a', [['base', 0]]),
        step('b', [['shaft', 40]]),
        step('c', [['cover', 30]]),
      ],
    })
    // The first part has nothing to hit; the other two each get one sweep.
    expect(sweeps.map((s) => s.stepId)).toEqual(['b', 'c'])
    const [second, third] = sweeps
    expect(second?.payload.parts.map((p) => [p.tempId, p.moving])).toEqual([
      ['base', false],
      ['shaft', true],
    ])
    expect(third?.payload.parts.filter((p) => !p.moving)).toHaveLength(2)
    // It starts back along the approach and ends seated.
    expect(second?.payload.joint).toMatchObject({
      type: 'prismatic',
      axis: DOWN,
      min: -40,
      max: 0,
    })
  })

  it('leaves a flexible part out of the sweeps, as mover and as obstacle', () => {
    const belt = step('b', [['belt', 30]])
    const added = belt.adds[0]
    if (added) added.flexible = true
    const sweeps = pathSweeps({
      instances: [instance('base'), instance('belt'), instance('pulley')],
      steps: [step('a', [['base', 0]]), belt, step('c', [['pulley', 25]])],
    })
    // The belt is not swept, and the pulley is not swept against the belt.
    expect(sweeps.map((s) => s.stepId)).toEqual(['c'])
    expect(sweeps[0]?.payload.parts.map((p) => p.tempId)).toEqual([
      'base',
      'pulley',
    ])
  })

  it('does not sweep parts that are simply set down', () => {
    expect(
      pathSweeps({
        instances: [instance('base'), instance('mat')],
        steps: [step('a', [['base', 0]]), step('b', [['mat', 0]])],
      }),
    ).toEqual([])
  })
})

describe('pathCollisions', () => {
  const hit = (volumeMm3: number) => ({
    aTempId: 'shaft',
    aName: 'Shaft',
    bTempId: 'base',
    bName: 'Base',
    volumeMm3,
  })

  it('ignores overlap the seated parts already have', () => {
    const result: SimMotionResult = {
      ok: false,
      steps: [
        { value: -20, interferences: [] },
        { value: -10, interferences: [hit(4)] },
        { value: 0, interferences: [hit(5)] },
      ],
    }
    // A press fit modelled solid: more overlap seated than on the way in.
    expect(pathCollisions(result)).toEqual([])
  })

  it('reports a part that passes through another on the way in', () => {
    const result: SimMotionResult = {
      ok: false,
      steps: [
        { value: -20, interferences: [hit(120)] },
        { value: -10, interferences: [hit(60)] },
        { value: 0, interferences: [] },
      ],
    }
    const findings = pathCollisions(result)
    expect(findings).toHaveLength(1)
    expect(findings[0]).toContain('20 mm before it is seated')
  })
})

describe('step blocks', () => {
  const draft = {
    kind: 'assembly' as const,
    instances: [instance('base'), instance('shaft', 10)],
    steps: [
      step('a', [['base', 0]], 'Prepare'),
      step('b', [['shaft', 40]], 'Fit'),
    ],
  }
  const itemIdOf = (tempId: string) => `item-${tempId}`

  it('shows earlier parts installed and the current ones going in', () => {
    const parts = assemblyParts(draft, 1, itemIdOf)
    expect(parts?.map((p) => [p.key, p.role, p.partId])).toEqual([
      ['base', 'installed', 'item-base'],
      ['shaft', 'adding', 'item-shaft'],
    ])
    expect(parts?.[1]).toMatchObject({ approach: DOWN, distance: 40 })
    // A part with no item has nothing to draw and is left out.
    expect(
      assemblyParts(draft, 1, (id) => (id === 'base' ? undefined : 'x')),
    ).toHaveLength(1)
  })

  it('groups consecutive steps of one operation', () => {
    let n = 0
    const operations = buildOperations(draft, itemIdOf, () => `id-${n++}`)
    expect(operations.map((o) => [o.title, o.steps.length])).toEqual([
      ['Prepare', 1],
      ['Fit', 1],
    ])
    expect(operations[1]?.steps[0]?.blocks.map((b) => b.type)).toEqual([
      'text',
      'assembly',
    ])
  })
})
