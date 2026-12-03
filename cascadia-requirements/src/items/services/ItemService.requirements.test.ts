// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Cascadia PLM LLC

/**
 * ItemService on this module's item types.
 *
 * The half of core's `ItemService.test.ts` that needs a Requirement: the
 * two-table create, read and update through the generic service, and the
 * `requirementType` alias on update. Real database, transaction per test.
 *
 * Run: npx vitest run cascadia-requirements/src/items/services/ItemService.requirements.test.ts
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
import type { TestUser } from '@/__tests__/fixtures/users'
import { TestDatabase } from '@/__tests__/helpers/db'
import { insertTestUser } from '@/__tests__/fixtures/users'
import { branches, commits, designs } from '@/db/schema'
import { requirements } from '@/db/schema/requirements'
import { takeFirst } from '@/db/take-first'
import { ItemService } from '@/items/services/ItemService'

// Import to register item types
import '@/items/registerItemTypes.server'

describe('ItemService with requirements', () => {
  const testDb = new TestDatabase()
  let user: TestUser
  let designId: string

  beforeAll(async () => {
    await testDb.setup()
  })

  afterAll(async () => {
    await testDb.teardown()
  })

  // Generate unique prefix for test isolation
  let uniquePrefix: string

  beforeEach(async () => {
    await testDb.beginTransaction()

    // Generate unique prefix for this test run
    uniquePrefix = `T${Date.now()}-${Math.random().toString(36).slice(2, 6).toUpperCase()}`

    // Create test user (let fixture generate unique email)
    user = await insertTestUser(testDb.db)

    // Create test design
    const createdDesign = takeFirst(
      await testDb.db
        .insert(designs)
        .values({
          name: 'Test Design',
          code: `PROD-${uniquePrefix}`,
          designType: 'Engineering',
          createdBy: user.id,
        })
        .returning(),
    )

    // Create main branch first (head unset), then the initial commit on it —
    // commits.branch_id is a real FK now, so the old placeholder-then-fixup
    // order cannot insert.
    const mainBranch = takeFirst(
      await testDb.db
        .insert(branches)
        .values({
          designId: createdDesign.id,
          name: 'main',
          branchType: 'main',
          createdBy: user.id,
        })
        .returning(),
    )

    const initialCommit = takeFirst(
      await testDb.db
        .insert(commits)
        .values({
          designId: createdDesign.id,
          branchId: mainBranch.id,
          message: 'Initial commit',
          createdBy: user.id,
        })
        .returning(),
    )

    await testDb.db
      .update(branches)
      .set({ headCommitId: initialCommit.id, baseCommitId: initialCommit.id })
      .where(eq(branches.id, mainBranch.id))

    // Update design with default branch
    const [updated] = await testDb.db
      .update(designs)
      .set({ defaultBranchId: mainBranch.id })
      .where(eq(designs.id, createdDesign.id))
      .returning()

    expect(updated).toBeDefined()
    designId = updated!.id
  })

  afterEach(async () => {
    await testDb.rollback()
  })

  describe('update', () => {
    // `requirementType` is documented on the PUT body and was accepted and
    // dropped: the update landed nowhere and a re-read returned the old
    // value. Assert the stored value, not the call.
    it('stores a requirement type sent under the API name requirementType', async () => {
      const created = await ItemService.create(
        'Requirement',
        {
          itemNumber: `REQ-${uniquePrefix}-ALIAS-001`,
          revision: 'A',
          name: 'Alias Requirement',
          designId,
        } as any,
        user.id,
      )

      await ItemService.update(
        created.id,
        { requirementType: 'Performance' } as any,
        user.id,
      )

      const stored = takeFirst(
        await testDb.db
          .select()
          .from(requirements)
          .where(eq(requirements.itemId, created.id)),
      )
      expect(stored.type).toBe('Performance')
    })

    it('prefers an explicit type over the requirementType alias', async () => {
      const created = await ItemService.create(
        'Requirement',
        {
          itemNumber: `REQ-${uniquePrefix}-ALIAS-002`,
          revision: 'A',
          name: 'Alias Precedence Requirement',
          designId,
        } as any,
        user.id,
      )

      await ItemService.update(
        created.id,
        { type: 'Security', requirementType: 'Performance' } as any,
        user.id,
      )

      const stored = takeFirst(
        await testDb.db
          .select()
          .from(requirements)
          .where(eq(requirements.itemId, created.id)),
      )
      expect(stored.type).toBe('Security')
    })
  })

  describe('Requirement item type', () => {
    it('creates a Requirement with valid data', async () => {
      const reqData = {
        itemNumber: `REQ-${uniquePrefix}-001`,
        revision: 'A',
        name: 'Test Requirement',
        description: 'A functional requirement',
        type: 'Functional',
        priority: 'MustHave',
        designId,
      }

      const result = await ItemService.create(
        'Requirement',
        reqData as any,
        user.id,
      )

      expect(result).toBeDefined()
      expect(result.id).toBeDefined()
      expect(result.itemNumber).toBe(`REQ-${uniquePrefix}-001`)
    })

    it('retrieves Requirement with type-specific data', async () => {
      const reqData = {
        itemNumber: `REQ-${uniquePrefix}-002`,
        revision: 'A',
        name: 'Full Requirement',
        description: 'Complete requirement',
        type: 'Performance',
        priority: 'ShouldHave',
        acceptanceCriteria: 'Must pass all tests',
        source: 'Customer',
        category: 'Safety',
        designId,
      }

      const created = await ItemService.create(
        'Requirement',
        reqData as any,
        user.id,
      )
      const found = await ItemService.findById(created.id)

      expect((found as any)?.description).toBe('Complete requirement')
      expect((found as any)?.type).toBe('Performance')
      expect((found as any)?.priority).toBe('ShouldHave')
      expect((found as any)?.acceptanceCriteria).toBe('Must pass all tests')
    })

    it('updates Requirement-specific fields', async () => {
      const created = await ItemService.create(
        'Requirement',
        {
          itemNumber: `REQ-${uniquePrefix}-003`,
          revision: 'A',
          name: 'Update Requirement',
          type: 'Functional',
          designId,
        } as any,
        user.id,
      )

      const updated = await ItemService.update(
        created.id,
        {
          description: 'Reworded after review',
          priority: 'MustHave',
        } as any,
        user.id,
      )

      expect((updated as any).description).toBe('Reworded after review')
      expect((updated as any).priority).toBe('MustHave')
    })
  })
})
