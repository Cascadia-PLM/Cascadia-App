// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Cascadia PLM LLC

import { rollUpVerification, shortfall } from '../simulation/verification'
import {
  checksToRerun,
  decideNextStep,
  isOscillation,
  partitionChanges,
} from './loop-policy'
import type {
  DesignChange,
  DesignIteration,
  IterationArtifacts,
  SimulationCheck,
} from '../multidomain-types'

function check(
  id: string,
  status: SimulationCheck['status'],
  extra: Partial<SimulationCheck> = {},
): SimulationCheck {
  return {
    id,
    discipline: 'mechanical',
    kind: 'structural_fea',
    title: id,
    description: '',
    requirementTempIds: [],
    nodeTempIds: [],
    selected: true,
    estimatedSeconds: 1,
    spec: {},
    status,
    ...extra,
  }
}

/** A failed stress check whose safety factor is `value` against a minimum of 2. */
const stress = (id: string, value: number) =>
  check(id, 'failed', {
    measurements: [{ name: 'safetyFactor', value, min: 2, pass: value >= 2 }],
  })

function change(
  checkId: string,
  overrides: Partial<DesignChange> = {},
): DesignChange {
  return {
    id: `c-${checkId}`,
    kind: 'part_geometry',
    targetTempId: 'bracket',
    targetName: 'Bracket',
    instruction: 'thicken',
    findingCheckIds: [checkId],
    expectedEffect: '',
    autoApplicable: true,
    status: 'applied',
    ...overrides,
  }
}

const round = (
  index: number,
  changes: Array<DesignChange>,
): DesignIteration => ({
  index,
  startedAt: '2026-01-01T00:00:00Z',
  failingCheckIds: changes.flatMap((c) => c.findingCheckIds),
  changes,
})

const state = (iterations: Array<DesignIteration>): IterationArtifacts => ({
  limits: { maxLoops: 3, maxAttemptsPerFinding: 2 },
  iterations,
  state: 'running',
})

describe('decideNextStep', () => {
  it('is resolved when nothing selected is failing, whatever was unticked', () => {
    const decision = decideNextStep(
      [check('a', 'passed'), check('b', 'failed', { selected: false })],
      state([]),
    )
    expect(decision).toEqual({ action: 'resolved' })
  })

  it('iterates on a fresh failure', () => {
    expect(decideNextStep([stress('fea', 0.8)], state([]))).toEqual({
      action: 'iterate',
      checkIds: ['fea'],
    })
  })

  it('retires a check after the per-finding attempt limit instead of trying forever', () => {
    const decision = decideNextStep(
      [stress('fea', 1.9)],
      state([round(1, [change('fea')]), round(2, [change('fea')])]),
    )
    expect(decision.action).toBe('stop')
    expect(decision.action === 'stop' && decision.open[0]?.checkId).toBe('fea')
  })

  it('retires a check whose number did not improve after an attempt', () => {
    // Safety factor 0.8 before the change and 0.81 after: not progress.
    const before = new Map([['fea', shortfall(stress('fea', 0.8))]])
    const decision = decideNextStep(
      [stress('fea', 0.81)],
      state([round(1, [change('fea')])]),
      before,
    )
    expect(decision).toMatchObject({
      action: 'stop',
      reason: 'no_eligible_findings',
    })
  })

  it('keeps going on a check that is improving', () => {
    const before = new Map([['fea', shortfall(stress('fea', 0.8))]])
    const decision = decideNextStep(
      [stress('fea', 1.6)],
      state([round(1, [change('fea')])]),
      before,
    )
    expect(decision).toEqual({ action: 'iterate', checkIds: ['fea'] })
  })

  it('stops at the loop limit and hands every open finding to the user', () => {
    const decision = decideNextStep(
      [stress('a', 1.0), stress('b', 1.0)],
      state([
        round(1, [change('x')]),
        round(2, [change('y')]),
        round(3, [change('z')]),
      ]),
    )
    expect(decision.action).toBe('stop')
    expect(decision.action === 'stop' && decision.reason).toBe('loop_limit')
    expect(
      decision.action === 'stop' && decision.open.map((o) => o.checkId),
    ).toEqual(['a', 'b'])
  })
})

describe('authority', () => {
  it('applies geometry and firmware changes itself and holds everything else for approval', () => {
    const { auto, needsApproval } = partitionChanges([
      change('a', { id: '1', kind: 'part_geometry' }),
      change('b', { id: '2', kind: 'firmware' }),
      change('c', { id: '3', kind: 'bom', autoApplicable: false }),
      change('d', { id: '4', kind: 'circuit', autoApplicable: false }),
      change('e', { id: '5', kind: 'requirement', autoApplicable: false }),
    ])
    expect(auto.map((c) => c.id)).toEqual(['1', '2'])
    expect(needsApproval.map((c) => c.id)).toEqual(['3', '4', '5'])
  })

  it('does not let a proposal mark a BOM change auto-applicable', () => {
    const { auto, needsApproval } = partitionChanges([
      change('a', { kind: 'bom', autoApplicable: true }),
    ])
    expect(auto).toHaveLength(0)
    expect(needsApproval).toHaveLength(1)
  })

  it('calls a third change of the same kind to the same node an oscillation', () => {
    const twice = [round(1, [change('a')]), round(2, [change('a')])]
    expect(
      isOscillation({ kind: 'part_geometry', targetTempId: 'bracket' }, twice),
    ).toBe(true)
    expect(
      isOscillation(
        { kind: 'part_geometry', targetTempId: 'bracket' },
        twice.slice(0, 1),
      ),
    ).toBe(false)
    expect(
      isOscillation({ kind: 'part_geometry', targetTempId: 'other' }, twice),
    ).toBe(false)
  })
})

describe('re-verification', () => {
  it('re-runs every selected check that touches a changed node, passed ones included', () => {
    const checks = [
      check('fea', 'failed', { nodeTempIds: ['bracket'] }),
      check('fit', 'passed', { nodeTempIds: ['bracket', 'motor'] }),
      check('erc', 'passed', { nodeTempIds: ['board'] }),
      check('skipped', 'skipped', {
        nodeTempIds: ['bracket'],
        selected: false,
      }),
    ]
    expect(checksToRerun(checks, new Set(['bracket']))).toEqual(['fea', 'fit'])
  })

  it('verifies a requirement only when every check tied to it ran and passed', () => {
    const verification = rollUpVerification(
      ['r1', 'r2', 'r3', 'r4'],
      [
        check('a', 'passed', { requirementTempIds: ['r1', 'r2'] }),
        check('b', 'failed', { requirementTempIds: ['r2'] }),
        check('c', 'skipped', { requirementTempIds: ['r3'] }),
      ],
    )
    expect(verification.r1?.verdict).toBe('verified')
    expect(verification.r2?.verdict).toBe('failed')
    expect(verification.r3?.verdict).toBe('not_run')
    expect(verification.r4?.verdict).toBe('not_covered')
  })
})
