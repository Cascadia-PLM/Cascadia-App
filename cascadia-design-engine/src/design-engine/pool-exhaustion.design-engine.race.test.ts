// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Cascadia PLM LLC

/**
 * More simultaneous writers than database connections: the design engine
 *
 * The rule and the reasons are in core's
 * `cascadia-api/src/db/pool-exhaustion.race.test.ts`: code that holds a
 * database connection never waits for a second one. The sessions' own writes
 * are short and local. Materializing is the opposite: one request that goes
 * through nearly every service there is, item after item, so it meets any of
 * them that breaks the rule.
 *
 * Run: npx vitest run cascadia-design-engine/src/design-engine/pool-exhaustion.design-engine.race.test.ts
 */

import { randomUUID } from 'node:crypto'
import { expect } from 'vitest'
import type { BomNodeDraft, DesignArtifacts } from '@/design-engine/types'
import type { SeededScope } from '@/__tests__/helpers/concurrent-db'
import {
  createDesign,
  createReleasedPart,
} from '@/__tests__/fixtures/pool-scenarios'
import {
  SmallPoolDatabase,
  describePoolScenarios,
  series,
} from '@/__tests__/helpers/small-pool'
import { MaterializationService } from '@/design-engine/materialize'
import { DesignSessionService } from '@/design-engine/session-service'
import { DesignSnapshotService } from '@/design-engine/snapshot-service'

// Import to register item types
import '@/items/registerItemTypes.server'

const pool = new SmallPoolDatabase()

const node = (
  tempId: string,
  children: Array<BomNodeDraft> = [],
): BomNodeDraft => ({
  tempId,
  name: `Part ${tempId}`,
  isNew: true,
  quantity: 1,
  partType: 'Manufacture',
  children,
  requirementTempIds: ['req-1'],
  rationale: 'Needed',
  confidence: 0.9,
})

/** An assembly of one part, and the requirement both answer. */
function drafted(): DesignArtifacts {
  return {
    description: 'A bracket',
    requirements: [
      {
        tempId: 'req-1',
        name: 'Holds 1 kg',
        description: 'The bracket must hold 1 kg',
        requirementType: 'Functional',
        priority: 'high',
        verificationMethod: 'Test',
        rationale: 'Primary use',
        confidence: 0.9,
        source: 'ai',
      },
    ],
    bom: {
      rootAssembly: node('asm-1', [node('part-1')]),
      proposedParts: [],
      requirementsCoverage: { 'req-1': ['part-1'] },
      uncoveredRequirements: [],
      validationIssues: [],
    },
    clarifications: [],
    userMessages: [],
  }
}

async function createSession(scope: SeededScope, designId?: string) {
  const session = await DesignSessionService.create(scope.user.id, {
    description: 'A bracket',
    programId: scope.programId,
    designId,
  })
  const artifacts = drafted()
  await DesignSessionService.updateArtifacts(session.id, artifacts)
  return { ...session, artifacts }
}

describePoolScenarios(pool, [
  {
    operation: 'confirming a stage',
    arrange: async (scope, callers) => {
      const sessions = await series(callers, () => createSession(scope))
      return sessions.map(
        ({ id, artifacts }) =>
          () =>
            DesignSnapshotService.create(id, 'bom_review', artifacts, 0),
      )
    },
  },
  {
    operation: 'taking a session and letting it go',
    arrange: async (scope, callers) => {
      const sessions = await series(callers, () => createSession(scope))
      return sessions.map(({ id }) => async () => {
        const claimId = await DesignSessionService.claimStream(id)
        await DesignSessionService.enqueueGuidance(id, {
          id: randomUUID(),
          text: 'Make it lighter',
          createdAt: new Date().toISOString(),
          stage: 'bom_drafting',
        })
        await DesignSessionService.drainGuidance(id)
        await DesignSessionService.releaseStream(id, claimId)
      })
    },
  },
  {
    operation: 'materializing a session into a design of its own',
    arrange: async (scope, callers) => {
      const sessions = await series(callers, () => createSession(scope))
      return sessions.map((session) => async () => {
        const result = await MaterializationService.execute(session, {
          userId: scope.user.id,
          keyScope: null,
        })
        pool.trackDesign(result.designId)
        expect(result.createdItems).toHaveLength(3)
      })
    },
  },
  {
    operation: 'materializing a session into a released design',
    arrange: async (scope, callers) => {
      const sessions = await series(callers, async () => {
        const designId = await createDesign(pool, scope)
        await createReleasedPart(scope, { designId })
        return createSession(scope, designId)
      })
      return sessions.map((session) => async () => {
        const result = await MaterializationService.execute(session, {
          userId: scope.user.id,
          keyScope: null,
        })
        expect(result.createdItems).toHaveLength(3)
      })
    },
  },
])
