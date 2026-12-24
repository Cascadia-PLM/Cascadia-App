// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Cascadia PLM LLC

/**
 * Nobody but a materialization marks an item as its own work
 *
 * Data-integrity gate. A resumed materialization finds the items it made
 * before a crash by a marker in their attributes, and goes on writing to
 * them. Attributes are otherwise free for every client to fill, so the marker
 * is the one key none of them may set. An item that carries it already is
 * edited like any other: the form sends all attributes back.
 *
 * Run: npx vitest run cascadia-design-engine/src/design-engine/materialization-marker.permissions.test.ts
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
import type { TwoPrograms } from '@/__tests__/fixtures/two-programs'
import { TestDatabase } from '@/__tests__/helpers/db'
import {
  makeItem,
  requestsTo,
  seedTwoPrograms,
} from '@/__tests__/fixtures/two-programs'
import { items } from '@/db/schema'
import { ItemService } from '@/items/services/ItemService'
import { registerDesignEngine } from '@/register.server'
import changeOrdersRoutes from '@/server/routes/change-orders'
import importRoutes from '@/server/routes/import'
import itemsRoutes from '@/server/routes/items'
import partsRoutes from '@/server/routes/parts'

// Import to register item types
import '@/items/registerItemTypes.server'

describe('the marker of a materialized item', () => {
  const testDb = new TestDatabase()
  const as = requestsTo(
    new Hono()
      .route('/api/v1/change-orders', changeOrdersRoutes)
      .route('/api/v1/import', importRoutes)
      .route('/api/v1/items', itemsRoutes)
      .route('/api/v1/parts', partsRoutes),
  )
  const marked = { finish: 'raw', materializationKey: 'some-session:part-1' }

  let people: TwoPrograms

  beforeAll(async () => {
    await testDb.setup()
    registerDesignEngine()
  })

  afterAll(async () => {
    await testDb.teardown()
  })

  beforeEach(async () => {
    await testDb.beginTransaction()
    people = await seedTwoPrograms(testDb)
  })

  afterEach(async () => {
    await testDb.rollback()
  })

  it('is taken from no client that creates an item', async () => {
    const { owner, home } = people
    const part = (attributes: object) => ({
      name: 'Plate',
      revision: '-',
      partType: 'Manufacture',
      designId: home.designId,
      attributes,
    })
    const send = async (path: string, body: object) =>
      (await as(owner)('POST', `/api/v1/${path}`, body)).status

    expect(await send('items', { itemType: 'Part', ...part(marked) })).toBe(400)
    expect(
      await send('items/batch-create', {
        items: [{ itemType: 'Part', data: part(marked) }],
      }),
    ).toBe(400)
    expect(
      await send('import/parts', {
        designId: home.designId,
        rows: [{ name: 'Plate', attributes: marked }],
      }),
    ).toBe(400)
    const changeOrder = (attributes: object) => ({
      name: 'New plate',
      changeType: 'ECO',
      designIds: [home.designId],
      attributes,
    })
    expect(await send('change-orders', changeOrder(marked))).toBe(400)

    // The rest of the attributes stay free
    expect(
      await send('items', { itemType: 'Part', ...part({ finish: 'raw' }) }),
    ).toBe(201)
    expect(await send('change-orders', changeOrder({ finish: 'raw' }))).toBe(
      201,
    )
  })

  it.each(['items', 'parts'])(
    'is added or changed by no edit through /%s, and survives every one',
    async (resource) => {
      const { owner, home } = people
      const item = await makeItem('Part', { designId: home.designId }, owner.id)
      const put = async (body: object) =>
        (await as(owner)('PUT', `/api/v1/${resource}/${item.id}`, body)).status

      expect(await put({ attributes: marked })).toBe(400)

      // As the materialization leaves it
      await testDb.db
        .update(items)
        .set({ attributes: marked })
        .where(eq(items.id, item.id))
      const edited = { ...marked, finish: 'anodized' }
      expect(await put({ attributes: edited })).toBe(200)
      expect((await ItemService.findById(item.id))?.attributes).toEqual(edited)
      expect(
        await put({ attributes: { ...marked, materializationKey: 'other' } }),
      ).toBe(400)
    },
  )
})
