// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Cascadia PLM LLC

/**
 * `planLinesFromMain` is the one comparator the merge pre-flight and conflict
 * detection share. If it cannot tell two structures apart, a divergence
 * between them merges silently, so what it tells apart is an invariant. How it
 * merges what it finds is `line-merge.test.ts`.
 *
 * `mergeLinesFromMain` writes the result. What it leaves on a working copy is
 * `structure-merge.working-copy.test.ts`; here is what it costs when there are
 * many lines, and that it cannot close a loop.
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
import {
  linesOf,
  mergeLinesFromMain,
  planLinesFromMain,
} from './item-structure'
import type { TransactionClient } from '@/db'
import { TestDatabase } from '@/__tests__/helpers/db'
import { insertTestUser } from '@/__tests__/fixtures/users'
import { insertTestPart } from '@/__tests__/fixtures/items'
import { itemRelationships, items } from '@/db/schema'
import { ValidationError } from '@/errors'
import { ItemRelationshipService } from '@/items/services/ItemRelationshipService'
import '@/items/registerItemTypes.server'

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
        // One that brought nothing in
        branchId: crypto.randomUUID(),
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

describe('mergeLinesFromMain', () => {
  const testDb = new TestDatabase()
  /** No branch holds a version of its own of anything here. */
  const branchId = crypto.randomUUID()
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

  const part = async () =>
    (await insertTestPart(testDb.db, null, userId, { revision: 'A' })).item
  type Item = Awaited<ReturnType<typeof part>>

  const nest = (parent: Item, ...children: Array<{ id: string }>) =>
    testDb.db.insert(itemRelationships).values(
      children.map((child) => ({
        sourceId: parent.id,
        targetId: child.id,
        relationshipType: 'BOM',
        quantity: '1',
        createdBy: userId,
      })),
    )

  /** A part with `depth` parts beneath it, one under the other. */
  async function chain(depth: number): Promise<[top: Item, bottom: Item]> {
    const top = await part()
    let bottom = top
    for (let i = 0; i < depth; i++) {
      const below = await part()
      await nest(bottom, below)
      bottom = below
    }
    return [top, bottom]
  }

  /** Merge main's lines into an empty working copy, counting what is read. */
  async function merge(workingCopy: Item, theirs: Item): Promise<number> {
    let reads = 0
    const tx = new Proxy(testDb.db as unknown as TransactionClient, {
      get(target, name) {
        if (name === 'select' || name === 'selectDistinct') reads++
        return Reflect.get(target, name) as unknown
      },
    })
    await mergeLinesFromMain({
      baseItemId: null,
      workingCopy,
      theirItemId: theirs.id,
      branchId,
      userId,
      sideOf: () => null,
      tx,
    })
    return reads
  }

  it('reads as often for many added children as for one, and more only with their depth', async () => {
    const reads = async (width: number, depth: number) => {
      const [workingCopy, theirs] = [await part(), await part()]
      for (let i = 0; i < width; i++)
        await nest(theirs, (await chain(depth))[0])
      return merge(workingCopy, theirs)
    }
    const one = await reads(1, 2)
    expect(await reads(12, 2)).toBe(one)

    const perLevel = (await reads(1, 3)) - one
    expect(perLevel).toBeGreaterThan(0)
    expect(await reads(1, 7)).toBe(one + 5 * perLevel)
  })

  it('refuses the one added child of many that has the item beneath it', async () => {
    const workingCopy = await part()
    const theirs = await part()
    const [top, bottom] = await chain(3)
    await nest(bottom, workingCopy)
    await nest(theirs, (await chain(1))[0], top, (await chain(4))[0])

    await expect(merge(workingCopy, theirs)).rejects.toBeInstanceOf(
      ValidationError,
    )
  })

  it('comes to an end where the structure below already has a loop', async () => {
    const workingCopy = await part()
    const theirs = await part()
    const [top, bottom] = await chain(3)
    await nest(bottom, top)
    await nest(theirs, top)

    await merge(workingCopy, theirs)
    expect((await linesOf([workingCopy.id])).get(workingCopy.id)).toHaveLength(
      1,
    )
  })

  it('follows thousands of children to the version main lists now', async () => {
    // More than one statement can carry the values of
    const COUNT = 3200
    const versions = Array.from({ length: COUNT }, (_, i) => {
      const masterId = crypto.randomUUID()
      const version = (revision: string, isCurrent: boolean) => ({
        id: crypto.randomUUID(),
        masterId,
        itemNumber: `MANY-${i}-${masterId.slice(0, 8)}`,
        revision,
        itemType: 'Part',
        name: `Part ${i}`,
        state: 'Released',
        isCurrent,
        createdBy: userId,
        modifiedBy: userId,
      })
      return { before: version('A', false), now: version('B', true) }
    })
    for (const which of ['before', 'now'] as const) {
      await testDb.db
        .insert(items)
        .values(versions.map((version) => version[which]))
    }
    const [base, workingCopy, theirs] = [
      await part(),
      await part(),
      await part(),
    ]
    for (let i = 0; i < COUNT; i += 1000) {
      const some = versions.slice(i, i + 1000)
      await nest(base, ...some.map(({ before }) => before))
      await nest(theirs, ...some.map(({ now }) => now))
    }

    await testDb.db.transaction(async (tx) => {
      await ItemRelationshipService.copyRelationshipsToItem({
        sourceItemId: base.id,
        targetItemId: workingCopy.id,
        userId,
        tx,
      })
      await mergeLinesFromMain({
        baseItemId: base.id,
        workingCopy,
        theirItemId: theirs.id,
        branchId,
        userId,
        sideOf: () => null,
        tx,
      })
    })

    const listed = await testDb.db
      .select({ targetId: itemRelationships.targetId })
      .from(itemRelationships)
      .where(eq(itemRelationships.sourceId, workingCopy.id))
    expect(listed.map(({ targetId }) => targetId).sort()).toEqual(
      versions.map(({ now }) => now.id).sort(),
    )
    // Some seconds of writing, and more where the suites run side by side
  }, 120_000)
})
