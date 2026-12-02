// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Cascadia PLM LLC

/**
 * Stage flow: which stage a session enters next.
 *
 * Every transition in the engine asks this one function, so what it decides
 * is where a session's work — and its one write into PLM — happens. The
 * invariants: materialization is reached only after everything that applies
 * has run, never twice, and a stage nobody implements is never a place a
 * session can be left.
 */

import { afterEach, describe, expect, it } from 'vitest'
import {
  nextStageAfter,
  registerStageApplicability,
  unregisterStageApplicability,
} from './stage-flow'
import { DESIGN_SESSION_STAGE_ORDER } from './types'
import type { BomNodeDraft, DesignArtifacts, DesignSessionStage } from './types'

function node(overrides: Partial<BomNodeDraft>): BomNodeDraft {
  return {
    tempId: 'n',
    name: 'Node',
    isNew: true,
    quantity: 1,
    children: [],
    requirementTempIds: [],
    rationale: '',
    confidence: 1,
    ...overrides,
  }
}

function artifactsWith(
  children: Array<BomNodeDraft>,
  extra: Partial<DesignArtifacts> = {},
): DesignArtifacts {
  return {
    description: '',
    requirements: [],
    bom: {
      rootAssembly: node({ tempId: 'root', partType: 'Phantom', children }),
      proposedParts: [],
      requirementsCoverage: {},
      uncoveredRequirements: [],
      validationIssues: [],
    },
    clarifications: [],
    userMessages: [],
    ...extra,
  }
}

const withMadePart = artifactsWith([
  node({ tempId: 'bracket', partType: 'Manufacture' }),
])
const boughtOnly = artifactsWith([
  node({ tempId: 'screw', partType: 'Purchase' }),
])

/** Every stage a session passes through from `start` until it completes. */
function path(
  start: DesignSessionStage,
  artifacts: DesignArtifacts,
): Array<DesignSessionStage> {
  const visited: Array<DesignSessionStage> = []
  let stage = start
  // Bounded by the stage count: the walk only ever moves forward.
  while (visited.length < DESIGN_SESSION_STAGE_ORDER.length) {
    stage = nextStageAfter(stage, artifacts)
    visited.push(stage)
    if (stage === 'complete') break
  }
  return visited
}

describe('nextStageAfter', () => {
  afterEach(() => {
    unregisterStageApplicability('electronics_drafting')
    unregisterStageApplicability('firmware_drafting')
    unregisterStageApplicability('simulation')
  })

  it('runs CAD and assembly before materialization, and ends there', () => {
    expect(path('bom_review', withMadePart)).toEqual([
      'cad_generation',
      'cad_review',
      'assembly_composition',
      'assembly_review',
      'materialization',
      'complete',
    ])
  })

  it('sends a design with no geometry to generate straight to materialization', () => {
    expect(path('bom_review', boughtOnly)).toEqual([
      'materialization',
      'complete',
    ])
  })

  it('never leaves a session in a stage nobody registered', () => {
    const unimplemented: Array<DesignSessionStage> = [
      'electronics_drafting',
      'electronics_review',
      'firmware_drafting',
      'firmware_review',
      'simulation',
      'simulation_review',
    ]
    for (const stage of path('idle', withMadePart)) {
      expect(unimplemented).not.toContain(stage)
    }
  })

  it('enters a registered stage and its review gate, where its predicate says so', () => {
    registerStageApplicability(
      'electronics_drafting',
      (artifacts) => (artifacts.electronics?.boards.length ?? 0) > 0,
    )
    registerStageApplicability('simulation', () => true)

    // Registered, but this session has no board: still skipped.
    expect(nextStageAfter('bom_review', withMadePart)).toBe('cad_generation')

    const withBoard = artifactsWith(withMadePart.bom!.rootAssembly.children, {
      electronics: { boards: [{}] } as never,
    })
    expect(path('bom_review', withBoard)).toEqual([
      'electronics_drafting',
      'electronics_review',
      'cad_generation',
      'cad_review',
      'assembly_composition',
      'assembly_review',
      'simulation',
      'simulation_review',
      'materialization',
      'complete',
    ])
  })

  it('does not send an already-materialized session through materialization again', () => {
    // A session from when materialization came straight after the BOM: its
    // CAD stages ran afterwards, so confirming its assembly is the end.
    const legacy = artifactsWith(withMadePart.bom!.rootAssembly.children, {
      materializationResult: {
        designId: 'design-1',
        createdItems: [],
        bomRelationshipsCreated: 0,
      },
    })
    expect(nextStageAfter('assembly_review', legacy)).toBe('complete')
  })
})
