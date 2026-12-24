// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Cascadia PLM LLC

/**
 * A line of main names an item main has.
 *
 * While a change order is open, an assembly on it can name the order's own
 * copy of a child, a version nobody else sees. Two ways lead from there to a
 * released assembly whose line leads nowhere: the child is taken off the order
 * and the assembly is not, or the line names a draft that was never the
 * order's. The first has to leave the line at main's version, and no release
 * publishes the second.
 *
 * Data-integrity gate: such a line shows on main as an item that cannot be
 * opened, released or found, in a revision that cannot be changed any more.
 *
 * Run: npx vitest run cascadia-api/src/services/line-targets.test.ts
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
import { Hono } from 'hono'
import type { Order } from '@/__tests__/fixtures/structure-scenario'
import { TestDatabase } from '@/__tests__/helpers/db'
import { seedStandardPartLifecycle } from '@/__tests__/fixtures/lifecycles'
import { StructureScenario } from '@/__tests__/fixtures/structure-scenario'
import { SessionManager } from '@/auth/session'
import { itemRelationships, items } from '@/db/schema'
import { takeFirst } from '@/db/take-first'
import { ValidationError } from '@/errors'
import { ItemTypeRegistry } from '@/items/registry'
import { ChangeOrderService } from '@/items/services/ChangeOrderService'
import { ItemRelationshipService } from '@/items/services/ItemRelationshipService'
import itemsRoutes from '@/server/routes/items'
import { BranchService } from '@/services/BranchService'
import { ChangeOrderMergeService } from '@/services/ChangeOrderMergeService'
import { CheckoutService } from '@/services/CheckoutService'
import '@/items/registerItemTypes.server'

describe('the item a line of main names', () => {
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
    for (const name of ['PLATE', 'BOLT', 'NUT']) await s.part(name)
    await s.releaseAll()
  })

  afterEach(async () => {
    await testDb.rollback()
  })

  const master = (name: string) => s.item(name).masterId

  /** The rows a version's lines name. */
  const targets = async (itemId: string) =>
    (await s.rows(itemId)).map((row) => row.targetId)

  /** A line as an older version of the application, or an import, left it. */
  const lineTo = (sourceId: string, targetId: string) =>
    testDb.db.insert(itemRelationships).values({
      sourceId,
      targetId,
      relationshipType: 'BOM',
      quantity: '1',
      createdBy: s.user.id,
    })

  describe('after its child was taken off the change order', () => {
    const takeOff = (order: Order, name: string) =>
      ChangeOrderService.removeAffectedItemByMasterId(
        order.id,
        master(name),
        s.user.id,
        { discardBranchChanges: true },
      )

    const doors: Array<[string, (order: Order) => Promise<unknown>]> = [
      ['removed with its changes', (order) => takeOff(order, 'BOLT')],
      [
        'skipped as a conflict',
        async (order) => {
          const [outcome] = await ChangeOrderService.resolveConflicts(
            order.id,
            [{ itemId: master('BOLT'), resolution: 'skip' }],
            s.user.id,
          )
          expect(outcome).toMatchObject({ success: true })
        },
      ],
      [
        'removed after the change order deleted it',
        async (order) => {
          await CheckoutService.deleteOnBranch(
            master('BOLT'),
            order.branchId,
            'Delete it',
            s.user.id,
          )
          await takeOff(order, 'BOLT')
        },
      ],
    ]

    it.each(doors)('is what main has of it, %s', async (_, leave) => {
      const order = await s.order('Two parts')
      await s.open(order, 'PLATE', 'BOLT')
      await s.edit(order, 'BOLT', { name: 'Not released' })
      await s.addOwn(order, 'PLATE', { to: 'BOLT', quantity: '4' })

      await leave(order)
      expect(await targets(await s.on(order, 'PLATE'))).toEqual([
        await s.onMain('BOLT'),
      ])

      await s.release(order)
      expect(await s.linesOnMain('PLATE')).toEqual(['BOM BOLT, qty 4'])
      expect(await targets(await s.onMain('PLATE'))).toEqual([
        await s.onMain('BOLT'),
      ])
    })

    it('is what main has of it in a workspace too', async () => {
      const { id: branchId } = await BranchService.createWorkspaceBranch(
        s.designId,
        s.user.id,
        'lines',
      )
      const order = { id: '', branchId }
      for (const name of ['PLATE', 'BOLT']) {
        await s.lock(order, name)
        await CheckoutService.saveChanges(
          {
            branchId,
            itemId: await s.onMain(name),
            changes: { name: `${name} tried out` },
            commitMessage: 'Try',
          },
          s.user.id,
        )
      }
      await s.addOwn(order, 'PLATE', { to: 'BOLT' })

      await BranchService.removeWorkspaceItem(
        branchId,
        master('BOLT'),
        s.user.id,
      )
      expect(await targets(await s.on(order, 'PLATE'))).toEqual([
        await s.onMain('BOLT'),
      ])
    })

    it('is named once where the assembly listed both versions of it', async () => {
      const order = await s.order('Two parts')
      await s.open(order, 'PLATE', 'BOLT')
      await lineTo(await s.on(order, 'PLATE'), await s.onMain('BOLT'))
      await lineTo(await s.on(order, 'PLATE'), await s.on(order, 'BOLT'))

      await takeOff(order, 'BOLT')
      expect(await targets(await s.on(order, 'PLATE'))).toEqual([
        await s.onMain('BOLT'),
      ])
    })

    it('stays on while the two lines say different things', async () => {
      const order = await s.order('Two parts')
      await s.open(order, 'PLATE', 'BOLT')
      const plate = await s.on(order, 'PLATE')
      await lineTo(plate, await s.onMain('BOLT'))
      await lineTo(plate, await s.on(order, 'BOLT'))
      await testDb.db
        .update(itemRelationships)
        .set({ quantity: '7' })
        .where(eq(itemRelationships.targetId, await s.on(order, 'BOLT')))

      await expect(takeOff(order, 'BOLT')).rejects.toBeInstanceOf(
        ValidationError,
      )
      expect(await s.rows(plate)).toHaveLength(2)
    })
  })

  describe('when a release is about to publish it', () => {
    /** The preview blocks and names both ends, and the release writes nothing. */
    async function isRefused(order: Order, parent: string, child: string) {
      const before = await s.lines(s.item(parent).id)
      const preview = await ChangeOrderMergeService.previewMerge(order.id)
      expect(preview.canRelease).toBe(false)
      const issue = takeFirst(preview.issues.filter((one) => one.blocks))
      expect(issue.message).toContain(s.item(parent).itemNumber)
      expect(issue.message).toContain(s.item(child).itemNumber)

      await expect(s.release(order)).rejects.toBeInstanceOf(ValidationError)
      expect(await s.lines(s.item(parent).id)).toEqual(before)
    }

    it("may not be another change order's version", async () => {
      const other = await s.order('Somebody else')
      await s.open(other, 'BOLT')
      const order = await s.order('Names it')
      await s.open(order, 'PLATE')
      await lineTo(await s.on(order, 'PLATE'), await s.on(other, 'BOLT'))

      await isRefused(order, 'PLATE', 'BOLT')
      expect(await s.onMain('PLATE')).toBe(s.item('PLATE').id)
    })

    it('may not be one when main published nothing of the assembly yet', async () => {
      // In a design of which nothing is released
      await s.start()
      for (const name of ['BRACKET', 'BOLT']) await s.part(name)
      const other = await s.order('Somebody else')
      await s.lock(other, 'BOLT')
      await CheckoutService.saveChanges(
        {
          branchId: other.branchId,
          itemId: s.item('BOLT').id,
          changes: { name: 'Not released' },
          commitMessage: 'Edit',
        },
        s.user.id,
      )
      await lineTo(s.item('BRACKET').id, await s.on(other, 'BOLT'))
      const order = await s.order('Releases a draft where it stands')
      await ChangeOrderService.addAffectedItem(
        order.id,
        { affectedItemId: s.item('BRACKET').id, changeAction: 'release' },
        s.user.id,
      )

      await isRefused(order, 'BRACKET', 'BOLT')
    })

    it('may not be an item a colleague deleted on main meanwhile', async () => {
      const order = await s.order('Adds a line')
      await s.open(order, 'PLATE')
      await s.add(order, 'PLATE', { to: 'BOLT' })
      const other = await s.order('Deletes the child')
      await CheckoutService.deleteOnBranch(
        master('BOLT'),
        other.branchId,
        'Delete it',
        s.user.id,
      )
      await s.release(other)

      await isRefused(order, 'PLATE', 'BOLT')

      // Whoever reads the lines of the assembly can still find it to remove it
      const { sessionToken } = await SessionManager.createSession(s.user.id)
      const response = await new Hono()
        .route('/api/v1/items', itemsRoutes)
        .request(
          `/api/v1/items/${await s.on(order, 'PLATE')}/relationships?type=BOM&branch=${order.branchId}`,
          { headers: { Cookie: `session=${sessionToken}` } },
        )
      const { data } = (await response.json()) as {
        data: { relationships: Array<{ id: string; targetId: string }> }
      }
      expect(data.relationships.map((line) => line.targetId)).toEqual([
        s.item('BOLT').id,
      ])
      await ItemRelationshipService.removeRelationship(
        takeFirst(data.relationships).id,
        s.user.id,
      )
      await s.release(order)
      expect(await s.lines(await s.onMain('PLATE'))).toEqual([])
    })

    it('does not hold up the next revision of an assembly that has it already', async () => {
      const other = await s.order('Somebody else')
      await s.open(other, 'BOLT')
      await lineTo(await s.onMain('PLATE'), await s.on(other, 'BOLT'))

      const order = await s.order('Something else about it')
      await s.open(order, 'PLATE')
      await s.edit(order, 'PLATE', { name: 'Renamed' })
      const { canRelease: _, issues } =
        await ChangeOrderMergeService.previewMerge(order.id)
      expect(issues.filter((issue) => issue.blocks)).toEqual([])
      await s.release(order)
      expect(await s.onMain('PLATE')).not.toBe(s.item('PLATE').id)
    })

    it('may be an earlier revision, or one this change order releases', async () => {
      const order = await s.order('Names both')
      await s.open(order, 'PLATE', 'NUT')
      await s.add(order, 'PLATE', { to: 'BOLT' })
      await s.addOwn(order, 'PLATE', { to: 'NUT' })
      const other = await s.order('Revises the child')
      await s.open(other, 'BOLT')
      await s.edit(other, 'BOLT', { name: 'Newer' })
      await s.release(other)

      await s.release(order)
      const named = await testDb.db
        .select({ name: items.name, revision: items.revision })
        .from(itemRelationships)
        .innerJoin(items, eq(items.id, itemRelationships.targetId))
        .where(eq(itemRelationships.sourceId, await s.onMain('PLATE')))
        .orderBy(items.name)
      expect(named).toEqual([
        { name: 'BOLT', revision: 'A' },
        { name: 'NUT', revision: 'B' },
      ])
    })
  })
})
