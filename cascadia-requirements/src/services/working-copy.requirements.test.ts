// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Cascadia PLM LLC

/**
 * A requirement that is opened on a change order before it can be released.
 *
 * Data-integrity gate (branching, release). A requirement is released from
 * Approved, so a checkout does not list a draft of one. A look at it is no
 * change that somebody has to review, and nothing the release waits for. The
 * same goes for its verification, which is recorded and never edited.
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
  vi,
} from 'vitest'
import { eq } from 'drizzle-orm'
import type { Order } from '@/__tests__/fixtures/structure-scenario'
import { seedStandardPartLifecycle } from '@/__tests__/fixtures/lifecycles'
import { StructureScenario } from '@/__tests__/fixtures/structure-scenario'
import { TestDatabase } from '@/__tests__/helpers/db'
import { itemRelationships, items } from '@/db/schema'
import { ValidationError } from '@/errors'
import { ItemTypeRegistry } from '@/items/registry'
import { ChangeOrderService } from '@/items/services/ChangeOrderService'
import { ItemRelationshipService } from '@/items/services/ItemRelationshipService'
import { ItemService } from '@/items/services/ItemService'
import { LifecycleInstanceService } from '@/lifecycles/LifecycleInstanceService'
import { seedRequirementLifecycle } from '@/requirements/testing/lifecycles'
import { ChangeOrderMergeService } from '@/services/ChangeOrderMergeService'
import { CheckoutService } from '@/services/CheckoutService'
import { ConflictDetectionService } from '@/services/ConflictDetectionService'
import { RequirementService } from '@/services/RequirementService'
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

  it('is not released along with the rest when it is opened during the release', async () => {
    await s.make('Requirement', 'LATE')
    const validate = ChangeOrderMergeService.validateMerge.bind(
      ChangeOrderMergeService,
    )
    const spy = vi
      .spyOn(ChangeOrderMergeService, 'validateMerge')
      .mockImplementationOnce(async (branchId) => {
        const answer = await validate(branchId)
        await s.lock(order, 'LATE')
        return answer
      })
    await expect(s.release(order)).rejects.toBeInstanceOf(ValidationError)
    expect(spy).toHaveBeenCalled()
    spy.mockRestore()
    expect(await ItemService.findById(s.item('ARM').id)).toMatchObject({
      state: 'Draft',
      isCurrent: true,
    })

    await s.release(order)
    expect(await s.onMain('ARM')).not.toBe(s.item('ARM').id)
    expect(await ItemService.findById(s.item('LATE').id)).toMatchObject({
      state: 'Draft',
      isCurrent: true,
    })
  })

  it.each(['a release', 'a cancelled checkout'])(
    'and a claim on the order that names it goes on naming main after %s',
    async (end) => {
      const arm = await s.on(order, 'ARM')
      await ItemRelationshipService.addRelationship(
        arm,
        await s.on(order, 'LOAD'),
        'Satisfies',
        s.user.id,
      )
      const { id, masterId } = s.item('LOAD')
      if (end === 'a release') {
        await ChangeOrderService.assertReleaseGates(order.id)
        await s.release(order)
      } else {
        await CheckoutService.cancelCheckout(
          masterId,
          order.branchId,
          s.user.id,
        )
      }
      const parent =
        end === 'a release' ? await s.onMain('ARM') : await s.on(order, 'ARM')
      const claims = await testDb.db
        .select({ targetId: itemRelationships.targetId })
        .from(itemRelationships)
        .where(eq(itemRelationships.sourceId, parent))
      expect(claims).toEqual([{ targetId: id }])
    },
  )

  async function approve(): Promise<void> {
    for (const toState of ['Proposed', 'Approved']) {
      await LifecycleInstanceService.transitionFreeItem(
        await s.on(order, 'LOAD'),
        toState,
        s.user.id,
      )
    }
  }

  const list = (itemId: string) =>
    ChangeOrderService.addAffectedItem(
      order.id,
      { affectedItemId: itemId, changeAction: 'release' },
      s.user.id,
    )

  describe('and whose verification is waived on main meanwhile', () => {
    /** The fields main and the order are said to have both changed. */
    const contested = async () =>
      (
        await ConflictDetectionService.detectConflictsForBranch(order.branchId)
      ).conflicts.flatMap((conflict) =>
        conflict.fieldConflicts.map((field) => field.fieldName),
      )

    const waive = () =>
      RequirementService.waiveVerification(
        s.item('LOAD').id,
        'Shown by similarity',
        s.user.id,
      )

    it('is no conflict with what the order changed', async () => {
      await s.edit(order, 'LOAD', { name: 'Load of the order' })
      await approve()
      await list(await s.on(order, 'LOAD'))
      await waive()

      expect(await contested()).toEqual([])
      await ChangeOrderService.assertReleaseGates(order.id)
      await s.release(order)

      expect(await ItemService.findById(await s.onMain('LOAD'))).toMatchObject({
        name: 'Load of the order',
        revision: 'A',
      })
    })

    it('is still an untouched copy, and keeps the waiver', async () => {
      await waive()

      expect(await contested()).toEqual([])
      await ChangeOrderService.assertReleaseGates(order.id)
      await s.release(order)

      expect(await ItemService.findById(s.item('LOAD').id)).toMatchObject({
        isCurrent: true,
        verificationStatus: 'Waived',
        verificationWaiver: { note: 'Shown by similarity' },
      })
    })

    it('is asked about in what else was changed on both', async () => {
      await s.edit(order, 'LOAD', { name: 'Load of the order' })
      await waive()
      await testDb.db
        .update(items)
        .set({ name: 'Load of main', modifiedAt: new Date() })
        .where(eq(items.id, s.item('LOAD').id))

      expect(await contested()).toEqual(['name'])
    })
  })

  it('is no untouched copy once a waiver was recorded on it there', async () => {
    const copyId = await s.on(order, 'LOAD')
    await RequirementService.waiveVerification(
      copyId,
      'Shown by similarity',
      s.user.id,
    )

    await CheckoutService.cancelCheckout(
      s.item('LOAD').masterId,
      order.branchId,
      s.user.id,
    )
    await expect(s.release(order)).rejects.toBeInstanceOf(ValidationError)

    expect(await s.on(order, 'LOAD')).toBe(copyId)
    expect(await ItemService.findById(copyId)).toMatchObject({
      verificationWaiver: { note: 'Shown by similarity' },
    })
  })

  describe('and is approved on the change order', () => {
    const NAMED = [
      ['the version of the order', () => s.on(order, 'LOAD')],
      ['the draft on main', () => Promise.resolve(s.item('LOAD').id)],
    ] as const

    it.each(NAMED)(
      'is listed and released as it is there, by naming %s',
      async (_which, rowNamed) => {
        await approve()
        const named = await rowNamed()

        const [offered] = await ChangeOrderService.getChangeActionOptions(
          order.id,
          [named],
        )
        expect(offered).toMatchObject({
          itemId: named,
          currentState: 'Approved',
          defaultAction: 'release',
        })
        expect(await list(named)).toMatchObject({
          affectedItemId: await s.on(order, 'LOAD'),
          currentState: 'Approved',
        })
        await expect(list(named)).rejects.toBeInstanceOf(ValidationError)

        await ChangeOrderService.assertReleaseGates(order.id)
        await s.release(order)
        expect(
          await ItemService.findById(await s.onMain('LOAD')),
        ).toMatchObject({ state: 'Released', revision: 'A' })
      },
    )

    it.each(NAMED)(
      'can be opened there again, by naming %s',
      async (_which, rowNamed) => {
        await approve()
        const { branchItem } = await ChangeOrderService.checkoutItem(
          order.id,
          await rowNamed(),
          s.user.id,
        )
        expect(branchItem.currentItemId).toBe(await s.on(order, 'LOAD'))
      },
    )

    it('is not offered to a change order that does not hold it', async () => {
      await approve()
      const other = await s.order('Other')
      const [offered] = await ChangeOrderService.getChangeActionOptions(
        other.id,
        [s.item('LOAD').id],
      )
      expect(offered).toMatchObject({ currentState: 'Draft', actions: [] })
    })
  })
})
