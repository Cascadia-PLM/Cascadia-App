// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Cascadia PLM LLC

/**
 * Re-pointing a work instruction's output part while somebody else works on it
 *
 * Data-integrity gate. An output part of another design takes the instruction
 * there, unless a branch tracks it or somebody else has it checked out. Both
 * can become true after the request has been let in and before it writes, so
 * both are asked again behind the locks the write is made under.
 *
 * Run: npx vitest run cascadia-manufacturing/src/server/routes/work-instructions.output-part.race.test.ts
 */

import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest'
import { Hono } from 'hono'
import { and, eq } from 'drizzle-orm'
import workInstructionRoutes from './work-instructions'
import type { BaseItem } from '@cascadia/commons/items/types/base'
import type { Part } from '@cascadia/commons/items/types/part'
import type { TransactionClient } from '@/db'
import { SessionManager } from '@/auth/session'
import { ConcurrentTestDatabase } from '@/__tests__/helpers/concurrent-db'
import { insertTestUserWithRole } from '@/__tests__/fixtures/users'
import { ItemService } from '@/items/services/ItemService'
import { BranchService } from '@/services/BranchService'
import { DesignService } from '@/services/DesignService'
import { branchItems } from '@/db/schema'
import { workInstructionPartAttachments } from '@/db/schema/manufacturing'

import '@/items/registerItemTypes.server'

describe('work instruction output part under real concurrency', () => {
  const concurrent = new ConcurrentTestDatabase()
  const app = new Hono().route(
    '/api/v1/work-instructions',
    workInstructionRoutes,
  )

  beforeAll(() => {
    concurrent.setup()
  })

  afterAll(async () => {
    await concurrent.teardown()
  })

  afterEach(async () => {
    await concurrent.cleanup()
  })

  /** An instruction in one design, with a part of a second one attached. */
  async function seed() {
    const { user, programId, designId } =
      await concurrent.seedScope('wi-output')
    const other = await DesignService.create(
      {
        programId,
        name: 'Second design',
        code: `CRD2-${Date.now()}`,
        designType: 'Engineering',
      },
      user.id,
    )
    concurrent.trackDesign(other.id)
    const createPart = (name: string, inDesign: string) =>
      ItemService.create<Part>(
        'Part',
        {
          itemType: 'Part',
          designId: inDesign,
          revision: 'A',
          name,
          partType: 'Manufacture',
        },
        user.id,
      )
    const output = await createPart('Output', designId)
    const foreign = await createPart('Output elsewhere', other.id)
    const { id, masterId } = await ItemService.create<BaseItem>(
      'WorkInstruction',
      {
        itemType: 'WorkInstruction',
        designId,
        revision: 'A',
        name: 'Assemble',
        outputPartId: output.id,
      } as BaseItem,
      user.id,
    )
    const instruction = { id: id!, masterId: masterId! }
    await concurrent.db.insert(workInstructionPartAttachments).values({
      workInstructionId: instruction.id,
      partId: foreign.id!,
      createdBy: user.id,
    })
    const main = await BranchService.getMainBranch(designId)
    await concurrent.db.insert(branchItems).values({
      branchId: main!.id,
      itemMasterId: instruction.masterId,
      currentItemId: instruction.id,
      baseItemId: instruction.id,
    })
    const workspace = await BranchService.createWorkspaceBranch(
      designId,
      user.id,
      'wi-output',
    )
    const { sessionToken } = await SessionManager.createSession(user.id)

    /** The request that takes the instruction into the second design. */
    const move = async () => {
      const response = await app.request(
        `/api/v1/work-instructions/${instruction.id}/parts`,
        {
          method: 'PATCH',
          headers: {
            'Content-Type': 'application/json',
            Cookie: `session=${sessionToken}`,
          },
          body: JSON.stringify({ partId: foreign.id, isOutput: true }),
        },
      )
      return response.status
    }
    const designNow = async () =>
      (await ItemService.findById(instruction.id))?.designId
    return {
      user,
      designId,
      instruction,
      mainId: main!.id,
      workspaceId: workspace.id,
      move,
      designNow,
    }
  }

  it('sees a branch that takes the instruction up in the meantime', async () => {
    const { instruction, workspaceId, designId, move, designNow } = await seed()
    const outcome = await concurrent.overtakenBy(
      (tx: TransactionClient) =>
        tx.insert(branchItems).values({
          branchId: workspaceId,
          itemMasterId: instruction.masterId,
          currentItemId: instruction.id,
          baseItemId: instruction.id,
        }),
      move,
    )
    expect(outcome).toMatchObject({ status: 'fulfilled', value: 400 })
    expect(await designNow()).toBe(designId)
  })

  it('sees a colleague who checks the instruction out in the meantime', async () => {
    const { instruction, mainId, designId, move, designNow } = await seed()
    const { user: colleague } = await insertTestUserWithRole(
      concurrent.db,
      'User',
    )
    concurrent.trackUser(colleague.id)
    const outcome = await concurrent.overtakenBy(
      (tx: TransactionClient) =>
        tx
          .update(branchItems)
          .set({ checkedOutBy: colleague.id, checkedOutAt: new Date() })
          .where(
            and(
              eq(branchItems.branchId, mainId),
              eq(branchItems.itemMasterId, instruction.masterId),
            ),
          ),
      move,
    )
    expect(outcome).toMatchObject({ status: 'fulfilled', value: 423 })
    expect(await designNow()).toBe(designId)
  })
})
