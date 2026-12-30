// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Cascadia PLM LLC

/**
 * Work instruction output part — data integrity tests
 *
 * A work instruction has no design of its own: it borrows the one its output
 * part lives in. That makes `items.designId` and the attachment row flagged
 * `isOutput` two halves of a single fact, and every operation that touches
 * either has to keep them agreeing. These tests pin the invariants:
 *
 *  - creating a WI with an output part sets designId from that part and writes
 *    exactly one output attachment
 *  - a create that cannot resolve an output part writes nothing at all — no
 *    orphan work instruction sitting in no design
 *  - re-pointing the output part moves the design with it, and never leaves
 *    two output attachments behind
 *  - the output attachment cannot be detached, which would strand the WI in a
 *    design nothing justifies
 *  - a WI is editable on a protected main, where an ECO-controlled type is not
 *  - the output part never carries the WI into another design while a branch
 *    besides main tracks it, or into one its editor cannot open
 *
 * Run: npx vitest run cascadia-manufacturing/src/server/routes/work-instructions.output-part.test.ts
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
import { and, eq } from 'drizzle-orm'
import workInstructionRoutes from './work-instructions'
import type { TestUser } from '@/__tests__/fixtures/users'
import itemsRoutes from '@/server/routes/items'
import { TestDatabase } from '@/__tests__/helpers/db'
import { insertTestUserWithRole } from '@/__tests__/fixtures/users'
import { ItemService } from '@/items/services/ItemService'
import { BranchService } from '@/services/BranchService'
import { CheckoutService } from '@/services/CheckoutService'
import { DesignService } from '@/services/DesignService'
import { SessionManager } from '@/auth/session'
import { permissionService } from '@/auth/permission-service'
import { branches, items, programMembers, programs } from '@/db/schema'
import { workInstructionPartAttachments } from '@/db/schema/manufacturing'
import { takeFirst } from '@/db/take-first'

import '@/items/registerItemTypes.server'

describe('work instruction output part', () => {
  const testDb = new TestDatabase()
  const app = new Hono()
    .route('/api/v1/items', itemsRoutes)
    .route('/api/v1/work-instructions', workInstructionRoutes)

  let admin: TestUser
  let cookie: string
  let programId: string
  let designId: string
  let otherDesignId: string

  beforeAll(async () => {
    await testDb.setup()
  })

  afterAll(async () => {
    await testDb.teardown()
  })

  beforeEach(async () => {
    await testDb.beginTransaction()
    permissionService.clearCache()

    admin = (await insertTestUserWithRole(testDb.db, 'Administrator')).user

    const program = takeFirst(
      await testDb.db
        .insert(programs)
        .values({
          name: 'WI Output Program',
          code: `PROG-WI-${Date.now()}`,
          createdBy: admin.id,
        })
        .returning(),
    )
    programId = program.id
    await testDb.db.insert(programMembers).values({
      programId,
      userId: admin.id,
      role: 'engineer',
    })

    const design = await DesignService.create(
      {
        programId: program.id,
        name: 'WI Output Design',
        code: `DESIGN-WI-${Date.now()}`,
        designType: 'Engineering',
      },
      admin.id,
    )
    designId = design.id

    const other = await DesignService.create(
      {
        programId: program.id,
        name: 'WI Output Design 2',
        code: `DESIGN-WI2-${Date.now()}`,
        designType: 'Engineering',
      },
      admin.id,
    )
    otherDesignId = other.id

    cookie = `session=${(await SessionManager.createSession(admin.id)).sessionToken}`
  })

  afterEach(async () => {
    await testDb.rollback()
  })

  async function createPart(
    name: string,
    inDesign = designId,
  ): Promise<{ id: string }> {
    return ItemService.create(
      'Part',
      {
        designId: inDesign,
        revision: 'A',
        name,
        partType: 'Manufacture',
      } as never,
      admin.id,
    )
  }

  function request(
    path: string,
    method: string,
    body?: unknown,
    asCookie = cookie,
  ) {
    return app.request(path, {
      method,
      headers: { 'Content-Type': 'application/json', Cookie: asCookie },
      body: body === undefined ? undefined : JSON.stringify(body),
    })
  }

  function createWorkInstruction(outputPartId?: string) {
    return request('/api/v1/items', 'POST', {
      itemType: 'WorkInstruction',
      revision: 'A',
      name: 'Assemble the thing',
      outputPartId,
    })
  }

  /** Create a work instruction and return the created item, asserting success. */
  async function createdWorkInstruction(
    outputPartId: string,
  ): Promise<{ id: string; designId: string | null }> {
    const res = await createWorkInstruction(outputPartId)
    expect(res.status).toBe(201)
    const body = (await res.json()) as {
      data: { item: { id: string; designId: string | null } }
    }
    return body.data.item
  }

  function outputAttachments(workInstructionId: string) {
    return testDb.db
      .select()
      .from(workInstructionPartAttachments)
      .where(
        and(
          eq(
            workInstructionPartAttachments.workInstructionId,
            workInstructionId,
          ),
          eq(workInstructionPartAttachments.isOutput, true),
        ),
      )
  }

  it('takes its design from the output part and records exactly one output attachment', async () => {
    const part = await createPart('Motor Housing')

    const wi = await createdWorkInstruction(part.id)

    expect(wi.designId).toBe(designId)

    const outputs = await outputAttachments(wi.id)
    expect(outputs).toHaveLength(1)
    expect(outputs[0]?.partId).toBe(part.id)
  })

  it('writes nothing when the output part is missing or not a part', async () => {
    expect((await createWorkInstruction(undefined)).status).toBe(400)
    expect((await createWorkInstruction(crypto.randomUUID())).status).toBe(404)

    // Counted by who made them, not across the table: other suites commit
    // and clear work instructions in the same database while this one runs,
    // and `admin` is new for this test, so anything of theirs is from here.
    const written = await testDb.db
      .select()
      .from(items)
      .where(
        and(
          eq(items.itemType, 'WorkInstruction'),
          eq(items.createdBy, admin.id),
        ),
      )
    expect(written).toHaveLength(0)
  })

  it('refuses a service-level create with no output part', async () => {
    // The invariant lives in the registered type schema, not only in the HTTP
    // route, so a programmatic caller cannot mint a design-less work
    // instruction either.
    await expect(
      ItemService.create(
        'WorkInstruction',
        { revision: 'A', name: 'Orphan' } as never,
        admin.id,
      ),
    ).rejects.toThrow()
  })

  it('moves the design when the output part is re-pointed, leaving one output', async () => {
    const original = await createPart('Original Output')
    const replacement = await createPart('Replacement Output', otherDesignId)

    const wi = await createdWorkInstruction(original.id)

    // The replacement has to be attached before it can become the output.
    const attach = await request(
      `/api/v1/work-instructions/${wi.id}/parts`,
      'POST',
      { partId: replacement.id },
    )
    expect(attach.status).toBe(201)

    const promote = await request(
      `/api/v1/work-instructions/${wi.id}/parts`,
      'PATCH',
      { partId: replacement.id, isOutput: true },
    )
    expect(promote.status).toBe(200)

    const outputs = await outputAttachments(wi.id)
    expect(outputs).toHaveLength(1)
    expect(outputs[0]?.partId).toBe(replacement.id)

    const after = await ItemService.findById(wi.id)
    expect(after?.designId).toBe(otherDesignId)
  })

  it('is moved by one of two people who re-point it, and not by both', async () => {
    const wi = await createdWorkInstruction((await createPart('First')).id)
    const [theirs, mine] = [
      await createPart('Theirs', otherDesignId),
      await createPart('Mine'),
    ]
    const path = `/api/v1/work-instructions/${wi.id}/parts`
    for (const { id } of [theirs, mine]) {
      expect((await request(path, 'POST', { partId: id })).status).toBe(201)
    }
    const promote = ({ id }: { id: string }) =>
      request(path, 'PATCH', { partId: id, isOutput: true })

    // Theirs goes through after mine was judged and before it is written
    const judge = ItemService.requireContentEditable.bind(ItemService)
    const judged = vi
      .spyOn(ItemService, 'requireContentEditable')
      .mockImplementationOnce(async (...args) => {
        const answer = await judge(...args)
        expect((await promote(theirs)).status).toBe(200)
        return answer
      })
    const { status } = await promote(mine)
    judged.mockRestore()

    expect(status).toBe(409)
    expect((await outputAttachments(wi.id)).map((row) => row.partId)).toEqual([
      theirs.id,
    ])
    expect((await ItemService.findById(wi.id))?.designId).toBe(otherDesignId)
  })

  it('refuses to detach the output part', async () => {
    const part = await createPart('Load Bearing')
    const wi = await createdWorkInstruction(part.id)

    const res = await request(
      `/api/v1/work-instructions/${wi.id}/parts?partId=${part.id}`,
      'DELETE',
    )

    expect(res.status).toBe(400)
    expect(await outputAttachments(wi.id)).toHaveLength(1)
    expect((await ItemService.findById(wi.id))?.designId).toBe(designId)
  })

  it('stays editable once the design is protected, unlike an ECO-controlled type', async () => {
    const part = await createPart('Released Part')
    const wi = await createdWorkInstruction(part.id)

    // Releasing an item is what protects main.
    await testDb.db
      .update(items)
      .set({ state: 'Released' })
      .where(eq(items.id, part.id))

    // A part cannot be created directly on a protected main...
    await expect(createPart('Too Late')).rejects.toThrow()

    // ...but the work instruction is still editable, because its content is
    // not ECO-controlled. This is the case that used to surface as
    // "cannot be edited in this context".
    const step = await request(
      `/api/v1/work-instructions/${wi.id}/steps`,
      'POST',
      { title: 'Torque to 25 ft-lbs' },
    )
    expect(step.status).toBe(201)
  })

  describe('re-pointed from where it may not move', () => {
    const partsOf = (workInstructionId: string) =>
      `/api/v1/work-instructions/${workInstructionId}/parts`

    /** Its output parts and its design: the two halves that move together. */
    async function standing(workInstructionId: string) {
      return {
        outputs: (await outputAttachments(workInstructionId)).map(
          (row) => row.partId,
        ),
        designId: (await ItemService.findById(workInstructionId))?.designId,
      }
    }

    async function attach(workInstructionId: string, partId: string) {
      await testDb.db.insert(workInstructionPartAttachments).values({
        workInstructionId,
        partId,
        isOutput: false,
        createdBy: admin.id,
      })
    }

    it('asks for access to the part it names', async () => {
      const output = await createPart('Own Output')
      const wi = await createdWorkInstruction(output.id)

      const engineer = (await insertTestUserWithRole(testDb.db, 'User')).user
      await testDb.db.insert(programMembers).values({
        programId,
        userId: engineer.id,
        role: 'engineer',
      })
      const asEngineer = `session=${(await SessionManager.createSession(engineer.id)).sessionToken}`

      const elsewhere = await DesignService.create(
        {
          programId: takeFirst(
            await testDb.db
              .insert(programs)
              .values({
                name: 'WI Other Program',
                code: `PROG-WI-OTHER-${Date.now()}`,
                createdBy: admin.id,
              })
              .returning(),
          ).id,
          name: 'Out Of Reach',
          code: `DESIGN-WI3-${Date.now()}`,
          designType: 'Engineering',
        },
        admin.id,
      )
      const unreadable = await createPart('Out Of Reach', elsewhere.id)
      const attachments = () =>
        testDb.db
          .select()
          .from(workInstructionPartAttachments)
          .where(eq(workInstructionPartAttachments.workInstructionId, wi.id))

      const attached = await request(
        partsOf(wi.id),
        'POST',
        { partId: unreadable.id },
        asEngineer,
      )
      expect(attached.status).toBe(403)
      expect(await attachments()).toHaveLength(1)

      // Attached by somebody who may open both, it is still not theirs to use
      await attach(wi.id, unreadable.id)
      for (const change of [{ inheritToMBOM: true }, { isOutput: true }]) {
        const patched = await request(
          partsOf(wi.id),
          'PATCH',
          { partId: unreadable.id, ...change },
          asEngineer,
        )
        expect(patched.status).toBe(403)
      }
      expect(
        (await attachments()).find((row) => row.partId === unreadable.id),
      ).toMatchObject({ inheritToMBOM: false, isOutput: false })
      expect(await standing(wi.id)).toEqual({
        outputs: [output.id],
        designId,
      })
    })

    it.each(['workspace', 'change order'] as const)(
      'stays in its design while a %s tracks it',
      async (kind) => {
        const output = await createPart('Tracked Output')
        const sibling = await createPart('Same Design Output')
        const foreign = await createPart('Other Design Output', otherDesignId)
        const wi = await createdWorkInstruction(output.id)
        const { masterId } = (await ItemService.findById(wi.id))!

        const branch = await BranchService.createWorkspaceBranch(
          designId,
          admin.id,
          'wi-output',
        )
        if (kind === 'change order') {
          // Whatever kind of branch it is, and whoever put the row there
          await testDb.db
            .update(branches)
            .set({ branchType: 'eco', name: 'eco/wi-output' })
            .where(eq(branches.id, branch.id))
        }
        await CheckoutService.checkout(
          { itemMasterId: masterId, branchId: branch.id },
          admin.id,
        )

        for (const part of [sibling, foreign]) await attach(wi.id, part.id)

        const across = await request(partsOf(wi.id), 'PATCH', {
          partId: foreign.id,
          isOutput: true,
        })
        expect(across.status).toBe(400)
        expect(await standing(wi.id)).toEqual({
          outputs: [output.id],
          designId,
        })

        // The branch keeps it in the design, not from being edited
        const within = await request(partsOf(wi.id), 'PATCH', {
          partId: sibling.id,
          isOutput: true,
        })
        expect(within.status).toBe(200)
        expect(await standing(wi.id)).toEqual({
          outputs: [sibling.id],
          designId,
        })
      },
    )
  })
})
