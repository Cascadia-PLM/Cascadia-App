// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Cascadia PLM LLC

/**
 * A design nobody named does not take a change order away from anyone
 *
 * Security and data-integrity gate. Putting a part on a change order links the
 * designs that hold usage copies of it, and submitting, releasing or
 * cancelling takes access to every linked design. A copy can stand in a
 * program that neither the person adding the part nor the creator of the
 * change order has: linking its design would leave them with a change order
 * they can neither finish nor drop, and with that design's name in it.
 *
 * So those stay out, and the answer says that some did. Somebody at home in
 * both programs goes on getting the link.
 *
 * Run: npx vitest run cascadia-api/src/server/routes/change-orders.unnamed-designs.permissions.test.ts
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
import { LIFECYCLE_IDS } from '@cascadia/commons/items/lifecycle-ids'
import changeOrdersRoutes from './change-orders'
import type { TestUser } from '@/__tests__/fixtures/users'
import type { TwoPrograms } from '@/__tests__/fixtures/two-programs'
import type { PersistedItem } from '@cascadia/commons/items/types/base'
import { TestDatabase } from '@/__tests__/helpers/db'
import { seedStandardPartLifecycle } from '@/__tests__/fixtures/lifecycles'
import { insertTestUserWithRole } from '@/__tests__/fixtures/users'
import { requestsTo, seedTwoPrograms } from '@/__tests__/fixtures/two-programs'
import { createChangeOrderHandler } from '@/ai/tools/write-handlers'
import { changeOrderDesigns, items } from '@/db/schema'
import { ItemTypeRegistry } from '@/items/registry'
import { ChangeOrderService } from '@/items/services/ChangeOrderService'
import { ItemService } from '@/items/services/ItemService'

// Import to register item types
import '@/items/registerItemTypes.server'

describe('usage copies in a design nobody named', () => {
  const testDb = new TestDatabase()
  const as = requestsTo(
    new Hono().route('/api/v1/change-orders', changeOrdersRoutes),
  )

  let people: TwoPrograms
  let admin: TestUser
  /** Released in home, with a usage copy of it in away. */
  let definition: PersistedItem
  let usage: PersistedItem

  beforeAll(async () => {
    await testDb.setup()
    await seedStandardPartLifecycle(testDb.db)
    await ItemTypeRegistry.reload()
  })

  afterAll(async () => {
    await testDb.teardown()
  })

  const partIn = (
    designId: string,
    user: TestUser,
    extra: Record<string, unknown> = {},
    importAsReleased = true,
  ) =>
    ItemService.create<PersistedItem>(
      'Part',
      {
        itemType: 'Part',
        designId,
        revision: 'A',
        name: 'Bracket',
        partType: 'Manufacture',
        ...extra,
      } as never,
      user.id,
      { bypassBranchProtection: true, importAsReleased },
    )

  beforeEach(async () => {
    await testDb.beginTransaction()
    // Named, because other suites commit a default of their own while they run
    people = await seedTwoPrograms(testDb, {
      workflowPolicies: { ECO: LIFECYCLE_IDS.changeOrder },
    })
    admin = (await insertTestUserWithRole(testDb.db, 'Administrator')).user
    definition = await partIn(people.home.designId, people.owner)
    // Made by somebody with access to both, as it should be
    usage = await partIn(people.away.designId, people.both, {
      usageOf: definition.id,
    })
  })

  afterEach(async () => {
    await testDb.rollback()
  })

  async function changeOrderOf(user: TestUser): Promise<string> {
    const created = await ChangeOrderService.create(
      { revision: '-', changeType: 'ECO', name: 'Change the bracket' },
      [people.home.designId],
      user.id,
    )
    return created.id!
  }

  /** The two shapes the route takes: one item, and a list. */
  const SHAPES = [
    ['one', (entry: object) => entry],
    ['a batch', (entry: object) => ({ items: [entry] })],
  ] as const

  const add = (
    user: TestUser,
    changeOrder: string,
    changeAction = 'revise',
    shape: (entry: object) => object = (entry) => entry,
  ) =>
    as(user)<{ hasRestricted: boolean }>(
      'POST',
      `/api/v1/change-orders/${changeOrder}/affected-items`,
      shape({ affectedItemId: definition.id, changeAction }),
    )

  const linked = async (changeOrder: string) =>
    (
      await testDb.db
        .select()
        .from(changeOrderDesigns)
        .where(eq(changeOrderDesigns.changeOrderId, changeOrder))
    )
      .map((row) => row.designId)
      .sort()

  const transition = async (user: TestUser, id: string, toStateId: string) =>
    (
      await as(user)(
        'POST',
        `/api/v1/change-orders/${id}/workflow/transition`,
        { toStateId, comments: 'As agreed' },
      )
    ).status

  it.each(SHAPES)(
    'are left out of the change order of somebody without access: %s',
    async (_, shape) => {
      const { owner, home } = people
      const id = await changeOrderOf(owner)

      const { status, data } = await add(owner, id, 'revise', shape)

      expect(status).toBe(201)
      expect(data.hasRestricted).toBe(true)
      expect(await linked(id)).toEqual([home.designId])
      expect(await transition(owner, id, 'InReview')).toBe(200)
      expect(await transition(owner, id, 'Cancelled')).toBe(200)
    },
  )

  it('are left out by a checkout to the change order as well', async () => {
    const { owner, home } = people
    const id = await changeOrderOf(owner)
    const { status, data } = await as(owner)<{ hasRestricted: boolean }>(
      'POST',
      `/api/v1/change-orders/${id}/checkout`,
      { itemId: definition.id },
    )

    expect(status).toBe(201)
    expect(data.hasRestricted).toBe(true)
    expect(await linked(id)).toEqual([home.designId])
  })

  it('are left out too when a colleague with access adds the part', async () => {
    const { owner, both, home } = people
    for (const colleague of [both, admin]) {
      const id = await changeOrderOf(owner)

      expect((await add(colleague, id)).data.hasRestricted).toBe(true)
      expect(await linked(id)).toEqual([home.designId])
      expect(await transition(owner, id, 'InReview')).toBe(200)
    }
  })

  it('are linked for somebody who can open both designs', async () => {
    const { both, home, away } = people
    const id = await changeOrderOf(both)

    expect((await add(both, id)).data.hasRestricted).toBe(false)
    expect(await linked(id)).toEqual([home.designId, away.designId].sort())
  })

  it('say nothing of themselves when the part is released for the first time', async () => {
    const { owner, both, home, away } = people
    const draft = await partIn(home.designId, owner, {}, false)
    await partIn(away.designId, both, { usageOf: draft.id }, false)
    const id = await changeOrderOf(owner)
    const { data } = await as(owner)<{ hasRestricted: boolean }>(
      'POST',
      `/api/v1/change-orders/${id}/affected-items`,
      { affectedItemId: draft.id, changeAction: 'release' },
    )

    expect(data.hasRestricted).toBe(false)
  })

  it('are not named by the impact report to somebody without access', async () => {
    const { owner } = people
    const id = await changeOrderOf(owner)
    await add(owner, id)
    type Report = {
      crossDesignImpacts: Array<{ designId: string }>
      hasRestricted: boolean
    }
    const path = `/api/v1/change-orders/${id}/impact-assessment`
    const reports = async (user: TestUser) => [
      (await as(user)<{ impactAnalysis: Report }>('POST', path, {})).data
        .impactAnalysis,
      (await as(user)<{ impactReport: { reportData: Report } }>('GET', path))
        .data.impactReport.reportData,
    ]

    for (const report of await reports(owner)) {
      expect(report.crossDesignImpacts).toEqual([])
      expect(report.hasRestricted).toBe(true)
    }
    for (const report of await reports(admin)) {
      expect(
        report.crossDesignImpacts.map((impact) => impact.designId),
      ).toEqual([people.away.designId])
      expect(report.hasRestricted).toBe(false)
    }
  })

  it.each(['left out', 'linked'])(
    'go on naming the version they were made from when the definition is released: %s',
    async (how) => {
      const { owner, both, home } = people
      const creator = how === 'linked' ? both : owner
      const before = await ItemService.findById(usage.id)
      const id = await changeOrderOf(creator)
      await add(creator, id)
      expect((await linked(id)).length).toBe(how === 'linked' ? 2 : 1)

      expect(await transition(creator, id, 'InReview')).toBe(200)
      expect(await transition(admin, id, 'Approved')).toBe(200)

      const revisions = await testDb.db
        .select({ id: items.id, revision: items.revision })
        .from(items)
        .where(eq(items.masterId, definition.masterId))
      expect(revisions.map((row) => row.revision).sort()).toEqual(['A', 'B'])
      expect(await ItemService.findById(usage.id)).toEqual(before)
      expect(home.designId).toBe(definition.designId)
    },
  )

  it('are mentioned by the assistant, which links no more than the route does', async () => {
    const { owner, home } = people
    const input = {
      changeType: 'ECO',
      name: 'Change the bracket',
      designIds: [home.designId],
      affectedItemIds: [definition.id],
      reasonForChange: 'It bends',
    }
    const ask = (extra: object) =>
      createChangeOrderHandler({ ...input, ...extra } as never, {
        userId: owner.id,
      })
    const { confirmationToken } = await ask({})
    const answer = await ask({ confirmationToken })

    expect(answer).toMatchObject({ success: true, hasRestricted: true })
    expect(await linked(answer.changeOrderId!)).toEqual([home.designId])
  })
})
