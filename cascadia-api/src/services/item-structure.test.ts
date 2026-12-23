// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Cascadia PLM LLC

/**
 * `planLinesFromMain` is the one comparator the merge pre-flight and conflict
 * detection share. If it cannot tell two structures apart, a divergence
 * between them merges silently, so what it tells apart is an invariant. How it
 * merges what it finds is `line-merge.test.ts`.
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
import { linesOf, planLinesFromMain } from './item-structure'
import { TestDatabase } from '@/__tests__/helpers/db'
import { insertTestUser } from '@/__tests__/fixtures/users'
import { insertTestPart } from '@/__tests__/fixtures/items'
import { itemRelationships } from '@/db/schema'

describe('planLinesFromMain', () => {
  const testDb = new TestDatabase()
  let userId: string

  beforeAll(async () => {
    await testDb.setup()
  })

  afterAll(async () => {
    await testDb.teardown()
  })

  beforeEach(async () => {
    await testDb.beginTransaction()
    userId = (await insertTestUser(testDb.db)).id
  })

  afterEach(async () => {
    await testDb.rollback()
  })

  /** Whether main's `theirs` reads as a change to somebody holding `ours`. */
  const differ = async (oursId: string, theirsId: string) =>
    (
      await planLinesFromMain({
        baseItemId: oursId,
        ourItemId: oursId,
        theirItemId: theirsId,
      })
    ).length > 0
  const lineCount = async (itemId: string) =>
    (await linesOf([itemId])).get(itemId)?.length

  it('distinguishes two structures that differ only in a line option', async () => {
    const parentA = await insertTestPart(testDb.db, null, userId)
    const parentB = await insertTestPart(testDb.db, null, userId)
    const child = await insertTestPart(testDb.db, null, userId)

    await testDb.db.insert(itemRelationships).values([
      {
        sourceId: parentA.item.id,
        targetId: child.item.id,
        relationshipType: 'BOM',
        quantity: '1',
        createdBy: userId,
      },
      {
        sourceId: parentB.item.id,
        targetId: child.item.id,
        relationshipType: 'BOM',
        quantity: '1',
        option: { all: [{ family: 'color', values: ['black'] }] },
        createdBy: userId,
      },
    ])

    expect(await lineCount(parentA.item.id)).toBe(1)
    expect(await lineCount(parentB.item.id)).toBe(1)
    expect(await differ(parentA.item.id, parentB.item.id)).toBe(true)
  })

  it('distinguishes two structures that differ only in where a child sits', async () => {
    // Designators tell two lines of one child apart, so R1+R2 against R1+R3
    // is a real divergence — the same quantities, find numbers and children.
    const parentA = await insertTestPart(testDb.db, null, userId)
    const parentB = await insertTestPart(testDb.db, null, userId)
    const child = await insertTestPart(testDb.db, null, userId)
    const line = (sourceId: string, referenceDesignator: string) => ({
      sourceId,
      targetId: child.item.id,
      relationshipType: 'BOM',
      quantity: '1',
      referenceDesignator,
      createdBy: userId,
    })

    await testDb.db
      .insert(itemRelationships)
      .values([
        line(parentA.item.id, 'R1'),
        line(parentA.item.id, 'R2'),
        line(parentB.item.id, 'R1'),
        line(parentB.item.id, 'R3'),
      ])

    expect(await lineCount(parentA.item.id)).toBe(2)
    expect(await lineCount(parentB.item.id)).toBe(2)
    expect(await differ(parentA.item.id, parentB.item.id)).toBe(true)
  })

  it('reads one option written in two orders as the same', async () => {
    const parentA = await insertTestPart(testDb.db, null, userId)
    const parentB = await insertTestPart(testDb.db, null, userId)
    const child = await insertTestPart(testDb.db, null, userId)

    await testDb.db.insert(itemRelationships).values([
      {
        sourceId: parentA.item.id,
        targetId: child.item.id,
        relationshipType: 'BOM',
        quantity: '1',
        option: {
          all: [
            { family: 'color', values: ['black', 'white'] },
            { family: 'display', values: ['yes'] },
          ],
        },
        createdBy: userId,
      },
      {
        sourceId: parentB.item.id,
        targetId: child.item.id,
        relationshipType: 'BOM',
        quantity: '1',
        option: {
          all: [
            { family: 'display', values: ['yes'] },
            { family: 'color', values: ['white', 'black'] },
          ],
        },
        createdBy: userId,
      },
    ])

    expect(await differ(parentA.item.id, parentB.item.id)).toBe(false)
  })
})
