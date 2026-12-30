// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Cascadia PLM LLC

/**
 * A change order seen, and changed, by someone who reaches part of it
 *
 * Security gate. A change order spans designs, and opening it takes a single
 * one of them. What such a reader may do with the rest is the subject here:
 *
 * - nothing that ends or shrinks the work of a design they cannot open:
 *   deleting the change order asks for all of it, and taking an item out of it
 *   asks for the design of the branch that holds the item;
 * - every answer about the release leaves that work out, says that something
 *   was left out, and still tells the truth about the whole — a change order
 *   that something out of sight is stopping is not called releasable.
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
import type {
  ConflictsForViewer,
  branchHistoryForViewer,
  releasePreviewForViewer,
} from '@/items/change-order-visibility'
import { TestDatabase } from '@/__tests__/helpers/db'
import { insertTestUserWithRole } from '@/__tests__/fixtures/users'
import { seedStandardPartLifecycle } from '@/__tests__/fixtures/lifecycles'
import { ItemTypeRegistry } from '@/items/registry'
import { ItemService } from '@/items/services/ItemService'
import { ChangeOrderService } from '@/items/services/ChangeOrderService'
import { ChangeOrderMergeService } from '@/services/ChangeOrderMergeService'
import { DesignService } from '@/services/DesignService'
import { ProgramService } from '@/services/ProgramService'
import { SessionManager } from '@/auth/session'
import { permissionService } from '@/auth/permission-service'
import {
  branchItems,
  branches,
  changeOrderAffectedItems,
  changeOrderDesigns,
  conflictReviews,
  itemRelationships,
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

  // ==========================================================================
  // Reading what its release would do
  // ==========================================================================

  describe('reading it', () => {
    /** Nothing in the answer comes from the design the reader may not open. */
    function expectNothingHidden(answer: unknown) {
      const text = JSON.stringify(answer)
      for (const secret of [
        hidden.name,
        hidden.designId,
        hiddenPart.itemNumber,
        hiddenPart.name,
        hiddenPart.id,
        hiddenPart.masterId,
      ]) {
        expect(text).not.toContain(secret)
      }
    }

    async function read<T>(user: TestUser, path: string): Promise<T> {
      const response = await as(user).get(path)
      expect(response.status).toBe(200)
      return ((await response.json()) as { data: T }).data
    }
    type Preview = Awaited<ReturnType<typeof releasePreviewForViewer>>
    const preview = (user: TestUser, id: string) =>
      read<Preview>(user, `/change-orders/${id}/release`)
    const conflicts = (user: TestUser, id: string) =>
      read<ConflictsForViewer>(user, `/change-orders/${id}/conflicts`)

    const submit = async (id: string) =>
      expect(
        (
          await as(whole).post(`/change-orders/${id}/workflow/transition`, {
            toStateId: 'InReview',
          })
        ).status,
      ).toBe(200)

    /** A second change order revises the part and is released first. */
    async function mainMovesOn(
      scope: Scope,
      part: PartRef,
      change: (workingCopyId: string) => Promise<unknown>,
    ) {
      const other = await ChangeOrderService.create(
        { revision: 'A', changeType: 'ECO', name: `ECO ${unique()}` },
        [scope.designId],
        whole.id,
      )
      const { workingCopyId } = await ChangeOrderService.addAffectedItem(
        other.id!,
        { affectedItemId: part.id, changeAction: 'revise' },
        whole.id,
      )
      await change(workingCopyId!)
      await ChangeOrderMergeService.merge(other.id!, whole.id)
    }
    const rename = (name: string) => (id: string) =>
      testDb.db.update(items).set({ name }).where(eq(items.id, id))

    /** Which version of a part a change order works on. */
    const workingCopy = async (branchId: string, part: PartRef) =>
      takeFirst(
        await testDb.db
          .select({ id: branchItems.currentItemId })
          .from(branchItems)
          .where(
            and(
              eq(branchItems.branchId, branchId),
              eq(branchItems.itemMasterId, part.masterId),
            ),
          ),
      ).id!

    const line = async (parentId: string, child: PartRef, quantity: string) =>
      testDb.db.insert(itemRelationships).values({
        sourceId: parentId,
        targetId: child.id,
        relationshipType: 'BOM',
        quantity,
        createdBy: whole.id,
      })
    const setQuantity = (quantity: string) => (parentId: string) =>
      testDb.db
        .update(itemRelationships)
        .set({ quantity })
        .where(eq(itemRelationships.sourceId, parentId))

    it('previews the release of what the reader may open, and says there is more', async () => {
      const target = await changeOrder()
      await submit(target.id)

      const all = await preview(whole, target.id)
      const part = await preview(partial, target.id)

      // The setup is sound: the whole of it is two items, and releasable
      expect(all).toMatchObject({
        canRelease: true,
        totalItems: 2,
        hasRestricted: false,
      })
      expect(part.designs.map((design) => design.designId)).toEqual([
        open.designId,
      ])
      expect(part.designs[0]).toEqual(
        all.designs.find((design) => design.designId === open.designId),
      )
      expect(part).toMatchObject({
        canRelease: true,
        totalItems: 1,
        validationIssues: [],
        hasRestricted: true,
      })
      expectNothingHidden(part)
    })

    it('is not called releasable when what stops it is out of sight', async () => {
      const target = await changeOrder()
      await submit(target.id)
      await mainMovesOn(hidden, hiddenPart, rename('Hidden, revised'))

      const all = await preview(whole, target.id)
      const part = await preview(partial, target.id)

      expect(all.canRelease).toBe(false)
      expect(all.allConflicts.length).toBeGreaterThan(0)
      expect(part.canRelease).toBe(false)
      expect(part.allConflicts).toEqual([])
      // One sentence: that there is a reason, and nothing about it
      expect(part.validationIssues).toHaveLength(1)
      expect(all.validationIssues).not.toContain(part.validationIssues[0])
      expect(part.hasRestricted).toBe(true)
      expectNothingHidden(part)
    })

    it('gives the reason itself when that is the reader’s to read', async () => {
      const target = await changeOrder()
      await submit(target.id)
      await mainMovesOn(open, openPart, rename('Open, revised'))
      await holdCheckout(whole, target.hiddenBranchId, hiddenPart)

      const all = await preview(whole, target.id)
      const part = await preview(partial, target.id)

      expect(part.canRelease).toBe(false)
      expect(part.allConflicts).toEqual(all.allConflicts)
      expect(part.allConflicts.length).toBeGreaterThan(0)
      // The checkout in the other design stops nothing, so nothing is said to
      expect(part.validationIssues).toEqual(
        all.validationIssues.filter((issue) => !issue.includes(hidden.name)),
      )
      expect(part.validationIssues.length).toBeLessThan(
        all.validationIssues.length,
      )
      expectNothingHidden(part)
    })

    it('tells each reader of the unlisted changes in the designs they may open', async () => {
      const target = await changeOrder()
      await submit(target.id)
      await testDb.db
        .delete(changeOrderAffectedItems)
        .where(eq(changeOrderAffectedItems.changeOrderId, target.id))

      const all = await preview(whole, target.id)
      const part = await preview(partial, target.id)

      expect(all.validationIssues).toHaveLength(2)
      expect(part.canRelease).toBe(false)
      expect(JSON.stringify(part.validationIssues)).toContain(
        openPart.itemNumber,
      )
      // Theirs, and the word that there is more
      expect(part.validationIssues).toHaveLength(2)
      expectNothingHidden(part)
    })

    it('withholds a line that names an item the reader may not open', async () => {
      await line(openPart.id, hiddenPart, '2')
      const target = await changeOrder()
      await testDb.db
        .delete(itemRelationships)
        .where(
          eq(
            itemRelationships.sourceId,
            await workingCopy(target.openBranchId, openPart),
          ),
        )
      const removed = (answer: Preview) =>
        answer.designs
          .find((design) => design.designId === open.designId)!
          .items.flatMap((item) => item.lineChanges ?? [])

      const all = await preview(whole, target.id)
      const part = await preview(partial, target.id)

      expect(removed(all)).toHaveLength(1)
      expect(removed(part)).toEqual([])
      expect(part.hasRestricted).toBe(true)
      expectNothingHidden(part)
    })

    it('says that a line is withheld where every design of it is the reader’s', async () => {
      await line(openPart.id, hiddenPart, '2')
      const target = await ChangeOrderService.create(
        { revision: 'A', changeType: 'ECO', name: `ECO ${unique()}` },
        [open.designId],
        whole.id,
      )
      const { workingCopyId } = await ChangeOrderService.addAffectedItem(
        target.id!,
        { affectedItemId: openPart.id, changeAction: 'revise' },
        whole.id,
      )
      expect(await preview(partial, target.id!)).toMatchObject({
        hasRestricted: false,
      })
      await testDb.db
        .delete(itemRelationships)
        .where(eq(itemRelationships.sourceId, workingCopyId!))

      const part = await preview(partial, target.id!)

      expect((await preview(whole, target.id!)).hasRestricted).toBe(false)
      expect(part.hasRestricted).toBe(true)
      expectNothingHidden(part)
    })

    it('lists the conflicts the reader may open, and counts them all', async () => {
      const target = await changeOrder()
      await mainMovesOn(hidden, hiddenPart, rename('Hidden, revised'))

      const all = await conflicts(whole, target.id)
      const part = await conflicts(partial, target.id)

      expect(all).toMatchObject({
        hasBlockingConflicts: true,
        hasRestricted: false,
      })
      expect(all.conflicts.length).toBeGreaterThan(0)
      expect(part).toMatchObject({
        hasConflicts: true,
        hasBlockingConflicts: true,
        conflicts: [],
        summary: all.summary,
        hasRestricted: true,
      })
      expectNothingHidden(part)

      await mainMovesOn(open, openPart, rename('Open, revised'))
      const both = await conflicts(partial, target.id)
      expect([...new Set(both.conflicts.map((c) => c.itemMasterId))]).toEqual([
        openPart.masterId,
      ])
      expectNothingHidden(both)
    })

    it.each([
      [
        'a version',
        // The version both sides started from, as an item of the other design
        async () => {
          await mainMovesOn(open, openPart, rename('Open, revised'))
          await testDb.db
            .update(items)
            .set({ designId: hidden.designId })
            .where(eq(items.id, openPart.id))
          return openPart.id
        },
      ],
      [
        'a branch',
        // Still checked out on the branch of the other design
        async (target: { hiddenBranchId: string }) => {
          await testDb.db.insert(branchItems).values({
            branchId: target.hiddenBranchId,
            itemMasterId: openPart.masterId,
            currentItemId: openPart.id,
            baseItemId: openPart.id,
            changeType: 'modified',
            checkedOutBy: whole.id,
            checkedOutAt: new Date(),
          })
          return target.hiddenBranchId
        },
      ],
    ] as const)(
      'withholds a conflict that names %s the reader may not open',
      async (_label, plant) => {
        const target = await changeOrder()
        const withheld = await plant(target)

        const all = await conflicts(whole, target.id)
        const part = await conflicts(partial, target.id)

        expect(JSON.stringify(all.conflicts)).toContain(withheld)
        expect(JSON.stringify(part)).not.toContain(withheld)
        expect(part).toMatchObject({
          hasConflicts: true,
          summary: all.summary,
          hasRestricted: true,
        })
      },
    )

    it('leaves a line out of a conflict when it names an item the reader may not open', async () => {
      await line(openPart.id, hiddenPart, '2')
      const target = await changeOrder()
      await setQuantity('5')(await workingCopy(target.openBranchId, openPart))
      await mainMovesOn(open, openPart, setQuantity('7'))
      const lines = (answer: ConflictsForViewer) =>
        answer.conflicts.flatMap((c) => c.fieldConflicts)

      const all = await conflicts(whole, target.id)
      const part = await conflicts(partial, target.id)

      expect(lines(all)).toHaveLength(1)
      expect(part.conflicts).toHaveLength(all.conflicts.length)
      expect(lines(part)).toEqual([])
      expect(part.hasRestricted).toBe(true)
      expectNothingHidden(part)
    })

    it('names nothing of an item of another design that one of its branches holds', async () => {
      const target = await changeOrder()
      await testDb.db.insert(branchItems).values({
        branchId: target.openBranchId,
        itemMasterId: hiddenPart.masterId,
        currentItemId: hiddenPart.id,
        baseItemId: hiddenPart.id,
        changeType: 'modified',
        checkedOutBy: whole.id,
        checkedOutAt: new Date(),
      })
      await mainMovesOn(hidden, hiddenPart, rename('Hidden, revised'))

      const part = await preview(partial, target.id)

      expect(part.canRelease).toBe(false)
      expect(part.hasRestricted).toBe(true)
      expectNothingHidden(part)
      expectNothingHidden(await conflicts(partial, target.id))
    })

    describe('the reviews of its conflicts', () => {
      const path = (id: string) => `/change-orders/${id}/conflict-reviews`
      const review = (user: TestUser, id: string, part: PartRef) =>
        as(user).post(path(id), {
          itemMasterId: part.masterId,
          conflictType: 'checkout',
        })
      const kept = () => testDb.db.select().from(conflictReviews)

      it('are shown, made and taken back within the reader’s designs', async () => {
        const target = await changeOrder()
        await holdCheckout(whole, target.hiddenBranchId, hiddenPart)
        await holdCheckout(whole, target.openBranchId, openPart)
        expect((await review(whole, target.id, hiddenPart)).status).toBe(201)
        const [made] = await kept()

        expect((await review(partial, target.id, hiddenPart)).status).toBe(404)
        expect(
          (await as(partial).delete(`${path(target.id)}?reviewId=${made!.id}`))
            .status,
        ).toBe(404)
        expect(await kept()).toEqual([made])

        const response = await as(partial).get(path(target.id))
        expect(response.status).toBe(200)
        expect(await response.json()).toEqual({ data: [], hasRestricted: true })

        // Their own part of it is theirs to review
        expect((await review(partial, target.id, openPart)).status).toBe(201)
        expect(
          await read<Array<{ itemMasterId: string }>>(partial, path(target.id)),
        ).toMatchObject([{ itemMasterId: openPart.masterId }])
        expect(
          (await as(whole).delete(`${path(target.id)}?reviewId=${made!.id}`))
            .status,
        ).toBe(200)
        expect(await kept()).toHaveLength(1)
      })
    })

    describe('the parents of an item', () => {
      const ancestors = (
        user: TestUser,
        id: string,
        part: PartRef,
        of: Scope,
      ) =>
        as(user).get(
          `/change-orders/${id}/items/${part.id}/ancestors?designId=${of.designId}`,
        )

      it('take access to the item, and are listed for a design the reader may open', async () => {
        const target = await changeOrder()
        const parent = await releasedPart(hidden, 'Hidden assembly')
        await line(parent.id, openPart, '1')

        expect(
          (await ancestors(partial, target.id, hiddenPart, open)).status,
        ).toBe(403)

        const response = await ancestors(partial, target.id, openPart, hidden)
        expect(response.status).toBe(200)
        const text = await response.text()
        expect(JSON.parse(text)).toMatchObject({
          data: { ancestors: [], releasedCount: 0, hasRestricted: true },
        })
        expect(text).not.toContain(parent.itemNumber)

        const all = await ancestors(whole, target.id, openPart, hidden)
        expect(await all.json()).toMatchObject({
          data: { ancestors: [{ itemId: parent.id }], hasRestricted: false },
        })
      })
    })

    it('shows the history of the branches the reader may open', async () => {
      const target = await changeOrder()
      const history = `/change-orders/${target.id}/branch-history`
      type History = Awaited<ReturnType<typeof branchHistoryForViewer>>

      const part = await read<History>(partial, history)
      expect(part.ecoBranches.map((branch) => branch.designId)).toEqual([
        open.designId,
      ])
      expect(part.hasRestricted).toBe(true)
      expectNothingHidden(part)
      expect((await read<History>(whole, history)).ecoBranches).toHaveLength(2)

      expectNothingHidden(await read(partial, `${history}/graph`))
      expect(
        (await as(partial).get(`${history}/graph?designId=${hidden.designId}`))
          .status,
      ).toBe(403)
      expect(
        (await as(whole).get(`${history}/graph?designId=${hidden.designId}`))
          .status,
      ).toBe(200)
    })

    it('reads its risks on the terms of the report they come from', async () => {
      const target = await changeOrder()
      const risks = `/change-orders/${target.id}/risks`
      expect((await as(partial).get(risks)).status).toBe(403)
      expect((await as(whole).get(risks)).status).toBe(200)
    })
  })
})
