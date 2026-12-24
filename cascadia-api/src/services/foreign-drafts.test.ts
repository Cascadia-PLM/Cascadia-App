// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Cascadia PLM LLC

/**
 * What exists only on another change order or workspace.
 *
 * The invariant: until a change order has released it, a row that one branch
 * holds is for that branch alone. No other change order lists it, no line
 * outside the branch names it, no picker offers it, and no release publishes
 * it, also where an earlier version of Cascadia has let one onto the list.
 *
 * Run: npx vitest run cascadia-api/src/services/foreign-drafts.test.ts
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
import { Hono } from 'hono'
import type { Part } from '@cascadia/commons/items/types/part'
import type { Order } from '@/__tests__/fixtures/structure-scenario'
import { StructureScenario } from '@/__tests__/fixtures/structure-scenario'
import { TestDatabase } from '@/__tests__/helpers/db'
import { seedStandardPartLifecycle } from '@/__tests__/fixtures/lifecycles'
import { insertTestUserWithRole } from '@/__tests__/fixtures/users'
import { SessionManager } from '@/auth/session'
import { branches, changeOrderAffectedItems, items } from '@/db/schema'
import { AlreadyExistsError, ValidationError } from '@/errors'
import { ItemTypeRegistry } from '@/items/registry'
import { ChangeOrderService } from '@/items/services/ChangeOrderService'
import { ItemRelationshipService } from '@/items/services/ItemRelationshipService'
import { ItemService } from '@/items/services/ItemService'
import designRoutes from '@/server/routes/designs'
import itemRoutes from '@/server/routes/items'
import relationshipRoutes from '@/server/routes/relationships'
import { BranchService } from '@/services/BranchService'
import { ChangeOrderMergeService } from '@/services/ChangeOrderMergeService'
import { CheckoutService } from '@/services/CheckoutService'
import { DesignService } from '@/services/DesignService'
import { DesignTransferService } from '@/services/DesignTransferService'
import '@/items/registerItemTypes.server'

const onAnotherBranch = expect.objectContaining({
  fieldErrors: [expect.objectContaining({ code: 'TARGET_ON_ANOTHER_BRANCH' })],
}) as unknown

describe('what exists only on another branch', () => {
  const testDb = new TestDatabase()
  const s = new StructureScenario(testDb)
  const app = new Hono()
    .route('/api/v1/designs', designRoutes)
    .route('/api/v1/items', itemRoutes)
    .route('/api/v1/relationships', relationshipRoutes)
  let mine: Order
  let other: Order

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
    for (const name of ['ASM', 'BOLT', 'NUT']) await s.part(name)
    await s.releaseAll()
    mine = await s.order('Mine')
    other = await s.order('Other')
  })

  afterEach(async () => {
    await testDb.rollback()
  })

  async function draftOn(
    branchId: string,
    name: string,
  ): Promise<typeof items.$inferSelect> {
    const { item } = await CheckoutService.createOnBranch(
      {
        itemType: 'Part',
        designId: s.designId,
        itemNumber: `${name}-${branchId.slice(0, 8)}`,
        name,
      },
      branchId,
      `Create ${name}`,
      s.user.id,
    )
    return item
  }

  const workspace = async (): Promise<string> =>
    (await BranchService.createWorkspaceBranch(s.designId, s.user.id, 'Trials'))
      .id

  const rowOf = async (itemId: string) =>
    (await testDb.db.select().from(items).where(eq(items.id, itemId))).at(0)!

  const listedOn = async (order: Order): Promise<Array<string | null>> =>
    (await ChangeOrderService.getAffectedItems(order.id)).map(
      (entry) => entry.affectedItemId,
    )

  /** Every way for a row to be somebody else's. */
  const foreign: Array<[string, () => Promise<string>]> = [
    [
      'a draft of a workspace',
      async () => (await draftOn(await workspace(), 'TRIAL')).id,
    ],
    [
      'a draft of another change order',
      async () => (await draftOn(other.branchId, 'DRAFT')).id,
    ],
    [
      'a draft of a change order that was closed without a release',
      async () => {
        const { id } = await draftOn(other.branchId, 'DRAFT')
        await testDb.db
          .update(branches)
          .set({ isArchived: true })
          .where(eq(branches.id, other.branchId))
        return id
      },
    ],
    [
      "another change order's working copy",
      async () => {
        await s.open(other, 'BOLT')
        return s.on(other, 'BOLT')
      },
    ],
  ]

  describe("is not for another change order's list", () => {
    it.each(foreign)(
      '%s is refused, and the options say so beforehand',
      async (_what, make) => {
        const itemId = await make()
        const { itemNumber } = await rowOf(itemId)
        const [option] = await ChangeOrderService.getChangeActionOptions(
          mine.id,
          [itemId],
        )
        expect(option).toMatchObject({
          actions: [],
          blockedReason: expect.stringContaining(itemNumber) as string,
        })

        const before = await listedOn(mine)
        for (const changeAction of ['release', 'revise'] as const) {
          const entry = { affectedItemId: itemId, changeAction }
          await expect(
            ChangeOrderService.addAffectedItem(mine.id, entry, s.user.id),
          ).rejects.toBeInstanceOf(ValidationError)
          await expect(
            ChangeOrderService.addAffectedItemsBatch(
              mine.id,
              [entry],
              s.user.id,
            ),
          ).rejects.toBeInstanceOf(ValidationError)
        }
        expect(await listedOn(mine)).toEqual(before)
      },
    )

    it('a copy its branch gave up is not either, where main never tracked the item', async () => {
      await s.start()
      await s.part('BOLT')
      const order = await s.order('First')
      const trials = await workspace()
      const { id, masterId } = s.item('BOLT')
      await CheckoutService.checkout(
        { itemMasterId: masterId, branchId: trials },
        s.user.id,
      )
      const { item: copy } = await CheckoutService.saveChanges(
        {
          itemId: id,
          branchId: trials,
          changes: { name: 'A trial' },
          commitMessage: 'Rename',
        },
        s.user.id,
      )
      await BranchService.removeWorkspaceItem(trials, masterId, s.user.id)

      const add = (affectedItemId: string) =>
        ChangeOrderService.addAffectedItem(
          order.id,
          { affectedItemId, changeAction: 'release' },
          s.user.id,
        )
      await expect(add(copy.id)).rejects.toBeInstanceOf(ValidationError)
      await add(id)
      expect(await listedOn(order)).toEqual([id])
    })

    it("main's version is, whoever else has it open", async () => {
      await s.open(other, 'BOLT')
      const itemId = await s.onMain('BOLT')
      const [option] = await ChangeOrderService.getChangeActionOptions(
        mine.id,
        [itemId],
      )
      expect(option?.blockedReason ?? null).toBeNull()
      await ChangeOrderService.addAffectedItem(
        mine.id,
        { affectedItemId: itemId, changeAction: 'revise' },
        s.user.id,
      )
      expect(await listedOn(mine)).toHaveLength(1)
    })
  })

  describe('is not for a line', () => {
    const add = (sourceId: string, targetId: string) =>
      ItemRelationshipService.addRelationship(
        sourceId,
        targetId,
        'BOM',
        s.user.id,
        { quantity: '1' },
      )
    const addInBatch = (sourceId: string, targetId: string) =>
      ItemRelationshipService.addRelationshipBatch([
        {
          sourceId,
          targetId,
          relationshipType: 'BOM',
          userId: s.user.id,
          data: { quantity: '1' },
        },
      ])
    const targetsOf = async (itemId: string) =>
      (await s.rows(itemId)).map((row) => row.targetId)

    // The first three have no version of their own on main
    it.each(foreign.slice(0, 3))('%s is refused', async (_what, make) => {
      const targetId = await make()
      await s.open(mine, 'ASM')
      const sourceId = await s.on(mine, 'ASM')
      for (const write of [add, addInBatch]) {
        await expect(write(sourceId, targetId)).rejects.toEqual(onAnotherBranch)
      }
      await expect(
        ChangeOrderService.applyBomChange(
          mine.id,
          {
            parentItemId: sourceId,
            childItemId: targetId,
            quantity: 1,
            action: 'add',
          },
          s.user.id,
        ),
      ).rejects.toEqual(onAnotherBranch)
      expect(await targetsOf(sourceId)).toEqual([])
    })

    it.each([
      ['one line', add, AlreadyExistsError],
      ['a batch', addInBatch, ValidationError],
    ] as const)(
      'a line on a branch names its own version, or main’s, whichever version was named: %s',
      async (_way, write, refusedAsRepeated) => {
        await s.open(other, 'BOLT', 'NUT')
        await s.open(mine, 'ASM', 'BOLT')
        const sourceId = await s.on(mine, 'ASM')
        await write(sourceId, await s.on(other, 'BOLT'))
        await write(sourceId, await s.on(other, 'NUT'))
        expect(new Set(await targetsOf(sourceId))).toEqual(
          new Set([await s.on(mine, 'BOLT'), await s.onMain('NUT')]),
        )
        // Naming main's version is asking for the same line again
        await expect(
          write(sourceId, await s.on(other, 'NUT')),
        ).rejects.toBeInstanceOf(refusedAsRepeated)
        await expect(
          write(sourceId, await s.onMain('NUT')),
        ).rejects.toBeInstanceOf(refusedAsRepeated)
        expect(await targetsOf(sourceId)).toHaveLength(2)
      },
    )

    it('a line on main names main’s version, and never a draft', async () => {
      // Before its first release, main itself can be edited
      await s.start()
      for (const name of ['ASM', 'BOLT']) await s.part(name)
      const order = await s.order('First')
      const main = s.item('BOLT').id
      await ChangeOrderService.checkoutItem(order.id, main, s.user.id)
      await CheckoutService.saveChanges(
        {
          itemId: main,
          branchId: order.branchId,
          changes: { name: 'Changed on the order' },
          commitMessage: 'Rename',
        },
        s.user.id,
      )
      const copy = await s.on(order, 'BOLT')
      expect(copy).not.toBe(main)

      const sourceId = s.item('ASM').id
      await add(sourceId, copy)
      expect(await targetsOf(sourceId)).toEqual([main])

      const draft = await draftOn(order.branchId, 'DRAFT')
      for (const write of [add, addInBatch]) {
        await expect(write(sourceId, draft.id)).rejects.toEqual(onAnotherBranch)
      }
      expect(await targetsOf(sourceId)).toEqual([main])
    })

    it('a line on main names main’s version after a change order that deleted its item was cancelled', async () => {
      await s.start()
      for (const name of ['ASM', 'BOLT']) await s.part(name)
      const order = await s.order('First')
      const sourceId = s.item('ASM').id
      const main = s.item('BOLT').id
      await CheckoutService.deleteOnBranch(
        s.item('ASM').masterId,
        order.branchId,
        'Take it out',
        s.user.id,
      )
      await s.lock(order, 'BOLT')
      const copy = await s.on(order, 'BOLT')
      expect(copy).not.toBe(main)
      await ChangeOrderService.cancel(order.id, s.user.id)

      for (const write of [add, addInBatch]) {
        await write(sourceId, copy)
        const lines = await s.rows(sourceId)
        expect(lines.map((line) => line.targetId)).toEqual([main])
        await ItemRelationshipService.removeRelationship(
          lines[0]!.id,
          s.user.id,
        )
      }
    })

    it('a line on the branch that made the draft may name it', async () => {
      const draft = await draftOn(mine.branchId, 'DRAFT')
      await s.open(mine, 'ASM')
      const sourceId = await s.on(mine, 'ASM')
      await add(sourceId, draft.id)
      expect(await targetsOf(sourceId)).toEqual([draft.id])
      await s.release(mine)
      const released = await targetsOf(await s.onMain('ASM'))
      expect(released).toHaveLength(1)
      expect((await rowOf(released[0]!)).state).toBe('Released')
    })

    it("a change order's own lines may name its drafts, and nobody else's", async () => {
      const affects = (targetId: string) =>
        ItemRelationshipService.addRelationship(
          mine.id,
          targetId,
          'Affects',
          s.user.id,
        )
      const draft = await draftOn(mine.branchId, 'DRAFT')
      await affects(draft.id)
      expect(await targetsOf(mine.id)).toEqual([draft.id])
      await expect(
        affects((await draftOn(other.branchId, 'DRAFT')).id),
      ).rejects.toEqual(onAnotherBranch)
    })

    it('the batch route skips a line that is there under the version the branch has', async () => {
      await s.open(mine, 'ASM', 'BOLT')
      const sourceId = await s.on(mine, 'ASM')
      await add(sourceId, await s.onMain('BOLT'))
      const response = await request('/api/v1/relationships/batch-create', {
        relationships: [
          {
            sourceId,
            targetId: await s.onMain('BOLT'),
            relationshipType: 'BOM',
          },
        ],
      })
      expect(response).toMatchObject({ created: 0, skipped: 1 })
      expect(await targetsOf(sourceId)).toEqual([await s.on(mine, 'BOLT')])
    })

    it('a change to a line by its child finds it under any version of the child', async () => {
      await s.open(mine, 'ASM', 'BOLT')
      const parentItemId = await s.on(mine, 'ASM')
      await add(parentItemId, await s.on(mine, 'BOLT'))
      await ChangeOrderService.applyBomChange(
        mine.id,
        {
          parentItemId,
          childItemId: await s.onMain('BOLT'),
          quantity: 7,
          action: 'modify',
        },
        s.user.id,
      )
      expect(await s.linesOn(mine, 'ASM')).toEqual(['BOM BOLT, qty 7'])
    })
  })

  // --- searches ---------------------------------------------------------------

  const cookieOf = async (userId: string): Promise<string> =>
    `session=${(await SessionManager.createSession(userId)).sessionToken}`

  async function request(
    url: string,
    body?: unknown,
  ): Promise<Record<string, unknown>> {
    const response = await app.request(url, {
      method: body ? 'POST' : 'GET',
      headers: {
        Cookie: await cookieOf(s.user.id),
        Origin: 'http://localhost',
        Host: 'localhost',
        'Content-Type': 'application/json',
      },
      ...(body ? { body: JSON.stringify(body) } : {}),
    })
    expect(response.ok, `${url} answered ${response.status}`).toBe(true)
    return ((await response.json()) as { data: Record<string, unknown> }).data
  }

  describe('is not on offer', () => {
    const searches: Array<[string, (branchId?: string) => string]> = [
      [
        'the text search',
        (branchId) =>
          `/api/v1/items/search?q=DRAFT&types=Part&designIds=${s.designId}` +
          (branchId ? `&branchId=${branchId}` : ''),
      ],
      [
        'the search by type',
        (branchId) =>
          `/api/v1/items/search?itemType=Part&designIds=${s.designId}` +
          (branchId ? `&branchId=${branchId}` : ''),
      ],
      [
        "the design's items",
        (branchId) =>
          `/api/v1/designs/${s.designId}/items?type=Part` +
          (branchId ? `&branch=${branchId}` : ''),
      ],
    ]

    it.each(searches)(
      'in %s, except on the branch that has it',
      async (_which, url) => {
        const mineDraft = await draftOn(mine.branchId, 'DRAFT')
        const othersDraft = await draftOn(other.branchId, 'DRAFT')
        const trial = await workspace()
        const trialDraft = await draftOn(trial, 'DRAFT')
        const drafts = [mineDraft, othersDraft, trialDraft].map((d) => d.id)
        const offered = async (branchId?: string) => {
          const { items: found } = await request(url(branchId))
          return (found as Array<{ id: string }>)
            .map(({ id }) => id)
            .filter((id) => drafts.includes(id))
        }

        expect(await offered()).toEqual([])
        expect(await offered(s.mainBranchId)).toEqual([])
        expect(await offered(mine.branchId)).toEqual([mineDraft.id])
        expect(await offered(other.branchId)).toEqual([othersDraft.id])
        expect(await offered(trial)).toEqual([trialDraft.id])

        await s.release(mine)
        const { items: found } = await request(url())
        expect(
          (found as Array<{ itemNumber: string }>).map((i) => i.itemNumber),
        ).toContain(mineDraft.itemNumber)
      },
    )

    it('what main has stays on offer on every branch', async () => {
      await s.open(other, 'BOLT')
      const bolt = await s.onMain('BOLT')
      for (const [, url] of searches.slice(1)) {
        for (const branchId of [undefined, mine.branchId, other.branchId]) {
          const { items: found } = await request(url(branchId))
          expect(
            (found as Array<{ id: string }>).map(({ id }) => id),
          ).toContain(bolt)
        }
      }
    })

    it.each(searches)(
      'but a draft made on the branch main is, in %s',
      async (_which, url) => {
        const design = (designType: 'Engineering' | 'Library') =>
          DesignService.create(
            {
              programId: s.programId,
              name: designType,
              code: `${designType}-${s.designId.slice(0, 8)}`.toUpperCase(),
              designType,
            },
            s.user.id,
          )
        const offeredIn = async (designId: string, branchId?: string) => {
          const at = url(branchId).replace(s.designId, designId)
          const { items: found } = await request(at)
          return (found as Array<{ id: string }>).map(({ id }) => id)
        }
        const { id: designId } = await design('Engineering')
        const main = (await BranchService.getMainBranch(designId))!
        const { item } = await ItemService.createOnBranch(
          'Part',
          {
            itemType: 'Part',
            designId,
            itemNumber: 'DRAFT-1',
            name: 'DRAFT',
            partType: 'Manufacture',
          } as Part,
          main.id,
          'Create DRAFT',
          s.user.id,
        )

        expect(await offeredIn(designId)).toEqual([item.id])
        expect(await offeredIn(designId, main.id)).toEqual([item.id])

        // It keeps that main's revision until it is released
        const { id: library } = await design('Library')
        await DesignTransferService.moveDesign(
          item.id!,
          library,
          'refuse',
          s.user.id,
        )
        expect(await offeredIn(library)).toEqual([item.id])
      },
    )

    it('to anybody who names a branch out of their reach', async () => {
      await draftOn(other.branchId, 'DRAFT')
      const outsider = (await insertTestUserWithRole(testDb.db, 'User')).user
      const response = await app.request(
        `/api/v1/items/search?q=DRAFT&branchId=${other.branchId}`,
        { headers: { Cookie: await cookieOf(outsider.id) } },
      )
      expect(response.status).toBe(403)
    })
  })

  // --- the release ------------------------------------------------------------

  describe('is not released by a change order that lists it all the same', () => {
    /** What the preview says stands in the way. */
    const blockedBy = async (order: Order): Promise<Array<string>> =>
      (await ChangeOrderMergeService.previewMerge(order.id)).issues
        .filter((issue) => issue.blocks)
        .map((issue) => issue.message)

    /** As an earlier version of Cascadia left it. */
    async function list(itemId: string): Promise<void> {
      const { masterId, state } = await rowOf(itemId)
      await testDb.db.insert(changeOrderAffectedItems).values({
        changeOrderId: mine.id,
        affectedItemId: itemId,
        affectedItemMasterId: masterId,
        changeAction: 'release',
        currentState: state,
        targetState: 'Released',
        createdBy: s.user.id,
      })
    }

    it.each(foreign)(
      '%s stops the release before anything is written, and the preview names it',
      async (_what, make) => {
        const itemId = await make()
        const before = await rowOf(itemId)
        // Something of its own, which must not be released either
        await s.open(mine, 'NUT')
        await list(itemId)

        expect(await blockedBy(mine)).toEqual([
          expect.stringContaining(before.itemNumber),
        ])

        const nut = await s.onMain('NUT')
        await expect(s.release(mine)).rejects.toBeInstanceOf(ValidationError)
        expect(await rowOf(itemId)).toEqual(before)
        expect(await s.onMain('NUT')).toBe(nut)
        const [branch] = await testDb.db
          .select()
          .from(branches)
          .where(
            and(eq(branches.id, mine.branchId), eq(branches.isArchived, false)),
          )
        expect(branch).toBeDefined()

        // The way out it names
        await ChangeOrderService.removeAffectedItemByMasterId(
          mine.id,
          before.masterId,
          s.user.id,
          { discardBranchChanges: true },
        )
        expect(await rowOf(itemId)).toEqual(before)
        expect(await blockedBy(mine)).toEqual([])
        await s.release(mine)
        expect(await rowOf(itemId)).toEqual(before)
      },
    )
  })

  it('the preview names a draft on main that the release will release', async () => {
    await s.start()
    await s.part('BOLT')
    const order = await s.order('First')
    const bolt = await rowOf(s.item('BOLT').id)
    await ChangeOrderService.addAffectedItem(
      order.id,
      { affectedItemId: bolt.id, changeAction: 'release' },
      s.user.id,
    )
    const preview = await ChangeOrderMergeService.previewMerge(order.id)
    expect(
      preview.designs.flatMap((design) => design.items.map((i) => i.itemId)),
    ).toEqual([bolt.id])
    // Nothing contradicts it
    expect(preview.issues).toEqual([])
    await s.release(order)
    expect((await rowOf(bolt.id)).state).toBe('Released')
  })

  it('a line to an item somebody else has open is refused nowhere', async () => {
    await s.open(other, 'BOLT')
    await s.open(mine, 'ASM')
    await ItemService.addRelationship(
      await s.on(mine, 'ASM'),
      await s.onMain('BOLT'),
      'BOM',
      s.user.id,
      { quantity: '1' },
    )
    expect(await s.linesOn(mine, 'ASM')).toEqual(['BOM BOLT, qty 1'])
  })
})
