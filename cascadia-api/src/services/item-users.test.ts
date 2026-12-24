// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Cascadia PLM LLC

/**
 * Deleting an item that something else uses.
 *
 * The invariant: no deletion changes an item that whoever deletes may not
 * change. A released item keeps its lines and links until a release of its
 * own, what another branch has open keeps its, and a draft cannot leave with
 * its branch while something outside the branch names it. What a deletion does
 * take from an unreleased item on main is an event.
 *
 * Run: npx vitest run cascadia-api/src/services/item-users.test.ts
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
import { StructureScenario } from '@/__tests__/fixtures/structure-scenario'
import { TestDatabase } from '@/__tests__/helpers/db'
import { seedStandardPartLifecycle } from '@/__tests__/fixtures/lifecycles'
import {
  branchItems,
  branches,
  domainEvents,
  itemRelationships,
  items,
  programs,
} from '@/db/schema'
import { ValidationError } from '@/errors'
import { ItemTypeRegistry } from '@/items/registry'
import { ChangeOrderService } from '@/items/services/ChangeOrderService'
import { ItemRelationshipService } from '@/items/services/ItemRelationshipService'
import { ItemService } from '@/items/services/ItemService'
import { BranchService } from '@/services/BranchService'
import { CheckoutService } from '@/services/CheckoutService'
import '@/items/registerItemTypes.server'

describe('deleting an item that something else uses', () => {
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
  })

  afterEach(async () => {
    await testDb.rollback()
  })

  const exists = async (itemId: string): Promise<boolean> => {
    const [row] = await testDb.db
      .select({ isDeleted: items.isDeleted })
      .from(items)
      .where(eq(items.id, itemId))
    return row?.isDeleted === false
  }

  /** A line as an earlier version of Cascadia let it be written. */
  const writeLine = async (sourceId: string, targetId: string) =>
    testDb.db.insert(itemRelationships).values({
      sourceId,
      targetId,
      relationshipType: 'BOM',
      quantity: '3',
      createdBy: s.user.id,
    })

  describe('on main', () => {
    /** ASM released, and what it names still a draft on main. */
    beforeEach(async () => {
      // Drafts on main can be deleted there in a program of this kind
      await testDb.db
        .update(programs)
        .set({ settings: { branchProtectionScope: 'released-items' } })
        .where(eq(programs.id, s.programId))
      for (const name of ['ASM', 'SUB', 'BOLT']) await s.part(name)
      await s.document('SPEC')
    })

    async function releaseAssembly(): Promise<void> {
      const order = await s.order('Release ASM')
      await ChangeOrderService.addAffectedItem(
        order.id,
        { affectedItemId: s.item('ASM').id, changeAction: 'release' },
        s.user.id,
      )
      await s.release(order)
    }

    it('is refused while a released item has a link to it, and names that item', async () => {
      await s.addOnMain('ASM', { to: 'SPEC', type: 'Reference' })
      await releaseAssembly()
      const { id } = s.item('SPEC')

      const refusal: unknown = await ItemService.delete(id, s.user.id).catch(
        (error: unknown) => error,
      )
      expect(refusal).toBeInstanceOf(ValidationError)
      expect((refusal as Error).message).toContain(s.item('ASM').itemNumber)
      expect(await exists(id)).toBe(true)
      expect(await s.linesOnMain('ASM')).toEqual(['Reference SPEC'])
    })

    it('is refused while only an earlier revision has it, and a change order can still delete it', async () => {
      await s.addOnMain('ASM', { to: 'SPEC', type: 'Reference' })
      await releaseAssembly()
      const before = await s.onMain('ASM')
      const order = await s.order('Drop the link')
      await s.open(order, 'ASM')
      await testDb.db
        .delete(itemRelationships)
        .where(eq(itemRelationships.sourceId, await s.on(order, 'ASM')))
      await s.release(order)
      expect(await s.linesOnMain('ASM')).toEqual([])

      const { id, masterId } = s.item('SPEC')
      await expect(ItemService.delete(id, s.user.id)).rejects.toBeInstanceOf(
        ValidationError,
      )
      expect(await s.lines(before)).toEqual(['Reference SPEC'])

      const removal = await s.order('Delete it')
      await ChangeOrderService.checkoutItem(removal.id, id, s.user.id)
      await CheckoutService.deleteOnBranch(
        masterId,
        removal.branchId,
        'No longer needed',
        s.user.id,
      )
      await s.release(removal)
      expect(await exists(id)).toBe(false)
      expect(await s.lines(before)).toEqual(['Reference SPEC'])
    })

    it('is refused while a change order has an item open that has a line to it', async () => {
      await s.part('FRAME')
      const order = await s.order('Frame')
      await ChangeOrderService.checkoutItem(
        order.id,
        s.item('FRAME').id,
        s.user.id,
      )
      await CheckoutService.saveChanges(
        {
          itemId: s.item('FRAME').id,
          branchId: order.branchId,
          changes: { name: 'Frame, changed' },
          commitMessage: 'Rename',
        },
        s.user.id,
      )
      const copy = await s.on(order, 'FRAME')
      const { id } = s.item('BOLT')
      await ItemRelationshipService.addRelationship(
        copy,
        id,
        'BOM',
        s.user.id,
        { quantity: '1' },
      )
      await expect(ItemService.delete(id, s.user.id)).rejects.toBeInstanceOf(
        ValidationError,
      )
      expect(await exists(id)).toBe(true)
      expect(await s.lines(copy)).toEqual(['BOM BOLT, qty 1'])
    })

    it('takes the lines of unreleased items along, and records each', async () => {
      await s.addOnMain('ASM', { to: 'BOLT', quantity: '2' })
      await s.addOnMain('SUB', { to: 'BOLT', quantity: '5' })
      const { id } = s.item('BOLT')
      const lines = await testDb.db
        .select({ id: itemRelationships.id })
        .from(itemRelationships)
        .where(eq(itemRelationships.targetId, id))
      expect(lines).toHaveLength(2)

      await ItemService.delete(id, s.user.id)
      expect(await exists(id)).toBe(false)
      expect(await s.lines(s.item('ASM').id)).toEqual([])
      const removed = await testDb.db
        .select({ payload: domainEvents.payload })
        .from(domainEvents)
        .where(
          and(
            eq(domainEvents.type, 'relationship.removed'),
            eq(domainEvents.actorId, s.user.id),
          ),
        )
      expect(
        removed
          .map(
            ({ payload }) =>
              (payload as { relationshipId: string }).relationshipId,
          )
          .sort(),
      ).toEqual(lines.map((line) => line.id).sort())
    })
  })

  describe('with the branch that made it', () => {
    let branchId: string
    let draftId: string
    let draftMasterId: string
    let asm: string

    beforeEach(async () => {
      await s.part('ASM')
      await s.releaseAll()
      asm = await s.onMain('ASM')
    })

    async function draftOn(onBranch: string): Promise<void> {
      branchId = onBranch
      const { item } = await CheckoutService.createOnBranch(
        {
          itemType: 'Part',
          designId: s.designId,
          itemNumber: `DRAFT-${onBranch.slice(0, 8)}`,
          name: 'Draft',
        },
        onBranch,
        'Create',
        s.user.id,
      )
      draftId = item.id
      draftMasterId = item.masterId
    }

    const workspace = async (): Promise<string> =>
      (await BranchService.createWorkspaceBranch(s.designId, s.user.id, 'Try'))
        .id

    const isOpen = async (): Promise<boolean> =>
      (await BranchService.getById(branchId))?.isArchived === false

    const ways: Array<[string, () => Promise<string>, () => Promise<unknown>]> =
      [
        [
          'deleting its workspace',
          workspace,
          () => BranchService.deleteWorkspaceBranch(branchId, s.user.id),
        ],
        [
          'taking it off its workspace',
          workspace,
          () =>
            BranchService.removeWorkspaceItem(
              branchId,
              draftMasterId,
              s.user.id,
            ),
        ],
        [
          'deleting it on its workspace',
          workspace,
          () =>
            CheckoutService.deleteOnBranch(
              draftMasterId,
              branchId,
              'Delete',
              s.user.id,
            ),
        ],
        [
          'deleting it on its change order',
          async () => (await s.order('Own')).branchId,
          () =>
            CheckoutService.deleteOnBranch(
              draftMasterId,
              branchId,
              'Delete',
              s.user.id,
            ),
        ],
      ]

    it.each(ways)(
      '%s waits until nothing outside the branch names it',
      async (_way, open, discard) => {
        await draftOn(await open())
        await writeLine(asm, draftId)

        await expect(discard()).rejects.toBeInstanceOf(ValidationError)
        expect(await exists(draftId)).toBe(true)
        expect(await isOpen()).toBe(true)
        const [tracked] = await testDb.db
          .select()
          .from(branchItems)
          .where(
            and(
              eq(branchItems.branchId, branchId),
              eq(branchItems.itemMasterId, draftMasterId),
            ),
          )
        expect(tracked?.currentItemId).toBe(draftId)

        await testDb.db
          .delete(itemRelationships)
          .where(eq(itemRelationships.targetId, draftId))
        await discard()
        expect(await exists(draftId)).toBe(false)
      },
    )

    it('deleting it on its branch leaves what an earlier revision says of it', async () => {
      await draftOn((await s.order('Own')).branchId)
      await writeLine(asm, draftId)
      const order = await s.order('Drop the line')
      await s.open(order, 'ASM')
      await testDb.db
        .delete(itemRelationships)
        .where(eq(itemRelationships.sourceId, await s.on(order, 'ASM')))
      await s.release(order)
      expect(await s.onMain('ASM')).not.toBe(asm)

      await CheckoutService.deleteOnBranch(
        draftMasterId,
        branchId,
        'Delete',
        s.user.id,
      )
      expect(await exists(draftId)).toBe(false)
      expect(await s.rows(asm)).toHaveLength(1)
    })

    it.each(ways)(
      '%s takes along what only a closed branch and the branch itself name it by',
      async (_way, open, discard) => {
        const closed = await s.order('Closed')
        await s.open(closed, 'ASM')
        const leftBehind = await s.on(closed, 'ASM')
        await testDb.db
          .update(branches)
          .set({ isArchived: true })
          .where(eq(branches.id, closed.branchId))

        await draftOn(await open())
        const { item: parent } = await CheckoutService.createOnBranch(
          {
            itemType: 'Part',
            designId: s.designId,
            itemNumber: `PARENT-${branchId.slice(0, 8)}`,
            name: 'Parent',
          },
          branchId,
          'Create',
          s.user.id,
        )
        await writeLine(parent.id, draftId)
        await writeLine(leftBehind, draftId)
        await discard()
        expect(await exists(draftId)).toBe(false)
      },
    )
  })
})
