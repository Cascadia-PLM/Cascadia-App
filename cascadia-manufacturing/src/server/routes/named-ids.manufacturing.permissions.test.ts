// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Cascadia PLM LLC

/**
 * What a shop-floor request names is the caller's to open
 *
 * Security gate; this module's half of core's
 * `named-ids.permissions.test.ts`. A work order names the part it builds, its
 * traveler the instructions it copies, its material list a part lineage, and
 * a step the part whose data it shows. Each of them is read back afterwards,
 * by people who can open the order, so none of them may lead out of what the
 * person who named it can open, and a value is resolved for whoever reads it.
 *
 * Run: npx vitest run cascadia-manufacturing/src/server/routes/named-ids.manufacturing.permissions.test.ts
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
import mbomRoutes from './mbom'
import physicalPartsRoutes from './physical-parts'
import workInstructionsRoutes from './work-instructions'
import workOrdersRoutes from './work-orders'
import type { TestUser } from '@/__tests__/fixtures/users'
import type { TwoPrograms } from '@/__tests__/fixtures/two-programs'
import type { PersistedItem } from '@cascadia/commons/items/types/base'
import itemsRoutes from '@/server/routes/items'
import { insertTestUserWithRole } from '@/__tests__/fixtures/users'
import { TestDatabase } from '@/__tests__/helpers/db'
import {
  makeItem,
  requestsTo,
  seedTwoPrograms,
} from '@/__tests__/fixtures/two-programs'
import { ApiKeyService } from '@/auth/ApiKeyService'
import { designs } from '@/db/schema'
import {
  workInstructionPartAttachments,
  workInstructionSteps,
} from '@/db/schema/manufacturing'
import { upstreamChanges } from '@/db/schema/upstream-changes'
import { takeFirst } from '@/db/take-first'
import { ItemService } from '@/items/services/ItemService'
import { DesignService } from '@/services/DesignService'
import { ProgramService } from '@/services/ProgramService'

// Import to register item types
import '@/items/registerItemTypes.server'

describe('ids named in a shop-floor request', () => {
  const testDb = new TestDatabase()
  const as = requestsTo(
    new Hono()
      .route('/api/v1/items', itemsRoutes)
      .route('/api/v1/mbom', mbomRoutes)
      .route('/api/v1/physical-parts', physicalPartsRoutes)
      .route('/api/v1/work-instructions', workInstructionsRoutes)
      .route('/api/v1/work-orders', workOrdersRoutes),
  )

  let people: TwoPrograms
  let homePart: PersistedItem
  let homeInstruction: PersistedItem
  let awayPart: PersistedItem
  let awayInstruction: PersistedItem
  /** In no program, so everybody's to build with. */
  let libraryPart: PersistedItem

  beforeAll(async () => {
    await testDb.setup()
  })

  afterAll(async () => {
    await testDb.teardown()
  })

  async function instructionFor(
    part: PersistedItem,
    designId: string,
    user: TestUser,
  ) {
    return makeItem(
      'WorkInstruction',
      { designId, outputPartId: part.id },
      user.id,
    )
  }

  beforeEach(async () => {
    await testDb.beginTransaction()
    people = await seedTwoPrograms(testDb)
    const { owner, outsider, home, away } = people
    const library = await DesignService.create(
      {
        name: 'Shared parts',
        code: `LIB-${owner.id.slice(0, 8).toUpperCase()}`,
        designType: 'Library',
      },
      owner.id,
    )
    const partIn = (designId: string, user: TestUser) =>
      makeItem('Part', { designId }, user.id)
    homePart = await partIn(home.designId, owner)
    awayPart = await partIn(away.designId, outsider)
    libraryPart = await partIn(library.id, owner)
    homeInstruction = await instructionFor(homePart, home.designId, owner)
    awayInstruction = await instructionFor(awayPart, away.designId, outsider)
  })

  afterEach(async () => {
    await testDb.rollback()
  })

  /** An order of the outsider's own, for their own part. */
  async function ownOrder(): Promise<string> {
    const { status, data } = await as(people.outsider)<{
      workOrder: { id: string }
    }>('POST', '/api/v1/work-orders', { partId: awayPart.id, quantity: 1 })
    expect(status).toBe(201)
    return data.workOrder.id
  }

  describe('in an item body', () => {
    const FIELDS: Array<[string, string, () => string]> = [
      ['WorkOrder', 'partId', () => homePart.id],
      ['WorkOrder', 'programId', () => people.home.programId],
      ['PhysicalPart', 'partMasterId', () => homePart.masterId],
      ['PhysicalPart', 'asBuiltItemId', () => homePart.id],
      ['WorkInstruction', 'outputPartId', () => homePart.id],
    ]

    it.each(FIELDS)(
      'POST /items refuses a %s whose %s the caller may not open',
      async (itemType, field, value) => {
        const body = {
          itemType,
          name: `A ${itemType}`,
          revision: '-',
          ...(itemType === 'WorkOrder' && { quantity: 1 }),
          ...(itemType === 'PhysicalPart' && {
            partMasterId: awayPart.masterId,
            instanceKind: 'unit',
            serialNumber: 'SN-1',
          }),
          ...(itemType === 'WorkInstruction' && {
            designId: people.home.designId,
          }),
          [field]: value(),
        }
        const post = async (user: TestUser) =>
          (await as(user)('POST', '/api/v1/items', body)).status

        expect(await post(people.outsider)).toBe(403)
        expect(await post(people.both)).toBe(201)
      },
    )

    it.each(['/api/v1/items', '/api/v1/work-orders'])(
      'PUT %s/:id does not file an order outside the program of its part',
      async (base) => {
        const { both, home, away } = people
        const order = await ownOrder()
        const put = async (change: Record<string, unknown>) =>
          (await as(both)('PUT', `${base}/${order}`, change)).status

        // Somebody who can open either of the two, and joins them
        expect(await put({ partId: homePart.id })).toBe(400)
        expect(await put({ programId: home.programId })).toBe(400)
        // A library part belongs to nobody's program
        expect(await put({ partId: libraryPart.id })).toBe(200)
        for (const programId of [
          away.programId,
          away.programId.toUpperCase(),
        ]) {
          expect(await put({ partId: awayPart.id, programId })).toBe(200)
          expect(await put({ partId: libraryPart.id })).toBe(200)
        }
      },
    )

    it('POST /items/batch-update asks the same of each order', async () => {
      const order = await ownOrder()
      const { data } = await as(people.outsider)<{
        errors: Array<{ id: string }>
      }>('POST', '/api/v1/items/batch-update', {
        items: [{ id: order, data: { partId: homePart.id } }],
      })

      expect(data.errors.map((error) => error.id)).toEqual([order])
      expect(await ItemService.findById(order)).toMatchObject({
        partId: awayPart.id,
      })
    })
  })

  describe('on a traveler', () => {
    const linesOf = async (order: string) =>
      (
        await as(people.both)<{
          instructions: Array<{
            workInstructionId: string
            partId: string | null
          }>
        }>('GET', `/api/v1/work-orders/${order}/instructions`)
      ).data.instructions

    it('takes no instruction and no part the caller may not open', async () => {
      const order = await ownOrder()
      const add = async (user: TestUser, body: Record<string, string>) =>
        (
          await as(user)(
            'POST',
            `/api/v1/work-orders/${order}/instructions`,
            body,
          )
        ).status
      const foreign = { workInstructionId: homeInstruction.id }
      const foreignPart = {
        workInstructionId: awayInstruction.id,
        partId: homePart.id,
      }

      expect(await add(people.outsider, foreign)).toBe(403)
      expect(await add(people.outsider, foreignPart)).toBe(403)
      expect(await linesOf(order)).toEqual([])

      const own = { ...foreignPart, partId: libraryPart.id }
      expect(await add(people.outsider, own)).toBe(201)
      expect(await add(people.both, foreign)).toBe(201)
    })

    it('reads a template again only for somebody who can open it', async () => {
      const { both, outsider } = people
      const order = await ownOrder()
      const { data } = await as(both)<{ instruction: { id: string } }>(
        'POST',
        `/api/v1/work-orders/${order}/instructions`,
        { workInstructionId: homeInstruction.id },
      )
      const refresh = async (user: TestUser) =>
        (
          await as(user)(
            'POST',
            `/api/v1/work-orders/${order}/instructions/${data.instruction.id}/refresh`,
          )
        ).status

      expect(await refresh(outsider)).toBe(403)
      expect(await refresh(both)).toBe(200)
    })

    it('populate leaves out what the caller may not open, and says that it did', async () => {
      const { both, owner, outsider } = people
      const order = await ownOrder()
      const populate = async (user: TestUser) =>
        (
          await as(user)<{ created: Array<unknown>; hasRestricted: boolean }>(
            'POST',
            `/api/v1/work-orders/${order}/instructions/populate`,
          )
        ).data

      // Attached to the outsider's part by somebody who can open both
      await testDb.db.insert(workInstructionPartAttachments).values({
        workInstructionId: homeInstruction.id,
        partId: awayPart.id,
        createdBy: owner.id,
      })

      const mine = await populate(outsider)
      expect(mine.hasRestricted).toBe(true)
      expect(
        (await linesOf(order)).map((line) => line.workInstructionId),
      ).toEqual([awayInstruction.id])

      const all = await populate(both)
      expect(all.hasRestricted).toBe(false)
      expect(all.created).toHaveLength(1)
      // Nothing is missing any more, whoever asks
      expect(await populate(outsider)).toMatchObject({
        created: [],
        hasRestricted: false,
      })
    })

    it('consumes no material of a lineage the caller may not open', async () => {
      const order = await ownOrder()
      const consume = async (user: TestUser, part: PersistedItem) =>
        (
          await as(user)('POST', `/api/v1/work-orders/${order}/materials`, {
            partMasterId: part.masterId,
            quantity: 1,
          })
        ).status

      expect(await consume(people.outsider, homePart)).toBe(403)
      expect(await consume(people.outsider, libraryPart)).toBeLessThan(300)
      expect(await consume(people.both, homePart)).toBeLessThan(300)
    })
  })

  it('a step shows the data of a part to those who can open the part', async () => {
    const { both, outsider } = people
    // Written while its author could open the part, or by somebody who can
    await testDb.db.insert(workInstructionSteps).values({
      workInstructionId: awayInstruction.id,
      orderIndex: 0,
      content: {
        blocks: [homePart, awayPart].map((part, index) => ({
          id: String(index),
          type: 'parametric' as const,
          partId: part.id,
          attributePath: 'name',
        })),
      },
    } as never)
    const order = await ownOrder()
    const { data: line } = await as(outsider)<{ instruction: { id: string } }>(
      'POST',
      `/api/v1/work-orders/${order}/instructions`,
      { workInstructionId: awayInstruction.id },
    )

    for (const path of [
      `/api/v1/work-instructions/${awayInstruction.id}/resolve-parametric`,
      `/api/v1/work-orders/${order}/instructions/${line.instruction.id}/resolve-parametric`,
    ]) {
      const read = async (user: TestUser) =>
        (
          await as(user)<{
            resolved: Record<string, { value: unknown; available: boolean }>
          }>('GET', path)
        ).data.resolved
      const of = (part: PersistedItem) => `${part.id}.name`

      const theirs = await read(outsider)
      expect(theirs[of(homePart)]).toEqual({ value: null, available: false })
      expect(theirs[of(awayPart)]).toMatchObject({ available: true })
      expect((await read(both))[of(homePart)]).toMatchObject({
        value: homePart.name,
        available: true,
      })
    }
  })

  describe('on an upstream change of an MBOM', () => {
    let mbom: string
    let otherMbom: string

    beforeEach(async () => {
      const { owner, home } = people
      const make = async (code: string) =>
        takeFirst(
          await testDb.db
            .insert(designs)
            .values({
              programId: home.programId,
              name: 'MBOM',
              code: `${code}-${owner.id.slice(0, 8)}`,
              designType: 'Manufacturing',
              sourceDesignId: home.designId,
              createdBy: owner.id,
            })
            .returning(),
        ).id
      mbom = await make('M1')
      otherMbom = await make('M2')
    })

    async function change(): Promise<string> {
      const [row] = await testDb.db
        .insert(upstreamChanges)
        .values({
          targetDesignId: mbom,
          sourceDesignId: people.home.designId,
          changedItems: [],
        })
        .returning()
      return row!.id
    }

    const statusOf = async (id: string) =>
      (
        await testDb.db
          .select()
          .from(upstreamChanges)
          .where(eq(upstreamChanges.id, id))
      )[0]?.status

    const review = async (
      caller: TestUser | { apiKey: string },
      design: string,
      id: string,
      action = 'reject',
    ) =>
      (
        await as(caller)(
          'POST',
          `/api/v1/mbom/${design}/upstream-changes/${id}/review`,
          { action },
        )
      ).status

    it('is answered under its own MBOM only', async () => {
      const id = await change()

      expect(await review(people.owner, otherMbom, id)).toBe(404)
      expect(await statusOf(id)).toBe('pending')
      expect(await review(people.owner, mbom, id)).toBe(200)
    })

    it('is answered by those who may change the MBOM', async () => {
      const { owner, home } = people
      const id = await change()
      const reader = (await insertTestUserWithRole(testDb.db, 'View Only')).user
      await ProgramService.addMember(
        home.programId,
        reader.id,
        'viewer',
        owner.id,
      )
      const keyWith = async (scope: Array<string>) => ({
        apiKey: (
          await ApiKeyService.create(owner.id, {
            name: `designs ${scope.join(' ')}`,
            permissions: { designs: scope },
          })
        ).rawKey,
      })

      expect(await review(reader, mbom, id)).toBe(403)
      expect(await review(await keyWith(['read']), mbom, id)).toBe(403)
      expect(await statusOf(id)).toBe('pending')
      expect(await review(await keyWith(['read', 'update']), mbom, id)).toBe(
        200,
      )
    })

    it('stays open to an answer after it was deferred', async () => {
      const id = await change()

      expect(await review(people.owner, mbom, id, 'defer')).toBe(200)
      expect(await review(people.owner, mbom, id, 'accept')).toBe(200)
      expect(await statusOf(id)).toBe('accepted')
    })
  })
})
