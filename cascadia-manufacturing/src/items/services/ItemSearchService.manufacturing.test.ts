// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Cascadia PLM LLC

/**
 * Per-type enrichment for this module's types: the generic list path must
 * carry a type's own columns. `GET /api/v1/items?itemType=Tool` once returned
 * rows with no `toolType`, `manufacturer` or `model`, and the Tools page
 * rendered a dash in every one of those columns.
 *
 * Split from core's `ItemSearchService.test.ts`, which keeps the ratchet over
 * the types core registers.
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
import { featureModule } from '@cascadia/commons/modules/feature-modules'
import type { TestUser } from '@/__tests__/fixtures/users'
import { TestDatabase } from '@/__tests__/helpers/db'
import { insertTestUser } from '@/__tests__/fixtures/users'
import { items } from '@/db/schema'
import { tools } from '@/db/schema/manufacturing'
import { takeFirst } from '@/db/take-first'
import { ItemSearchService } from '@/items/services/ItemSearchService'
import { getTypeHandler } from '@/items/type-handlers'
import { MANUFACTURING_MODULE } from '@/manufacturing/definitions'

import '@/items/registerItemTypes.server'

describe('ItemSearchService — manufacturing type enrichment', () => {
  const testDb = new TestDatabase()
  let user: TestUser

  beforeAll(async () => {
    await testDb.setup()
  })

  afterAll(async () => {
    await testDb.teardown()
  })

  beforeEach(async () => {
    await testDb.beginTransaction()
    user = await insertTestUser(testDb.db)
  })

  afterEach(async () => {
    await testDb.rollback()
  })

  it('has an extension table for every type this module declares', () => {
    const own = featureModule(MANUFACTURING_MODULE).itemTypes
    expect(own.length).toBeGreaterThan(0)
    for (const itemType of own) {
      expect(getTypeHandler(itemType)?.table, itemType).toBeDefined()
    }
  })

  it('returns a tool with its own columns', async () => {
    const item = takeFirst(
      await testDb.db
        .insert(items)
        .values({
          masterId: crypto.randomUUID(),
          itemNumber: 'TOOL-000900',
          revision: '-',
          itemType: 'Tool',
          name: 'Laser cutter',
          state: 'Draft',
          createdBy: user.id,
          modifiedBy: user.id,
        })
        .returning(),
    )
    await testDb.db.insert(tools).values({
      itemId: item.id,
      toolType: 'manufacturing',
      toolSubtype: 'laser_cutter',
      manufacturer: 'Trotec',
      model: 'Speedy 400',
    })

    const { items: results } = await ItemSearchService.search('Tool', {})
    const found = results.find((row) => row.id === item.id) as
      Record<string, unknown> | undefined

    expect(found).toBeDefined()
    expect(found?.toolType).toBe('manufacturing')
    expect(found?.manufacturer).toBe('Trotec')
    expect(found?.model).toBe('Speedy 400')
  })
})
