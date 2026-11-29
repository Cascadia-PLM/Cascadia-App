// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Cascadia PLM LLC

/**
 * Check specs — data-integrity and complex-algorithm gates.
 *
 * A check's result becomes a requirement's verdict, so two things must hold:
 * the analysis is run on the design as it stands (a spec's interface id is
 * resolved to today's coordinates, in the right frame), and a check that
 * established nothing never reads as passed.
 *
 * Run: npx vitest run cascadia-design-engine/src/design-engine/simulation/check-specs.test.ts
 */

import { describe, expect, it } from 'vitest'
import {
  buildFeaPayload,
  buildMotionPayload,
  evaluatePowerBudget,
  executeCheck,
  massOutcome,
  validateCheckSpec,
} from './check-specs'
import { shortfall } from './verification'
import type { RunJob, StructuralFeaSpec } from './check-specs'
import type { BoardDesign, FirmwareUnit } from '../multidomain-types'
import type { BomNodeDraft, DesignArtifacts } from '../types'

const zero = { x: 0, y: 0, z: 0 }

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

/** A base, and an arm turned 90° about Z and moved to x = 100. */
function design(): DesignArtifacts {
  const arm = part('arm', {
    cadGeneration: {
      status: 'complete',
      stepFileKey: 'step-arm',
      interfaceFrames: [
        {
          id: 'pivot',
          origin: { x: 0, y: 0, z: 4 },
          axis: { x: 0, y: 2, z: 0 },
        },
        {
          id: 'tip',
          origin: { x: 80, y: 0, z: 4 },
          axis: { x: 0, y: 0, z: 1 },
        },
      ],
    },
  })
  const base = part('base')
  const root: BomNodeDraft = {
    ...part('root'),
    partType: 'Phantom',
    cadGeneration: undefined,
    children: [base, arm],
    assemblyComposition: {
      status: 'complete',
      assemblyPlan: JSON.stringify({
        placements: [
          {
            tempId: 'base',
            instance: 1,
            transform: { translation: zero, rotation: zero },
          },
          {
            tempId: 'arm',
            instance: 1,
            transform: {
              translation: { x: 100, y: 0, z: 0 },
              rotation: { x: 0, y: 0, z: 90 },
            },
          },
        ],
      }),
    },
  }
  return {
    description: 'A swing arm',
    requirements: [],
    bom: {
      rootAssembly: root,
      proposedParts: [],
      requirementsCoverage: {},
      uncoveredRequirements: [],
      validationIssues: [],
    },
    clarifications: [],
    userMessages: [],
  }
}

const PLA = {
  name: 'PLA',
  youngsModulusMPa: 3500,
  poissonRatio: 0.36,
  densityKgM3: 1240,
  yieldStrengthMPa: 50,
}

describe('structural FEA spec → payload', () => {
  const spec: StructuralFeaSpec = {
    partTempId: 'arm',
    material: PLA,
    fixtures: [{ interfaceId: 'pivot' }],
    loads: [{ interfaceId: 'tip', forceN: { x: 0, y: 0, z: -20 } }],
    limits: { minSafetyFactor: 2 },
  }

  it('resolves interface ids to points in the part’s own frame', () => {
    const built = buildFeaPayload(spec, design(), {
      sessionId: 's',
      userId: 'u',
    })
    if (!built.ok) throw new Error(built.error)
    // The arm is rotated and moved in the assembly, but its STEP is in its
    // own coordinates — and so are the fixture and the load.
    expect(built.payload.fixtures).toEqual([{ point: { x: 0, y: 0, z: 4 } }])
    expect(built.payload.loads).toEqual([
      { point: { x: 80, y: 0, z: 4 }, force: { x: 0, y: 0, z: -20 } },
    ])
    expect(built.payload.stepFileId).toBe('step-arm')
  })

  it('follows the part when it is regenerated', () => {
    const artifacts = design()
    const arm = artifacts.bom?.rootAssembly.children[1]
    const tip = arm?.cadGeneration?.interfaceFrames?.[1]
    if (!arm?.cadGeneration || !tip) throw new Error('fixture')
    arm.cadGeneration.stepFileKey = 'step-arm-v2'
    tip.origin = { x: 95, y: 0, z: 6 }

    const built = buildFeaPayload(spec, artifacts, {
      sessionId: 's',
      userId: 'u',
    })
    if (!built.ok) throw new Error(built.error)
    expect(built.payload.stepFileId).toBe('step-arm-v2')
    expect(built.payload.loads[0]?.point).toEqual({ x: 95, y: 0, z: 6 })
  })

  it('refuses a spec naming an interface the part does not have', () => {
    const result = validateCheckSpec(
      'structural_fea',
      { ...spec, loads: [{ interfaceId: 'hook', forceN: zero }] },
      design(),
    )
    expect(result.ok).toBe(false)
    // The error names the frames that do exist, so the proposer can correct.
    if (!result.ok) expect(result.error).toContain('pivot, tip')
  })

  it('reports an interface that has since disappeared rather than guessing', () => {
    const artifacts = design()
    const arm = artifacts.bom?.rootAssembly.children[1]
    if (!arm?.cadGeneration) throw new Error('fixture')
    arm.cadGeneration.interfaceFrames = []
    const built = buildFeaPayload(spec, artifacts, {
      sessionId: 's',
      userId: 'u',
    })
    expect(built.ok).toBe(false)
  })
})

describe('motion spec → payload', () => {
  it('resolves the joint frame to world coordinates', () => {
    const built = buildMotionPayload(
      {
        movingTempIds: ['arm'],
        joint: {
          type: 'revolute',
          at: { tempId: 'arm', interfaceId: 'pivot' },
          min: -45,
          max: 45,
          steps: 10,
        },
      },
      design(),
    )
    if (!built.ok) throw new Error(built.error)
    const { joint, parts } = built.payload
    // Pivot (0,0,4) in the arm, turned 90° about Z and moved to x = 100.
    expect(joint.origin.x).toBeCloseTo(100, 6)
    expect(joint.origin.y).toBeCloseTo(0, 6)
    expect(joint.origin.z).toBeCloseTo(4, 6)
    // Its axis, +Y in the arm, points along -X in the world — as a unit
    // vector, whatever length the frame declared.
    expect(joint.axis.x).toBeCloseTo(-1, 6)
    expect(joint.axis.y).toBeCloseTo(0, 6)
    expect(joint.axis.z).toBeCloseTo(0, 6)

    expect(parts.map((p) => [p.tempId, p.moving])).toEqual([
      ['base', false],
      ['arm', true],
    ])
  })

  it('moves every part of a moving sub-assembly', () => {
    const artifacts = design()
    const built = buildMotionPayload(
      {
        // The whole product moves relative to nothing: not a valid check,
        // but the payload still shows that an ancestor id reaches the leaves.
        movingTempIds: ['root'],
        joint: {
          type: 'prismatic',
          at: { origin: zero, axis: { x: 0, y: 0, z: 1 } },
          min: 0,
          max: 10,
          steps: 2,
        },
      },
      artifacts,
    )
    if (!built.ok) throw new Error(built.error)
    expect(built.payload.parts.every((p) => p.moving)).toBe(true)
    expect(
      validateCheckSpec(
        'motion_interference',
        {
          movingTempIds: ['root'],
          joint: {
            type: 'prismatic',
            at: { origin: zero, axis: { x: 0, y: 0, z: 1 } },
            min: 0,
            max: 10,
            steps: 2,
          },
        },
        artifacts,
      ).ok,
    ).toBe(false)
  })

  it('will not run on placements that are out of date', () => {
    const artifacts = design()
    const composition = artifacts.bom?.rootAssembly.assemblyComposition
    if (!composition) throw new Error('fixture')
    composition.status = 'pending'
    const built = buildMotionPayload(
      {
        movingTempIds: ['arm'],
        joint: {
          type: 'revolute',
          at: { tempId: 'arm', interfaceId: 'pivot' },
          min: 0,
          max: 10,
          steps: 2,
        },
      },
      artifacts,
    )
    expect(built.ok).toBe(false)
  })
})

function board(rails: BoardDesign['rails']): BoardDesign {
  return {
    boardTempId: 'pcb',
    name: 'Controller',
    circuit: { name: 'c', components: [], nets: [] },
    board: { widthMm: 50, heightMm: 30, mountingHoles: [] },
    rails,
    pinMap: [],
    status: 'board_ok',
  }
}

describe('power budget', () => {
  const artifacts = (marginless = false): DesignArtifacts => ({
    ...design(),
    electronics: {
      boards: [
        board([
          {
            net: '+5V',
            voltage: 5,
            sourceRef: 'U1',
            maxCurrentMa: 500,
            loads: [
              { ref: 'U2', typicalMa: 80, peakMa: 300 },
              { ref: 'D1', typicalMa: 20, peakMa: marginless ? 200 : 150 },
            ],
          },
          {
            net: '+3V3',
            voltage: 3.3,
            sourceRef: 'U3',
            maxCurrentMa: 250,
            loads: [{ ref: 'U4', typicalMa: 40, peakMa: 100 }],
          },
        ]),
      ],
    },
  })

  it('holds each rail’s peak load, plus the margin, to its source', () => {
    // 450 mA peak on a 500 mA source: 495 with 10%, 540 with 20%.
    const within = evaluatePowerBudget(
      { boardTempId: 'pcb', marginPercent: 10 },
      artifacts(),
    )
    expect(within.status).toBe('passed')
    expect(within.measurements.map((m) => m.value)).toEqual([495, 110])

    const over = evaluatePowerBudget(
      { boardTempId: 'pcb', marginPercent: 20 },
      artifacts(),
    )
    expect(over.status).toBe('failed')
    const rail = over.measurements.find((m) => !m.pass)
    expect(rail).toMatchObject({ value: 540, max: 500, pass: false })
    // The limit travels with the number, so the loop can measure progress:
    // 540 against 500 is 8% over.
    expect(shortfall({ measurements: over.measurements } as never)).toBeCloseTo(
      0.08,
      6,
    )
  })

  it('counts typical current for nothing: peak decides', () => {
    // Exactly at the source's rating with no margin still passes.
    const exact = evaluatePowerBudget(
      { boardTempId: 'pcb', marginPercent: 0 },
      artifacts(true),
    )
    expect(exact.measurements[0]).toMatchObject({ value: 500, pass: true })
  })

  it('cannot pass a board that declares no rails', () => {
    const outcome = evaluatePowerBudget(
      { boardTempId: 'pcb', marginPercent: 20 },
      { ...design(), electronics: { boards: [board([])] } },
    )
    expect(outcome.status).toBe('error')
  })
})

describe('a check that established nothing is never passed', () => {
  const unit: FirmwareUnit = {
    softwareTempId: 'fw',
    name: 'Controller firmware',
    platformBoard: 'esp32dev',
    files: [{ path: 'src/main.cpp', content: 'void setup(){} void loop(){}' }],
    status: 'built',
  }

  it('reports an unsupported emulation target as an error, with the reason', async () => {
    const runJob = (() =>
      Promise.resolve({
        ok: false,
        supported: false,
        reason: "emulation of 'esp32dev' is not supported: no Xtensa emulator",
        uartLog: '',
        expectations: [],
      })) as unknown as RunJob
    const outcome = await executeCheck(
      {
        kind: 'firmware_emulation',
        spec: {
          softwareTempId: 'fw',
          durationMs: 1000,
          expectations: [{ kind: 'uart_contains', text: 'ready' }],
        },
      },
      {
        sessionId: 's',
        userId: 'u',
        artifacts: { ...design(), firmware: { units: [unit] } },
        runJob,
      },
    )
    expect(outcome.status).toBe('error')
    expect(outcome.detail).toContain('esp32dev')
  })

  it('refuses to plan an emulation for a target that cannot be emulated', () => {
    const result = validateCheckSpec(
      'firmware_emulation',
      {
        softwareTempId: 'fw',
        durationMs: 1000,
        expectations: [{ kind: 'uart_contains', text: 'ready' }],
      },
      { ...design(), firmware: { units: [unit] } },
    )
    expect(result.ok).toBe(false)
  })

  it('does not report a total mass that leaves parts out', () => {
    const outcome = massOutcome(
      { partMasses: [], limits: { maxMassKg: 5 } },
      {
        ok: false,
        issues: ['motor has neither massKg nor densityKgM3'],
        // Well under the limit — because the motor was not counted.
        totalMassKg: 0.2,
        parts: [
          {
            tempId: 'base',
            name: 'base',
            volumeMm3: 1000,
            massKg: 0.2,
            centerOfMass: zero,
          },
          {
            tempId: 'motor',
            name: 'motor',
            volumeMm3: 5000,
            centerOfMass: zero,
          },
        ],
      },
    )
    expect(outcome.status).toBe('error')
    expect(outcome.detail).toContain('motor')
  })
})
