// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Cascadia PLM LLC

/**
 * What names a draft names what its first release makes of it.
 *
 * A change order that opens a draft works on a row of its own and releases
 * that one, and main's draft is replaced. An assembly, an issue or another
 * design that pointed at the draft never meant that row as opposed to the
 * part: there was no other version to mean. So how the order came to release
 * the item, listed and untouched or opened and changed, must not show in
 * anything that names it. What names a released revision is history, and a
 * later release leaves it as it was.
 *
 * Data-integrity gate: a reference left behind names a version nobody can
 * open, order or release, on items nobody touched.
 *
 * Run: npx vitest run cascadia-api/src/services/first-release.test.ts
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
import type { Order } from '@/__tests__/fixtures/structure-scenario'
import type { Issue } from '@cascadia/commons/items/types/issue'
import type { Task } from '@cascadia/commons/items/types/task'
import { StructureScenario } from '@/__tests__/fixtures/structure-scenario'
import { TestDatabase } from '@/__tests__/helpers/db'
import {
  designCrossReferences,
  domainEvents,
  issueAffectedItems,
  itemRelationships,
  items,
  tasks,
} from '@/db/schema'
import { RELATIONSHIP_REMOVED } from '@/events'
import { ChangeOrderService } from '@/items/services/ChangeOrderService'
import { ItemService } from '@/items/services/ItemService'
import { DesignService } from '@/services/DesignService'
import { followDrafts } from '@/services/first-release'
import { UsageService } from '@/services/UsageService'
import '@/items/registerItemTypes.server'

const testDb = new TestDatabase()
const s = new StructureScenario(testDb)

/** A design that refers to parts of the first one. */
let elsewhere: string
/** A change order that has nothing to do with the bolt, and holds a kit. */
let other: Order

beforeAll(async () => {
  await testDb.setup()
})
afterAll(async () => {
  await testDb.teardown()
})
beforeEach(async () => {
  await testDb.beginTransaction()
  await s.start()
  for (const name of ['ASM', 'KIT', 'NUT', 'BOLT']) await s.part(name)
  await s.document('SHEET')
  await s.addOnMain('ASM', { to: 'BOLT', quantity: '4' })
  await s.addOnMain('KIT', { to: 'BOLT', quantity: '2' })
  await s.addOnMain('BOLT', { to: 'SHEET', type: 'Document' })
  await s.addOnMain('SHEET', { to: 'BOLT', type: 'Reference' })
  other = await s.order('Works on the kit')
  await s.lock(other, 'KIT')
  const design = await DesignService.create(
    {
      programId: s.programId,
      name: 'Elsewhere',
      code: `ELSE-${s.designId.slice(0, 8).toUpperCase()}`,
      designType: 'Engineering',
    },
    s.user.id,
  )
  elsewhere = design.id
})
afterEach(async () => {
  await testDb.rollback()
})

/** Everything in core that can name an item by its row, naming this one. */
async function pointAt(itemId: string): Promise<void> {
  const issue = await ItemService.create<Issue>(
    'Issue',
    {
      itemType: 'Issue',
      revision: '-',
      name: 'It comes loose',
      designId: s.designId,
    },
    s.user.id,
  )
  await testDb.db
    .insert(issueAffectedItems)
    .values({ issueItemId: issue.id!, affectedItemId: itemId })
  await UsageService.createUsageSubtree(
    { rootItemId: itemId, targetDesignId: elsewhere },
    s.user.id,
  )
  await testDb.db.insert(designCrossReferences).values({
    referencingDesignId: elsewhere,
    referencedItemId: itemId,
    sourceDesignId: s.designId,
    createdBy: s.user.id,
  })
}

/** By place, the rows that say something about the bolt, and which they name. */
async function pointers(): Promise<Record<string, Array<string>>> {
  const ofBolt = eq(items.masterId, s.item('BOLT').masterId)
  const lines = async (itemId: string) =>
    (
      await testDb.db
        .select({ id: itemRelationships.targetId })
        .from(itemRelationships)
        .innerJoin(items, eq(items.id, itemRelationships.targetId))
        .where(and(eq(itemRelationships.sourceId, itemId), ofBolt))
    ).map((row) => row.id)
  return {
    'an assembly on main': await lines(s.item('ASM').id),
    'an assembly another order holds': await lines(await s.on(other, 'KIT')),
    'the draft that order was cut from': await lines(s.item('KIT').id),
    'a reference': await lines(s.item('SHEET').id),
    'an issue': (
      await testDb.db
        .select({ id: issueAffectedItems.affectedItemId })
        .from(issueAffectedItems)
        .innerJoin(items, eq(items.id, issueAffectedItems.affectedItemId))
        .where(ofBolt)
    ).map((row) => row.id),
    'the same part in another design': (
      await testDb.db
        .select({ id: items.usageOf })
        .from(items)
        .where(eq(items.designId, elsewhere))
    ).flatMap((row) => row.id ?? []),
    'a reference to it from another design': (
      await testDb.db
        .select({ id: designCrossReferences.referencedItemId })
        .from(designCrossReferences)
        .where(eq(designCrossReferences.referencingDesignId, elsewhere))
    ).map((row) => row.id),
  }
}

const allNaming = async (itemId: string) =>
  Object.fromEntries(
    Object.keys(await pointers()).map((place) => [place, [itemId]]),
  )

const list = (order: Order, itemId: string) =>
  ChangeOrderService.addAffectedItem(
    order.id,
    { affectedItemId: itemId, changeAction: 'release' },
    s.user.id,
  )

describe('a draft released for the first time', () => {
  const WAYS: Array<[string, (order: Order) => Promise<unknown>]> = [
    ['only listed', (order) => list(order, s.item('BOLT').id)],
    ['opened', (order) => s.lock(order, 'BOLT')],
    [
      'opened and renamed',
      async (order) => {
        await s.lock(order, 'BOLT')
        await s.edit(order, 'BOLT', { name: 'Longer' })
      },
    ],
    [
      'opened and given a line',
      async (order) => {
        await s.lock(order, 'BOLT')
        await s.addOnMain('NUT', { to: 'SHEET', type: 'Document' })
        await ItemService.addRelationship(
          await s.on(order, 'BOLT'),
          s.item('NUT').id,
          'BOM',
          s.user.id,
          { quantity: '1' },
        )
        await list(order, s.item('NUT').id)
      },
    ],
  ]

  it.each(WAYS)(
    'is named by all that named it: %s on its order',
    async (_how, work) => {
      const draft = s.item('BOLT').id
      await pointAt(draft)
      expect(await pointers()).toEqual(await allNaming(draft))
      const order = await s.order('First')
      await work(order)
      await list(order, s.item('SHEET').id)

      await s.release(order)

      const released = await s.onMain('BOLT')
      expect(await pointers()).toEqual(await allNaming(released))
      expect((await ItemService.findById(released))!.revision).toBe('A')
    },
  )

  it('is named so on the next release, by the order that held the assembly', async () => {
    const order = await s.order('First')
    await s.lock(order, 'BOLT')
    await s.edit(order, 'BOLT', { name: 'Longer' })
    await list(order, s.item('SHEET').id)
    await s.release(order)

    await s.release(other)

    expect(await s.rows(await s.onMain('KIT'))).toMatchObject([
      { targetId: await s.onMain('BOLT'), quantity: '2.000' },
    ])
  })

  it('leaves an item that has a revision to what named that one', async () => {
    const draft = s.item('BOLT').id
    const first = await s.order('First')
    await s.lock(first, 'BOLT')
    await list(first, s.item('SHEET').id)
    await s.release(first)
    const revisionA = await s.onMain('BOLT')
    await pointAt(revisionA)
    // As databases hold it that saw a first release leave a line behind
    await testDb.db.insert(itemRelationships).values({
      sourceId: s.item('NUT').id,
      targetId: draft,
      relationshipType: 'BOM',
      quantity: '1',
      createdBy: s.user.id,
    })

    const second = await s.order('Second')
    await s.open(second, 'BOLT')
    await s.edit(second, 'BOLT', { name: 'Longer still' })
    await s.release(second)

    expect(await s.onMain('BOLT')).not.toBe(revisionA)
    expect(await pointers()).toEqual(await allNaming(revisionA))
    expect(await s.rows(s.item('NUT').id)).toMatchObject([{ targetId: draft }])
  })

  it('is named by what named the version its order made it in', async () => {
    const order = await s.order('Makes a washer')
    const { item: washer } = await ItemService.createOnBranch(
      'Part',
      {
        itemType: 'Part',
        designId: s.designId,
        name: 'WASHER',
        partType: 'Purchase',
      } as Parameters<typeof ItemService.createOnBranch>[1],
      order.branchId,
      'Add it',
      s.user.id,
    )
    await testDb.db.insert(designCrossReferences).values({
      referencingDesignId: elsewhere,
      referencedItemId: washer.id!,
      sourceDesignId: s.designId,
      createdBy: s.user.id,
    })

    await s.release(order)

    const [reference] = await testDb.db
      .select({ revision: items.revision, isCurrent: items.isCurrent })
      .from(designCrossReferences)
      .innerJoin(items, eq(items.id, designCrossReferences.referencedItemId))
      .where(eq(designCrossReferences.referencingDesignId, elsewhere))
    expect(reference).toEqual({ revision: 'A', isCurrent: true })
  })
})

describe('where both the draft and what replaces it are named', () => {
  const line = (sourceId: string, targetId: string, quantity: string) =>
    testDb.db.insert(itemRelationships).values({
      sourceId,
      targetId,
      relationshipType: 'BOM',
      quantity,
      createdBy: s.user.id,
    })

  const removals = async (sourceId: string) =>
    (
      await testDb.db
        .select({ payload: domainEvents.payload })
        .from(domainEvents)
        .where(
          and(
            eq(domainEvents.type, RELATIONSHIP_REMOVED.type),
            eq(domainEvents.subjectId, sourceId),
          ),
        )
    ).length

  it('the order’s assembly keeps the line that names its own version', async () => {
    const order = await s.order('First')
    await s.lock(order, 'ASM')
    await s.lock(order, 'BOLT')
    await list(order, s.item('SHEET').id)
    const assembly = await s.on(order, 'ASM')
    // One names main's draft, the other the order's own copy
    await testDb.db
      .delete(itemRelationships)
      .where(eq(itemRelationships.sourceId, assembly))
    await line(assembly, s.item('BOLT').id, '4')
    await line(assembly, await s.on(order, 'BOLT'), '6')

    await s.release(order)

    expect(await s.linesOnMain('ASM')).toEqual(['BOM BOLT, qty 6'])
    expect(await removals(assembly)).toBe(1)
  })

  it('and of two older versions, the line that names the newer', async () => {
    const first = await s.order('First')
    await s.lock(first, 'BOLT')
    await list(first, s.item('SHEET').id)
    await s.release(first)
    const second = await s.order('Second')
    await s.lock(second, 'ASM')
    await s.open(second, 'BOLT')
    await s.edit(second, 'BOLT', { name: 'Longer' })
    const assembly = await s.on(second, 'ASM')
    await testDb.db
      .delete(itemRelationships)
      .where(eq(itemRelationships.sourceId, assembly))
    await line(assembly, s.item('BOLT').id, '4')
    await line(assembly, await s.onMain('BOLT'), '6')

    await s.release(second)

    expect(await s.rows(await s.onMain('ASM'))).toMatchObject([
      { targetId: await s.onMain('BOLT'), quantity: '6.000' },
    ])
  })

  it('an assembly, an issue and a design keep the one that names the successor', async () => {
    const draft = s.item('BOLT').id
    const order = await s.order('First')
    await s.lock(order, 'BOLT')
    await s.edit(order, 'BOLT', { name: 'Longer' })
    await list(order, s.item('SHEET').id)
    const copy = await s.on(order, 'BOLT')
    await pointAt(draft)
    const [issue] = await testDb.db
      .select()
      .from(issueAffectedItems)
      .where(eq(issueAffectedItems.affectedItemId, draft))
    await testDb.db
      .insert(issueAffectedItems)
      .values({ issueItemId: issue!.issueItemId, affectedItemId: copy })
    await testDb.db.insert(designCrossReferences).values({
      referencingDesignId: elsewhere,
      referencedItemId: copy,
      sourceDesignId: s.designId,
      createdBy: s.user.id,
    })
    await line(s.item('ASM').id, copy, '6')

    await s.release(order)

    const released = await s.onMain('BOLT')
    expect(await pointers()).toEqual(await allNaming(released))
    expect(await s.lines(s.item('ASM').id)).toEqual(['BOM BOLT, qty 6'])
    expect(await removals(s.item('ASM').id)).toBe(1)
  })
})

it('a task below another follows it to the row that takes its place', async () => {
  const task = (name: string) =>
    ItemService.create<Task>(
      'Task',
      { itemType: 'Task', name, revision: '-', programId: s.programId },
      s.user.id,
    )
  const [above, below, successor] = [
    await task('Above'),
    await task('Below'),
    await task('Takes over'),
  ]
  await testDb.db
    .update(tasks)
    .set({ parentTaskId: above.id! })
    .where(eq(tasks.itemId, below.id!))

  await testDb.db.transaction((tx) =>
    followDrafts(tx, {
      successors: new Map([[above.id!, successor.id!]]),
      userId: s.user.id,
    }),
  )

  const [row] = await testDb.db
    .select({ parent: tasks.parentTaskId })
    .from(tasks)
    .where(eq(tasks.itemId, below.id!))
  expect(row!.parent).toBe(successor.id)
})
