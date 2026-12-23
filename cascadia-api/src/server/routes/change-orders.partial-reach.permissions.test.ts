// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Cascadia PLM LLC

/**
 * A change order seen, and changed, by someone who reaches part of it
 *
 * Security gate. A change order spans designs, and opening it takes a single
 * one of them. What such a reader may do with the rest is the subject here:
 * nothing that ends or shrinks the work of a design they cannot open. Deleting
 * the change order asks for all of it, and taking an item out of it asks for
 * the design of the branch that holds the item.
 *
 * The other half matters as much: someone who reaches all of it sees and does
 * what they did before.
 *
 * Run: npx vitest run cascadia-api/src/server/routes/change-orders.partial-reach.permissions.test.ts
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
import { LIFECYCLE_IDS } from '@cascadia/commons/items/lifecycle-ids'
import changeOrdersRoutes from './change-orders'
import documentsRoutes from './documents'
import itemsRoutes from './items'
import partsRoutes from './parts'
import type { Part } from '@cascadia/commons/items/types/part'
import type { TestUser } from '@/__tests__/fixtures/users'
import { TestDatabase } from '@/__tests__/helpers/db'
import { insertTestUserWithRole } from '@/__tests__/fixtures/users'
import { seedStandardPartLifecycle } from '@/__tests__/fixtures/lifecycles'
import { ItemTypeRegistry } from '@/items/registry'
import { ItemService } from '@/items/services/ItemService'
import { ChangeOrderService } from '@/items/services/ChangeOrderService'
import { DesignService } from '@/services/DesignService'
import { ProgramService } from '@/services/ProgramService'
import { SessionManager } from '@/auth/session'
import { permissionService } from '@/auth/permission-service'
import {
  branchItems,
  branches,
  changeOrderAffectedItems,
  changeOrderDesigns,
  items,
} from '@/db/schema'
import { takeFirst } from '@/db/take-first'

import '@/items/registerItemTypes.server'

interface Scope {
  programId: string
  designId: string
  name: string
}
interface PartRef {
  id: string
  masterId: string
  itemNumber: string
  name: string
}

describe('a change order the caller reaches in part', () => {
  const testDb = new TestDatabase()
  const app = new Hono()
    .route('/api/v1/items', itemsRoutes)
    .route('/api/v1/parts', partsRoutes)
    .route('/api/v1/documents', documentsRoutes)
    .route('/api/v1/change-orders', changeOrdersRoutes)

  /** Member of the open program only: the reader this file is about. */
  let partial: TestUser
  /** Member of both programs. */
  let whole: TestUser
  /** Member of both programs too. */
  let colleague: TestUser

  /** The design everybody here may open. */
  let open: Scope
  /** The design the partial reader may not. */
  let hidden: Scope
  let openPart: PartRef
  let hiddenPart: PartRef

  const cookies = new Map<string, string>()
  let counter = 0
  const unique = () =>
    `${Date.now()}-${counter++}-${Math.random().toString(36).slice(2, 6).toUpperCase()}`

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
    permissionService.clearCache()
    cookies.clear()

    const user = async () => {
      // The ordinary engineering role: every verb used here, no program
      const created = (await insertTestUserWithRole(testDb.db, 'Power User'))
        .user
      const { sessionToken } = await SessionManager.createSession(created.id)
      cookies.set(created.id, `session=${sessionToken}`)
      return created
    }
    partial = await user()
    whole = await user()
    colleague = await user()

    open = await makeScope('Open')
    hidden = await makeScope('Hidden')
    for (const scope of [open, hidden]) {
      await ProgramService.addMember(
        scope.programId,
        colleague.id,
        'lead',
        whole.id,
      )
    }
    await ProgramService.addMember(open.programId, partial.id, 'lead', whole.id)

    openPart = await releasedPart(open, 'Open bracket')
    hiddenPart = await releasedPart(hidden, 'Hidden bracket')
  })

  afterEach(async () => {
    await testDb.rollback()
  })

  // --------------------------------------------------------------------------
  // Fixtures
  // --------------------------------------------------------------------------

  async function makeScope(label: string): Promise<Scope> {
    const name = `${label} design ${unique()}`
    const program = await ProgramService.create(
      { name: `${label} program`, code: `PR-${unique()}` },
      whole.id,
    )
    const design = await DesignService.create(
      {
        programId: program.id,
        name,
        code: `PRD-${unique()}`,
        designType: 'Engineering',
        // Named, because other suites commit a default of their own while they
        // run, and what a transition does depends on the states being these.
        workflowPolicies: { ECO: LIFECYCLE_IDS.changeOrder },
      },
      whole.id,
    )
    return { programId: program.id, designId: design.id, name }
  }

  /** Released as revision A on the main of its design. */
  async function releasedPart(scope: Scope, name: string): Promise<PartRef> {
    const itemNumber = `PN-PR-${unique()}`
    const part = await ItemService.create<Part>(
      'Part',
      {
        itemType: 'Part',
        designId: scope.designId,
        itemNumber,
        revision: 'A',
        name,
        partType: 'Manufacture',
      },
      whole.id,
      { bypassBranchProtection: true, importAsReleased: true },
    )
    return { id: part.id!, masterId: part.masterId!, itemNumber, name }
  }

  /** A change order across both designs, revising a part in each. */
  async function changeOrder() {
    const created = await ChangeOrderService.create(
      { revision: 'A', changeType: 'ECO', name: `ECO ${unique()}` },
      [open.designId, hidden.designId],
      whole.id,
    )
    const id = created.id!
    const links = await testDb.db
      .select()
      .from(changeOrderDesigns)
      .where(eq(changeOrderDesigns.changeOrderId, id))
    const branchOf = (scope: Scope) =>
      links.find((link) => link.designId === scope.designId)!.branchId!
    for (const part of [openPart, hiddenPart]) {
      await ChangeOrderService.addAffectedItem(
        id,
        { affectedItemId: part.id, changeAction: 'revise' },
        whole.id,
      )
    }
    return {
      id,
      openBranchId: branchOf(open),
      hiddenBranchId: branchOf(hidden),
    }
  }

  function as(user: TestUser) {
    const send = (method: string) => (path: string, body?: unknown) =>
      app.request(`/api/v1${path}`, {
        method,
        headers: {
          'Content-Type': 'application/json',
          Cookie: cookies.get(user.id)!,
        },
        body: body === undefined ? undefined : JSON.stringify(body),
      })
    return {
      get: send('GET'),
      post: send('POST'),
      delete: send('DELETE'),
    }
  }

  const holdCheckout = (user: TestUser, branchId: string, part: PartRef) =>
    testDb.db
      .update(branchItems)
      .set({ checkedOutBy: user.id, checkedOutAt: new Date() })
      .where(
        and(
          eq(branchItems.branchId, branchId),
          eq(branchItems.itemMasterId, part.masterId),
        ),
      )

  /** What a change order consists of: itself, its branches, their content. */
  async function footprint(changeOrderId: string) {
    const own = await testDb.db
      .select()
      .from(changeOrderDesigns)
      .where(eq(changeOrderDesigns.changeOrderId, changeOrderId))
      .orderBy(changeOrderDesigns.id)
    const rows = []
    for (const { branchId } of own) {
      rows.push(
        await testDb.db
          .select()
          .from(branches)
          .where(eq(branches.id, branchId!)),
        await testDb.db
          .select()
          .from(branchItems)
          .where(eq(branchItems.branchId, branchId!))
          .orderBy(branchItems.id),
      )
    }
    return {
      item: await testDb.db
        .select()
        .from(items)
        .where(eq(items.id, changeOrderId)),
      own,
      rows,
      scope: await testDb.db
        .select()
        .from(changeOrderAffectedItems)
        .where(eq(changeOrderAffectedItems.changeOrderId, changeOrderId))
        .orderBy(changeOrderAffectedItems.id),
    }
  }

  // ==========================================================================
  // Deleting it
  // ==========================================================================

  describe('deleting it', () => {
    // Every by-id delete reaches the same service, and an item's id says
    // nothing about its type
    it.each(['change-orders', 'items', 'parts', 'documents'])(
      'takes reach to all of it, on /%s',
      async (route) => {
        const target = await changeOrder()
        const before = await footprint(target.id)

        const response = await as(partial).delete(`/${route}/${target.id}`)

        expect.soft(response.status).toBe(403)
        expect(await response.text()).not.toContain(hidden.name)
        expect(await footprint(target.id)).toEqual(before)
      },
    )

    it('stays possible for someone who reaches all of it', async () => {
      const target = await changeOrder()

      const response = await as(colleague).delete(`/change-orders/${target.id}`)

      expect(response.status).toBe(200)
      expect((await footprint(target.id)).item).toEqual([])
      const kept = await testDb.db
        .select({ isArchived: branches.isArchived })
        .from(branches)
        .where(eq(branches.id, target.hiddenBranchId))
      expect(takeFirst(kept).isArchived).toBe(true)
    })
  })

  // ==========================================================================
  // Taking an item out of it
  // ==========================================================================

  describe('taking an item out of it', () => {
    const remove = (
      user: TestUser,
      changeOrderId: string,
      part: PartRef,
      discard = true,
    ) =>
      as(user).delete(
        `/change-orders/${changeOrderId}/affected-items` +
          `?itemMasterId=${part.masterId}&discardBranchChanges=${discard}`,
      )

    it('takes access to the design of the branch that holds it', async () => {
      const target = await changeOrder()
      const before = await footprint(target.id)

      const response = await remove(partial, target.id, hiddenPart)

      expect.soft(response.status).toBe(403)
      const body = await response.text()
      expect(body).not.toContain(hiddenPart.itemNumber)
      expect(body).not.toContain(hidden.name)
      expect(await footprint(target.id)).toEqual(before)

      // The part of the change order they do reach is theirs to change
      expect((await remove(partial, target.id, openPart)).status).toBe(200)
    })

    it('takes access to the item’s own design when no branch holds it', async () => {
      const target = await changeOrder()
      await testDb.db
        .delete(branchItems)
        .where(eq(branchItems.branchId, target.hiddenBranchId))
      const before = await footprint(target.id)

      const response = await remove(partial, target.id, hiddenPart, false)

      expect.soft(response.status).toBe(403)
      expect(await footprint(target.id)).toEqual(before)
      expect((await remove(whole, target.id, hiddenPart, false)).status).toBe(
        200,
      )
    })

    it.each([true, false])(
      'waits for the work another user has checked out (discarding: %s)',
      async (discard) => {
        const target = await changeOrder()
        await holdCheckout(colleague, target.hiddenBranchId, hiddenPart)
        const before = await footprint(target.id)

        const response = await remove(whole, target.id, hiddenPart, discard)

        expect.soft(response.status).toBe(423)
        expect(await footprint(target.id)).toEqual(before)
      },
    )

    it('gives up a checkout of the caller’s own with it', async () => {
      const target = await changeOrder()
      await holdCheckout(colleague, target.hiddenBranchId, hiddenPart)

      expect((await remove(colleague, target.id, hiddenPart)).status).toBe(200)

      const left = await testDb.db
        .select()
        .from(branchItems)
        .where(eq(branchItems.branchId, target.hiddenBranchId))
      expect(left).toEqual([])
    })
  })
})
