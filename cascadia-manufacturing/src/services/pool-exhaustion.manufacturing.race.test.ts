// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Cascadia PLM LLC

/**
 * More simultaneous writers than database connections: the shop floor
 *
 * The rule and the reasons are in core's
 * `cascadia-api/src/db/pool-exhaustion.race.test.ts`: code that holds a
 * database connection never waits for a second one. A shift change is this
 * module's version of the moment it matters — every station opens, completes
 * or signs off a run within the same second.
 *
 * Run: npx vitest run cascadia-manufacturing/src/services/pool-exhaustion.manufacturing.race.test.ts
 */

import { randomUUID } from 'node:crypto'
import { beforeAll, expect } from 'vitest'
import { and, eq } from 'drizzle-orm'
import type { SeededScope } from '@/__tests__/helpers/concurrent-db'
import {
  createAssembly,
  createPart,
  unique,
} from '@/__tests__/fixtures/pool-scenarios'
import {
  SmallPoolDatabase,
  describePoolScenarios,
  series,
} from '@/__tests__/helpers/small-pool'
import { items } from '@/db/schema'
import { ItemService } from '@/items/services/ItemService'
import { seedWorkOrderLifecycle } from '@/manufacturing/testing/lifecycles'
import { InstructionExecutionService } from '@/services/InstructionExecutionService'
import { MbomService } from '@/services/MbomService'
import { WorkInstructionContentService } from '@/services/WorkInstructionContentService'
import { WorkOrderInstructionService } from '@/services/WorkOrderInstructionService'
import { WorkOrderMaterialService } from '@/services/WorkOrderMaterialService'
import { WorkOrderService } from '@/services/WorkOrderService'

// Import to register item types
import '@/items/registerItemTypes.server'

const pool = new SmallPoolDatabase()

/** A procedure of one step for the part it builds. */
async function createInstruction(scope: SeededScope, outputPartId: string) {
  const instruction = (await ItemService.create(
    'WorkInstruction',
    {
      itemType: 'WorkInstruction',
      designId: scope.designId,
      name: `Procedure ${unique()}`,
      outputPartId,
    } as never,
    scope.user.id,
  )) as { id: string }
  return instruction.id
}

const ONE_STEP = {
  operations: [
    { title: 'Assemble', steps: [{ title: 'Torque the bolts', blocks: [] }] },
  ],
  handledPartIds: [],
}

async function createWorkOrder(
  scope: SeededScope,
  partId: string,
  requiresSignOff = false,
) {
  const workOrder = await WorkOrderService.create(
    { quantity: 1, requiresSignOff, partId, assignedTo: [] } as never,
    scope.user.id,
  )
  return workOrder.id
}

/** A work order with a traveler of `lineCount` lines. */
async function createTraveler(
  scope: SeededScope,
  { lineCount = 1, requiresSignOff = false } = {},
) {
  const part = await createPart(scope)
  const workInstructionId = await createInstruction(scope, part.id)
  await WorkInstructionContentService.writeAuthored(
    workInstructionId,
    ONE_STEP,
    scope.user.id,
  )
  const workOrderId = await createWorkOrder(scope, part.id, requiresSignOff)
  const lines = await series(lineCount, () =>
    WorkOrderInstructionService.instantiate(
      workOrderId,
      { workInstructionId },
      scope.user.id,
    ),
  )
  return { workOrderId, workInstructionId, lineIds: lines.map(({ id }) => id) }
}

/** A run of a traveler's first line, open. */
async function startRun(scope: SeededScope, requiresSignOff = false) {
  const { lineIds } = await createTraveler(scope, { requiresSignOff })
  const { execution } = await InstructionExecutionService.start(
    lineIds[0]!,
    scope.user.id,
  )
  return execution.id
}

describePoolScenarios(pool, [
  {
    operation: 'deriving a manufacturing BOM',
    arrange: async (scope, callers) => {
      await createAssembly(scope)
      return Array.from({ length: callers }, () => async () => {
        const { design, itemsCopied } = await MbomService.createFromEbom(
          {
            sourceDesignId: scope.designId,
            name: 'Derived',
            code: `PXM-${unique()}`,
            copyBomStructure: true,
            linkToSource: true,
            renumberItems: true,
          },
          scope.user.id,
        )
        pool.trackDesign(design.id)
        expect(itemsCopied).toBe(2)
      })
    },
  },
  {
    operation: 'writing the content of a work instruction',
    arrange: async (scope, callers) => {
      const part = await createPart(scope)
      const instructionIds = await series(callers, () =>
        createInstruction(scope, part.id),
      )
      return instructionIds.map(
        (id) => () =>
          WorkInstructionContentService.writeAuthored(
            id,
            ONE_STEP,
            scope.user.id,
          ),
      )
    },
  },
  {
    operation: 'creating a work order',
    arrange: async (scope, callers) => {
      const part = await createPart(scope)
      return Array.from(
        { length: callers },
        () => () => createWorkOrder(scope, part.id),
      )
    },
  },
  {
    operation: 'putting an instruction on a traveler',
    arrange: async (scope, callers) => {
      const travelers = await series(callers, () => createTraveler(scope))
      return travelers.map(
        ({ workOrderId, workInstructionId }) =>
          () =>
            WorkOrderInstructionService.instantiate(
              workOrderId,
              { workInstructionId },
              scope.user.id,
            ),
      )
    },
  },
  {
    operation: 'rearranging a traveler',
    arrange: async (scope, callers) => {
      const travelers = await series(callers, () =>
        createTraveler(scope, { lineCount: 2 }),
      )
      return travelers.map(({ workOrderId, lineIds }) => async () => {
        await WorkOrderInstructionService.reorder(
          workOrderId,
          [...lineIds].reverse().map((id, orderIndex) => ({ id, orderIndex })),
        )
        await WorkOrderInstructionService.refreshSnapshot(
          workOrderId,
          lineIds[0]!,
        )
      })
    },
  },
  {
    operation: 'starting the first run of a work order',
    arrange: async (scope, callers) => {
      const travelers = await series(callers, () => createTraveler(scope))
      return travelers.map(
        ({ lineIds }) =>
          () =>
            InstructionExecutionService.start(lineIds[0]!, scope.user.id),
      )
    },
  },
  {
    operation: 'completing a run',
    arrange: async (scope, callers) => {
      const runs = await series(callers, () => startRun(scope))
      return runs.map(
        (id) => () => InstructionExecutionService.complete(id, scope.user.id),
      )
    },
  },
  {
    operation: 'signing off a run',
    arrange: async (scope, callers) => {
      const runs = await series(callers, () => startRun(scope, true))
      for (const id of runs) {
        await InstructionExecutionService.complete(id, scope.user.id)
      }
      return runs.map(
        (id) => () =>
          InstructionExecutionService.submitSignOff(
            id,
            scope.user.id,
            'approved',
          ),
      )
    },
  },
  {
    operation: 'recording a serialized unit as used, and taking it back',
    arrange: async (scope, callers) => {
      const built = await createPart(scope)
      const used = await createPart(scope, { trackingMode: 'serial' })
      const workOrderIds = await series(callers, () =>
        createWorkOrder(scope, built.id),
      )
      return workOrderIds.map((workOrderId) => async () => {
        const [line] = await WorkOrderMaterialService.consume(
          workOrderId,
          { partMasterId: used.masterId, serialNumber: randomUUID() },
          scope.user.id,
        )
        await WorkOrderMaterialService.remove(
          workOrderId,
          line!.edgeId,
          scope.user.id,
        )
      })
    },
  },
  {
    operation: 'recording a quantity of material as used',
    arrange: async (scope, callers) => {
      const built = await createPart(scope)
      const used = await createPart(scope)
      const workOrderIds = await series(callers, () =>
        createWorkOrder(scope, built.id),
      )
      return workOrderIds.map(
        (workOrderId) => () =>
          WorkOrderMaterialService.consume(
            workOrderId,
            { partMasterId: used.masterId, quantity: 3 },
            scope.user.id,
          ),
      )
    },
  },
  {
    operation: 'recording a unit as built',
    arrange: async (scope, callers) => {
      const built = await createPart(scope, { trackingMode: 'serial' })
      const workOrderIds = await series(callers, () =>
        createWorkOrder(scope, built.id),
      )
      return workOrderIds.map(
        (workOrderId) => () =>
          WorkOrderMaterialService.produce(
            workOrderId,
            [randomUUID()],
            scope.user.id,
          ),
      )
    },
    expectStored: async (scope, callers) => {
      const units = await pool.db
        .select({ id: items.id })
        .from(items)
        .where(
          and(
            eq(items.createdBy, scope.user.id),
            eq(items.itemType, 'PhysicalPart'),
          ),
        )
      expect(units).toHaveLength(callers)
    },
  },
])

// After the harness's own, which opens the pool. Starting a run moves the
// order along its lifecycle, which the test database does not come with.
beforeAll(async () => {
  await seedWorkOrderLifecycle(pool.db)
})
