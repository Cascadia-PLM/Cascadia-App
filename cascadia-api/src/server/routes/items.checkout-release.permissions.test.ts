// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Cascadia PLM LLC

/**
 * Who can give an item's checkout back.
 *
 * Security gate (access control). A checkout keeps everybody else out, so
 * somebody must always be able to end it: its holder, whatever has become of
 * their role or their program since they took it, and an administrator for
 * them. Nobody else can, whatever they may do with the item. Over the real
 * routes with real sessions, both of which cancel (POST and DELETE).
 *
 * Run: npx vitest run cascadia-api/src/server/routes/items.checkout-release.permissions.test.ts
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
import { Hono } from 'hono'
import { and, eq } from 'drizzle-orm'
import changeOrdersRoutes from './change-orders'
import itemsRoutes from './items'
import type { RoleName } from '@cascadia/commons/auth/permissions'
import type { Order } from '@/__tests__/fixtures/structure-scenario'
import type { TestUser } from '@/__tests__/fixtures/users'
import { StructureScenario } from '@/__tests__/fixtures/structure-scenario'
import { insertTestUserWithRole } from '@/__tests__/fixtures/users'
import { TestDatabase } from '@/__tests__/helpers/db'
import { ApiKeyService } from '@/auth/ApiKeyService'
import { permissionService } from '@/auth/permission-service'
import { SessionManager } from '@/auth/session'
import { branchItems, userRoles } from '@/db/schema'
import { CheckoutService } from '@/services/CheckoutService'
import { ProgramService } from '@/services/ProgramService'
import '@/items/registerItemTypes.server'

describe('giving a checkout back', () => {
  const testDb = new TestDatabase()
  const s = new StructureScenario(testDb)
  const app = new Hono()
    .route('/api/v1/items', itemsRoutes)
    .route('/api/v1/change-orders', changeOrdersRoutes)

  /** Leads the program, and holds nothing. */
  let lead: TestUser
  /** An engineer of the program, who has PART checked out. */
  let holder: TestUser
  let admin: TestUser
  let order: Order

  beforeAll(async () => {
    await testDb.setup()
  })
  afterAll(async () => {
    await testDb.teardown()
  })
  beforeEach(async () => {
    await testDb.beginTransaction()
    permissionService.clearCache()
    await s.start()
    lead = s.user
    holder = await member('Power User')
    admin = (await insertTestUserWithRole(testDb.db, 'Administrator')).user
    await s.part('PART')
    order = await s.order('A')
  })
  afterEach(async () => {
    await testDb.rollback()
  })

  async function member(role: RoleName): Promise<TestUser> {
    const { user } = await insertTestUserWithRole(testDb.db, role)
    await ProgramService.addMember(s.programId, user.id, 'engineer', s.user.id)
    return user
  }

  /** The person's role from now on, whatever it was. */
  async function giveRole(user: TestUser, role: RoleName): Promise<void> {
    const { role: given } = await insertTestUserWithRole(testDb.db, role)
    await testDb.db.delete(userRoles).where(eq(userRoles.userId, user.id))
    await testDb.db
      .insert(userRoles)
      .values({ userId: user.id, roleId: given.id })
    permissionService.clearCache()
  }

  const take = (branchId: string, name = 'PART') =>
    CheckoutService.checkout(
      { branchId, itemMasterId: s.item(name).masterId },
      holder.id,
    )

  async function heldBy(branchId: string, name = 'PART') {
    const row = await testDb.db
      .select({ holder: branchItems.checkedOutBy })
      .from(branchItems)
      .where(
        and(
          eq(branchItems.branchId, branchId),
          eq(branchItems.itemMasterId, s.item(name).masterId),
        ),
      )
      .then((rows) => rows.at(0))
    return row?.holder ?? null
  }

  type Credentials = TestUser | { apiKey: string }

  async function request(
    who: Credentials,
    method: string,
    path: string,
    body?: unknown,
  ): Promise<number> {
    const response = await app.request(`/api/v1${path}`, {
      method,
      headers: {
        'Content-Type': 'application/json',
        ...('apiKey' in who
          ? { Authorization: `Bearer ${who.apiKey}` }
          : {
              Cookie: `session=${(await SessionManager.createSession(who.id)).sessionToken}`,
            }),
      },
      body: body === undefined ? undefined : JSON.stringify(body),
    })
    return response.status
  }

  const DOORS = {
    'POST /cancel-checkout': (who: Credentials, branchId: string) =>
      request(who, 'POST', `/items/${s.item('PART').id}/cancel-checkout`, {
        branchId,
      }),
    'DELETE /checkout': (who: Credentials, branchId: string) =>
      request(
        who,
        'DELETE',
        `/items/${s.item('PART').id}/checkout?branchId=${branchId}`,
      ),
  }

  describe.each(Object.entries(DOORS))('by %s', (_, cancel) => {
    it.each(['the change order', 'main'])(
      'is open to a holder who may only read by now, on %s',
      async (where) => {
        const branchId = where === 'main' ? s.mainBranchId : order.branchId
        await take(branchId)
        await giveRole(holder, 'View Only')
        expect(await cancel(holder, branchId)).toBe(200)
        expect(await heldBy(branchId)).toBeNull()
      },
    )

    it('is open to a holder who has left the program', async () => {
      await take(order.branchId)
      await ProgramService.removeMember(s.programId, holder.id)
      expect(await cancel(holder, order.branchId)).toBe(200)
      expect(await heldBy(order.branchId)).toBeNull()
    })

    it('takes the action from a holder’s key all the same', async () => {
      await take(order.branchId)
      const key = async (permissions: Record<string, Array<string>>) => ({
        apiKey: (
          await ApiKeyService.create(holder.id, { name: 'a key', permissions })
        ).rawKey,
      })
      expect(await cancel(await key({ parts: ['read'] }), order.branchId)).toBe(
        403,
      )
      expect(await heldBy(order.branchId)).toBe(holder.id)
      expect(
        await cancel(await key({ parts: ['read', 'update'] }), order.branchId),
      ).toBe(200)
      expect(await heldBy(order.branchId)).toBeNull()
    })

    it.each(['the change order', 'main'])(
      'is open to an administrator who holds nothing, on %s',
      async (where) => {
        const branchId = where === 'main' ? s.mainBranchId : order.branchId
        await take(branchId)
        expect(await cancel(admin, branchId)).toBe(200)
        expect(await heldBy(branchId)).toBeNull()
      },
    )

    it('leaves an administrator the changes of the holder', async () => {
      await take(order.branchId)
      await CheckoutService.saveChanges(
        {
          branchId: order.branchId,
          itemId: s.item('PART').id,
          changes: { name: 'Changed by the holder' },
          commitMessage: 'edit it',
        },
        holder.id,
      )
      const row = await s.on(order, 'PART')
      expect(await cancel(admin, order.branchId)).toBe(200)
      expect(await heldBy(order.branchId)).toBeNull()
      expect(await s.on(order, 'PART')).toBe(row)
    })

    it('is closed to anybody else', async () => {
      await take(order.branchId)
      const reader = await member('View Only')
      const { user: outsider } = await insertTestUserWithRole(
        testDb.db,
        'Power User',
      )
      for (const other of [lead, reader, outsider]) {
        const status = await cancel(other, order.branchId)
        expect(status).toBeGreaterThanOrEqual(400)
        expect(status).toBeLessThan(500)
        expect(await heldBy(order.branchId)).toBe(holder.id)
      }
    })
  })

  it('comes before taking the item off the change order', async () => {
    await take(order.branchId)
    const takeOff = () =>
      request(
        lead,
        'DELETE',
        `/change-orders/${order.id}/affected-items?itemMasterId=${s.item('PART').masterId}&discardBranchChanges=true`,
      )
    expect(await takeOff()).toBe(423)
    expect(await heldBy(order.branchId)).toBe(holder.id)

    expect(await DOORS['POST /cancel-checkout'](admin, order.branchId)).toBe(
      200,
    )
    expect(await takeOff()).toBe(200)
    expect(await heldBy(order.branchId)).toBeNull()
  })
})
