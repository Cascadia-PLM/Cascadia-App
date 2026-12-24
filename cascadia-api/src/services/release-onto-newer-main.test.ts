// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Cascadia PLM LLC

/**
 * A release replaces and retires the version main holds, not the one its
 * branch started from.
 *
 * Two change orders can have the same item open. The second to release finds a
 * newer revision on main than the one it copied, and where the two say the same
 * there is nothing to ask about. Everything the release then says about the
 * item has to be about that newer revision: it is the one whose drawings are
 * superseded, whose row leaves main, and which a receiver of the events knows.
 *
 * Data-integrity gate: a deletion that retires the older revision leaves the
 * newer one released, and held by nobody.
 *
 * Run: npx vitest run cascadia-api/src/services/release-onto-newer-main.test.ts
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
import type { Order } from '@/__tests__/fixtures/structure-scenario'
import type { DesignReleasedPayload, ItemReleasedPayload } from '@/events'
import { TestDatabase } from '@/__tests__/helpers/db'
import { seedStandardPartLifecycle } from '@/__tests__/fixtures/lifecycles'
import { StructureScenario } from '@/__tests__/fixtures/structure-scenario'
import {
  branchItems,
  commits,
  domainEvents,
  itemVersions,
  items,
} from '@/db/schema'
import { takeFirst } from '@/db/take-first'
import { MergeConflictError } from '@/errors'
import { ItemTypeRegistry } from '@/items/registry'
import { ChangeOrderMergeService } from '@/services/ChangeOrderMergeService'
import { CheckoutService } from '@/services/CheckoutService'
import '@/items/registerItemTypes.server'

describe('a release after somebody else released a newer revision', () => {
  const testDb = new TestDatabase()
  const s = new StructureScenario(testDb)
  let order: Order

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
    await s.part('PLATE')
    await s.releaseAll()
    order = await s.order('Opened first')
  })

  afterEach(async () => {
    await testDb.rollback()
  })

  const remove = (from: Order) =>
    CheckoutService.deleteOnBranch(
      s.item('PLATE').masterId,
      from.branchId,
      'Delete the plate',
      s.user.id,
    )

  /** A colleague releases the next revision, changed or as it was. */
  async function colleagueReleases(name?: string): Promise<string> {
    const other = await s.order('Opened second')
    await s.open(other, 'PLATE')
    if (name) await s.edit(other, 'PLATE', { name })
    await s.release(other)
    return s.onMain('PLATE')
  }

  /** The versions of the plate somebody can still use. */
  const standing = async () =>
    (
      await testDb.db
        .select({ id: items.id })
        .from(items)
        .where(
          and(
            eq(items.masterId, s.item('PLATE').masterId),
            eq(items.isCurrent, true),
            eq(items.isDeleted, false),
          ),
        )
    ).map(({ id }) => id)

  const tracked = async () =>
    testDb.db
      .select()
      .from(branchItems)
      .where(
        and(
          eq(branchItems.branchId, s.mainBranchId),
          eq(branchItems.itemMasterId, s.item('PLATE').masterId),
        ),
      )

  /** What the order's merge commit and its two events say about the plate. */
  async function told() {
    const recorded = takeFirst(
      await testDb.db
        .select({
          itemId: itemVersions.itemId,
          changeType: itemVersions.changeType,
          previousItemId: itemVersions.previousItemId,
        })
        .from(itemVersions)
        .innerJoin(commits, eq(itemVersions.commitId, commits.id))
        .where(
          and(
            eq(commits.changeOrderItemId, order.id),
            eq(commits.branchId, s.mainBranchId),
          ),
        ),
    )
    const events = await testDb.db
      .select({ type: domainEvents.type, payload: domainEvents.payload })
      .from(domainEvents)
      .where(eq(domainEvents.correlationId, order.id))
    const payload = (type: string) =>
      takeFirst(events.filter((event) => event.type === type)).payload
    const ofItem = payload('item.released') as unknown as ItemReleasedPayload
    const released = takeFirst(
      (payload('design.released') as unknown as DesignReleasedPayload).items,
    )
    // The event of the item says the same, as far as it goes
    const { itemId, previousRevision, newRevision } = ofItem
    expect(released).toMatchObject({ itemId, previousRevision, newRevision })
    return { recorded, released }
  }

  it('names the revision it took over from, not the one its copy was made of', async () => {
    await s.open(order, 'PLATE')
    await s.edit(order, 'PLATE', { name: 'By the first order' })
    const newer = await colleagueReleases()

    await s.release(order)

    const { recorded, released } = await told()
    expect(recorded).toMatchObject({
      itemId: await s.onMain('PLATE'),
      previousItemId: newer,
    })
    expect(released).toMatchObject({
      previousItemId: newer,
      previousRevision: 'B',
      newRevision: 'C',
    })
  })

  it('retires that revision when it deletes the item', async () => {
    await remove(order)
    const newer = await colleagueReleases()
    const { designs } = await ChangeOrderMergeService.previewMerge(order.id)
    expect(designs.flatMap((design) => design.items)).toMatchObject([
      { changeType: 'deleted', currentRevision: 'B' },
    ])

    await s.release(order)

    expect(await standing()).toEqual([])
    expect(await tracked()).toEqual([])
    const { recorded, released } = await told()
    expect(recorded).toMatchObject({ itemId: newer, changeType: 'deleted' })
    expect(released).toMatchObject({ itemId: newer, previousRevision: 'B' })
  })

  it('asks before it deletes what somebody changed meanwhile', async () => {
    await remove(order)
    const newer = await colleagueReleases('By a colleague')

    await expect(s.release(order)).rejects.toBeInstanceOf(MergeConflictError)
    expect(await standing()).toEqual([newer])
  })

  it('has nothing left to retire once a colleague deleted the item', async () => {
    await remove(order)
    const other = await s.order('Deletes it too')
    await remove(other)
    await s.release(other)

    await s.release(order)

    expect(await standing()).toEqual([])
    expect(await tracked()).toEqual([])
    expect((await told()).recorded).toMatchObject({
      itemId: s.item('PLATE').id,
      changeType: 'deleted',
    })
  })
})
