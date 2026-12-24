// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Cascadia PLM LLC

/**
 * What was traced to a draft holds for its first release.
 *
 * Requirements are derived, satisfied and tested long before anything is
 * released. The change order that releases one end may put a row of its own on
 * main. Left on the draft, a claim, a test or a derived requirement speaks of
 * a version nobody released, and the released one reads as untraced. And
 * nothing about it was revised: a draft is changed where it stands until its
 * first release, so no claim goes stale by that release alone.
 *
 * Data-integrity gate (change-order release over trace links).
 *
 * Run: npx vitest run cascadia-requirements/src/services/requirements-first-release.test.ts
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
import { and, eq } from 'drizzle-orm'
import { RequirementService } from './RequirementService'
import { VerificationService } from './VerificationService'
import type { Order } from '@/__tests__/fixtures/structure-scenario'
import { seedStandardPartLifecycle } from '@/__tests__/fixtures/lifecycles'
import { StructureScenario } from '@/__tests__/fixtures/structure-scenario'
import { TestDatabase } from '@/__tests__/helpers/db'
import { itemRelationships, items } from '@/db/schema'
import { requirements } from '@/db/schema/requirements'
import { ItemTypeRegistry } from '@/items/registry'
import { ItemRelationshipService } from '@/items/services/ItemRelationshipService'
import { seedRequirementLifecycle } from '@/requirements/testing/lifecycles'
import { CheckoutService } from '@/services/CheckoutService'
import { followDrafts } from '@/services/first-release'
import '@/items/registerItemTypes.server'

describe('what was traced to a draft', () => {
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
    await s.part('ARM')
    await s.make('Requirement', 'LOAD')
    await s.make('TestCase', 'PULL')
    // A requirement is released from there
    await testDb.db
      .update(items)
      .set({ state: 'Approved' })
      .where(eq(items.id, s.item('LOAD').id))
    await RequirementService.linkSatisfaction(
      s.item('LOAD').id,
      [s.item('ARM').id],
      s.user.id,
    )
    await RequirementService.linkVerification(
      s.item('LOAD').id,
      [s.item('PULL').id],
      s.user.id,
    )
    await VerificationService.linkValidation(
      s.item('PULL').id,
      [s.item('ARM').id],
      s.user.id,
    )
  })
  afterEach(async () => {
    await testDb.rollback()
  })

  /** The claims an item makes: what each names, and whether it still holds. */
  async function claims(sourceId: string, type: string) {
    const lines = await testDb.db
      .select()
      .from(itemRelationships)
      .where(
        and(
          eq(itemRelationships.sourceId, sourceId),
          eq(itemRelationships.relationshipType, type),
        ),
      )
    const states = await ItemRelationshipService.suspectStatesFor(
      lines.map((line) => line.id),
    )
    return lines.map((line) => ({
      names: line.targetId,
      suspect: states.get(line.id)!.suspect,
    }))
  }

  const parentOf = async (itemId: string) =>
    (
      await testDb.db
        .select({ parent: requirements.parentRequirementId })
        .from(requirements)
        .where(eq(requirements.itemId, itemId))
    )[0]!.parent

  const WAYS: Array<
    [string, (order: Order, name: string) => Promise<unknown>]
  > = [
    ['opened', () => Promise.resolve()],
    [
      'opened and renamed',
      (order, name) => s.edit(order, name, { name: 'In other words' }),
    ],
  ]

  it.each(WAYS)(
    'is traced to the part its order releases, %s there',
    async (_how, work) => {
      const order = await s.order('First')
      await s.lock(order, 'ARM')
      await work(order, 'ARM')

      await s.release(order)

      const released = await s.onMain('ARM')
      expect(released).not.toBe(s.item('ARM').id)
      expect(await claims(s.item('PULL').id, 'VALIDATES')).toEqual([
        { names: released, suspect: false },
      ])
    },
  )

  it.each(WAYS)(
    'is traced to the requirement its order releases, %s there',
    async (_how, work) => {
      const child = await RequirementService.deriveRequirement(
        s.item('LOAD').id,
        { name: 'Load at the tip' },
        s.user.id,
      )
      const order = await s.order('First')
      await s.lock(order, 'LOAD')
      await work(order, 'LOAD')

      await s.release(order)

      const released = await s.onMain('LOAD')
      expect(released).not.toBe(s.item('LOAD').id)
      expect(await parentOf(child.id!)).toBe(released)
      expect(await claims(s.item('ARM').id, 'SATISFIES')).toEqual([
        { names: released, suspect: false },
      ])
    },
  )

  it('has been tested as often as before', async () => {
    // Where the lifecycle of a test case says that change orders release it
    await s.make('TestCase', 'PULL HARDER')
    const [draft, successor] = [s.item('PULL').id, s.item('PULL HARDER').id]
    await VerificationService.recordExecution(
      draft,
      { status: 'Passed' },
      s.user.id,
    )

    await testDb.db.transaction((tx) =>
      followDrafts(tx, {
        successors: new Map([[draft, successor]]),
        userId: s.user.id,
      }),
    )

    expect(
      await VerificationService.getExecutionHistory(successor),
    ).toMatchObject([{ status: 'Passed' }])
  })

  it('is traced to revision A still when B is released', async () => {
    const first = await s.order('First')
    await s.lock(first, 'ARM')
    await s.release(first)
    const revisionA = await s.onMain('ARM')

    const second = await s.order('Second')
    await s.open(second, 'ARM')
    await s.edit(second, 'ARM', { name: 'Longer' })
    await s.release(second)

    // Which is what tells that B has not been tested yet
    expect(await claims(s.item('PULL').id, 'VALIDATES')).toEqual([
      { names: revisionA, suspect: true },
    ])
  })

  it('is as good as it was when a checkout nobody used is cancelled', async () => {
    await s.make('Requirement', 'HEAT')
    const order = await s.order('First')
    await s.lock(order, 'ARM')
    await s.lock(order, 'HEAT')
    const arm = await s.on(order, 'ARM')
    await RequirementService.linkSatisfaction(
      await s.on(order, 'HEAT'),
      [arm],
      s.user.id,
    )
    const before = await claims(arm, 'SATISFIES')
    expect(before).toContainEqual({
      names: await s.on(order, 'HEAT'),
      suspect: false,
    })

    await CheckoutService.cancelCheckout(
      s.item('HEAT').masterId,
      order.branchId,
      s.user.id,
    )

    const after = await claims(arm, 'SATISFIES')
    expect(after).toContainEqual({ names: s.item('HEAT').id, suspect: false })
    expect(after).toHaveLength(before.length)
  })
})
