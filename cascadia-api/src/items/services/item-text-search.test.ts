// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Cascadia PLM LLC

/**
 * Free-text item search Tests
 *
 * PostgreSQL splits text into words by rules of its own, and a term split any
 * other way finds nothing and says nothing: the user concludes the part does
 * not exist and creates it again. So these assert what a person typing may
 * rely on, against a real database, through every search that takes text.
 *
 * Run: npx vitest run cascadia-api/src/items/services/item-text-search.test.ts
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
import { ItemSearchService } from './ItemSearchService'
import type { TestUser } from '@/__tests__/fixtures/users'
import { TestDatabase } from '@/__tests__/helpers/db'
import { insertTestUser } from '@/__tests__/fixtures/users'
import { designs, items, programs } from '@/db/schema'
import { takeFirst } from '@/db/take-first'

// Import to register item types
import '@/items/registerItemTypes.server'

describe('free-text item search', () => {
  const testDb = new TestDatabase()
  let user: TestUser
  let designId: string

  async function insertParts(parts: Record<string, string>) {
    await testDb.db.insert(items).values(
      Object.entries(parts).map(([itemNumber, name]) => ({
        masterId: crypto.randomUUID(),
        revision: 'A',
        itemType: 'Part',
        state: 'Draft',
        createdBy: user.id,
        modifiedBy: user.id,
        designId,
        itemNumber,
        name,
      })),
    )
  }

  /** Every search that takes text, each answering with item numbers. */
  const searches: Record<string, (text: string) => Promise<Array<string>>> = {
    'search by query': async (query) =>
      numbers(
        (await ItemSearchService.search('Part', { query, designId })).items,
      ),
    'search by globalSearch': async (globalSearch) =>
      numbers(
        (await ItemSearchService.search('Part', { globalSearch, designId }))
          .items,
      ),
    searchByItemNumber: async (text) =>
      numbers(
        await ItemSearchService.searchByItemNumber(text, {
          designIds: [designId],
        }),
      ),
    searchGlobal: async (query) =>
      numbers(
        (
          await ItemSearchService.searchGlobal({
            query,
            itemTypes: ['Part'],
            accessScope: { designIds: [designId], programIds: [] },
          })
        ).items,
      ),
  }

  function numbers(rows: Array<{ itemNumber?: string | null }>) {
    return rows.map((row) => row.itemNumber ?? '').sort()
  }

  beforeAll(async () => {
    await testDb.setup()
  })

  afterAll(async () => {
    await testDb.teardown()
  })

  beforeEach(async () => {
    await testDb.beginTransaction()
    user = await insertTestUser(testDb.db)
    const uniq = `${Date.now()}-${Math.random().toString(36).slice(2, 6)}`
    const program = takeFirst(
      await testDb.db
        .insert(programs)
        .values({ name: 'Program', code: `P-${uniq}`, createdBy: user.id })
        .returning(),
    )
    designId = takeFirst(
      await testDb.db
        .insert(designs)
        .values({
          programId: program.id,
          name: 'Design',
          code: `D-${uniq}`,
          createdBy: user.id,
        })
        .returning(),
    ).id
  })

  afterEach(async () => {
    await testDb.rollback()
  })

  describe.each(Object.keys(searches))('%s', (name) => {
    const find = (text: string) => searches[name]!(text)

    it('finds a size however it was stored and however it is typed', async () => {
      await insertParts({
        'S-1': 'M5×16mm Socket Head Cap Screw',
        'S-2': 'M5x16mm Socket Head Cap Screw',
        'S-3': 'M5 x 16 Socket Head Cap Screw',
        'S-4': 'M5*16 Socket Head Cap Screw',
        'S-5': 'M5×20mm Socket Head Cap Screw',
        'S-6': 'M50×160 Socket Head Cap Screw',
      })

      for (const typed of ['M5x16', 'm5X16', 'M5×16', 'M5 x 16', 'M5*16']) {
        const expected = ['S-1', 'S-2', 'S-3', 'S-4']
        expect(await find(typed), typed).toEqual(expected)
        expect(await find(`socket ${typed}`), typed).toEqual(expected)
      }
    })

    it('finds an item by its number while it is being typed', async () => {
      const itemNumbers = [
        'AB.100/2',
        'PUC-1510',
        'TDJ-25-A01',
        'AN960-10L',
        '10.5-22',
        'BRK_0042',
        'P/N 77-(3)',
        "O'RING\\7",
        '1x4-BOARD',
      ]
      await insertParts(Object.fromEntries(itemNumbers.map((n) => [n, 'Part'])))

      for (const itemNumber of itemNumbers) {
        for (let length = 3; length <= itemNumber.length; length++) {
          const typed = itemNumber.slice(0, length)
          expect(await find(typed), typed).toContain(itemNumber)
        }
      }
    })

    it('finds an item by the digits after its prefix', async () => {
      await insertParts({ 'PUC-1510': 'Cart', 'PUC-1520': 'Cart' })

      expect(await find('1510')).toEqual(['PUC-1510'])
    })

    it('finds a name that is not spelled in ASCII', async () => {
      await insertParts({ 'N-1': 'Batterie Gehäuse', 'N-2': 'Batterie' })

      expect(await find('Gehäuse')).toEqual(['N-1'])
    })

    it('narrows with every word typed, down to nothing', async () => {
      await insertParts({ 'W-1': 'Upper arm', 'W-2': 'Upper plate' })

      expect(await find('upper')).toEqual(['W-1', 'W-2'])
      expect(await find('plate upp')).toEqual(['W-2'])
      expect(await find('upper gearbox')).toEqual([])
      expect(await find('&&&')).toEqual([])
    })

    // The term reaches PostgreSQL inside a query language of its own.
    it('takes query-language characters as text', async () => {
      await insertParts({ 'Q-1': 'Upper arm', 'Q-2': 'Lower plate' })

      for (const typed of [
        'upper & arm',
        'upper | gearbox',
        '!upper',
        "upper' | 'lower",
        "upper\\' | 'lower",
        "'upper':*",
        'upper <-> lower',
        '(upper',
        'upper\0',
        '\0\0\0',
      ]) {
        expect(await find(typed), typed).not.toContain('Q-2')
      }
    })
  })

  it('applies `query` and `globalSearch` together when both are given', async () => {
    await insertParts({ 'B-1': 'Upper arm', 'B-2': 'Upper plate' })

    const both = await ItemSearchService.search('Part', {
      query: 'upper',
      globalSearch: 'plate',
      designId,
    })

    expect(numbers(both.items)).toEqual(['B-2'])
    expect(both.total).toBe(1)
  })
})
