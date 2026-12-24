// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Cascadia PLM LLC

/**
 * A change order that has put something on main can only be completed.
 *
 * Its designs merge one after the other. Here a colleague's change order is
 * released between the two merges and changes the same item, so the second
 * design cannot merge and the first stays released. Every way to end the
 * change order without its release, or to make it forget what it released, is
 * refused then, and every way to complete it is open.
 *
 * Data-integrity gate: content on main that no change order accounts for.
 *
 * Run: npx vitest run cascadia-api/src/services/released-already.test.ts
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
import type { Order } from '@/__tests__/fixtures/structure-scenario'
import { TestDatabase } from '@/__tests__/helpers/db'
import { seedStandardPartLifecycle } from '@/__tests__/fixtures/lifecycles'
import { StructureScenario } from '@/__tests__/fixtures/structure-scenario'
import {
  branches,
  changeOrderAffectedItems,
  changeOrderDesigns,
  changeOrders,
  items,
} from '@/db/schema'
import { takeFirst } from '@/db/take-first'
import { MergeConflictError, ValidationError } from '@/errors'
import { ItemTypeRegistry } from '@/items/registry'
import { ChangeOrderService } from '@/items/services/ChangeOrderService'
import { ItemService } from '@/items/services/ItemService'
import { ProgramService } from '@/services/ProgramService'
import { registerMergedDesignObserver } from '@/services/merge-observers'
import '@/items/registerItemTypes.server'

/** Runs once, after the first design of a release has merged. */
let betweenMerges: ((designId: string) => Promise<void>) | null = null

registerMergedDesignObserver({
  name: 'released-already.test',
  afterMerge: async ({ designId }) => {
    const step = betweenMerges
    betweenMerges = null
    await step?.(designId)
    return 0
  },
})

describe('a change order that is released in one of its two designs', () => {
  const testDb = new TestDatabase()
  const sides = [new StructureScenario(testDb), new StructureScenario(testDb)]
  let orderId: string
  /** The design that merged, and the one that did not. */
  let done: StructureScenario
  let open: StructureScenario
  let branchOf: Map<StructureScenario, Order>

  const to = async (state: string) =>
    ChangeOrderService.executeWorkflowTransition(orderId, state, done.user.id)

  const state = async (id = orderId) =>
    (
      await testDb.db
        .select({ state: items.state })
        .from(items)
        .where(eq(items.id, id))
    ).at(0)?.state

  const revision = async (side: StructureScenario, name = 'PART') =>
    (await ItemService.findById(await side.onMain(name)))?.revision

  const listed = async () =>
    (
      await testDb.db
        .select({ masterId: changeOrderAffectedItems.affectedItemMasterId })
        .from(changeOrderAffectedItems)
        .where(eq(changeOrderAffectedItems.changeOrderId, orderId))
    ).map(({ masterId }) => masterId)

  const takeOff = async (side: StructureScenario, name = 'PART') =>
    ChangeOrderService.removeAffectedItemByMasterId(
      orderId,
      side.item(name).masterId,
      side.user.id,
      { discardBranchChanges: true },
    )

  beforeAll(async () => {
    await testDb.setup()
    await seedStandardPartLifecycle(testDb.db)
    await ItemTypeRegistry.reload()
  })

  afterAll(async () => {
    await testDb.teardown()
  })

  beforeEach(async () => {
    await testDb.beginTransaction()
    betweenMerges = null
    for (const side of sides) {
      await side.start()
      await side.part('PART')
      await side.part('ASM')
      await side.addOnMain('ASM', { to: 'PART', quantity: '2' })
      await side.releaseAll()
    }
    const [first, second] = sides as [StructureScenario, StructureScenario]
    await ProgramService.addMember(
      second.programId,
      first.user.id,
      'admin',
      second.user.id,
    )
    second.user = first.user

    // Each design has a colleague's change order for the same part, because
    // which of the two designs merges first is not decided here
    const colleagues = new Map<string, () => Promise<void>>()
    for (const side of sides) {
      const theirs = await side.order('A colleague')
      await side.open(theirs, 'PART')
      await side.edit(theirs, 'PART', { material: 'Steel' })
      colleagues.set(side.designId, () => side.release(theirs))
    }

    const changeOrder = await ChangeOrderService.create(
      { revision: '-', changeType: 'ECO', name: 'Both designs' },
      sides.map(({ designId }) => designId),
      first.user.id,
    )
    orderId = changeOrder.id!
    const links = await testDb.db
      .select()
      .from(changeOrderDesigns)
      .where(eq(changeOrderDesigns.changeOrderId, orderId))
    branchOf = new Map(
      sides.map((side) => [
        side,
        {
          id: orderId,
          branchId: links.find((link) => link.designId === side.designId)!
            .branchId!,
        },
      ]),
    )
    for (const [side, ours] of branchOf) {
      await side.open(ours, 'PART')
      await side.edit(ours, 'PART', { description: 'Deburred' })
    }

    done = first
    await to('InReview')
    betweenMerges = async (merged) => {
      done = sides.find(({ designId }) => designId === merged)!
      open = sides.find(({ designId }) => designId !== merged)!
      await colleagues.get(open.designId)!()
    }
    await expect(to('Approved')).rejects.toBeInstanceOf(MergeConflictError)
    expect(await revision(done)).toBe('B')
    expect(await state()).toBe('InReview')
  })

  afterEach(async () => {
    await testDb.rollback()
  })

  it('cannot be cancelled', async () => {
    await expect(to('Cancelled')).rejects.toBeInstanceOf(ValidationError)

    expect(await state()).toBe('InReview')
    // The branch of the design that is still to come is not archived either
    const { branchId } = branchOf.get(open)!
    const branch = takeFirst(
      await testDb.db.select().from(branches).where(eq(branches.id, branchId)),
    )
    expect(branch.isArchived).toBe(false)
  })

  it('cannot be deleted, in its initial state either', async () => {
    await expect(
      ItemService.delete(orderId, done.user.id),
    ).rejects.toBeInstanceOf(ValidationError)
    await to('Draft')
    await expect(
      ItemService.delete(orderId, done.user.id),
    ).rejects.toBeInstanceOf(ValidationError)

    expect(await state()).toBe('Draft')
  })

  it('keeps what it has released on its list', async () => {
    await to('Draft')

    await expect(takeOff(done)).rejects.toBeInstanceOf(ValidationError)
    await expect(
      ChangeOrderService.removeAffectedItemByMasterId(
        orderId,
        done.item('PART').masterId,
        done.user.id,
      ),
    ).rejects.toBeInstanceOf(ValidationError)
    const skipped = await ChangeOrderService.resolveConflicts(
      orderId,
      [{ itemId: done.item('PART').masterId, resolution: 'skip' }],
      done.user.id,
    )
    expect(skipped.map(({ success }) => success)).toEqual([false])
    expect(await listed()).toContain(done.item('PART').masterId)
  })

  it('completes once the item in conflict is taken off', async () => {
    await to('Draft')
    await takeOff(open)
    await to('InReview')
    await to('Approved')

    expect(await state()).toBe('Approved')
    // Neither design is released a second time
    expect(await revision(done)).toBe('B')
    expect(await revision(open)).toBe('B')
    expect(await listed()).toEqual([done.item('PART').masterId])
  })

  it('completes once the conflict is settled', async () => {
    const answers = await ChangeOrderService.resolveConflicts(
      orderId,
      [{ itemId: open.item('PART').masterId, resolution: 'keep_ours' }],
      open.user.id,
    )
    expect(answers.map(({ success }) => success)).toEqual([true])
    await to('Approved')

    expect(await state()).toBe('Approved')
    expect(await revision(done)).toBe('B')
    expect(await revision(open)).toBe('C')
  })

  it('cannot be cancelled when only its last step is missing', async () => {
    // The server stopped between the release and the change of state
    await testDb.db
      .update(changeOrderDesigns)
      .set({ mergeStatus: 'skipped' })
      .where(eq(changeOrderDesigns.changeOrderId, orderId))
    await testDb.db
      .update(changeOrders)
      .set({ implementedAt: new Date() })
      .where(eq(changeOrders.itemId, orderId))

    await expect(to('Cancelled')).rejects.toBeInstanceOf(ValidationError)
    expect(await state()).toBe('InReview')
  })
})

describe('a change order that has released nothing', () => {
  const testDb = new TestDatabase()
  const s = new StructureScenario(testDb)

  beforeAll(async () => {
    await testDb.setup()
    await seedStandardPartLifecycle(testDb.db)
    await ItemTypeRegistry.reload()
  })

  afterAll(async () => {
    await testDb.teardown()
  })

  beforeEach(async () => {
    await testDb.beginTransaction()
    await s.start()
    await s.part('PART')
    await s.releaseAll()
  })

  afterEach(async () => {
    await testDb.rollback()
  })

  it('can still be cancelled, deleted and emptied', async () => {
    const cancelled = await s.order('Cancelled')
    const deleted = await s.order('Deleted')
    for (const order of [cancelled, deleted]) await s.open(order, 'PART')

    await ChangeOrderService.removeAffectedItemByMasterId(
      deleted.id,
      s.item('PART').masterId,
      s.user.id,
      { discardBranchChanges: true },
    )
    await ItemService.delete(deleted.id, s.user.id)
    const { cancelled: ended } =
      await ChangeOrderService.executeWorkflowTransition(
        cancelled.id,
        'Cancelled',
        s.user.id,
      )

    expect(await ItemService.findById(deleted.id)).toBeNull()
    expect(ended).toBe(true)
  })
})
