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
 * module's handlers answer. The claims between them are lines like any other,
 * but each records the two versions it was checked against, which a clone has
 * to follow or every claim in it would ask to be checked again.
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
import { StructureScenario } from '@/__tests__/fixtures/structure-scenario'
import { insertTestUser } from '@/__tests__/fixtures/users'
import { itemRelationships, itemVersions, items, programs } from '@/db/schema'
import { requirements, testCases, testPlans } from '@/db/schema/requirements'
import { takeFirst } from '@/db/take-first'
import { ItemTypeRegistry } from '@/items/registry'
import { ItemRelationshipService } from '@/items/services/ItemRelationshipService'
import {
  stampInitialAffirmation,
  suspectStateOf,
} from '@/items/trace-affirmation'
import { VERIFIED_BY_RELATIONSHIP } from '@/requirements/relationships'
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

    const mint = async (
      itemType: string,
      suffix: string,
      version: Partial<typeof items.$inferInsert> = {},
    ) => {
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
            ...version,
          })
          .returning(),
      )
      if (!row.isCurrent) return row
      await testDb.db.insert(itemVersions).values({
        itemId: row.id,
        commitId: initialCommit.id,
        changeType: 'added',
      })
      return row
    }
    const parent = await mint('Requirement', 'REQ-PARENT', { revision: 'B' })
    const child = await mint('Requirement', 'REQ-CHILD')
    // Derived before its parent was revised, so it names the revision it was
    // derived from
    const parentBefore = await mint('Requirement', 'REQ-PARENT', {
      masterId: parent.masterId,
      isCurrent: false,
    })
    const olderChild = await mint('Requirement', 'REQ-OLDER-CHILD')
    const plan = await mint('TestPlan', 'TP-001')
    const testCase = await mint('TestCase', 'TC-001')
    await testDb.db.insert(requirements).values([
      { itemId: parent.id, verificationStatus: 'NotStarted' },
      {
        itemId: child.id,
        parentRequirementId: parent.id,
        verificationStatus: 'NotStarted',
      },
      { itemId: parentBefore.id, verificationStatus: 'NotStarted' },
      {
        itemId: olderChild.id,
        parentRequirementId: parentBefore.id,
        verificationStatus: 'NotStarted',
      },
    ])
    await testDb.db.insert(testPlans).values({ itemId: plan.id })
    await testDb.db
      .insert(testCases)
      .values({ itemId: testCase.id, testPlanMasterId: plan.masterId })

    const claim = (target: { id: string }) => ({
      sourceId: testCase.id,
      targetId: target.id,
      relationshipType: VERIFIED_BY_RELATIONSHIP,
      createdBy: user.id,
    })
    await testDb.db.insert(itemRelationships).values([
      claim(child),
      claim(parentBefore),
      {
        ...claim(olderChild),
        metadata: stampInitialAffirmation(null, claim(olderChild), user.id),
      },
      {
        ...claim(parent),
        sourceId: plan.id,
        metadata: stampInitialAffirmation(
          null,
          { ...claim(parentBefore), sourceId: plan.id },
          user.id,
        ),
      },
    ])

    const result = await cloneDesignHandler.execute(
      {
        sourceDesignId: source.id,
        targetCode: `${uniquePrefix}-HTGT`,
        targetName: 'Hierarchy Clone',
        userId: user.id,
      },
      jobContext(),
    )
    expect(result.itemsCloned).toBe(5)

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
    for (const { id } of [child, olderChild]) {
      const [clonedChild] = await testDb.db
        .select({ parentRequirementId: requirements.parentRequirementId })
        .from(requirements)
        .where(eq(requirements.itemId, cloneOf(id).id))
      expect(clonedChild?.parentRequirementId).toBe(cloneOf(parent.id).id)
    }

    const [clonedCase] = await testDb.db
      .select({ testPlanMasterId: testCases.testPlanMasterId })
      .from(testCases)
      .where(eq(testCases.itemId, cloneOf(testCase.id).id))
    expect(clonedCase?.testPlanMasterId).toBe(cloneOf(plan.id).masterId)
    expect(clonedCase?.testPlanMasterId).not.toBe(plan.masterId)

    // A claim that held holds in the clone, between the clone's own items. One
    // checked against a revision that has been replaced is still to be looked
    // at there. Older ones record no check, and count as checked when written.
    const claims = await testDb.db
      .select({ line: itemRelationships })
      .from(itemRelationships)
      .innerJoin(items, eq(items.id, itemRelationships.sourceId))
      .where(eq(items.designId, result.designId))
    const suspect = new Map(
      claims.map(({ line }) => [
        `${line.sourceId} ${line.targetId}`,
        suspectStateOf(line, line.targetId).suspect,
      ]),
    )
    const between = (from: string, to: string) =>
      suspect.get(`${cloneOf(from).id} ${cloneOf(to).id}`)
    expect(between(testCase.id, child.id)).toBe(false)
    expect(between(testCase.id, olderChild.id)).toBe(false)
    expect(between(testCase.id, parent.id)).toBe(true)
    expect(between(plan.id, parent.id)).toBe(true)
    expect(claims).toHaveLength(4)

    // And the source plan still lists only its own case.
    expect(
      (await VerificationService.getTestCasesForPlan(plan.id)).map(
        (tc) => tc.id,
      ),
    ).toEqual([testCase.id])
  })

  /** A requirement released as revision A, one derived from it, a test case. */
  async function releasedRequirement() {
    const s = new StructureScenario(testDb)
    await s.start()
    // A requirement is released from Approved. How it gets there is not what
    // this is about
    const approved = (id: string) =>
      testDb.db.update(items).set({ state: 'Approved' }).where(eq(items.id, id))
    await s.make('Requirement', 'REQ', { type: 'Functional' })
    await s.make('Requirement', 'DERIVED', {
      type: 'Functional',
      parentRequirementId: s.item('REQ').id,
    })
    for (const name of ['REQ', 'DERIVED']) await approved(s.item(name).id)
    await s.releaseAll()
    await s.make('TestCase', 'TC')

    /** Nobody protects a test case, so the link is on main's own. */
    const link = (requirementId: string) =>
      ItemRelationshipService.addRelationship(
        s.item('TC').id,
        requirementId,
        VERIFIED_BY_RELATIONSHIP,
        s.user.id,
      )
    const cloneOfIt = async () => {
      const { designId, relationshipsLeftOut } =
        await cloneDesignHandler.execute(
          {
            sourceDesignId: s.designId,
            targetCode: `CLONE-${randomUUID().slice(0, 8).toUpperCase()}`,
            targetName: 'Clone',
            userId: s.user.id,
          },
          jobContext(),
        )
      const links = await testDb.db
        .select({ targetId: itemRelationships.targetId })
        .from(itemRelationships)
        .innerJoin(items, eq(items.id, itemRelationships.sourceId))
        .where(eq(items.designId, designId))
      return { designId, counts: [links.length, relationshipsLeftOut?.length] }
    }
    return { s, approved, link, cloneOfIt }
  }

  it('has no test link that was made on a change order, before it is released', async () => {
    const { s, approved, link, cloneOfIt } = await releasedRequirement()
    const order = await s.order('Next')
    await s.lock(order, 'REQ')
    await link(await s.on(order, 'REQ'))

    expect((await cloneOfIt()).counts).toEqual([0, 1])
    await approved(await s.on(order, 'REQ'))
    await s.release(order)
    expect((await cloneOfIt()).counts).toEqual([1, 0])
  })

  it('has the test link main has, though a change order has one for the same requirement', async () => {
    const { s, approved, link, cloneOfIt } = await releasedRequirement()
    // As before the first release: main refuses it now
    await testDb.db.insert(itemRelationships).values({
      sourceId: s.item('TC').id,
      targetId: await s.onMain('REQ'),
      relationshipType: VERIFIED_BY_RELATIONSHIP,
      createdBy: s.user.id,
    })
    const next = await s.order('B')
    await s.lock(next, 'REQ')
    await approved(await s.on(next, 'REQ'))
    await s.release(next)
    const open = await s.order('C')
    await s.lock(open, 'REQ')
    await link(await s.on(open, 'REQ'))
    // Rows made in one transaction all have its time
    await testDb.db
      .update(items)
      .set({ createdAt: new Date(Date.now() + 60_000) })
      .where(eq(items.id, await s.on(open, 'REQ')))

    expect((await cloneOfIt()).counts).toEqual([1, 1])
  })

  it('goes on naming a parent and a test plan that were moved to another design', async () => {
    const s = new StructureScenario(testDb)
    await s.start()
    await s.make('Requirement', 'PARENT', { type: 'Functional' })
    await s.make('TestPlan', 'PLAN')
    await s.make('TestCase', 'CASE', { testPlanId: s.item('PLAN').id })
    const library = await DesignService.create(
      {
        programId: s.programId,
        name: 'Library',
        code: `LIB-${randomUUID().slice(0, 8).toUpperCase()}`,
        designType: 'Library',
      },
      s.user.id,
    )
    // A change order was cancelled that had a copy of each, which stays behind
    const leftBehind = async (name: string) => {
      const { id } = s.item(name)
      const [moved] = await testDb.db
        .update(items)
        .set({ designId: library.id })
        .where(eq(items.id, id))
        .returning()
      const copy = takeFirst(
        await testDb.db
          .insert(items)
          .values({
            ...moved!,
            id: undefined,
            designId: s.designId,
            revision: '-0a1b2c3d',
            isCurrent: false,
          })
          .returning(),
      )
      return copy.id
    }
    await leftBehind('PLAN')
    const parents = [s.item('PARENT').id, await leftBehind('PARENT')]
    for (const parentRequirementId of parents) {
      await s.make('Requirement', `CHILD OF ${parentRequirementId}`, {
        type: 'Functional',
        parentRequirementId,
      })
    }

    const { designId } = await cloneDesignHandler.execute(
      {
        sourceDesignId: s.designId,
        targetCode: `CLONE-${randomUUID().slice(0, 8).toUpperCase()}`,
        targetName: 'Clone',
        userId: s.user.id,
      },
      jobContext(),
    )

    const cases = await testDb.db
      .select({ plan: testCases.testPlanMasterId })
      .from(testCases)
      .innerJoin(items, eq(items.id, testCases.itemId))
      .where(eq(items.designId, designId))
    expect(cases).toEqual([{ plan: s.item('PLAN').masterId }])
    const children = await testDb.db
      .select({ parent: requirements.parentRequirementId })
      .from(requirements)
      .innerJoin(items, eq(items.id, requirements.itemId))
      .where(eq(items.designId, designId))
    expect(children.map(({ parent }) => parent).sort()).toEqual(parents.sort())
  })

  it('names no requirement and no test plan main no longer has', async () => {
    const { s, cloneOfIt } = await releasedRequirement()
    await s.make('TestPlan', 'PLAN')
    await s.make('TestCase', 'PLANNED', { testPlanId: s.item('PLAN').id })
    for (const id of [s.item('PLAN').id, await s.onMain('REQ')]) {
      await testDb.db
        .update(items)
        .set({ isDeleted: true, isCurrent: false })
        .where(eq(items.id, id))
    }

    const { designId } = await cloneOfIt()

    const cases = await testDb.db
      .select({ plan: testCases.testPlanMasterId })
      .from(testCases)
      .innerJoin(items, eq(items.id, testCases.itemId))
      .where(eq(items.designId, designId))
    expect(cases).toEqual([{ plan: null }, { plan: null }])
    const derived = await testDb.db
      .select({ parent: requirements.parentRequirementId })
      .from(requirements)
      .innerJoin(items, eq(items.id, requirements.itemId))
      .where(eq(items.designId, designId))
    expect(derived).toEqual([{ parent: null }])
  })
})
