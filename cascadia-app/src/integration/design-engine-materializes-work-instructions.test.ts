// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Cascadia PLM LLC

/**
 * A design session's drafted procedure becomes a work instruction
 *
 * Data-integrity gate, and one that exists only where two modules meet. The
 * design engine drafts a procedure and creates its item through `ItemService`;
 * the operations, steps and handled parts live in Manufacturing's tables,
 * which the design engine does not import. It asks for a writer through a
 * registry and the composition root hands it Manufacturing's. This suite
 * makes the same join and holds the result to it: the item, its content in
 * order, and — because a resumed run reaches the writer a second time — the
 * content written exactly once.
 *
 * The design engine's own suite pins the other half: with no writer, no work
 * instruction is created at all.
 *
 * Run: npx vitest run cascadia-app/src/integration/design-engine-materializes-work-instructions.test.ts
 */

import { asc, eq } from 'drizzle-orm'
import {
  afterAll,
  afterEach,
  beforeAll,
  beforeEach,
  describe,
  expect,
  it,
} from 'vitest'
import type { MaterializationActor } from '@/design-engine/materialize-access'
import type { BomDraft, DesignArtifacts } from '@/design-engine/types'
import type { WorkInstructionDraft } from '@/design-engine/multidomain-types'
import type { TestUser } from '@/__tests__/fixtures/users'
import { MaterializationService } from '@/design-engine/materialize'
import { DesignSessionService } from '@/design-engine/session-service'
import { registerInstructionContentWriter } from '@/design-engine/work-instructions/content-writer'
import { WorkInstructionContentService } from '@/services/WorkInstructionContentService'
import { TestDatabase } from '@/__tests__/helpers/db'
import { insertTestUserWithRole } from '@/__tests__/fixtures/users'
import { seedStandardPartLifecycle } from '@/__tests__/fixtures/lifecycles'
import { programMembers, programs } from '@/db/schema'
import {
  workInstructionOperations,
  workInstructionPartAttachments,
  workInstructionSteps,
  workInstructions,
} from '@/db/schema/manufacturing'

// Import to register item types
import '@/items/registerItemTypes.server'

// What `registerModules()` does in a deployment that runs Manufacturing. The
// suite's setup attaches data layers only, so the join is made here.
registerInstructionContentWriter((id, content, userId) =>
  WorkInstructionContentService.writeAuthored(id, content, userId),
)

const INSTRUCTION: WorkInstructionDraft = {
  id: 'wi-asm-1',
  kind: 'assembly',
  outputTempId: 'asm-1',
  name: 'Assemble the bracket',
  description: 'Fasten the base plate.',
  estimatedTimeMin: 10,
  difficulty: 'Easy',
  // No placed instances: the steps carry text and checks only, which is
  // enough to tell written content from none.
  instances: [],
  steps: [
    {
      id: 's1',
      operation: 'Prepare',
      title: 'Lay out the base plate',
      text: 'Set the base plate on the bench.',
      adds: [],
      consumes: [],
      tools: [],
      checks: [],
    },
    {
      id: 's2',
      operation: 'Fasten',
      title: 'Drive the screws',
      text: 'Drive the four screws.',
      adds: [],
      consumes: [{ tempId: 'part-2', name: 'M4 Screw', quantity: 4 }],
      tools: ['Hex driver'],
      checks: [{ label: 'Screws seated', kind: 'checkbox' }],
    },
    {
      id: 's3',
      operation: 'Fasten',
      title: 'Check the torque',
      text: 'Torque each screw.',
      adds: [],
      consumes: [],
      tools: [],
      checks: [{ label: 'Torque (Nm)', kind: 'numeric', min: 1, max: 2 }],
    },
  ],
  status: 'drafted',
}

function buildArtifacts(): DesignArtifacts {
  const bom: BomDraft = {
    rootAssembly: {
      tempId: 'asm-1',
      name: 'Bracket Assembly',
      isNew: true,
      quantity: 1,
      partType: 'Manufacture',
      children: [
        {
          tempId: 'part-1',
          name: 'Base Plate',
          isNew: true,
          quantity: 1,
          partType: 'Manufacture',
          children: [],
          requirementTempIds: [],
          rationale: 'Structural base',
          confidence: 0.9,
        },
        {
          tempId: 'part-2',
          name: 'M4 Screw',
          isNew: true,
          quantity: 4,
          partType: 'Purchase',
          children: [],
          requirementTempIds: [],
          rationale: 'Fastening',
          confidence: 0.95,
        },
      ],
      requirementTempIds: [],
      rationale: 'Top-level assembly',
      confidence: 0.9,
    },
    proposedParts: [],
    requirementsCoverage: {},
    uncoveredRequirements: [],
    validationIssues: [],
  }

  return {
    description: 'A bracket assembly for mounting sensors',
    requirements: [],
    bom,
    workInstructions: { instructions: [INSTRUCTION] },
    clarifications: [],
    userMessages: [],
  }
}

describe('materializing a drafted work instruction', () => {
  const testDb = new TestDatabase()
  let user: TestUser
  let actor: MaterializationActor
  let programId: string

  beforeAll(async () => {
    await testDb.setup()
    await seedStandardPartLifecycle(testDb.db)
  })

  afterAll(async () => {
    await testDb.teardown()
  })

  beforeEach(async () => {
    await testDb.beginTransaction()
    user = (await insertTestUserWithRole(testDb.db, 'Power User')).user
    actor = { userId: user.id, keyScope: null }
    const [program] = await testDb.db
      .insert(programs)
      .values({
        name: 'Sensor Platform',
        code: `PROG-${Date.now()}`,
        createdBy: user.id,
      })
      .returning()
    programId = program!.id
    await testDb.db.insert(programMembers).values({
      programId,
      userId: user.id,
      role: 'lead',
      canCreateEco: true,
      canManageDesigns: true,
    })
  })

  afterEach(async () => {
    await testDb.rollback()
  })

  it('creates the item on the part it builds, with its content in order, written once', async () => {
    const session = await DesignSessionService.create(user.id, {
      description: 'A bracket assembly for mounting sensors',
      programId,
    })
    const artifacts = buildArtifacts()
    await DesignSessionService.updateArtifacts(session.id, artifacts)

    const result = await MaterializationService.execute(
      { ...session, artifacts },
      actor,
    )

    expect(result.workInstructions).toEqual({ created: 1, failed: [] })
    const created = result.createdItems.filter(
      (item) => item.itemType === 'WorkInstruction',
    )
    expect(created).toHaveLength(1)
    const instructionId = created[0]!.itemId
    const idOf = (tempId: string) =>
      result.createdItems.find((item) => item.tempId === tempId)?.itemId

    const [row] = await testDb.db
      .select()
      .from(workInstructions)
      .where(eq(workInstructions.itemId, instructionId))
    expect(row).toBeDefined()

    // Consecutive steps of one operation share it, and the order is the
    // draft's.
    const operations = await testDb.db
      .select()
      .from(workInstructionOperations)
      .where(eq(workInstructionOperations.workInstructionId, instructionId))
      .orderBy(asc(workInstructionOperations.orderIndex))
    expect(operations.map((o) => o.title)).toEqual(['Prepare', 'Fasten'])

    const readSteps = () =>
      testDb.db
        .select()
        .from(workInstructionSteps)
        .where(eq(workInstructionSteps.workInstructionId, instructionId))
        .orderBy(asc(workInstructionSteps.orderIndex))
    const steps = await readSteps()
    expect(steps.map((s) => s.title)).toEqual([
      'Lay out the base plate',
      'Drive the screws',
      'Check the torque',
    ])
    expect(steps.map((s) => s.operationId)).toEqual([
      operations[0]!.id,
      operations[1]!.id,
      operations[1]!.id,
    ])

    // The instruction builds the assembly node it was drafted for, and the
    // part a step uses is attached beside it, so a change to either raises an
    // alert on the instruction.
    const attachments = await testDb.db
      .select()
      .from(workInstructionPartAttachments)
      .where(
        eq(workInstructionPartAttachments.workInstructionId, instructionId),
      )
    expect(attachments.filter((a) => a.isOutput).map((a) => a.partId)).toEqual([
      idOf('asm-1'),
    ])
    expect(attachments.filter((a) => !a.isOutput).map((a) => a.partId)).toEqual(
      [idOf('part-2')],
    )

    // A resumed run reaches the writer again for an instruction that already
    // has its content. Nothing may be written twice.
    await WorkInstructionContentService.writeAuthored(
      instructionId,
      {
        operations: [
          { title: 'Again', steps: [{ title: 'Again', blocks: [] }] },
        ],
        handledPartIds: [],
      },
      user.id,
    )
    expect((await readSteps()).map((s) => s.id)).toEqual(steps.map((s) => s.id))
  })
})
