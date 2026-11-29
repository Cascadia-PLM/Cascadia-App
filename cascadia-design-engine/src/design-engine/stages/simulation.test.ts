// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Cascadia PLM LLC

/**
 * Simulation stage — data-integrity gate.
 *
 * The stage's output is a verdict per requirement, and the user's choices
 * shape it. The invariants: a re-plan never silently re-ticks a check the
 * user unticked; a check that was not run verifies nothing; and a worker
 * that cannot be reached costs one check its result, not the run.
 *
 * The model and the workers are fakes handed in through the stage's `deps`,
 * and so is the session store — nothing here reaches a provider, a queue or
 * the database.
 *
 * Run: npx vitest run cascadia-design-engine/src/design-engine/stages/simulation.test.ts
 */

import { describe, expect, it } from 'vitest'
import { pinHeader } from '../firmware/firmware-agent'
import { runSimulationPlanStage, runSimulationRunStage } from './simulation'
import type { DesignSession } from '../session-service'
import type { PinAssignment } from '../multidomain-types'
import type { BomNodeDraft, DesignArtifacts, StageEvent } from '../types'
import type { RunJob } from '../simulation/check-specs'
import type { ToolPass } from '../simulation/planner'
import type { SessionStore } from './simulation'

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
    material: 'PLA',
    rationale: '',
    confidence: 1,
    cadGeneration: { status: 'complete', stepFileKey: `step-${tempId}` },
    ...extra,
  }
}

const requirement = (tempId: string) => ({
  tempId,
  name: tempId,
  description: `${tempId} shall hold`,
  requirementType: 'Performance' as const,
  priority: 'high' as const,
  verificationMethod: 'Analysis' as const,
  rationale: '',
  confidence: 1,
  source: 'ai' as const,
})

const pinMap: Array<PinAssignment> = [
  {
    signal: 'LED',
    net: 'LED',
    mcuRef: 'U1',
    mcuPin: 'PB5',
    frameworkPin: '13',
    function: 'gpio_out',
  },
]

function design(): DesignArtifacts {
  const arm = part('arm', {
    cadGeneration: {
      status: 'complete',
      stepFileKey: 'step-arm',
      interfaceFrames: [
        { id: 'pivot', origin: zero, axis: { x: 0, y: 1, z: 0 } },
        {
          id: 'tip',
          origin: { x: 80, y: 0, z: 0 },
          axis: { x: 0, y: 0, z: 1 },
        },
      ],
    },
  })
  const root: BomNodeDraft = {
    ...part('root'),
    partType: 'Phantom',
    cadGeneration: undefined,
    children: [part('base'), arm],
    assemblyComposition: {
      status: 'complete',
      assemblyPlan: JSON.stringify({
        placements: ['base', 'arm'].map((tempId, i) => ({
          tempId,
          instance: 1,
          transform: { translation: { x: i * 50, y: 0, z: 0 }, rotation: zero },
        })),
      }),
    },
  }
  return {
    description: 'A swing arm with a status light',
    requirements: [requirement('r1'), requirement('r2')],
    bom: {
      rootAssembly: root,
      proposedParts: [],
      requirementsCoverage: {},
      uncoveredRequirements: [],
      validationIssues: [],
    },
    clarifications: [],
    userMessages: [],
    electronics: {
      boards: [
        {
          boardTempId: 'pcb',
          name: 'Controller',
          circuit: { name: 'c', components: [], nets: [] },
          board: { widthMm: 50, heightMm: 30, mountingHoles: [] },
          rails: [
            {
              net: '+5V',
              voltage: 5,
              sourceRef: 'J1',
              maxCurrentMa: 500,
              loads: [{ ref: 'U1', typicalMa: 20, peakMa: 40 }],
            },
          ],
          pinMap,
          status: 'board_ok',
        },
      ],
    },
    firmware: {
      units: [
        {
          softwareTempId: 'fw',
          boardTempId: 'pcb',
          name: 'Blink',
          platformBoard: 'uno',
          files: [
            {
              path: 'src/main.cpp',
              content:
                '#include "board_pins.h"\nvoid setup(){ pinMode(PIN_LED, OUTPUT); }\nvoid loop(){}',
            },
            { path: 'include/board_pins.h', content: pinHeader(pinMap) },
          ],
          status: 'built',
        },
      ],
    },
  }
}

function sessionFor(artifacts: DesignArtifacts): DesignSession {
  return {
    id: 'session-1',
    userId: 'user-1',
    programId: 'program-1',
    aiChatSessionId: null,
    stage: 'firmware_review',
    artifacts,
  } as unknown as DesignSession
}

function memoryStore() {
  const state = { stage: '', status: '', writes: 0 }
  const store: SessionStore = {
    updateArtifacts: () => {
      state.writes++
      return Promise.resolve()
    },
    updateStage: (_id, stage) => {
      state.stage = stage
      return Promise.resolve()
    },
    updateStatus: (_id, status) => {
      state.status = status
      return Promise.resolve()
    },
  }
  return { state, store }
}

const FEA_SPEC = {
  partTempId: 'arm',
  material: {
    name: 'PLA',
    youngsModulusMPa: 3500,
    poissonRatio: 0.36,
    densityKgM3: 1240,
    yieldStrengthMPa: 50,
  },
  fixtures: [{ interfaceId: 'pivot' }],
  loads: [{ interfaceId: 'tip', forceN: { x: 0, y: 0, z: -20 } }],
  limits: { minSafetyFactor: 2 },
}

/** What the planner's tools answered, per call, across every pass. */
const toolAnswers: Array<Record<string, unknown>> = []

/**
 * A model that proposes an FEA check tied to both requirements and a mass
 * check tied to r1 — after first naming an interface that does not exist.
 */
const scriptedPlanner: ToolPass = async (options) => {
  const call = async (name: string, input: unknown) => {
    const tool = options.tools.find((t) => t.name === name)
    if (!tool) throw new Error(`no tool ${name}`)
    const answer = await tool.handle(input)
    toolAnswers.push(answer)
  }
  await call('add_fea_check', {
    title: 'Arm under load',
    description: 'bends the arm',
    requirementTempIds: ['r1'],
    spec: { ...FEA_SPEC, loads: [{ interfaceId: 'hook', forceN: zero }] },
  })
  await call('add_fea_check', {
    title: 'Arm under load',
    description: 'bends the arm',
    requirementTempIds: ['r1', 'r2'],
    spec: FEA_SPEC,
  })
  await call('add_mass_check', {
    title: 'Mass',
    description: 'weighs it',
    requirementTempIds: ['r1'],
    spec: { partMasses: [], limits: { maxMassKg: 2 } },
  })
  return { text: 'Planned.' }
}

async function collect(
  events: AsyncIterable<StageEvent>,
): Promise<Array<StageEvent>> {
  const out: Array<StageEvent> = []
  for await (const event of events) out.push(event)
  return out
}

/** Workers that answer every job cleanly, except a KiCad worker that is down. */
function workers() {
  const jobs: Array<string> = []
  const runJob = ((options: {
    type: string
    payload: Record<string, unknown>
  }) => {
    jobs.push(options.type)
    switch (options.type) {
      case 'ecad.circuit.render':
        return Promise.reject(
          new Error(
            'KiCad worker: no result within 180s. If the job never left the queue, no worker is consuming "ecad.circuit.render".',
          ),
        )
      case 'sim.fea':
        return Promise.resolve({
          ok: true,
          issues: [],
          safetyFactor: 3,
          maxDisplacementMm: 0.2,
          fixedFaces: 1,
          loadedFaces: 1,
          runSeconds: 1,
        })
      case 'firmware.build': {
        const step = (options.payload.steps as Array<string>)[0]
        return Promise.resolve({
          ok: true,
          ...(step === 'build'
            ? {
                build: {
                  ok: true,
                  errors: [],
                  warningCount: 0,
                  flashBytes: 900,
                  flashPercent: 3,
                  ramBytes: 9,
                  ramPercent: 1,
                  outputTail: '',
                },
              }
            : step === 'unit_test'
              ? {
                  unitTests: {
                    ok: true,
                    passed: 4,
                    failed: 0,
                    cases: [],
                    outputTail: '',
                  },
                }
              : { staticAnalysis: { findings: [] } }),
        })
      }
      default:
        return Promise.reject(new Error(`unexpected job ${options.type}`))
    }
  }) as unknown as RunJob
  return { jobs, runJob }
}

describe('runSimulationPlanStage', () => {
  it('ticks every check, and keeps the user’s unticks across a re-plan', async () => {
    toolAnswers.length = 0
    const artifacts = design()
    const session = sessionFor(artifacts)
    const { store, state } = memoryStore()
    const deps = { store, toolPass: scriptedPlanner }

    const events = await collect(
      runSimulationPlanStage(session, undefined, deps),
    )
    expect(state.stage).toBe('simulation')
    expect(events.some((e) => e.type === 'stage_complete')).toBe(true)

    const planned = artifacts.simulation?.checks ?? []
    // Deterministic checks for the board and the firmware, plus the two the
    // model proposed — and not the one naming a frame the arm does not have.
    expect(planned.map((c) => c.id).sort()).toEqual(
      [
        'erc:pcb',
        'power_budget:pcb',
        'firmware_build:fw',
        'firmware_unit_tests:fw',
        'firmware_static_analysis:fw',
        'pin_compatibility:pcb:fw',
        'structural_fea:arm',
        'mass_properties:assembly',
      ].sort(),
    )
    expect(planned.every((c) => c.selected)).toBe(true)
    expect(toolAnswers[0]).toMatchObject({ ok: false })
    expect(String(toolAnswers[0]?.error)).toContain('pivot, tip')

    // The user unticks a deterministic check and a proposed one; one check
    // also has a result by now.
    const untick = new Set(['erc:pcb', 'structural_fea:arm'])
    for (const check of planned) {
      if (untick.has(check.id)) check.selected = false
      if (check.id === 'power_budget:pcb') check.status = 'passed'
    }

    await collect(runSimulationPlanStage(session, undefined, deps))
    const replanned = artifacts.simulation?.checks ?? []
    expect(replanned).toHaveLength(planned.length)
    for (const check of replanned) {
      expect(check.selected).toBe(!untick.has(check.id))
      // A re-plan is for a changed design: no result carries over.
      expect(check.status).toBe('planned')
    }
  })

  it('still plans the deterministic checks when the model cannot be reached', async () => {
    const artifacts = design()
    const { store } = memoryStore()
    const events = await collect(
      runSimulationPlanStage(sessionFor(artifacts), undefined, {
        store,
        toolPass: () => Promise.reject(new Error('provider unavailable')),
      }),
    )
    expect(artifacts.simulation?.checks.map((c) => c.kind)).toContain('erc')
    expect(artifacts.simulation?.checks.map((c) => c.kind)).not.toContain(
      'structural_fea',
    )
    // And says so, rather than presenting a thin plan as the whole plan.
    expect(
      events.some(
        (e) => e.type === 'llm_text' && e.text.includes('provider unavailable'),
      ),
    ).toBe(true)
    expect(events.some((e) => e.type === 'error')).toBe(false)
  })
})

describe('runSimulationRunStage', () => {
  async function plannedSession() {
    const artifacts = design()
    const session = sessionFor(artifacts)
    const { store, state } = memoryStore()
    await collect(
      runSimulationPlanStage(session, undefined, {
        store,
        toolPass: scriptedPlanner,
      }),
    )
    return { artifacts, session, store, state }
  }

  it('leaves an unticked check’s requirements not run, never verified', async () => {
    const { artifacts, session, store, state } = await plannedSession()
    const checks = artifacts.simulation?.checks ?? []
    const mass = checks.find((c) => c.kind === 'mass_properties')
    if (!mass) throw new Error('fixture')
    mass.selected = false

    const { jobs, runJob } = workers()
    await collect(
      runSimulationRunStage(session, undefined, {}, { store, runJob }),
    )

    expect(mass.status).toBe('skipped')
    expect(jobs).not.toContain('sim.mass')
    const verification = artifacts.simulation?.verification ?? {}
    // r1 is evidenced by the FEA (passed) and the mass check (skipped).
    expect(verification.r1?.verdict).toBe('not_run')
    // r2 by the FEA alone.
    expect(verification.r2?.verdict).toBe('verified')
    expect(state.stage).toBe('simulation_review')
  })

  it('records an unreachable worker as an error and runs the rest', async () => {
    const { artifacts, session, store } = await plannedSession()
    const { jobs, runJob } = workers()
    // sim.mass is not served by these workers either.
    const events = await collect(
      runSimulationRunStage(session, undefined, {}, { store, runJob }),
    )
    const byId = new Map(
      (artifacts.simulation?.checks ?? []).map((c) => [c.id, c]),
    )

    const erc = byId.get('erc:pcb')
    expect(erc?.status).toBe('error')
    expect(erc?.detail).toContain('no worker is consuming')
    expect(byId.get('mass_properties:assembly')?.status).toBe('error')
    // Everything else still ran to a result.
    for (const id of [
      'structural_fea:arm',
      'firmware_build:fw',
      'firmware_unit_tests:fw',
      'firmware_static_analysis:fw',
      'power_budget:pcb',
      'pin_compatibility:pcb:fw',
    ]) {
      expect(byId.get(id)?.status, id).toBe('passed')
    }
    // An error is not a failure: it fails no requirement and verifies none.
    expect(artifacts.simulation?.verification.r1?.verdict).toBe('not_run')
    expect(events.some((e) => e.type === 'error')).toBe(false)
    expect(events.at(-1)).toMatchObject({
      type: 'stage_complete',
      stage: 'simulation_review',
    })

    // Running again repeats only what has not passed.
    jobs.length = 0
    await collect(
      runSimulationRunStage(session, undefined, {}, { store, runJob }),
    )
    expect(jobs.sort()).toEqual(['ecad.circuit.render', 'sim.mass'])
  })

  it('runs exactly the named checks, and stays in its stage, when given ids', async () => {
    const { artifacts, session, store, state } = await plannedSession()
    const { jobs, runJob } = workers()
    state.stage = ''
    const events = await collect(
      runSimulationRunStage(
        session,
        undefined,
        { onlyCheckIds: ['structural_fea:arm'], iteration: 2 },
        { store, runJob },
      ),
    )
    expect(jobs).toEqual(['sim.fea'])
    expect(state.stage).toBe('')
    expect(events.some((e) => e.type === 'stage_change')).toBe(false)
    const fea = artifacts.simulation?.checks.find(
      (c) => c.id === 'structural_fea:arm',
    )
    expect(fea).toMatchObject({ status: 'passed', iteration: 2 })
    // Nothing else was touched — not even marked skipped.
    expect(
      artifacts.simulation?.checks
        .filter((c) => c.id !== 'structural_fea:arm')
        .every((c) => c.status === 'planned'),
    ).toBe(true)
  })
})
