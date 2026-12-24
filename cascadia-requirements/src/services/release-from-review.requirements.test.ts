// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Cascadia PLM LLC

/**
 * A requirement that is changed on a change order before its first release.
 *
 * Its review steps come before the release, and are taken on the copy the
 * change order holds. Main's row stays where it was, in whichever step the
 * review of the old text had reached, and that is no reason to stop: nothing
 * was released there that the change order would undo.
 *
 * Run: npx vitest run cascadia-requirements/src/services/release-from-review.requirements.test.ts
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
import { TestDatabase } from '@/__tests__/helpers/db'
import { seedStandardPartLifecycle } from '@/__tests__/fixtures/lifecycles'
import { StructureScenario } from '@/__tests__/fixtures/structure-scenario'
import { items } from '@/db/schema'
import { takeFirst } from '@/db/take-first'
import { ItemTypeRegistry } from '@/items/registry'
import { REQUIREMENT_LIFECYCLE_DEFINITION } from '@/requirements/lifecycles'
import { seedRequirementLifecycle } from '@/requirements/testing/lifecycles'
import { ChangeOrderService } from '@/items/services/ChangeOrderService'
import { CheckoutService } from '@/services/CheckoutService'
import { ConflictDetectionService } from '@/services/ConflictDetectionService'
import '@/items/registerItemTypes.server'

const { fromState: RELEASABLE, toState: RELEASED } =
  REQUIREMENT_LIFECYCLE_DEFINITION.changeActionMappings.release

describe('a requirement released from a change order that changed it', () => {
  const testDb = new TestDatabase()
  const s = new StructureScenario(testDb)

  beforeAll(async () => {
    await testDb.setup()
    await seedStandardPartLifecycle(testDb.db)
    await seedRequirementLifecycle(testDb.db)
    await ItemTypeRegistry.reload()
  })

  afterAll(async () => {
    await testDb.teardown()
  })

  beforeEach(async () => {
    await testDb.beginTransaction()
    await s.start()
    await s.make('Requirement', 'LOAD')
  })

  afterEach(async () => {
    await testDb.rollback()
  })

  /** Put a version where its review has it. How it got there is not at issue. */
  async function reviewed(itemId: string, state: string): Promise<void> {
    await testDb.db.update(items).set({ state }).where(eq(items.id, itemId))
  }

  it.each(['Draft', 'Proposed', 'Rejected', 'Approved'])(
    'is released while the old text is %s on main',
    async (onMain) => {
      const { id: mains } = s.item('LOAD')
      await reviewed(mains, onMain)

      const order = await s.order('Reword the requirement')
      await s.lock(order, 'LOAD')
      await CheckoutService.saveChanges(
        {
          branchId: order.branchId,
          itemId: await s.on(order, 'LOAD'),
          changes: { name: 'New text' },
          commitMessage: 'Reword',
        },
        s.user.id,
      )
      const copy = await s.on(order, 'LOAD')
      await reviewed(copy, RELEASABLE)
      const listed = await ChangeOrderService.getAffectedItems(order.id)
      if (listed.length === 0) {
        await ChangeOrderService.addAffectedItem(
          order.id,
          { affectedItemId: copy, changeAction: 'release' },
          s.user.id,
        )
      }

      const { hasBlockingConflicts } =
        await ConflictDetectionService.detectConflictsForChangeOrder(order.id)
      expect(hasBlockingConflicts).toBe(false)

      await s.release(order)
      const released = takeFirst(
        await testDb.db
          .select()
          .from(items)
          .where(eq(items.id, await s.onMain('LOAD'))),
      )
      expect(released).toMatchObject({ name: 'New text', state: RELEASED })
    },
  )
})
