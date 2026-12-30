// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Cascadia PLM LLC

/**
 * Cloning a design that holds work instructions.
 *
 * Gate 1. An instruction names the parts it is for in a table of its own, and
 * parts and files in its steps. Copied as they stand, the clone's instruction
 * would be one more for the part of the source design: on every new work order
 * for it, to be signed off before the order can be completed.
 *
 * Run: npx vitest run cascadia-manufacturing/src/jobs/node-handlers/design-clone.manufacturing.test.ts
 */

import { randomUUID } from 'node:crypto'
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
import type { JobContext } from '@/jobs/types'
import type { StepContent } from '@cascadia/commons/items/types/work-instruction-content'
import { StructureScenario } from '@/__tests__/fixtures/structure-scenario'
import { TestDatabase } from '@/__tests__/helpers/db'
import { itemRelationships, items, vaultFiles } from '@/db/schema'
import {
  workInstructionPartAttachments,
  workInstructionSteps,
} from '@/db/schema/manufacturing'
import { workOrderInstructions } from '@/db/schema/work-orders'
import { takeFirst } from '@/db/take-first'
import { cloneDesignHandler } from '@/handlers/design-clone'
import { seedWorkOrderLifecycle } from '@/manufacturing/testing/lifecycles'
import { DesignService } from '@/services/DesignService'
import { MbomService } from '@/services/MbomService'
import { WorkOrderInstructionService } from '@/services/WorkOrderInstructionService'
import { WorkOrderService } from '@/services/WorkOrderService'
import '@/items/registerItemTypes.server'

describe('cloneDesignHandler with work instructions', () => {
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
  })
  afterEach(async () => {
    await testDb.rollback()
  })

  /** The id of the clone of each item, by the name the source has it under. */
  async function clone(): Promise<{
    designId: string
    idOf: (name: string) => string
  }> {
    const quiet = () => Promise.resolve()
    const context: JobContext = {
      jobId: randomUUID(),
      attempt: 1,
      updateProgress: quiet,
      log: { debug: quiet, info: quiet, warn: quiet, error: quiet },
      signal: new AbortController().signal,
    }
    const { designId } = await cloneDesignHandler.execute(
      {
        sourceDesignId: s.designId,
        targetCode: `CLONE-${randomUUID().slice(0, 8).toUpperCase()}`,
        targetName: 'Clone',
        userId: s.user.id,
      },
      context,
    )
    const rows = await testDb.db
      .select({ id: items.id, name: items.name })
      .from(items)
      .where(eq(items.designId, designId))
    const ids = new Map(rows.map((row) => [row.name, row.id]))
    return { designId, idOf: (name) => ids.get(name)! }
  }

  const libraryDesign = () =>
    DesignService.create(
      {
        programId: s.programId,
        name: 'Library',
        code: `LIB-${randomUUID().slice(0, 8).toUpperCase()}`,
        designType: 'Library',
      },
      s.user.id,
    )

  /** The parts an instruction is attached to. */
  const attached = (workInstructionId: string) =>
    testDb.db
      .select({
        partId: workInstructionPartAttachments.partId,
        isOutput: workInstructionPartAttachments.isOutput,
      })
      .from(workInstructionPartAttachments)
      .where(
        eq(workInstructionPartAttachments.workInstructionId, workInstructionId),
      )

  it('gives the clone instructions for its own parts, and the source none', async () => {
    const own = s.designId
    const library = await libraryDesign()
    s.designId = library.id
    await s.part('RIVET')
    s.designId = own
    for (const name of ['BRACKET', 'SCREW']) await s.part(name)
    const draft = s.item('BRACKET').id
    await s.make('WorkInstruction', 'FIT', { outputPartId: draft })
    const workInstructionId = s.item('FIT').id
    const picture = takeFirst(
      await testDb.db
        .insert(vaultFiles)
        .values({
          itemId: workInstructionId,
          fileName: 'fit.png',
          originalFileName: 'fit.png',
          fileSize: 1,
          mimeType: 'image/png',
          fileHash: 'fit',
          storagePath: `clone/${randomUUID()}`,
          uploadedBy: s.user.id,
        })
        .returning(),
    )
    const content = (part: string, fileId: string): StepContent => ({
      blocks: [
        { id: 'text', type: 'text', content: `<p>Part ${draft}</p>` },
        { id: 'weight', type: 'parametric', partId: part, label: 'Weight' },
        { id: 'picture', type: 'image', fileId },
        {
          id: 'rivet',
          type: 'parametric',
          partId: s.item('RIVET').id,
          label: 'Rivet',
        },
      ],
    })
    await testDb.db.insert(workInstructionSteps).values(
      ['Fit', 'Check'].map((title, orderIndex) => ({
        workInstructionId,
        orderIndex,
        title,
        content: content(draft, picture.id),
      })),
    )
    // The bracket is revised, and an instruction is attached to both versions
    const order = await s.order('First')
    await s.lock(order, 'BRACKET')
    await s.edit(order, 'BRACKET', { name: 'BRACKET', description: 'wider' })
    const copy = await s.on(order, 'BRACKET')
    await testDb.db.insert(workInstructionPartAttachments).values(
      [copy, s.item('SCREW').id, s.item('RIVET').id].map((partId) => ({
        workInstructionId,
        partId,
        createdBy: s.user.id,
      })),
    )

    const { idOf } = await clone()

    const inClone = await attached(idOf('FIT'))
    expect(inClone).toHaveLength(2)
    expect(inClone).toEqual(
      expect.arrayContaining([
        { partId: idOf('BRACKET'), isOutput: true },
        { partId: idOf('SCREW'), isOutput: false },
      ]),
    )
    expect(await attached(workInstructionId)).toHaveLength(4)

    const steps = await testDb.db
      .select({ content: workInstructionSteps.content })
      .from(workInstructionSteps)
      .where(eq(workInstructionSteps.workInstructionId, idOf('FIT')))
    const [cloned] = await testDb.db
      .select({ id: vaultFiles.id })
      .from(vaultFiles)
      .where(eq(vaultFiles.itemId, idOf('FIT')))
    expect(steps).toHaveLength(2)
    for (const step of steps) {
      expect(step.content).toEqual(content(idOf('BRACKET'), cloned!.id))
    }

    // What it comes to on the floor
    for (const [part, instruction] of [
      [draft, workInstructionId],
      [idOf('BRACKET'), idOf('FIT')],
    ] as const) {
      const workOrder = await WorkOrderService.create(
        { quantity: 1, partId: part, assignedTo: [] } as never,
        s.user.id,
      )
      await WorkOrderInstructionService.populate(workOrder.id, s.user.id)
      expect(
        await testDb.db
          .select({ from: workOrderInstructions.workInstructionId })
          .from(workOrderInstructions)
          .where(eq(workOrderInstructions.workOrderId, workOrder.id)),
      ).toEqual([{ from: instruction }])
    }
  })

  it('gives the clone no instruction for a part that has it only on a change order or in another design', async () => {
    for (const name of ['BRACKET', 'PIN', 'PUMP']) await s.part(name)
    await s.make('WorkInstruction', 'FIT', {
      outputPartId: s.item('BRACKET').id,
    })
    const order = await s.order('First')
    for (const name of ['PIN', 'PUMP']) await s.lock(order, name)
    const attach = (partId: string) =>
      testDb.db.insert(workInstructionPartAttachments).values({
        workInstructionId: s.item('FIT').id,
        partId,
        createdBy: s.user.id,
      })
    for (const name of ['PIN', 'PUMP']) await attach(await s.on(order, name))
    const library = await libraryDesign()
    await testDb.db
      .update(items)
      .set({ designId: library.id })
      .where(eq(items.id, s.item('PUMP').id))
    await attach(s.item('PUMP').id)

    const { idOf } = await clone()

    expect(await attached(idOf('FIT'))).toEqual([
      { partId: idOf('BRACKET'), isOutput: true },
    ])
  })

  it('names what an instruction builds once, whichever versions of it are attached', async () => {
    for (const name of ['BRACKET', 'PIN']) await s.part(name)
    await s.releaseAll()
    const first = await s.onMain('BRACKET')
    const order = await s.order('Second')
    await s.lock(order, 'BRACKET')
    await s.edit(order, 'BRACKET', { description: 'wider' })
    await s.release(order)
    const second = await s.onMain('BRACKET')
    expect(second).not.toBe(first)
    // One builds each of the two and is attached to the other as well, since
    // the database gives them in an order of its own
    const fits = [
      ['FIT FIRST', first, second],
      ['FIT SECOND', second, first],
    ] as const
    for (const [name, built, other] of fits) {
      await s.make('WorkInstruction', name, { outputPartId: built })
      await testDb.db.insert(workInstructionPartAttachments).values({
        workInstructionId: s.item(name).id,
        partId: other,
        createdBy: s.user.id,
      })
    }
    // This one builds what a change order is about to make of the pin
    const next = await s.order('Third')
    await s.lock(next, 'PIN')
    await s.make('WorkInstruction', 'TURN', {
      outputPartId: await s.on(next, 'PIN'),
    })

    const { idOf } = await clone()

    for (const [instruction, part] of [
      ...fits.map(([name]) => [name, 'BRACKET']),
      ['TURN', 'PIN'],
    ] as Array<[string, string]>) {
      expect(await attached(idOf(instruction))).toEqual([
        { partId: idOf(part), isOutput: true },
      ])
    }
  })

  it('does not say that the source’s manufacturing BOM was made from the clone', async () => {
    for (const name of ['BRACKET', 'SCREW']) await s.part(name)
    await s.addOnMain('BRACKET', { to: 'SCREW', quantity: '2' })
    await MbomService.createFromEbom(
      {
        sourceDesignId: s.designId,
        name: 'Bracket line',
        code: `M-${randomUUID().slice(0, 8).toUpperCase()}`,
        copyBomStructure: true,
        linkToSource: true,
        renumberItems: true,
      },
      s.user.id,
    )

    const { designId, idOf } = await clone()

    expect(
      await testDb.db
        .select({
          from: itemRelationships.sourceId,
          to: itemRelationships.targetId,
          type: itemRelationships.relationshipType,
        })
        .from(itemRelationships)
        .innerJoin(items, eq(items.id, itemRelationships.sourceId))
        .where(eq(items.designId, designId)),
    ).toEqual([{ from: idOf('BRACKET'), to: idOf('SCREW'), type: 'BOM' }])
  })
})
