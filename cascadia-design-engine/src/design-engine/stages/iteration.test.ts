// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Cascadia PLM LLC

/**
 * Correction loop — data-integrity and security gates.
 *
 * The loop rewrites the design on its own initiative and spends model tokens
 * doing it, so what matters is what it can never do: run past its limit,
 * apply a change the user has not approved, keep retrying what is not
 * working, re-verify less than it changed, or carry on after being stopped.
 *
 * The loop is run for real — the real policy, proposer, apply step, run
 * stage and check mappings — over fakes at its edges: a scripted model, a
 * "workshop" that stands in for the authoring stages, simulation workers
 * that read a part's strength from a table, and an in-memory session store.
 * Nothing reaches a provider, a queue or the database.
 *
 * Run: npx vitest run cascadia-design-engine/src/design-engine/stages/iteration.test.ts
 */

import { describe, expect, it } from 'vitest'
import { findBomNode } from '../simulation/world-placements'
import {
  assertionsOf,
  decideProposedChanges,
  pendingApprovals,
  runCorrectionLoop,
  upstreamGuidance,
} from './iteration'
import type { DesignSession } from '../session-service'
import type {
  DesignChange,
  IterationLimits,
  SimulationCheck,
} from '../multidomain-types'
import type { BomNodeDraft, DesignArtifacts, StageEvent } from '../types'
import type { RunJob } from '../simulation/check-specs'
import type { ToolPass } from '../simulation/planner'
import type { CorrectionLoopDeps } from './iteration'
import type { SessionStore } from './simulation'

const zero = { x: 0, y: 0, z: 0 }
const up = { x: 0, y: 0, z: 1 }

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
    cadGeneration: {
      status: 'complete',
      generationMethod: 'freecad',
      stepFileKey: `step-${tempId}`,
      interfaceFrames: [
        { id: 'mount', origin: zero, axis: up },
        { id: 'tip', origin: { x: 60, y: 0, z: 0 }, axis: up },
      ],
    },
    ...extra,
  }
}

const feaSpec = (partTempId: string) => ({
  partTempId,
  material: {
    name: 'PLA',
    youngsModulusMPa: 3500,
    poissonRatio: 0.36,
    densityKgM3: 1240,
    yieldStrengthMPa: 50,
  },
  fixtures: [{ interfaceId: 'mount' }],
  loads: [{ interfaceId: 'tip', forceN: { x: 0, y: 0, z: -20 } }],
  limits: { minSafetyFactor: 2 },
})

function check(
  id: string,
  fields: Pick<SimulationCheck, 'kind' | 'spec' | 'nodeTempIds' | 'status'> &
    Partial<SimulationCheck>,
): SimulationCheck {
  return {
    id,
    discipline: 'mechanical',
    title: id,
    description: '',
    requirementTempIds: ['r1'],
    selected: true,
    estimatedSeconds: 1,
    ...fields,
  }
}

/**
 * A bracket that fails its stress check (safety factor 1.0 against 2), a
 * cover that passes its own, a board, and a mass check that passed over all
 * three.
 */
function design(limits?: IterationLimits): DesignArtifacts {
  const pcb = part('pcb', {
    name: 'Controller PCB Assembly',
    material: undefined,
    children: [part('mcu', { partType: 'Purchase', cadGeneration: undefined })],
  })
  const root: BomNodeDraft = {
    ...part('root'),
    partType: 'Phantom',
    cadGeneration: undefined,
    children: [part('bracket'), part('cover'), pcb],
    assemblyComposition: {
      status: 'complete',
      assemblyStepFileKey: 'step-root',
      assemblyPlan: JSON.stringify({
        placements: ['bracket', 'cover', 'pcb'].map((tempId, i) => ({
          tempId,
          instance: 1,
          transform: { translation: { x: i * 80, y: 0, z: 0 }, rotation: zero },
        })),
      }),
    },
  }
  return {
    description: 'A wall bracket with a cover and a controller',
    requirements: [
      {
        tempId: 'r1',
        name: 'Carries the load',
        description: 'Shall carry 20 N with a safety factor of 2',
        requirementType: 'Performance',
        priority: 'high',
        verificationMethod: 'Analysis',
        rationale: '',
        confidence: 1,
        source: 'ai',
      },
    ],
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
          name: 'Controller PCB Assembly',
          circuit: { name: 'c', components: [], nets: [] },
          board: { widthMm: 50, heightMm: 30, mountingHoles: [] },
          rails: [],
          pinMap: [],
          status: 'board_ok',
          files: { step: 'step-pcb' },
        },
      ],
    },
    simulation: {
      verification: {},
      checks: [
        check('fea-bracket', {
          kind: 'structural_fea',
          spec: feaSpec('bracket'),
          nodeTempIds: ['bracket'],
          status: 'failed',
          summary: 'safety factor 1 against a minimum of 2',
          measurements: [
            { name: 'safety factor', value: 1, min: 2, pass: false },
          ],
        }),
        check('fea-cover', {
          kind: 'structural_fea',
          spec: feaSpec('cover'),
          nodeTempIds: ['cover'],
          status: 'passed',
        }),
        check('mass', {
          kind: 'mass_properties',
          spec: {
            partMasses: [{ tempId: 'pcb', massKg: 0.05 }],
            limits: { maxMassKg: 5 },
          },
          nodeTempIds: ['root', 'bracket', 'cover', 'pcb'],
          status: 'passed',
        }),
      ],
    },
    ...(limits
      ? { iteration: { limits, iterations: [], state: 'idle' as const } }
      : {}),
  }
}

function sessionFor(artifacts: DesignArtifacts): DesignSession {
  return {
    id: 'session-1',
    userId: 'user-1',
    programId: 'program-1',
    aiChatSessionId: null,
    stage: 'simulation_review',
    artifacts,
  } as unknown as DesignSession
}

type ProposalInput = Pick<DesignChange, 'kind' | 'targetTempId'> & {
  findingCheckIds?: Array<string>
}

interface World {
  /** Safety factor each STEP would show under the bracket's load case. */
  strength: Record<string, number>
  /** What a regeneration does to a part's safety factor. */
  reshape: (before: number, tempId: string) => number
  /** What revising the board does to the world. */
  rewire: (world: World) => void
  /** Proposals the model makes, one list per time it is asked. */
  script: Array<Array<ProposalInput>>
  modelCalls: number
  regenerated: Array<string>
  rewired: Array<string>
  recomposed: number
  jobs: Array<string>
  stages: Array<string>
  /** The artifacts as last written, as a resumed session would read them. */
  saved: DesignArtifacts | null
  /** Abort the run from inside the first regeneration. */
  abortDuringRegeneration?: AbortController
}

function world(overrides: Partial<World> = {}): World {
  return {
    strength: { 'step-bracket': 1, 'step-cover': 3 },
    reshape: () => 2.5,
    rewire: () => undefined,
    script: [],
    modelCalls: 0,
    regenerated: [],
    rewired: [],
    recomposed: 0,
    jobs: [],
    stages: [],
    saved: null,
    ...overrides,
  }
}

function depsFor(w: World): CorrectionLoopDeps {
  const store: SessionStore = {
    updateArtifacts: (_id, artifacts) => {
      w.saved = structuredClone(artifacts)
      return Promise.resolve()
    },
    updateStage: (_id, stage) => {
      w.stages.push(stage)
      return Promise.resolve()
    },
    updateStatus: () => Promise.resolve(),
  }

  const toolPass: ToolPass = async (options) => {
    const proposals = w.script[w.modelCalls] ?? []
    w.modelCalls++
    const tool = options.tools.find((t) => t.name === 'propose_change')
    if (!tool) throw new Error('no propose_change tool')
    for (const proposal of proposals) {
      await tool.handle({
        instruction: 'make it stronger',
        expectedEffect: 'the safety factor rises above 2',
        findingCheckIds: ['fea-bracket'],
        ...proposal,
      })
    }
    return { text: '' }
  }

  const runJob = ((options: {
    type: string
    payload: Record<string, unknown>
  }) => {
    const { type, payload } = options
    w.jobs.push(
      type === 'sim.fea' ? `${type}:${String(payload.nodeTempId)}` : type,
    )
    if (type === 'sim.fea') {
      const safetyFactor = w.strength[String(payload.stepFileId)] ?? 0
      return Promise.resolve({
        ok: safetyFactor >= 1,
        issues: [],
        safetyFactor,
        maxDisplacementMm: 0.1,
        fixedFaces: 1,
        loadedFaces: 1,
        runSeconds: 1,
      })
    }
    if (type === 'sim.mass') {
      const parts = payload.parts as Array<{ tempId: string; name: string }>
      return Promise.resolve({
        ok: true,
        issues: [],
        totalMassKg: 0.3,
        parts: parts.map((p) => ({
          tempId: p.tempId,
          name: p.name,
          volumeMm3: 1000,
          massKg: 0.1,
          centerOfMass: zero,
        })),
      })
    }
    return Promise.reject(new Error(`unexpected job ${type}`))
  }) as unknown as RunJob

  const rootOf = (session: DesignSession) => {
    const root = session.artifacts?.bom?.rootAssembly
    if (!root) throw new Error('fixture has no BOM')
    return root
  }

  return {
    store,
    toolPass,
    runJob,
    // eslint-disable-next-line @typescript-eslint/require-await -- stands in for an async generator stage
    regeneratePart: async function* (session, tempId) {
      const node = findBomNode(rootOf(session), tempId)
      if (!node?.cadGeneration?.stepFileKey) throw new Error('fixture')
      w.regenerated.push(tempId)
      const before = w.strength[node.cadGeneration.stepFileKey] ?? 0
      const stepFileKey = `step-${tempId}-v${w.regenerated.length + 1}`
      w.strength[stepFileKey] = w.reshape(before, tempId)
      node.cadGeneration = { ...node.cadGeneration, stepFileKey }
      w.abortDuringRegeneration?.abort()
      yield { type: 'llm_text', text: `regenerated ${tempId}` }
    },
    // eslint-disable-next-line @typescript-eslint/require-await -- stands in for an async generator stage
    runAssembly: async function* (session) {
      w.recomposed++
      const composition = rootOf(session).assemblyComposition
      if (composition) {
        composition.status = 'complete'
        composition.assemblyStepFileKey = `step-root-v${w.recomposed + 1}`
      }
      // The real stage announces itself; a correction must not pass that on.
      yield { type: 'stage_change', stage: 'assembly_review' }
    },
    // eslint-disable-next-line @typescript-eslint/require-await -- stands in for an async generator stage
    runElectronics: async function* (session, _signal, revise) {
      const board = session.artifacts?.electronics?.boards[0]
      const node = findBomNode(rootOf(session), 'pcb')
      if (!board || !node?.cadGeneration || !revise) throw new Error('fixture')
      w.rewired.push(revise.boardTempId)
      const step = `step-pcb-v${w.rewired.length + 1}`
      board.files = { step }
      node.cadGeneration = { ...node.cadGeneration, stepFileKey: step }
      w.rewire(w)
      yield { type: 'llm_text', text: 'board revised' }
    },
    // eslint-disable-next-line @typescript-eslint/require-await, require-yield -- stands in for an async generator stage
    runFirmware: async function* () {
      throw new Error('no firmware in this design')
    },
  }
}

async function run(
  artifacts: DesignArtifacts,
  w: World,
  signal?: AbortSignal,
): Promise<Array<StageEvent>> {
  const events: Array<StageEvent> = []
  for await (const event of runCorrectionLoop(
    sessionFor(artifacts),
    signal,
    depsFor(w),
  )) {
    events.push(event)
  }
  return events
}

const geometry = (targetTempId: string): ProposalInput => ({
  kind: 'part_geometry',
  targetTempId,
})

function loopOf(artifacts: DesignArtifacts) {
  if (!artifacts.iteration) throw new Error('the loop recorded nothing')
  return artifacts.iteration
}

describe('runCorrectionLoop', () => {
  it('(a) never runs more rounds than its limit', async () => {
    const artifacts = design({ maxLoops: 2, maxAttemptsPerFinding: 5 })
    // Every regeneration helps a little and never enough: the only thing
    // that can stop this is the limit.
    const w = world({
      reshape: (before) => before + 0.2,
      script: Array.from({ length: 10 }, () => [geometry('bracket')]),
    })
    await run(artifacts, w)

    const loop = loopOf(artifacts)
    expect(loop.iterations).toHaveLength(2)
    expect(w.modelCalls).toBe(2)
    expect(w.regenerated).toEqual(['bracket', 'bracket'])
    expect(loop.state).toBe('exhausted')
    expect(loop.openFindings?.map((f) => f.checkId)).toEqual(['fea-bracket'])

    // Asking again buys nothing: the limit is per session.
    await run(artifacts, w)
    expect(loopOf(artifacts).iterations).toHaveLength(2)
    expect(w.modelCalls).toBe(2)
    expect(w.regenerated).toHaveLength(2)
  })

  it('(a) clamps a limit no session should have', async () => {
    const artifacts = design({ maxLoops: 1e9, maxAttemptsPerFinding: 1e9 })
    const w = world({
      reshape: (before) => before + 0.01,
      script: Array.from({ length: 50 }, (_, i) => [
        geometry(i % 2 === 0 ? 'bracket' : 'cover'),
      ]),
    })
    await run(artifacts, w)
    const loop = loopOf(artifacts)
    expect(loop.limits).toEqual({ maxLoops: 10, maxAttemptsPerFinding: 5 })
    expect(loop.iterations.length).toBeLessThanOrEqual(10)
    expect(w.modelCalls).toBeLessThanOrEqual(10)
    expect(['exhausted', 'resolved']).toContain(loop.state)
  })

  it('(b) pauses on changes that need approval and applies none of them', async () => {
    const artifacts = design()
    const before = structuredClone(artifacts.bom)
    const w = world({
      script: [
        [
          { kind: 'bom', targetTempId: 'bracket' },
          { kind: 'circuit', targetTempId: 'pcb' },
          { kind: 'requirement', targetTempId: 'r1' },
        ],
      ],
    })
    const events = await run(artifacts, w)

    const loop = loopOf(artifacts)
    expect(loop.state).toBe('awaiting_approval')
    expect(events.at(-1)?.type).toBe('paused')
    expect(loop.iterations[0]?.changes.map((c) => c.status)).toEqual([
      'proposed',
      'proposed',
      'proposed',
    ])
    expect(loop.iterations[0]?.changes.every((c) => !c.autoApplicable)).toBe(
      true,
    )
    expect(pendingApprovals(loop)).toHaveLength(3)
    // The design is untouched and nothing was re-run.
    expect(artifacts.bom).toEqual(before)
    expect([w.regenerated, w.rewired, w.jobs]).toEqual([[], [], []])
    expect(w.recomposed).toBe(0)

    // Asking again without deciding changes nothing — and asks no model.
    await run(artifacts, w)
    expect(loopOf(artifacts).state).toBe('awaiting_approval')
    expect(w.modelCalls).toBe(1)
    expect([w.regenerated, w.rewired]).toEqual([[], []])
  })

  it('(b) does not let a proposal grant itself authority', async () => {
    const artifacts = design()
    const w = world()
    const events: Array<StageEvent> = []
    for await (const event of runCorrectionLoop(
      sessionFor(artifacts),
      undefined,
      {
        ...depsFor(w),
        // A proposer that claims its circuit change is pre-approved and
        // needs no one's say-so.
        propose: () =>
          Promise.resolve({
            dropped: [],
            changes: [
              {
                id: 'x',
                kind: 'circuit',
                targetTempId: 'pcb',
                targetName: 'Controller PCB Assembly',
                instruction: 'swap the regulator',
                findingCheckIds: ['fea-bracket'],
                expectedEffect: '',
                autoApplicable: true,
                status: 'approved',
              },
            ],
          }),
      },
    )) {
      events.push(event)
    }
    expect(w.rewired).toEqual([])
    expect(loopOf(artifacts).state).toBe('awaiting_approval')
    expect(loopOf(artifacts).iterations[0]?.changes[0]).toMatchObject({
      status: 'proposed',
      autoApplicable: false,
    })
  })

  it('(b) hands an approved BOM change back to its stage instead of making it', async () => {
    const artifacts = design()
    const w = world({ script: [[{ kind: 'bom', targetTempId: 'bracket' }]] })
    await run(artifacts, w)
    const [change] = pendingApprovals(loopOf(artifacts))
    if (!change) throw new Error('nothing awaiting approval')
    decideProposedChanges(loopOf(artifacts), [
      { changeId: change.id, approved: true },
    ])
    const before = structuredClone(artifacts.bom)

    const events = await run(artifacts, w)
    expect(artifacts.bom).toEqual(before)
    expect(events.at(-1)?.type).toBe('paused')
    expect(upstreamGuidance(loopOf(artifacts))).toMatchObject([
      { stage: 'bom_drafting', change: { id: change.id, status: 'approved' } },
    ])
    expect(loopOf(artifacts).iterations[0]?.outcome).toBe('stopped')
    expect(w.jobs).toEqual([])
  })

  it('(c) retires a check that did not improve instead of trying again', async () => {
    const artifacts = design()
    // The regeneration changes the part and not its strength.
    const w = world({
      reshape: (before) => before,
      script: Array.from({ length: 5 }, () => [geometry('bracket')]),
    })
    await run(artifacts, w)

    const loop = loopOf(artifacts)
    expect(w.modelCalls).toBe(1)
    expect(w.regenerated).toEqual(['bracket'])
    expect(loop.iterations).toHaveLength(1)
    expect(loop.iterations[0]?.outcome).toBe('no_progress')
    expect(loop.state).toBe('exhausted')
    expect(loop.openFindings).toEqual([
      { checkId: 'fea-bracket', reason: 'the last change did not improve it' },
    ])
  })

  it('(d) re-runs every check on what changed — passed ones too — and nothing else', async () => {
    const artifacts = design()
    const w = world({ script: [[geometry('bracket')]] })
    const events = await run(artifacts, w)

    // The bracket's own stress check, and the mass check that had passed:
    // both exercise the bracket. The cover's stress check does not.
    expect([...w.jobs].sort()).toEqual(['sim.fea:bracket', 'sim.mass'])
    const byId = new Map(
      (artifacts.simulation?.checks ?? []).map((c) => [c.id, c]),
    )
    expect(byId.get('fea-bracket')).toMatchObject({
      status: 'passed',
      iteration: 1,
    })
    expect(byId.get('mass')).toMatchObject({ status: 'passed', iteration: 1 })
    expect(byId.get('fea-cover')?.iteration).toBeUndefined()

    const loop = loopOf(artifacts)
    expect(loop.state).toBe('resolved')
    expect(loop.iterations[0]?.outcome).toBe('resolved')
    expect(loop.iterations[0]?.changes[0]?.status).toBe('applied')
    expect(artifacts.simulation?.verification.r1?.verdict).toBe('verified')

    // The assembly above the bracket was recomposed, without the borrowed
    // stage moving the session: its stage is put back, and no stage event
    // escapes the loop.
    expect(w.recomposed).toBe(1)
    expect(w.stages).toEqual(['simulation_review'])
    expect(events.some((e) => e.type === 'stage_change')).toBe(false)
  })

  it('(e) on resume applies what was approved and discards what was rejected', async () => {
    const w = world({
      // Pretend the board change is what fixes the bracket's finding.
      rewire: (state) => {
        state.strength['step-bracket'] = 2.5
      },
      script: [
        [
          { kind: 'circuit', targetTempId: 'pcb' },
          { kind: 'requirement', targetTempId: 'r1' },
        ],
      ],
    })
    await run(design(), w)
    expect(w.rewired).toEqual([])

    // A later request: the session is read back from what was persisted.
    const resumed = structuredClone(w.saved)
    if (!resumed) throw new Error('nothing was persisted')
    const waiting = pendingApprovals(loopOf(resumed))
    const circuit = waiting.find((c) => c.kind === 'circuit')
    const relaxed = waiting.find((c) => c.kind === 'requirement')
    if (!circuit || !relaxed) throw new Error('changes were not persisted')
    expect(
      decideProposedChanges(loopOf(resumed), [
        { changeId: circuit.id, approved: true },
        { changeId: relaxed.id, approved: false },
        { changeId: 'no-such-change', approved: true },
      ]),
    ).toEqual({ approved: 1, rejected: 1, ignored: ['no-such-change'] })

    await run(resumed, w)

    const loop = loopOf(resumed)
    const statuses = Object.fromEntries(
      (loop.iterations[0]?.changes ?? []).map((c) => [c.kind, c.status]),
    )
    expect(statuses).toEqual({ circuit: 'applied', requirement: 'rejected' })
    expect(w.rewired).toEqual(['pcb'])
    // The rejected change produced no guidance for any stage.
    expect(upstreamGuidance(loop)).toEqual([])
    // Resuming did not ask the model again for the same round.
    expect(w.modelCalls).toBe(1)
    expect(loop.iterations).toHaveLength(1)
    expect(loop.state).toBe('resolved')
    // A decided change cannot be decided again.
    expect(
      decideProposedChanges(loop, [{ changeId: relaxed.id, approved: true }])
        .ignored,
    ).toEqual([relaxed.id])
  })

  it('(f) stops on abort without applying anything further, and resumes without redoing', async () => {
    const controller = new AbortController()
    const w = world({
      abortDuringRegeneration: controller,
      script: [[geometry('bracket'), geometry('cover')]],
    })
    const events = await run(design(), w, controller.signal)

    // The first change was in flight when the abort came and completed; the
    // second was never started, and nothing was re-run.
    expect(w.regenerated).toEqual(['bracket'])
    expect(w.jobs).toEqual([])
    expect(events.some((e) => e.type === 'paused')).toBe(false)
    const saved = structuredClone(w.saved)
    if (!saved) throw new Error('nothing was persisted')
    expect(loopOf(saved).state).toBe('idle')
    expect(loopOf(saved).iterations[0]?.changes.map((c) => c.status)).toEqual([
      'applied',
      'proposed',
    ])

    // Resumed: the bracket is not regenerated a second time.
    w.abortDuringRegeneration = undefined
    await run(saved, w)
    expect(w.regenerated).toEqual(['bracket', 'cover'])
    expect(w.modelCalls).toBe(1)
    expect(loopOf(saved).iterations).toHaveLength(1)
    expect(loopOf(saved).iterations[0]?.changes.map((c) => c.status)).toEqual([
      'applied',
      'applied',
    ])
    // Both parts changed, so all three checks were owed a re-run.
    expect([...w.jobs].sort()).toEqual([
      'sim.fea:bracket',
      'sim.fea:cover',
      'sim.mass',
    ])
    expect(loopOf(saved).state).toBe('resolved')
  })

  it('(f) applies nothing at all when already aborted', async () => {
    const controller = new AbortController()
    controller.abort()
    const artifacts = design()
    const w = world({ script: [[geometry('bracket')]] })
    await run(artifacts, w, controller.signal)
    expect(w.modelCalls).toBe(0)
    expect(w.regenerated).toEqual([])
    expect(loopOf(artifacts).iterations).toEqual([])
    expect(loopOf(artifacts).state).toBe('idle')
  })
})

describe('assertionsOf', () => {
  // The correction loop accepts a rewritten calculation only when this
  // matches: it may change the design, never the limit it is held to.
  const calc = (assertions: unknown) =>
    ({ spec: { script: 'x = 1', assertions } }) as unknown as SimulationCheck

  it('reads the same limits in another order as the same', () => {
    expect(
      assertionsOf(
        calc([
          { name: 'margin', min: 1 },
          { name: 'height', max: 80 },
        ]),
      ),
    ).toBe(
      assertionsOf(
        calc([
          { max: 80, name: 'height' },
          { min: 1, name: 'margin' },
        ]),
      ),
    )
  })

  it('tells a loosened, dropped or renamed limit apart', () => {
    const original = assertionsOf(calc([{ name: 'margin', min: 1 }]))
    expect(assertionsOf(calc([{ name: 'margin', min: 0.8 }]))).not.toBe(
      original,
    )
    expect(assertionsOf(calc([]))).not.toBe(original)
    expect(assertionsOf(calc([{ name: 'margin2', min: 1 }]))).not.toBe(original)
    expect(assertionsOf(calc([{ name: 'margin', min: 1, max: 9 }]))).not.toBe(
      original,
    )
  })
})
