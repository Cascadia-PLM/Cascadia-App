// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Cascadia PLM LLC

/**
 * AI/MCP write tools — program isolation (ISO-6)
 *
 * Security gate. `create_item`, `create_relationship` and
 * `transition_item_state` reached the services with only the wrapper's
 * type-level RBAC in front of them, and none of the three services draws the
 * boundary itself: `ItemService.create` has no design gate (unlike `update`
 * and `delete`), `ItemService.addRelationship` writes the edge
 * unconditionally, and `LifecycleInstanceService.transitionFreeItem` validates the
 * lifecycle but no program. So a chatbot user or an MCP agent holding ordinary
 * `parts` grants could plant an item in another program's design, hang two of
 * its parts together, or drive its items through their states — knowing only a
 * design code or an item id.
 *
 * Member and outsider hold the *same* role and differ only in program
 * membership, so a refusal here can come from nowhere but the instance-level
 * gate. The outsider owns a program of their own, so they are an ordinary user
 * rather than a user with nothing to reach.
 *
 * These tools answer in an envelope rather than throwing: the impl-level
 * try/catch turns the thrown `PermissionDeniedError` into
 * `{ success: false, error }`, which is the shape both surfaces hand to the
 * model. What is pinned here is therefore structural rather than a message —
 * no preview, no confirmation token minted, and nothing written — plus the
 * member's success through the same two-step flow, which is what shows the
 * refusal is about reach rather than about RBAC or arguments.
 *
 * The "no token" assertions are the load-bearing ones: the gates sit above
 * `consumeConfirmation` deliberately, because the preview echoes the design's
 * name, the two item numbers and the current state back to the caller. A gate
 * on execution alone would still disclose the target.
 *
 * Run: npx vitest run cascadia-api/src/ai/tools/write-handlers.permissions.test.ts
 */

import { randomUUID } from 'node:crypto'
import { eq } from 'drizzle-orm'
import {
  afterAll,
  afterEach,
  beforeAll,
  beforeEach,
  describe,
  expect,
  it,
} from 'vitest'
import type { ToolContext } from '@/ai/tools/permission-wrapper'
import type { TestUser } from '@/__tests__/fixtures/users'
import type { Part } from '@cascadia/commons/items/types/part'
import type { WorkInstruction } from '@/items/types/work-instruction'
import { toolRegistry } from '@/ai/tools/registry'
import {
  createItemHandler,
  createRelationshipHandler,
  transitionItemStateHandler,
} from '@/ai/tools/write-handlers'
import { TestDatabase } from '@/__tests__/helpers/db'
import {
  assignRoleToUser,
  createCustomTestRole,
  insertTestRole,
  insertTestUser,
} from '@/__tests__/fixtures/users'
import { ItemService } from '@/items/services/ItemService'
import { DesignService } from '@/services/DesignService'
import { ProgramService } from '@/services/ProgramService'
import { permissionService } from '@/auth/permission-service'
import { itemRelationships, items } from '@/db/schema/items'

// Import to register item types
import '@/items/registerItemTypes.server'

/** The fields of the write tools' response envelope these tests assert on. */
interface WriteEnvelope {
  requiresConfirmation: boolean
  confirmationToken?: string
  success?: boolean
  error?: string
}

describe('AI write tools — program isolation on a Free item in a design', () => {
  const testDb = new TestDatabase()

  let member: TestUser
  let outsider: TestUser
  let designId: string
  let assemblyId: string
  let componentId: string
  let instructionId: string

  beforeAll(async () => {
    await testDb.setup()
  })

  afterAll(async () => {
    await testDb.teardown()
  })

  beforeEach(async () => {
    await testDb.beginTransaction()
    permissionService.clearCache()

    // One role, both users, and pointedly no `programs:manage` — that is the
    // cross-program bypass. It grants everything the three tools ask for at
    // the type level, `work_instructions:update` included: that is what
    // `transition_item_state` charges for the work instruction below, since
    // AI2-4 made the tuple follow the target's own type. Granting it is what
    // stops the wrapper from being the thing that refuses.
    const engineerRole = await insertTestRole(
      testDb.db,
      createCustomTestRole(`AI Write Engineer ${randomUUID().slice(0, 8)}`, {
        parts: ['create', 'read', 'update'],
        designs: ['create', 'read'],
        change_orders: ['create', 'read', 'update'],
        work_instructions: ['create', 'read', 'update'],
      }),
    )

    member = await insertTestUser(testDb.db)
    outsider = await insertTestUser(testDb.db)
    await assignRoleToUser(testDb.db, member.id, engineerRole.id)
    await assignRoleToUser(testDb.db, outsider.id, engineerRole.id)
    permissionService.clearCache()

    const program = await ProgramService.create(
      {
        name: 'AI Write Program',
        code: `AIW-${Date.now()}-${randomUUID().slice(0, 4).toUpperCase()}`,
      },
      member.id,
    )
    const design = await DesignService.create(
      {
        programId: program.id,
        name: 'AI Write Design',
        code: `AIWD-${Date.now()}-${randomUUID().slice(0, 4).toUpperCase()}`,
        designType: 'Engineering',
      },
      member.id,
    )
    designId = design.id

    // The outsider is a normal user with a program of their own.
    await ProgramService.create(
      {
        name: 'AI Write Outsider Program',
        code: `AIWO-${Date.now()}-${randomUUID().slice(0, 4).toUpperCase()}`,
      },
      outsider.id,
    )

    const assembly = await ItemService.create<Part>(
      'Part',
      {
        itemType: 'Part',
        designId,
        name: 'Confidential Assembly',
        partType: 'Manufacture',
      },
      member.id,
    )
    const component = await ItemService.create<Part>(
      'Part',
      {
        itemType: 'Part',
        designId,
        name: 'Confidential Component',
        partType: 'Manufacture',
      },
      member.id,
    )
    assemblyId = assembly.id!
    componentId = component.id!

    // A Free-lifecycle item that carries a design: the arm of
    // `transition_item_state` that nothing downstream re-gates. (The
    // ChangeOrder arm is re-gated by `executeWorkflowTransition`.)
    const instruction = await ItemService.create<WorkInstruction>(
      'WorkInstruction',
      {
        itemType: 'WorkInstruction',
        designId,
        name: 'Confidential Procedure',
        outputPartId: assemblyId,
      },
      member.id,
    )
    instructionId = instruction.id!
  })

  afterEach(async () => {
    await testDb.rollback()
  })

  const ctx = (
    user: TestUser,
    extra: Partial<ToolContext> = {},
  ): ToolContext => ({ userId: user.id, ...extra })

  /** Every item currently in the member's design. */
  async function itemsInDesign(): Promise<number> {
    const rows = await testDb.db
      .select({ id: items.id })
      .from(items)
      .where(eq(items.designId, designId))
    return rows.length
  }

  /** Every edge currently hanging off the member's assembly. */
  async function edgesFromAssembly(): Promise<number> {
    const rows = await testDb.db
      .select({ id: itemRelationships.id })
      .from(itemRelationships)
      .where(eq(itemRelationships.sourceId, assemblyId))
    return rows.length
  }

  /** The work instruction's stored lifecycle state. */
  async function instructionState(): Promise<string> {
    const rows = await testDb.db
      .select({ state: items.state })
      .from(items)
      .where(eq(items.id, instructionId))
    const row = rows.at(0)
    expect(row).toBeDefined()
    return row!.state
  }

  function expectRefused(response: WriteEnvelope, label: string): void {
    expect(response.success, label).toBe(false)
    expect(response.error, label).toBeTruthy()
    // Refused at the preview step: no token was minted, so the caller cannot
    // even take the second step, and nothing about the target came back.
    expect(response.confirmationToken, label).toBeUndefined()
    expect(response.requiresConfirmation, label).toBe(false)
  }

  function expectPreview(response: WriteEnvelope, label: string): string {
    expect(response.requiresConfirmation, label).toBe(true)
    expect(typeof response.confirmationToken, label).toBe('string')
    return response.confirmationToken!
  }

  it("refuses an outsider transition_item_state on the member's item", async () => {
    const before = await instructionState()

    const response = await transitionItemStateHandler(
      { itemId: instructionId, targetState: 'In Review' },
      ctx(outsider),
    )
    expectRefused(response, 'transition_item_state')

    expect(await instructionState()).toBe(before)
  })

  it('serves the member all three, through the two-step flow', async () => {
    const itemsBefore = await itemsInDesign()
    const edgesBefore = await edgesFromAssembly()
    const stateBefore = await instructionState()

    const createInput = {
      itemType: 'Part',
      name: 'Legitimate Part',
      designId,
    }
    const createToken = expectPreview(
      await createItemHandler(createInput, ctx(member)),
      'create_item preview',
    )
    const created = await createItemHandler(
      { ...createInput, confirmationToken: createToken },
      ctx(member),
    )
    expect(created.success, 'create_item').toBe(true)

    const relationshipInput = {
      sourceItemId: assemblyId,
      targetItemId: componentId,
      relationshipType: 'BOM' as const,
      quantity: 2,
    }
    const relationshipToken = expectPreview(
      await createRelationshipHandler(relationshipInput, ctx(member)),
      'create_relationship preview',
    )
    const related = await createRelationshipHandler(
      { ...relationshipInput, confirmationToken: relationshipToken },
      ctx(member),
    )
    expect(related.success, 'create_relationship').toBe(true)

    const transitionInput = {
      itemId: instructionId,
      targetState: 'In Review',
    }
    const transitionToken = expectPreview(
      await transitionItemStateHandler(transitionInput, ctx(member)),
      'transition_item_state preview',
    )
    const transitioned = await transitionItemStateHandler(
      { ...transitionInput, confirmationToken: transitionToken },
      ctx(member),
    )
    expect(transitioned.success, 'transition_item_state').toBe(true)

    // The mirror of the three refusal invariants: for the member, each write
    // actually lands.
    expect(await itemsInDesign()).toBe(itemsBefore + 1)
    expect(await edgesFromAssembly()).toBe(edgesBefore + 1)
    expect(await instructionState()).not.toBe(stateBefore)
  })

  it('refuses over MCP too, with a scoped key', async () => {
    // The registry documents the handlers as the enforcement point. Driving
    // `invoke` with a full keyScope shows the gate is not something the chat
    // surface adds on top of them.
    const context = ctx(outsider, {
      keyScope: {
        parts: ['create', 'read', 'update'],
        // The work instruction's own resource, for the reason above.
        work_instructions: ['update'],
      },
    })

    const calls = [
      ['create_item', { itemType: 'Part', name: 'Planted Part', designId }],
      [
        'create_relationship',
        {
          sourceItemId: assemblyId,
          targetItemId: componentId,
          relationshipType: 'BOM',
        },
      ],
      [
        'transition_item_state',
        { itemId: instructionId, targetState: 'In Review' },
      ],
    ] as const

    const itemsBefore = await itemsInDesign()
    const edgesBefore = await edgesFromAssembly()
    const stateBefore = await instructionState()

    for (const [name, input] of calls) {
      const entry = toolRegistry.find((e) => e.name === name)
      expect(entry, name).toBeDefined()
      expectRefused(
        (await entry!.invoke(input, context)) as WriteEnvelope,
        name,
      )
    }

    expect(await itemsInDesign()).toBe(itemsBefore)
    expect(await edgesFromAssembly()).toBe(edgesBefore)
    expect(await instructionState()).toBe(stateBefore)
  })
})
