// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Cascadia PLM LLC

/**
 * Writing a work instruction's content while its change order closes
 *
 * Data-integrity gate. Operations, steps and attached parts hang on the
 * version of the instruction. Once a change order is submitted, the version
 * it holds is what its reviewers approve and what it releases, so a write that
 * was let in before and arrives after is refused, whichever content it writes.
 *
 * Run: npx vitest run cascadia-manufacturing/src/server/routes/work-instructions.held-content.race.test.ts
 */

import {
  afterAll,
  afterEach,
  beforeAll,
  beforeEach,
  describe,
  expect,
  it,
  vi,
} from 'vitest'
import { Hono } from 'hono'
import { asc, eq } from 'drizzle-orm'
import workInstructionRoutes from './work-instructions'
import type { BaseItem } from '@cascadia/commons/items/types/base'
import type { Part } from '@cascadia/commons/items/types/part'
import { SessionManager } from '@/auth/session'
import { ConcurrentTestDatabase } from '@/__tests__/helpers/concurrent-db'
import { ItemEditPolicy } from '@/items/services/ItemEditPolicy'
import { ItemService } from '@/items/services/ItemService'
import { changeOrderDesigns } from '@/db/schema'
import { BranchService } from '@/services/BranchService'
import { CheckoutService } from '@/services/CheckoutService'
import { ChangeOrderService } from '@/items/services/ChangeOrderService'
import {
  workInstructionOperations,
  workInstructionPartAttachments,
  workInstructionSteps,
} from '@/db/schema/manufacturing'
import '@/items/registerItemTypes.server'

/** What the instruction holds before anybody writes to it. */
interface Seeded {
  operations: Array<string>
  steps: Array<string>
  attached: string
  loose: string
}

describe('work instruction content while its change order closes', () => {
  const concurrent = new ConcurrentTestDatabase()
  const app = new Hono().route(
    '/api/v1/work-instructions',
    workInstructionRoutes,
  )

  let userId: string
  let cookie: string
  let designId: string
  let branchId: string
  let instructionId: string
  let seeded: Seeded

  beforeAll(() => {
    concurrent.setup()
  })

  afterAll(async () => {
    await concurrent.teardown()
  })

  beforeEach(async () => {
    const scope = await concurrent.seedScope('wi-content')
    userId = scope.user.id
    designId = scope.designId
    const { sessionToken } = await SessionManager.createSession(userId)
    cookie = `session=${sessionToken}`

    const [output, attached, loose] = [
      await part('Output'),
      await part('Attached'),
      await part('Loose'),
    ]
    const instruction = await ItemService.create<BaseItem>(
      'WorkInstruction',
      {
        itemType: 'WorkInstruction',
        designId,
        revision: 'A',
        name: 'Assemble',
        outputPartId: output,
      } as BaseItem,
      userId,
    )
    instructionId = await workingCopy(instruction)
    seeded = {
      operations: [
        await created('operations', { title: 'Prepare' }, 'operation'),
        await created('operations', { title: 'Join' }, 'operation'),
      ],
      steps: [
        await created('steps', { title: 'Clean' }, 'step'),
        await created('steps', { title: 'Screw' }, 'step'),
      ],
      attached,
      loose,
    }
    await created('parts', { partId: attached }, 'attachment')
  })

  afterEach(async () => {
    vi.restoreAllMocks()
    await concurrent.cleanup()
  })

  /** The instruction as a change order has it open, for its first edit. */
  async function workingCopy(instruction: BaseItem): Promise<string> {
    const changeOrder = await ChangeOrderService.create(
      { revision: 'A', changeType: 'ECO', name: 'Change the instruction' },
      [designId],
      userId,
    )
    const [link] = await concurrent.db
      .select({ branchId: changeOrderDesigns.branchId })
      .from(changeOrderDesigns)
      .where(eq(changeOrderDesigns.changeOrderId, changeOrder.id!))
    branchId = link!.branchId!
    await CheckoutService.checkout(
      { branchId, itemMasterId: instruction.masterId! },
      userId,
    )
    const { item } = await CheckoutService.saveChanges(
      {
        branchId,
        itemId: instruction.id!,
        changes: { name: 'Assemble, changed' },
        commitMessage: 'Change the instruction',
      },
      userId,
    )
    return item.id
  }

  async function part(name: string): Promise<string> {
    const { id } = await ItemService.create<Part>(
      'Part',
      { itemType: 'Part', designId, name, partType: 'Manufacture' },
      userId,
    )
    return id!
  }

  const send = (method: string, path: string, body: unknown) =>
    app.request(`/api/v1/work-instructions/${instructionId}/${path}`, {
      method,
      headers: { 'Content-Type': 'application/json', Cookie: cookie },
      body: JSON.stringify(body),
    })

  async function created(path: string, body: unknown, key: string) {
    const response = await send('POST', path, body)
    expect(response.status).toBe(201)
    const { data } = (await response.json()) as {
      data: Record<string, { id: string }>
    }
    return data[key]!.id
  }

  async function contentNow() {
    const operations = await concurrent.db
      .select({
        id: workInstructionOperations.id,
        title: workInstructionOperations.title,
        orderIndex: workInstructionOperations.orderIndex,
      })
      .from(workInstructionOperations)
      .where(eq(workInstructionOperations.workInstructionId, instructionId))
      .orderBy(asc(workInstructionOperations.id))
    const steps = await concurrent.db
      .select({
        id: workInstructionSteps.id,
        title: workInstructionSteps.title,
        orderIndex: workInstructionSteps.orderIndex,
      })
      .from(workInstructionSteps)
      .where(eq(workInstructionSteps.workInstructionId, instructionId))
      .orderBy(asc(workInstructionSteps.id))
    const parts = await concurrent.db
      .select({
        partId: workInstructionPartAttachments.partId,
        isOutput: workInstructionPartAttachments.isOutput,
        inheritToMBOM: workInstructionPartAttachments.inheritToMBOM,
      })
      .from(workInstructionPartAttachments)
      .where(
        eq(workInstructionPartAttachments.workInstructionId, instructionId),
      )
      .orderBy(asc(workInstructionPartAttachments.partId))
    return { operations, steps, parts }
  }

  const swapped = (ids: Array<string>) =>
    ids.map((id, index) => ({ id, orderIndex: ids.length - 1 - index }))

  const WRITES: Array<
    [string, (at: Seeded) => [method: string, path: string, body: unknown]]
  > = [
    ['a new operation', () => ['POST', 'operations', { title: 'Late' }]],
    [
      'another order of operations',
      (at) => ['PUT', 'operations', { operations: swapped(at.operations) }],
    ],
    [
      'an operation',
      (at) => ['PUT', `operations/${at.operations[0]}`, { title: 'Late' }],
    ],
    [
      'an operation taken out',
      (at) => ['DELETE', `operations/${at.operations[0]}`, {}],
    ],
    ['a new step', () => ['POST', 'steps', { title: 'Late', orderIndex: 0 }]],
    [
      'another order of steps',
      (at) => ['PUT', 'steps', { steps: swapped(at.steps) }],
    ],
    ['a step', (at) => ['PUT', `steps/${at.steps[0]}`, { title: 'Late' }]],
    ['a step taken out', (at) => ['DELETE', `steps/${at.steps[0]}`, {}]],
    ['a new part', (at) => ['POST', 'parts', { partId: at.loose }]],
    [
      'a part',
      (at) => ['PATCH', 'parts', { partId: at.attached, inheritToMBOM: true }],
    ],
    [
      'another output part',
      (at) => ['PATCH', 'parts', { partId: at.attached, isOutput: true }],
    ],
    ['a part taken off', (at) => ['DELETE', 'parts', { partId: at.attached }]],
  ]

  it.each(WRITES)('refuses %s', async (_what, write) => {
    const before = await contentNow()

    const judge = ItemEditPolicy.requireContentEditable.bind(ItemEditPolicy)
    let submitted = false
    vi.spyOn(ItemEditPolicy, 'requireContentEditable').mockImplementation(
      async (...args) => {
        const verdict = await judge(...args)
        if (!submitted) {
          submitted = true
          await BranchService.lockBranch(branchId)
        }
        return verdict
      },
    )
    const response = await send(...write(seeded))

    expect(submitted).toBe(true)
    expect(response.status).toBe(409)
    expect(await contentNow()).toEqual(before)
  })
})
