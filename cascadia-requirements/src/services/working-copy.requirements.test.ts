// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Cascadia PLM LLC

/**
 * A requirement that is opened on a change order before it can be released.
 *
 * Data-integrity gate (branching, release). A requirement is released from
 * Approved, so a checkout does not list a draft of one. A look at it is no
 * change that somebody has to review, and nothing the release waits for.
 *
 * Run: npx vitest run cascadia-requirements/src/services/working-copy.requirements.test.ts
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
import type { Order } from '@/__tests__/fixtures/structure-scenario'
import { seedStandardPartLifecycle } from '@/__tests__/fixtures/lifecycles'
import { StructureScenario } from '@/__tests__/fixtures/structure-scenario'
import { TestDatabase } from '@/__tests__/helpers/db'
import { ItemTypeRegistry } from '@/items/registry'
import { ChangeOrderService } from '@/items/services/ChangeOrderService'
import { ItemService } from '@/items/services/ItemService'
import { seedRequirementLifecycle } from '@/requirements/testing/lifecycles'
import { ChangeOrderMergeService } from '@/services/ChangeOrderMergeService'
import { CheckoutService } from '@/services/CheckoutService'
import '@/items/registerItemTypes.server'

describe('a requirement that has not been released yet', () => {
  const testDb = new TestDatabase()
  const s = new StructureScenario(testDb)
  let order: Order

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
    await s.part('ARM')
    await s.make('Requirement', 'LOAD')
    order = await s.order('First')
    await s.lock(order, 'ARM')
    await s.edit(order, 'ARM', { name: 'Arm of the order' })
    await s.lock(order, 'LOAD')
  })
  afterEach(async () => {
    await testDb.rollback()
  })

  it.each(['checked out', 'checked in'])(
    'does not stop a release for having been opened, %s',
    async (now) => {
      if (now === 'checked in') {
        await CheckoutService.checkin(
          s.item('LOAD').masterId,
          order.branchId,
          s.user.id,
        )
      }

      // As the workflow does: the gates, then the merge
      const { issues } = await ChangeOrderMergeService.previewMerge(order.id)
      expect(issues.filter((issue) => issue.blocks)).toEqual([])
      await ChangeOrderService.assertReleaseGates(order.id)
      await s.release(order)

      expect(await s.onMain('ARM')).not.toBe(s.item('ARM').id)
      expect(await ItemService.findById(s.item('LOAD').id)).toMatchObject({
        state: 'Draft',
        isCurrent: true,
      })
    },
  )
})
