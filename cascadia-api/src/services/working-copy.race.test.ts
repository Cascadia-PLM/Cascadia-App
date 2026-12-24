// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Cascadia PLM LLC

/**
 * A branch's own version of an item, made and taken away under real
 * concurrency.
 *
 * Data-integrity gate (checkout, branching). A checkout cuts the branch's
 * version and a cancelled one can take it away again, so each has to decide
 * under the lock on the branch's row: a save that answered "saved" may not
 * have its version removed by a cancel that looked a moment before, and of
 * several people who take one item, one gets it and nobody leaves a second
 * version behind.
 *
 * Run: npx vitest run cascadia-api/src/services/working-copy.race.test.ts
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
import type { TestUser } from '@/__tests__/fixtures/users'
import { StructureScenario } from '@/__tests__/fixtures/structure-scenario'
import { insertTestUserWithRole } from '@/__tests__/fixtures/users'
import { ConcurrentTestDatabase } from '@/__tests__/helpers/concurrent-db'
import {
  branchItems,
  changeOrderAffectedItems,
  items,
  programMembers,
} from '@/db/schema'
import { AppError, InternalError, ResourceLockedError } from '@/errors'
import { isUniqueViolation } from '@/errors/pg'
import { ChangeOrderService } from '@/items/services/ChangeOrderService'
import { ItemService } from '@/items/services/ItemService'
import { CheckoutService } from '@/services/CheckoutService'
import '@/items/registerItemTypes.server'

const NAMES = ['P1', 'P2', 'P3', 'P4', 'P5', 'P6', 'P7', 'P8']

describe('the version a branch has of an item, while several people work', () => {
  const concurrent = new ConcurrentTestDatabase()
  const s = new StructureScenario(concurrent)
  let order: Order

  beforeAll(() => {
    concurrent.setup()
  })
  afterAll(async () => {
    await concurrent.teardown()
  })
  beforeEach(async () => {
    await s.start()
    concurrent.trackUser(s.user.id)
    concurrent.trackProgram(s.programId)
    concurrent.trackDesign(s.designId)
    for (const name of NAMES) await s.part(name)
  })
  afterEach(async () => {
    await concurrent.cleanup()
  })

  async function colleague(): Promise<TestUser> {
    const { user } = await insertTestUserWithRole(concurrent.db, 'Power User')
    concurrent.trackUser(user.id)
    await concurrent.db.insert(programMembers).values({
      programId: s.programId,
      userId: user.id,
      role: 'lead',
    })
    return user
  }

  const versionsOf = (name: string) =>
    concurrent.db
      .select()
      .from(items)
      .where(
        and(
          eq(items.masterId, s.item(name).masterId),
          eq(items.isDeleted, false),
        ),
      )

  const trackedOn = (branchId: string, name: string) =>
    concurrent.db
      .select()
      .from(branchItems)
      .where(
        and(
          eq(branchItems.branchId, branchId),
          eq(branchItems.itemMasterId, s.item(name).masterId),
        ),
      )
      .then((rows) => rows.at(0))

  const listed = (orderId: string, name: string) =>
    concurrent.db
      .select()
      .from(changeOrderAffectedItems)
      .where(
        and(
          eq(changeOrderAffectedItems.changeOrderId, orderId),
          eq(
            changeOrderAffectedItems.affectedItemMasterId,
            s.item(name).masterId,
          ),
        ),
      )

  /** An answer to a person: a typed refusal, and not the database's words. */
  function expectReadable(reason: unknown) {
    expect(reason).toBeInstanceOf(AppError)
    expect(reason).not.toBeInstanceOf(InternalError)
    expect(isUniqueViolation(reason)).toBe(false)
  }

  it('is made once when several people check one draft out', async () => {
    order = await s.order('A')
    const people = [s.user, await colleague(), await colleague()]
    const outcomes = await Promise.allSettled(
      people.map((person) =>
        CheckoutService.checkout(
          { branchId: order.branchId, itemMasterId: s.item('P1').masterId },
          person.id,
        ),
      ),
    )

    const refusals = outcomes.flatMap((outcome) =>
      outcome.status === 'rejected' ? [outcome.reason as unknown] : [],
    )
    expect(refusals).toHaveLength(people.length - 1)
    for (const reason of refusals) {
      expect(reason).toBeInstanceOf(ResourceLockedError)
    }

    // Main's and the branch's: whoever was refused left nothing behind
    const versions = await versionsOf('P1')
    expect(versions).toHaveLength(2)
    const row = await trackedOn(order.branchId, 'P1')
    expect(row?.changeType).toBe('modified')
    expect(row?.currentItemId).not.toBe(s.item('P1').id)
    expect(versions.map((version) => version.id)).toContain(row?.currentItemId)
    expect(await listed(order.id, 'P1')).toHaveLength(1)
  })

  it.each([
    {
      door: 'on the branch',
      save: (itemId: string, name: string) =>
        CheckoutService.saveChanges(
          {
            branchId: order.branchId,
            itemId,
            changes: { name },
            commitMessage: 'edit it',
          },
          s.user.id,
        ),
    },
    {
      door: 'by its own id',
      save: (itemId: string, name: string) =>
        ItemService.update(itemId, { name }, s.user.id),
    },
  ])(
    'is still there after a cancel when a save $door said it was saved',
    async ({ save }) => {
      order = await s.order('A')
      await Promise.all(NAMES.map((name) => s.lock(order, name)))

      await Promise.all(
        NAMES.map(async (name) => {
          const itemId = await s.on(order, name)
          const [saved, cancelled] = await Promise.allSettled([
            save(itemId, `${name} saved`),
            CheckoutService.cancelCheckout(
              s.item(name).masterId,
              order.branchId,
              s.user.id,
            ),
          ])
          for (const outcome of [saved, cancelled]) {
            if (outcome.status === 'rejected') expectReadable(outcome.reason)
          }

          const row = await trackedOn(order.branchId, name)
          const shown = (await versionsOf(name)).find(
            (version) => version.id === row?.currentItemId,
          )
          if (saved.status === 'fulfilled') {
            expect(row?.changeType).toBe('modified')
            expect(shown?.name).toBe(`${name} saved`)
          } else {
            // The cancel came first, and took the version nobody had changed
            expect(row).toBeUndefined()
            expect(await versionsOf(name)).toHaveLength(1)
          }
        }),
      )
    },
  )

  it('is made once when two people put one released item on a change order', async () => {
    await s.releaseAll()
    order = await s.order('B')
    const people = [s.user, await colleague()]

    for (const name of NAMES) {
      const affectedItemId = await s.onMain(name)
      const outcomes = await Promise.allSettled(
        people.map((person) =>
          ChangeOrderService.addAffectedItem(
            order.id,
            { affectedItemId, changeAction: 'revise' },
            person.id,
          ),
        ),
      )
      const refused = outcomes.filter(
        (outcome) => outcome.status !== 'fulfilled',
      )
      expect(refused).toHaveLength(1)
      expectReadable(refused[0]?.reason)

      expect(await versionsOf(name)).toHaveLength(2)
      expect(await listed(order.id, name)).toHaveLength(1)
      const row = await trackedOn(order.branchId, name)
      expect(row?.changeType).toBe('modified')
    }
  })

  it('is made once when one person checks an item out and another adds it', async () => {
    await s.releaseAll()
    order = await s.order('B')
    const { id: other } = await colleague()

    for (const name of NAMES) {
      const affectedItemId = await s.onMain(name)
      // The checkout as it stands once it has the item, before it makes the
      // version: the other then has that and wants the item
      const holding = concurrent.db.transaction(async (tx) => {
        await tx.insert(branchItems).values({
          branchId: order.branchId,
          itemMasterId: s.item(name).masterId,
          currentItemId: affectedItemId,
          baseItemId: affectedItemId,
          checkedOutBy: s.user.id,
        })
        await new Promise((resolve) => setTimeout(resolve, 150))
        const [source] = await tx
          .select()
          .from(items)
          .where(eq(items.id, affectedItemId))
        await ChangeOrderService.createRevisionWorkingCopy(
          source!,
          order.branchId,
          s.user.id,
          tx,
        )
      })
      await new Promise((resolve) => setTimeout(resolve, 50))
      const outcomes = await Promise.allSettled([
        holding,
        ChangeOrderService.addAffectedItem(
          order.id,
          { affectedItemId, changeAction: 'revise' },
          other,
        ),
      ])

      expect(outcomes.map((outcome) => outcome.status)).toContain('fulfilled')
      const added = outcomes[1]
      if (added.status === 'rejected') expectReadable(added.reason)
      expect(await versionsOf(name)).toHaveLength(2)
      expect((await trackedOn(order.branchId, name))?.changeType).toBe(
        'modified',
      )
    }
  })
})
