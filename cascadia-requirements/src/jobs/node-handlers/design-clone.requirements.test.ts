// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Cascadia PLM LLC

/**
 * Cloning a design that holds this module's items.
 *
 * Gate 1. A clone copies every extension row, and two of this module's
 * columns point at other items of the same design: a derived requirement's
 * parent and a test case's plan. Copied as they stand they would leave the
 * clone's hierarchy hanging off the source design — a requirement whose
 * parent lives elsewhere, a plan in the source that lists the clone's case.
 * Core's handler knows nothing of either column; it asks each type handler to
 * re-point its own (`TypeHandler.repointClone`), and this pins that the
 * module's handlers answer.
 *
 * Run: npx vitest run cascadia-requirements/src/jobs/node-handlers/design-clone.requirements.test.ts
 */

import { randomUUID } from 'node:crypto'
import {
  afterAll,
  afterEach,
  beforeAll,
  beforeEach,
  describe,
  expect,
  it,
} from 'vitest'
import { eq } from 'drizzle-orm'
import type { TestUser } from '@/__tests__/fixtures/users'
import type { JobContext } from '@/jobs/types'
import { TestDatabase } from '@/__tests__/helpers/db'
import { insertTestUser } from '@/__tests__/fixtures/users'
import { itemVersions, items, programs } from '@/db/schema'
import { requirements, testCases, testPlans } from '@/db/schema/requirements'
import { takeFirst } from '@/db/take-first'
import { ItemTypeRegistry } from '@/items/registry'
import { DesignService } from '@/services/DesignService'
import { LifecycleService } from '@/services/LifecycleService'
import { VerificationService } from '@/services/VerificationService'
import { cloneDesignHandler } from '@/handlers/design-clone'

import '@/items/registerItemTypes.server'

/** A context that records nothing — progress and log calls are not under test. */
function jobContext(): JobContext {
  return {
    jobId: randomUUID(),
    attempt: 1,
    updateProgress: () => Promise.resolve(),
    log: {
      debug: () => Promise.resolve(),
      info: () => Promise.resolve(),
      warn: () => Promise.resolve(),
      error: () => Promise.resolve(),
    },
    signal: new AbortController().signal,
  }
}

describe('cloneDesignHandler with requirements', () => {
  const testDb = new TestDatabase()
  let user: TestUser
  let programId: string
  let uniquePrefix: string

  beforeAll(async () => {
    await testDb.setup()
    // The handler starts every clone at its type's initial lifecycle state,
    // read through the registry — which must hold the links global-setup seeded.
    await ItemTypeRegistry.reload()
  })

  afterAll(async () => {
    await testDb.teardown()
  })

  beforeEach(async () => {
    await testDb.beginTransaction()
    uniquePrefix = `DC${Date.now()}-${Math.random().toString(36).slice(2, 6).toUpperCase()}`
    user = await insertTestUser(testDb.db)
    const program = takeFirst(
      await testDb.db
        .insert(programs)
        .values({
          name: 'Clone Test Program',
          code: `PROG-${uniquePrefix}`,
          createdBy: user.id,
        })
        .returning(),
    )
    programId = program.id
  })

  afterEach(async () => {
    await testDb.rollback()
  })

  it("re-points a clone's hierarchy inside the clone", async () => {
    const source = await DesignService.create(
      {
        programId,
        name: 'Hierarchy Source',
        code: `${uniquePrefix}-HSRC`,
        designType: 'Engineering',
      },
      user.id,
    )
    const initialCommit = source.initialCommit
    if (!initialCommit) {
      throw new Error('An Engineering design is created with an initial commit')
    }

    const mint = async (itemType: string, suffix: string) => {
      const row = takeFirst(
        await testDb.db
          .insert(items)
          .values({
            masterId: randomUUID(),
            designId: source.id,
            itemNumber: `${uniquePrefix}-${suffix}`,
            revision: 'A',
            itemType,
            name: suffix,
            state: await LifecycleService.getInitialStateId(itemType),
            isCurrent: true,
            commitId: initialCommit.id,
            createdBy: user.id,
            modifiedBy: user.id,
          })
          .returning(),
      )
      await testDb.db.insert(itemVersions).values({
        itemId: row.id,
        commitId: initialCommit.id,
        changeType: 'added',
      })
      return row
    }
    const parent = await mint('Requirement', 'REQ-PARENT')
    const child = await mint('Requirement', 'REQ-CHILD')
    const plan = await mint('TestPlan', 'TP-001')
    const testCase = await mint('TestCase', 'TC-001')
    await testDb.db.insert(requirements).values([
      { itemId: parent.id, verificationStatus: 'NotStarted' },
      {
        itemId: child.id,
        parentRequirementId: parent.id,
        verificationStatus: 'NotStarted',
      },
    ])
    await testDb.db.insert(testPlans).values({ itemId: plan.id })
    await testDb.db
      .insert(testCases)
      .values({ itemId: testCase.id, testPlanMasterId: plan.masterId })

    const result = await cloneDesignHandler.execute(
      {
        sourceDesignId: source.id,
        targetCode: `${uniquePrefix}-HTGT`,
        targetName: 'Hierarchy Clone',
        userId: user.id,
      },
      jobContext(),
    )
    expect(result.itemsCloned).toBe(4)

    const cloned = await testDb.db
      .select({
        id: items.id,
        masterId: items.masterId,
        usageOf: items.usageOf,
      })
      .from(items)
      .where(eq(items.designId, result.designId))
    const cloneOf = (sourceId: string) => {
      const row = cloned.find((item) => item.usageOf === sourceId)
      if (!row) throw new Error(`no clone of ${sourceId}`)
      return row
    }

    // The derived requirement's parent is the clone's parent, not the
    // source's; the test case's plan is the clone's plan.
    const [clonedChild] = await testDb.db
      .select({ parentRequirementId: requirements.parentRequirementId })
      .from(requirements)
      .where(eq(requirements.itemId, cloneOf(child.id).id))
    expect(clonedChild?.parentRequirementId).toBe(cloneOf(parent.id).id)

    const [clonedCase] = await testDb.db
      .select({ testPlanMasterId: testCases.testPlanMasterId })
      .from(testCases)
      .where(eq(testCases.itemId, cloneOf(testCase.id).id))
    expect(clonedCase?.testPlanMasterId).toBe(cloneOf(plan.id).masterId)
    expect(clonedCase?.testPlanMasterId).not.toBe(plan.masterId)

    // And the source plan still lists only its own case.
    expect(
      (await VerificationService.getTestCasesForPlan(plan.id)).map(
        (tc) => tc.id,
      ),
    ).toEqual([testCase.id])
  })
})
