// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Cascadia PLM LLC

/**
 * More simultaneous writers than database connections: requirements and tests
 *
 * The rule and the reasons are in core's
 * `cascadia-api/src/db/pool-exhaustion.race.test.ts`: code that holds a
 * database connection never waits for a second one. This module's writes all
 * end in the same place, the status a requirement derives from its tests, and
 * that is computed inside whichever transaction changed one of them — the
 * link's own included, through an effect core calls and does not know.
 *
 * Run: npx vitest run cascadia-requirements/src/services/pool-exhaustion.requirements.race.test.ts
 */

import { expect } from 'vitest'
import { and, eq } from 'drizzle-orm'
import type { SeededScope } from '@/__tests__/helpers/concurrent-db'
import { createPart, unique } from '@/__tests__/fixtures/pool-scenarios'
import {
  SmallPoolDatabase,
  describePoolScenarios,
  series,
} from '@/__tests__/helpers/small-pool'
import { items } from '@/db/schema'
import { requirements } from '@/db/schema/requirements'
import { ItemService } from '@/items/services/ItemService'
import { RequirementService } from '@/services/RequirementService'
import { VerificationService } from '@/services/VerificationService'

// Import to register item types
import '@/items/registerItemTypes.server'

const pool = new SmallPoolDatabase()

async function create(
  scope: SeededScope,
  itemType: 'Requirement' | 'TestCase',
  data: Record<string, unknown> = {},
): Promise<string> {
  const created = (await ItemService.create(
    itemType,
    {
      itemType,
      designId: scope.designId,
      name: `${itemType} ${unique()}`,
      ...data,
    } as never,
    scope.user.id,
  )) as { id: string }
  return created.id
}

/** A requirement, and the test that says whether it is met. */
async function createVerified(scope: SeededScope) {
  const requirementId = await create(scope, 'Requirement')
  const testCaseId = await create(scope, 'TestCase')
  await RequirementService.linkVerification(
    requirementId,
    [testCaseId],
    scope.user.id,
  )
  return { requirementId, testCaseId }
}

/** Every requirement of the scope stands where the callers left it. */
async function expectStatus(
  scope: SeededScope,
  callers: number,
  status: string,
) {
  const stored = await pool.db
    .select({ status: requirements.verificationStatus })
    .from(requirements)
    .innerJoin(items, eq(items.id, requirements.itemId))
    .where(and(eq(items.createdBy, scope.user.id), eq(items.isCurrent, true)))
  expect(stored).toEqual(Array.from({ length: callers }, () => ({ status })))
}

describePoolScenarios(pool, [
  {
    operation: 'creating a requirement',
    arrange: (scope, callers) =>
      Promise.resolve(
        Array.from(
          { length: callers },
          () => () => create(scope, 'Requirement'),
        ),
      ),
  },
  {
    operation: 'linking a test to a requirement',
    arrange: async (scope, callers) =>
      series(callers, async () => {
        const requirementId = await create(scope, 'Requirement')
        const testCaseId = await create(scope, 'TestCase')
        return () =>
          RequirementService.linkVerification(
            requirementId,
            [testCaseId],
            scope.user.id,
          )
      }),
  },
  {
    operation: 'linking a part to a requirement',
    arrange: async (scope, callers) =>
      series(callers, async () => {
        const requirementId = await create(scope, 'Requirement')
        const part = await createPart(scope)
        return () =>
          RequirementService.linkSatisfaction(
            requirementId,
            [part.id],
            scope.user.id,
          )
      }),
  },
  {
    operation: 'recording the result of a test',
    arrange: async (scope, callers) =>
      series(callers, async () => {
        const { testCaseId } = await createVerified(scope)
        return () =>
          VerificationService.recordExecution(
            testCaseId,
            { status: 'Passed' },
            scope.user.id,
          )
      }),
    expectStored: (scope, callers) => expectStatus(scope, callers, 'Passed'),
  },
  {
    operation: 'correcting the status of a test',
    arrange: async (scope, callers) =>
      series(callers, async () => {
        const { testCaseId } = await createVerified(scope)
        return () =>
          VerificationService.updateTestStatus(
            testCaseId,
            'Failed',
            scope.user.id,
          )
      }),
    expectStored: (scope, callers) => expectStatus(scope, callers, 'Failed'),
  },
  {
    operation: 'waiving the verification of a requirement',
    arrange: async (scope, callers) =>
      series(callers, async () => {
        const { requirementId } = await createVerified(scope)
        return () =>
          RequirementService.waiveVerification(
            requirementId,
            'Proven in the field',
            scope.user.id,
          )
      }),
    expectStored: (scope, callers) => expectStatus(scope, callers, 'Waived'),
  },
  {
    operation: 'taking a waiver back',
    arrange: async (scope, callers) =>
      series(callers, async () => {
        const { requirementId, testCaseId } = await createVerified(scope)
        await VerificationService.recordExecution(
          testCaseId,
          { status: 'Passed' },
          scope.user.id,
        )
        await RequirementService.waiveVerification(
          requirementId,
          'Proven in the field',
          scope.user.id,
        )
        return () =>
          RequirementService.clearVerificationWaiver(
            requirementId,
            scope.user.id,
          )
      }),
    expectStored: (scope, callers) => expectStatus(scope, callers, 'Passed'),
  },
])
