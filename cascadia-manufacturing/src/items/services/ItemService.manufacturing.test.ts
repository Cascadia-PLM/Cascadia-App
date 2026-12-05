// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Cascadia PLM LLC

/**
 * ItemService Tests
 *
 * Integration tests for the ItemService class.
 * These tests run against a real database with transaction rollback for isolation.
 *
 * Run: npm run test -- src/items/services/ItemService.test.ts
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
import { ItemService } from '@/items/services/ItemService'
import { TestDatabase } from '@/__tests__/helpers/db'
import { insertTestUser } from '@/__tests__/fixtures/users'
import { ValidationError } from '@/errors'
import { LifecycleService } from '@/services/LifecycleService'
import { seedWorkOrderLifecycle } from '@/manufacturing/testing/lifecycles'
import { branches, commits, designs } from '@/db/schema'
import { workOrderInstructions } from '@/db/schema/work-orders'
import { takeFirst } from '@/db/take-first'

// Import to register item types
import '@/items/registerItemTypes.server'

describe('ItemService on work orders', () => {
  const testDb = new TestDatabase()
  let user: TestUser
  let designId: string

  beforeAll(async () => {
    await testDb.setup()
    // The revision a create assigns follows the type's lifecycle kind, so the
    // Free-lifecycle case below needs a type whose kind this suite owns:
    // `LifecycleService.test.ts` re-links Task to a Driven lifecycle in the
    // same shared database, and the global default seed is first-writer-wins.
    await seedWorkOrderLifecycle(testDb.db)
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

  describe('create', () => {
    // A Free lifecycle has no release to assign a revision later, so the
    // marker would be permanent: those start at the scheme's first value,
    // which is what every such create site used to write by hand.
    it('starts a type no release ever revises at the first revision', async () => {
      const created = await ItemService.create(
        'WorkOrder',
        {
          // WO numbers are auto-generated; manual entry is refused
          name: 'No revision supplied',
        } as any,
        user.id,
      )

      expect(created.revision).toBe('A')
    })
  })

  describe('delete', () => {
    // The hard delete cascades from items.id — version rows, workflow
    // instance, its history and approvals, affected-item lists, traveler
    // lines. These pin what it is no longer allowed to take. Every state ID
    // below is read from lifecycle configuration, never written as a literal.
    describe('evidence the delete must not destroy', () => {
      /**
       * A state is put on the row directly: `ItemService.update` refuses to
       * write `state` at all (transitions go through the lifecycle), and the
       * transition machinery is not what these tests are about.
       */
      async function putInState(itemId: string, state: string): Promise<void> {
        const { items: itemsTable } = await import('@/db/schema')
        await testDb.db
          .update(itemsTable)
          .set({ state })
          .where(eq(itemsTable.id, itemId))
      }

      /** The governing definition's first state matching `match`. */
      async function governingState(
        itemType: string,
        match: (s: {
          id: string
          isInitial?: boolean
          isFinal?: boolean
          finalKind?: string
        }) => boolean,
      ): Promise<string> {
        const governing =
          await LifecycleService.getGoverningDefinition(itemType)
        const found = governing?.states.find(match)
        if (!found) {
          throw new Error(`No matching ${itemType} state in configuration`)
        }
        return found.id
      }

      it('refuses a completed work order, and keeps its traveler lines', async () => {
        const complete = await governingState(
          'WorkOrder',
          (s) => s.finalKind === 'complete',
        )

        const workOrder = await ItemService.create(
          'WorkOrder',
          {
            revision: 'A',
            name: 'Completed Work Order',
            designId,
            quantity: 1,
          } as any,
          user.id,
        )
        const line = takeFirst(
          await testDb.db
            .insert(workOrderInstructions)
            .values({
              workOrderId: workOrder.id,
              title: 'Torque the fasteners',
              snapshot: { operations: [], steps: [] } as any,
              createdBy: user.id,
            })
            .returning(),
        )
        await putInState(workOrder.id, complete)

        await expect(ItemService.delete(workOrder.id, user.id)).rejects.toThrow(
          ValidationError,
        )

        expect(await ItemService.findById(workOrder.id)).not.toBeNull()
        expect(
          await testDb.db
            .select()
            .from(workOrderInstructions)
            .where(eq(workOrderInstructions.id, line.id)),
        ).toHaveLength(1)
      })
    })
  })
})
