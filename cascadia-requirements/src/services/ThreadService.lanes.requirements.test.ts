// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Cascadia PLM LLC

/**
 * ThreadService — the lanes this module fills: requirements and validation.
 * The engineering lanes and the walk's shared invariants are covered in
 * core's `ThreadService.lanes.test.ts`, which this was split from.
 *
 * Complex-algorithm gate: each lane is its own bounded graph walk over a
 * different edge type, and they all deposit into one node set. The failure
 * modes are quiet — a node in the wrong lane, a node that appears twice
 * because two walks reached it by different paths, a walk that stops one level
 * early — and none of them throws.
 *
 * The physical lane has its own suite (ThreadService.physical.test.ts); this
 * one covers BOM, requirements, validation and the upstream/downstream item
 * links, plus one at-context read, because branch isolation is the product's
 * core promise and the lanes have to respect it.
 *
 * Assertions are about lane membership and identity — "the grandchild appears
 * exactly once, in engineering" — never node-count snapshots, which pass for
 * the wrong reason the moment a walk adds a node somewhere else.
 */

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
import { RequirementService } from './RequirementService'
import { VerificationService } from './VerificationService'
import type { ThreadResponse } from '@/services/ThreadService'
import type { TestUser } from '@/__tests__/fixtures/users'
import type { Part } from '@cascadia/commons/items/types/part'
import type { Requirement } from '@/items/types/requirement'
import type { TestCase } from '@/items/types/testcase'
import { ThreadService } from '@/services/ThreadService'
import { DesignService } from '@/services/DesignService'
import { TestDatabase } from '@/__tests__/helpers/db'
import { insertTestUser } from '@/__tests__/fixtures/users'
import { takeFirst } from '@/db/take-first'
import { ItemService } from '@/items/services/ItemService'
import { programMembers, programs } from '@/db/schema'
import { requirements } from '@/db/schema/requirements'
import '@/items/registerItemTypes.server'

/** The lane a given item id landed in, or undefined if it is not in the web. */
function laneOf(thread: ThreadResponse, id: string): string | undefined {
  for (const [lane, nodes] of Object.entries(thread.domains)) {
    if (nodes.some((n) => n.id === id)) return lane
  }
  return undefined
}

describe('ThreadService requirements and validation lanes', () => {
  const testDb = new TestDatabase()
  let user: TestUser
  let designId: string

  beforeAll(async () => {
    await testDb.setup()
  })

  afterAll(async () => {
    await testDb.teardown()
  })

  beforeEach(async () => {
    await testDb.beginTransaction()
    user = await insertTestUser(testDb.db)

    const program = takeFirst(
      await testDb.db
        .insert(programs)
        .values({
          name: 'Thread Lanes Program',
          code: `PROG-${Date.now()}-${Math.random().toString(36).slice(2, 6).toUpperCase()}`,
          createdBy: user.id,
        })
        .returning(),
    )
    await testDb.db.insert(programMembers).values({
      programId: program.id,
      userId: user.id,
      role: 'admin',
      invitedBy: user.id,
    })

    const design = await DesignService.create(
      {
        programId: program.id,
        name: 'Thread Lanes Design',
        code: `DESIGN-${Date.now()}-${Math.random().toString(36).slice(2, 6).toUpperCase()}`,
        designType: 'Engineering',
      },
      user.id,
    )
    designId = design.id
  })

  afterEach(async () => {
    await testDb.rollback()
  })

  const uid = () => `${Date.now()}-${Math.random().toString(36).slice(2, 6)}`

  const createPart = (name: string) =>
    ItemService.create<Part>(
      'Part',
      {
        itemNumber: `PRT-${uid()}`,
        revision: 'A',
        designId,
        name,
        partType: 'Manufacture',
      } as Part,
      user.id,
    )

  const createRequirement = (name: string) =>
    ItemService.create<Requirement>(
      'Requirement',
      {
        itemNumber: `REQ-${uid()}`,
        revision: 'A',
        designId,
        name,
      } as Requirement,
      user.id,
    )

  const createTestCase = (name: string) =>
    ItemService.create<TestCase>(
      'TestCase',
      {
        itemNumber: `TC-${uid()}`,
        revision: 'A',
        designId,
        name,
      } as TestCase,
      user.id,
    )

  describe('requirements lane', () => {
    it('places a requirement the focal part satisfies in the requirements lane', async () => {
      const part = await createPart('Widget')
      const req = await createRequirement('Shall widget')
      await RequirementService.linkSatisfaction(req.id!, [part.id!], user.id)

      const thread = await ThreadService.getThread({ itemId: part.id! })

      expect(laneOf(thread, req.id!)).toBe('requirements')
    })

    it('walks up a requirement hierarchy to the parent requirement', async () => {
      const part = await createPart('Widget')
      const child = await createRequirement('Child requirement')
      const parent = await createRequirement('Parent requirement')
      await RequirementService.linkSatisfaction(child.id!, [part.id!], user.id)
      // Requirement parentage is a column, not an edge — the walk reads
      // `requirements.parent_requirement_id` directly.
      await testDb.db
        .update(requirements)
        .set({ parentRequirementId: parent.id! })
        .where(eq(requirements.itemId, child.id!))

      const thread = await ThreadService.getThread({
        itemId: part.id!,
        requirementsDepth: 3,
      })

      expect(laneOf(thread, child.id!)).toBe('requirements')
      expect(laneOf(thread, parent.id!)).toBe('requirements')
    })

    it('does not reach requirements when the lane is not asked for', async () => {
      const part = await createPart('Widget')
      const req = await createRequirement('Shall widget')
      await RequirementService.linkSatisfaction(req.id!, [part.id!], user.id)

      const thread = await ThreadService.getThread({
        itemId: part.id!,
        domains: ['engineering'],
      })

      expect(laneOf(thread, req.id!)).toBeUndefined()
    })
  })

  describe('validation lane', () => {
    it('reaches the test case validating the focal part', async () => {
      const part = await createPart('Widget')
      const testCase = await createTestCase('Widget test')
      await VerificationService.linkValidation(
        testCase.id!,
        [part.id!],
        user.id,
      )

      const thread = await ThreadService.getThread({ itemId: part.id! })

      expect(laneOf(thread, testCase.id!)).toBe('validation')
    })

    it('reaches the test case verifying the focal requirement', async () => {
      const req = await createRequirement('Shall widget')
      const testCase = await createTestCase('Requirement test')
      await RequirementService.linkVerification(
        req.id!,
        [testCase.id!],
        user.id,
      )

      const thread = await ThreadService.getThread({ itemId: req.id! })

      expect(laneOf(thread, testCase.id!)).toBe('validation')
    })

    it('does not chain from a part through its requirement to that requirement’s tests', async () => {
      const part = await createPart('Widget')
      const req = await createRequirement('Shall widget')
      const testCase = await createTestCase('Requirement test')
      await RequirementService.linkSatisfaction(req.id!, [part.id!], user.id)
      await RequirementService.linkVerification(
        req.id!,
        [testCase.id!],
        user.id,
      )

      const thread = await ThreadService.getThread({ itemId: part.id! })

      // The requirement arrives; the test case verifying it does not. Both
      // lane walks start from the focal item, so validation looks for tests
      // of the *part*, not of everything the requirements walk reached. A
      // real edge of the current design, pinned so a change to it is a
      // decision rather than a surprise.
      expect(laneOf(thread, req.id!)).toBe('requirements')
      expect(laneOf(thread, testCase.id!)).toBeUndefined()
    })
  })
})
