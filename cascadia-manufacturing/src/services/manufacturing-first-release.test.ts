// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Cascadia PLM LLC

/**
 * What the shop floor prepared for a draft holds for its first release.
 *
 * Orders are placed and instructions written while a part is still a draft.
 * The change order that releases it may put a row of its own on main, and the
 * floor's records name the part by its row. Left on the draft, an order builds
 * a version nobody released, and finds no instruction for the released one.
 *
 * Data-integrity gate (change-order release over the traveler).
 *
 * Run: npx vitest run cascadia-manufacturing/src/services/manufacturing-first-release.test.ts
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
import { and, eq, inArray } from 'drizzle-orm'
import { EBOM_SOURCE_RELATIONSHIP, MbomService } from './MbomService'
import { WorkOrderInstructionService } from './WorkOrderInstructionService'
import { WorkOrderService } from './WorkOrderService'
import type { Order } from '@/__tests__/fixtures/structure-scenario'
import type { PhysicalPart } from '@/items/types/physical-part'
import type { WorkInstruction } from '@/items/types/work-instruction'
import type { StepContent } from '@cascadia/commons/items/types/work-instruction-content'
import { StructureScenario } from '@/__tests__/fixtures/structure-scenario'
import { TestDatabase } from '@/__tests__/helpers/db'
import { itemRelationships, items } from '@/db/schema'
import {
  physicalParts,
  workInstructionChangeAlerts,
  workInstructionPartAttachments,
  workInstructionSteps,
} from '@/db/schema/manufacturing'
import { workOrderInstructions, workOrders } from '@/db/schema/work-orders'
import { ItemService } from '@/items/services/ItemService'
import { seedWorkOrderLifecycle } from '@/manufacturing/testing/lifecycles'
import { CheckoutService } from '@/services/CheckoutService'
import { followDrafts } from '@/services/first-release'
import '@/items/registerItemTypes.server'

const testDb = new TestDatabase()
const s = new StructureScenario(testDb)

beforeAll(async () => {
  await testDb.setup()
  await seedWorkOrderLifecycle(testDb.db)
})
afterAll(async () => {
  await testDb.teardown()
})
beforeEach(async () => {
  await testDb.beginTransaction()
  await s.start()
  for (const name of ['BRACKET', 'SCREW']) await s.part(name)
  await s.addOnMain('BRACKET', { to: 'SCREW', quantity: '2' })
})
afterEach(async () => {
  await testDb.rollback()
})

/** What a step shows: one part by name, one property, one text about neither. */
const content = (bracket: string, screw: string): StepContent => {
  const placed = { x: 0, y: 0, z: 0 }
  const transform = { translation: placed, rotation: placed }
  return {
    blocks: [
      { id: 'text', type: 'text', content: `<p>Part ${bracket}</p>` },
      { id: 'weight', type: 'parametric', partId: screw, label: 'Weight' },
      {
        id: 'view',
        type: 'assembly',
        assembly: {
          parts: [
            {
              key: 'a',
              partId: bracket,
              name: 'Bracket',
              transform,
              role: 'installed',
            },
            {
              key: 'b',
              partId: screw,
              name: 'Screw',
              transform,
              role: 'adding',
            },
          ],
        },
      },
    ],
  }
}

/** An instruction for the bracket, and an order whose traveler has it. */
async function prepared(bracket: string, screw: string) {
  const instruction = await ItemService.create<WorkInstruction>(
    'WorkInstruction',
    {
      itemType: 'WorkInstruction',
      designId: s.designId,
      revision: '-',
      name: 'Fit the bracket',
      outputPartId: bracket,
    },
    s.user.id,
  )
  const workInstructionId = instruction.id!
  await testDb.db.insert(workInstructionPartAttachments).values({
    workInstructionId,
    partId: screw,
    createdBy: s.user.id,
  })
  await testDb.db.insert(workInstructionSteps).values({
    workInstructionId,
    orderIndex: 0,
    title: 'Two screws',
    content: content(bracket, screw),
  })
  const order = await WorkOrderService.create(
    { quantity: 1, partId: bracket, assignedTo: [] } as never,
    s.user.id,
  )
  await WorkOrderInstructionService.populate(order.id, s.user.id)
  return { workInstructionId, workOrderId: order.id }
}

type Prepared = Awaited<ReturnType<typeof prepared>>

/** Every record of the floor that names a part, by what it is. */
async function recorded({ workInstructionId, workOrderId }: Prepared) {
  const [order] = await testDb.db
    .select({ partId: workOrders.partId })
    .from(workOrders)
    .where(eq(workOrders.itemId, workOrderId))
  const lines = await testDb.db
    .select()
    .from(workOrderInstructions)
    .where(eq(workOrderInstructions.workOrderId, workOrderId))
  const attached = await testDb.db
    .select()
    .from(workInstructionPartAttachments)
    .where(
      eq(workInstructionPartAttachments.workInstructionId, workInstructionId),
    )
  const [step] = await testDb.db
    .select({ content: workInstructionSteps.content })
    .from(workInstructionSteps)
    .where(eq(workInstructionSteps.workInstructionId, workInstructionId))
  return {
    order: order!.partId,
    traveler: lines.map((line) => line.partId).sort(),
    shownOnTheFloor: lines.map((line) => line.snapshot.steps[0]!.content),
    output: attached.filter((row) => row.isOutput).map((row) => row.partId),
    alsoFor: attached.filter((row) => !row.isOutput).map((row) => row.partId),
    shown: step!.content,
  }
}

/** The same, when they all name these two. */
const naming = (bracket: string, screw: string) => {
  const { blocks } = content(bracket, screw)
  // Words are not references, whatever they happen to say
  blocks[0] = content(s.item('BRACKET').id, screw).blocks[0]!
  return {
    order: bracket,
    // The instruction is for both, and the traveler has it for each
    traveler: [bracket, screw].sort(),
    shownOnTheFloor: [{ blocks }, { blocks }],
    output: [bracket],
    alsoFor: [screw],
    shown: { blocks },
  }
}

describe('what was prepared for a draft', () => {
  const WAYS: Array<[string, (order: Order) => Promise<unknown>]> = [
    ['opened', () => Promise.resolve()],
    [
      'opened and renamed',
      (order) => s.edit(order, 'BRACKET', { name: 'Wider' }),
    ],
  ]

  it.each(WAYS)(
    'is for the version its order releases, %s there',
    async (_how, work) => {
      const [bracket, screw] = [s.item('BRACKET').id, s.item('SCREW').id]
      const floor = await prepared(bracket, screw)
      expect(await recorded(floor)).toEqual(naming(bracket, screw))
      const order = await s.order('First')
      await s.lock(order, 'BRACKET')
      await s.lock(order, 'SCREW')
      await work(order)

      await s.release(order)

      const [released, screwA] = [
        await s.onMain('BRACKET'),
        await s.onMain('SCREW'),
      ]
      expect(released).not.toBe(bracket)
      expect(await recorded(floor)).toEqual(naming(released, screwA))
      // And the order finds nothing it does not have
      await WorkOrderInstructionService.populate(floor.workOrderId, s.user.id)
      expect((await recorded(floor)).traveler).toEqual(
        [released, screwA].sort(),
      )
    },
  )

  it('stays with revision A when B is released', async () => {
    await s.releaseAll()
    const [bracket, screw] = [
      await s.onMain('BRACKET'),
      await s.onMain('SCREW'),
    ]
    const floor = await prepared(bracket, screw)
    const before = await recorded(floor)
    const order = await s.order('Next')
    await s.open(order, 'BRACKET', 'SCREW')
    await s.edit(order, 'BRACKET', { name: 'Wider' })
    await s.release(order)

    expect(await s.onMain('BRACKET')).not.toBe(bracket)
    expect(await recorded(floor)).toEqual(before)
  })

  it('names main’s draft again when a checkout nobody used is cancelled', async () => {
    const [bracket, screw] = [s.item('BRACKET').id, s.item('SCREW').id]
    const order = await s.order('First')
    await s.lock(order, 'BRACKET')
    const floor = await prepared(await s.on(order, 'BRACKET'), screw)

    await CheckoutService.cancelCheckout(
      s.item('BRACKET').masterId,
      order.branchId,
      s.user.id,
    )

    const { shownOnTheFloor, shown, ...rows } = await recorded(floor)
    const expected = naming(bracket, screw)
    expect(rows).toEqual({
      order: expected.order,
      traveler: expected.traveler,
      output: expected.output,
      alsoFor: expected.alsoFor,
    })
    for (const step of [shown, ...shownOnTheFloor]) {
      expect(step!.blocks[2]).toEqual(expected.shown.blocks[2])
    }
  })
})

it('an instruction for both the draft and its successor is for the part once', async () => {
  const bracket = s.item('BRACKET').id
  const order = await s.order('First')
  await s.lock(order, 'BRACKET')
  await s.edit(order, 'BRACKET', { name: 'Wider' })
  const copy = await s.on(order, 'BRACKET')
  const builds = await prepared(bracket, s.item('SCREW').id)
  const uses = await prepared(s.item('SCREW').id, bracket)
  await testDb.db.insert(workInstructionPartAttachments).values(
    [builds, uses].map(({ workInstructionId }) => ({
      workInstructionId,
      partId: copy,
      createdBy: s.user.id,
    })),
  )

  await s.release(order)

  const released = await s.onMain('BRACKET')
  expect(await recorded(builds)).toMatchObject({
    output: [released],
    alsoFor: [s.item('SCREW').id],
  })
  expect(await recorded(uses)).toMatchObject({
    output: [s.item('SCREW').id],
    alsoFor: [released],
  })
})

it('a traveler names the released version of the instruction it was made from', async () => {
  // Where the lifecycle of an instruction says that change orders release it
  const [bracket, screw] = [s.item('BRACKET').id, s.item('SCREW').id]
  const { workInstructionId: draft, workOrderId } = await prepared(
    bracket,
    screw,
  )
  const { workInstructionId: successor } = await prepared(bracket, screw)

  await testDb.db.transaction((tx) =>
    followDrafts(tx, {
      successors: new Map([[draft, successor]]),
      userId: s.user.id,
    }),
  )

  expect(
    await testDb.db
      .selectDistinct({ madeFrom: workOrderInstructions.workInstructionId })
      .from(workOrderInstructions)
      .where(eq(workOrderInstructions.workOrderId, workOrderId)),
  ).toEqual([{ madeFrom: successor }])
})

it('a manufacturing BOM is linked from the released versions, derived while they were open or before', async () => {
  const order = await s.order('First')
  await s.lock(order, 'SCREW')
  const { design } = await MbomService.createFromEbom(
    {
      sourceDesignId: s.designId,
      name: 'Bracket line',
      code: 'BRACKET-M',
      copyBomStructure: true,
      linkToSource: true,
      renumberItems: true,
    },
    s.user.id,
  )
  await s.lock(order, 'BRACKET')

  await s.release(order)

  const released = [await s.onMain('BRACKET'), await s.onMain('SCREW')]
  const links = await testDb.db
    .select({ from: itemRelationships.sourceId, to: items.usageOf })
    .from(items)
    .leftJoin(
      itemRelationships,
      and(
        eq(itemRelationships.targetId, items.id),
        eq(itemRelationships.relationshipType, EBOM_SOURCE_RELATIONSHIP),
        inArray(itemRelationships.sourceId, released),
      ),
    )
    .where(eq(items.designId, design.id))
  expect(links).toHaveLength(2)
  expect(links).toEqual(
    expect.arrayContaining(released.map((id) => ({ from: id, to: id }))),
  )
})

it('a unit built and an alert raised name the version that was released', async () => {
  const bracket = s.item('BRACKET').id
  const { workInstructionId } = await prepared(bracket, s.item('SCREW').id)
  const unit = await ItemService.create<PhysicalPart>(
    'PhysicalPart',
    {
      itemType: 'PhysicalPart',
      revision: '-',
      name: 'Bracket no. 1',
      instanceKind: 'unit',
      serialNumber: 'BR-1',
      partMasterId: s.item('BRACKET').masterId,
    },
    s.user.id,
  )
  await testDb.db
    .update(physicalParts)
    .set({ asBuiltItemId: bracket })
    .where(eq(physicalParts.itemId, unit.id!))
  await testDb.db.insert(workInstructionChangeAlerts).values({
    workInstructionId,
    partId: bracket,
    changeType: 'part_modified',
  })
  const order = await s.order('First')
  await s.lock(order, 'BRACKET')

  await s.release(order)

  const released = await s.onMain('BRACKET')
  expect(
    await testDb.db
      .select({ built: physicalParts.asBuiltItemId })
      .from(physicalParts)
      .where(eq(physicalParts.itemId, unit.id!)),
  ).toEqual([{ built: released }])
  const alerts = await testDb.db
    .select({ partId: workInstructionChangeAlerts.partId })
    .from(workInstructionChangeAlerts)
    .where(eq(workInstructionChangeAlerts.workInstructionId, workInstructionId))
  expect(new Set(alerts.map((alert) => alert.partId))).toEqual(
    new Set([released]),
  )
})
