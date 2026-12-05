// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Cascadia PLM LLC

/**
 * LifecycleInstanceService — manual transitions on a Driven lifecycle, on the
 * shipped example of one that declares them: the default Requirement
 * lifecycle. Split from core's `LifecycleInstanceService.test.ts`.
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
import { items } from '@/db/schema'
import { ValidationError } from '@/errors'
import { ItemService } from '@/items/services/ItemService'
import { LifecycleInstanceService } from '@/lifecycles/LifecycleInstanceService'
import { insertTestRequirement } from '@/requirements/testing/fixtures'
import { seedRequirementLifecycle } from '@/requirements/testing/lifecycles'
import '@/items/registerItemTypes.server'

// A Driven lifecycle may declare manual edges among its pre-release states
// (review progress); the released family stays change-order-only in both
// directions. The default Requirement lifecycle is the shipped example.
describe('Driven lifecycles with declared pre-release transitions', () => {
  const testDb = new TestDatabase()
  let user: TestUser
  let uniquePrefix: string

  beforeAll(async () => {
    await testDb.setup()
    await seedRequirementLifecycle(testDb.db)
  })

  afterAll(async () => {
    await testDb.teardown()
  })

  beforeEach(async () => {
    await testDb.beginTransaction()
    uniquePrefix = `LC-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`
    user = await insertTestUser(testDb.db)
  })

  afterEach(async () => {
    await testDb.rollback()
  })

  // Inserted directly (the fixture bypasses the create schema, which wants a
  // design); state is set straight on the row for the released case
  async function createRequirement(state?: string) {
    const { item } = await insertTestRequirement(testDb.db, null, user.id, {
      itemNumber: `REQ-${uniquePrefix}-${Math.random().toString(36).slice(2, 7)}`,
    })
    if (state) {
      await testDb.db.update(items).set({ state }).where(eq(items.id, item.id))
    }
    return { ...item, state: state ?? item.state }
  }

  it('walks the declared review edges and offers only those', async () => {
    const req = await createRequirement()
    expect(req.state).toBe('Draft')

    const offered = await LifecycleInstanceService.getAvailableFreeTransitions(
      req.id,
    )
    expect(offered.lifecycleType).toBe('Driven')
    expect(offered.transitions.map((t) => t.toStateId)).toEqual(['Proposed'])

    await LifecycleInstanceService.transitionFreeItem(
      req.id,
      'Proposed',
      user.id,
    )
    await LifecycleInstanceService.transitionFreeItem(
      req.id,
      'Approved',
      user.id,
    )
    expect((await ItemService.findById(req.id))?.state).toBe('Approved')

    // From Approved the only manual edge is Rework; Released is a release
    // target and is never offered
    const fromApproved =
      await LifecycleInstanceService.getAvailableFreeTransitions(req.id)
    expect(fromApproved.transitions.map((t) => t.toStateId)).toEqual(['Draft'])
    await expect(
      LifecycleInstanceService.transitionFreeItem(req.id, 'Released', user.id),
    ).rejects.toThrow(ValidationError)
  })

  it('cannot transition released lineage by hand', async () => {
    const released = await createRequirement('Released')

    const offered = await LifecycleInstanceService.getAvailableFreeTransitions(
      released.id,
    )
    expect(offered.transitions).toEqual([])
    await expect(
      LifecycleInstanceService.transitionFreeItem(
        released.id,
        'Draft',
        user.id,
      ),
    ).rejects.toThrow(ValidationError)
  })
})
