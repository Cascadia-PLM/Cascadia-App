// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Cascadia PLM LLC

import { beginUpstreamReentry, settleUpstreamReentry } from './upstream'
import type { DesignChange, SimulationCheck } from '../multidomain-types'
import type { BomNodeDraft, DesignArtifacts } from '../types'

function node(
  tempId: string,
  overrides: Partial<BomNodeDraft> = {},
): BomNodeDraft {
  return {
    tempId,
    name: tempId,
    isNew: true,
    quantity: 1,
    children: [],
    requirementTempIds: [],
    rationale: '',
    confidence: 1,
    partType: 'Manufacture',
    ...overrides,
  }
}

const done = (key: string) => ({
  status: 'complete' as const,
  stepFileKey: key,
})

function change(overrides: Partial<DesignChange>): DesignChange {
  return {
    id: 'c1',
    kind: 'bom',
    targetTempId: 'bracket',
    targetName: 'Bracket',
    instruction: 'Make it 5 mm thick',
    findingCheckIds: ['fea'],
    expectedEffect: 'Safety factor above 2',
    autoApplicable: false,
    status: 'approved',
    ...overrides,
  }
}

function check(id: string, status: SimulationCheck['status']): SimulationCheck {
  return {
    id,
    discipline: 'mechanical',
    kind: 'structural_fea',
    title: id,
    description: '',
    requirementTempIds: [],
    nodeTempIds: ['bracket'],
    selected: true,
    estimatedSeconds: 1,
    spec: {},
    status,
    summary: 'old result',
  }
}

function design(changes: Array<DesignChange>): DesignArtifacts {
  const root = node('root', {
    assemblyComposition: {
      status: 'complete',
      assemblyStepFileKey: 'root.step',
    },
    children: [
      node('bracket', { cadGeneration: done('bracket.step') }),
      node('cover', { cadGeneration: done('cover.step') }),
    ],
  })
  return {
    description: '',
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
    simulation: {
      checks: [check('fea', 'failed'), check('mass', 'passed')],
      verification: {},
    },
    iteration: {
      limits: { maxLoops: 3, maxAttemptsPerFinding: 2 },
      iterations: [
        {
          index: 1,
          startedAt: '',
          failingCheckIds: ['fea'],
          changes,
        },
      ],
      state: 'idle',
    },
  }
}

describe('upstream re-entry', () => {
  it('hands back nothing unless the user approved a BOM or requirement change', () => {
    for (const status of ['proposed', 'rejected', 'applied'] as const) {
      const artifacts = design([change({ status })])
      expect(beginUpstreamReentry(artifacts)).toBeNull()
      expect(artifacts.userMessages).toHaveLength(0)
      expect(artifacts.simulation?.checks[1]?.status).toBe('passed')
    }
    // An approved change of a kind the loop applies itself is not handed back.
    const geometry = design([change({ kind: 'part_geometry' })])
    expect(beginUpstreamReentry(geometry)).toBeNull()
  })

  it('turns an approved change into guidance exactly once', () => {
    const artifacts = design([change({})])
    expect(beginUpstreamReentry(artifacts)).toBe('bom_drafting')
    expect(artifacts.userMessages).toHaveLength(1)
    expect(artifacts.userMessages[0]?.text).toContain('Make it 5 mm thick')
    // Every result is forgotten: a changed BOM can move any number.
    expect(artifacts.simulation?.checks.map((c) => c.status)).toEqual([
      'planned',
      'planned',
    ])
    // A second call finds nothing left to hand back.
    expect(beginUpstreamReentry(artifacts)).toBeNull()
    expect(artifacts.userMessages).toHaveLength(1)
  })

  it('goes back as far as the earliest stage any change needs', () => {
    const artifacts = design([
      change({}),
      change({ id: 'c2', kind: 'requirement', targetTempId: 'r1' }),
    ])
    expect(beginUpstreamReentry(artifacts)).toBe('requirements_drafting')
  })

  it('regenerates only what the BOM change touched', () => {
    const artifacts = design([change({})])
    beginUpstreamReentry(artifacts)
    const root = artifacts.bom!.rootAssembly
    const bracket = root.children[0]!
    const cover = root.children[1]!
    bracket.cadGenerationHint = 'Bracket, 5 mm thick'

    expect(settleUpstreamReentry(artifacts)).toEqual(['bracket'])
    expect(bracket.cadGeneration).toBeUndefined()
    expect(cover.cadGeneration?.stepFileKey).toBe('cover.step')
    // The assembly above the changed part is recomposed.
    expect(root.assemblyComposition?.status).toBe('pending')
    expect(root.assemblyComposition?.assemblyStepFileKey).toBeUndefined()
    // And the baseline is spent: a later BOM confirm drops nothing more.
    cover.cadGenerationHint = 'changed later'
    expect(settleUpstreamReentry(artifacts)).toEqual([])
    expect(cover.cadGeneration?.stepFileKey).toBe('cover.step')
  })

  it('leaves everything in place when the BOM came back unchanged', () => {
    const artifacts = design([change({})])
    beginUpstreamReentry(artifacts)
    expect(settleUpstreamReentry(artifacts)).toEqual([])
    const root = artifacts.bom!.rootAssembly
    expect(root.children[0]?.cadGeneration?.stepFileKey).toBe('bracket.step')
    expect(root.assemblyComposition?.status).toBe('complete')
  })

  it('redesigns a board when a part soldered to it changed', () => {
    const artifacts = design([change({ targetTempId: 'reg' })])
    const root = artifacts.bom!.rootAssembly
    const board = node('pcb', {
      name: 'Controller PCB Assembly',
      cadGeneration: {
        status: 'complete',
        stepFileKey: 'pcb.step',
        generationMethod: 'ecad',
      },
      children: [node('reg', { partType: 'Purchase' })],
    })
    root.children.push(board)
    artifacts.electronics = {
      boards: [
        {
          boardTempId: 'pcb',
          name: board.name,
          circuit: { name: 'c', components: [], nets: [] },
          board: { widthMm: 1, heightMm: 1, mountingHoles: [] },
          rails: [],
          pinMap: [],
          status: 'board_ok',
        },
      ],
    }
    beginUpstreamReentry(artifacts)
    board.children[0]!.name = 'AP2112K-3.3 600 mA regulator'

    settleUpstreamReentry(artifacts)
    expect(artifacts.electronics.boards).toHaveLength(0)
    expect(board.cadGeneration).toBeUndefined()
    expect(root.children[0]?.cadGeneration?.stepFileKey).toBe('bracket.step')
  })
})
