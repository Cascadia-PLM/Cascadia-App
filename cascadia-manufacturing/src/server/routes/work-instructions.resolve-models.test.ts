// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Cascadia PLM LLC

/**
 * Assembly-step model resolution — access tests
 *
 * An assembly block names parts by item id, and resolve-models turns each into
 * the vault file a viewer then downloads. A work instruction can name a part
 * from another program, so the endpoint is a place where knowing a part's id
 * could become knowing its files. The invariants:
 *
 *  - the instruction's own boundary gates the endpoint (template: its design;
 *    traveler: the work order's program)
 *  - a part the caller may not read resolves to null, and nothing about its
 *    file reaches the response — while the rest of the step still resolves
 *  - what resolves is a file the part's own page would list: not a deleted
 *    one, not one of another category
 *  - every part the blocks name has an entry, so "no model" is always stated
 *
 * Run: npx vitest run cascadia-api/src/server/routes/work-instructions.resolve-models.test.ts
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
import { Hono } from 'hono'
import workInstructionRoutes from './work-instructions'
import workOrderRoutes from './work-orders'
import type { ResolvedAssemblyModels } from '@cascadia/commons/items/work-instruction-assembly'
import type { TestUser } from '@/__tests__/fixtures/users'
import { TestDatabase } from '@/__tests__/helpers/db'
import { insertTestUserWithRole } from '@/__tests__/fixtures/users'
import { seedWorkOrderLifecycle } from '@/manufacturing/testing/lifecycles'
import { ItemService } from '@/items/services/ItemService'
import { DesignService } from '@/services/DesignService'
import { WorkOrderService } from '@/services/WorkOrderService'
import { WorkOrderInstructionService } from '@/services/WorkOrderInstructionService'
import { SessionManager } from '@/auth/session'
import { permissionService } from '@/auth/permission-service'
import { programMembers, programs, vaultFiles } from '@/db/schema'
import { workInstructionSteps } from '@/db/schema/manufacturing'
import { takeFirst } from '@/db/take-first'

import '@/items/registerItemTypes.server'

describe('assembly step model resolution', () => {
  const testDb = new TestDatabase()
  const app = new Hono()
    .route('/api/v1/work-instructions', workInstructionRoutes)
    .route('/api/v1/work-orders', workOrderRoutes)

  let admin: TestUser
  let member: TestUser
  let outsider: TestUser
  let ownPartId: string
  let foreignPartId: string
  let barePartId: string
  let unknownPartId: string
  let workInstructionId: string
  let ownModelId: string

  beforeAll(async () => {
    await testDb.setup()
    await seedWorkOrderLifecycle(testDb.db)
  })

  afterAll(async () => {
    await testDb.teardown()
  })

  async function createProgramWithDesign(label: string) {
    const program = takeFirst(
      await testDb.db
        .insert(programs)
        .values({
          name: `${label} Program`,
          code: `P-${label}-${randomUUID().slice(0, 8)}`.toUpperCase(),
          createdBy: admin.id,
        })
        .returning(),
    )
    const design = await DesignService.create(
      {
        programId: program.id,
        name: `${label} Design`,
        code: `D-${label}-${randomUUID().slice(0, 8)}`.toUpperCase(),
        designType: 'Engineering',
      },
      admin.id,
    )
    return { programId: program.id, designId: design.id }
  }

  async function createPart(name: string, designId: string) {
    return (await ItemService.create(
      'Part',
      { designId, revision: 'A', name, partType: 'Manufacture' } as never,
      admin.id,
    )) as { id: string }
  }

  async function attachFile(
    itemId: string,
    name: string,
    overrides: Partial<typeof vaultFiles.$inferInsert> = {},
  ): Promise<string> {
    const row = takeFirst(
      await testDb.db
        .insert(vaultFiles)
        .values({
          itemId,
          fileName: name,
          originalFileName: name,
          fileSize: 2048,
          mimeType: 'application/octet-stream',
          fileHash: randomUUID().replace(/-/g, ''),
          storagePath: `vault/${randomUUID()}/${name}`,
          fileCategory: 'cad_model',
          uploadedBy: admin.id,
          ...overrides,
        })
        .returning(),
    )
    return row.id
  }

  beforeEach(async () => {
    await testDb.beginTransaction()
    permissionService.clearCache()

    admin = (await insertTestUserWithRole(testDb.db, 'Administrator')).user
    member = (await insertTestUserWithRole(testDb.db, 'User')).user
    outsider = (await insertTestUserWithRole(testDb.db, 'User')).user

    const own = await createProgramWithDesign('Own')
    const foreign = await createProgramWithDesign('Foreign')
    await testDb.db.insert(programMembers).values({
      programId: own.programId,
      userId: member.id,
      role: 'engineer',
    })

    ownPartId = (await createPart('Bracket', own.designId)).id
    barePartId = (await createPart('No Model Yet', own.designId)).id
    foreignPartId = (await createPart('Secret Housing', foreign.designId)).id
    unknownPartId = randomUUID()

    // The bracket's page would list the GLB and the STL; a deleted GLB and a
    // drawing must never be what an assembly step draws.
    ownModelId = await attachFile(ownPartId, 'bracket.glb', {
      cadMetadata: { hasColors: true },
    })
    await attachFile(ownPartId, 'bracket.stl', { isPrimaryModel: true })
    await attachFile(ownPartId, 'bracket-old.glb', {
      cadMetadata: { hasColors: true },
      deletedAt: new Date(),
      deletedBy: admin.id,
    })
    await attachFile(barePartId, 'drawing.pdf', { fileCategory: 'drawing' })
    await attachFile(foreignPartId, 'secret-housing.glb')

    const wi = (await ItemService.create(
      'WorkInstruction',
      {
        designId: own.designId,
        revision: 'A',
        name: 'Fit the bracket',
        outputPartId: ownPartId,
      } as never,
      admin.id,
    )) as { id: string }
    workInstructionId = wi.id

    const identity = {
      translation: { x: 0, y: 0, z: 0 },
      rotation: { x: 0, y: 0, z: 0 },
    }
    await testDb.db.insert(workInstructionSteps).values({
      workInstructionId,
      orderIndex: 0,
      title: 'Fit the bracket',
      content: {
        blocks: [
          {
            id: 'assembly-1',
            type: 'assembly',
            assembly: {
              parts: [
                ownPartId,
                ownPartId,
                barePartId,
                foreignPartId,
                unknownPartId,
              ].map((partId, index) => ({
                key: `p${index}`,
                partId,
                name: `Part ${index}`,
                transform: identity,
                role:
                  index === 0 ? ('adding' as const) : ('installed' as const),
              })),
            },
          },
        ],
      },
    })
  })

  afterEach(async () => {
    await testDb.rollback()
  })

  async function get(path: string, user: TestUser) {
    const { sessionToken } = await SessionManager.createSession(user.id)
    return app.request(path, {
      headers: { Cookie: `session=${sessionToken}` },
    })
  }

  async function models(res: Response): Promise<ResolvedAssemblyModels> {
    const body = (await res.json()) as {
      data: { models: ResolvedAssemblyModels }
    }
    return body.data.models
  }

  const templatePath = () =>
    `/api/v1/work-instructions/${workInstructionId}/resolve-models`

  it('refuses a caller outside the instruction’s design', async () => {
    const res = await get(templatePath(), outsider)
    expect(res.status).toBe(403)
  })

  it('resolves readable parts and states every other part as null', async () => {
    const res = await get(templatePath(), member)
    expect(res.status).toBe(200)
    const resolved = await models(res)

    // One entry per distinct part the block names — no more, none missing.
    expect(Object.keys(resolved).sort()).toEqual(
      [ownPartId, barePartId, foreignPartId, unknownPartId].sort(),
    )
    // The part page's rule: the colour-bearing GLB, not the primary STL, and
    // never the deleted file.
    expect(resolved[ownPartId]).toEqual({
      fileId: ownModelId,
      fileName: 'bracket.glb',
      fileType: 'glb',
    })
    expect(resolved[barePartId]).toBeNull()
    expect(resolved[unknownPartId]).toBeNull()
  })

  it('does not disclose the model of a part in a program the caller cannot read', async () => {
    const res = await get(templatePath(), member)
    const text = await res.clone().text()
    const resolved = await models(res)

    expect(resolved[foreignPartId]).toBeNull()
    expect(text).not.toContain('secret-housing')

    // The same block, read by someone with reach into both programs.
    const asAdmin = await models(await get(templatePath(), admin))
    expect(asAdmin[foreignPartId]?.fileName).toBe('secret-housing.glb')
  })

  it('applies the same rules to a traveler line’s frozen snapshot', async () => {
    const workOrder = await WorkOrderService.create(
      {
        quantity: 1,
        requiresSignOff: false,
        partId: ownPartId,
        assignedTo: [],
      } as never,
      admin.id,
    )
    const workOrderId = (workOrder as { id: string }).id
    const line = await WorkOrderInstructionService.instantiate(
      workOrderId,
      { workInstructionId },
      admin.id,
    )
    const path = `/api/v1/work-orders/${workOrderId}/instructions/${
      (line as { id: string }).id
    }/resolve-models`

    expect((await get(path, outsider)).status).toBe(403)

    const resolved = await models(await get(path, member))
    expect(resolved[ownPartId]?.fileId).toBe(ownModelId)
    expect(resolved[foreignPartId]).toBeNull()
    expect(resolved[barePartId]).toBeNull()
  })
})
