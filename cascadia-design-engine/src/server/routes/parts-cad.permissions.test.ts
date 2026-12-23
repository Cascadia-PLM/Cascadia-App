// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Cascadia PLM LLC

/**
 * Generating CAD for a part — who may
 *
 * Security gate. The generated file lands on the part, so asking for one, or
 * for the conversion of one, is what uploading a file to that part is: it
 * takes `parts:update`, and a part its caller could edit. A refusal queues no
 * job.
 *
 * Run: npx vitest run cascadia-design-engine/src/server/routes/parts-cad.permissions.test.ts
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
  vi,
} from 'vitest'
import { Hono } from 'hono'
import { eq } from 'drizzle-orm'
import partsCadRoutes from './parts-cad'
import type {
  BaseItem,
  PersistedItem,
} from '@cascadia/commons/items/types/base'
import type { TestUser } from '@/__tests__/fixtures/users'
import { TestDatabase } from '@/__tests__/helpers/db'
import { insertTestUserWithRole } from '@/__tests__/fixtures/users'
import { seedStandardPartLifecycle } from '@/__tests__/fixtures/lifecycles'
import { SessionManager } from '@/auth/session'
import { permissionService } from '@/auth/permission-service'
import { RabbitMQClient } from '@/jobs/rabbitmq/client'
import { JobTypeRegistry } from '@/jobs/registry'
import { parametricGenerationConfig } from '@/jobs/definitions/parametric-generation/config'
import { ItemService } from '@/items/services/ItemService'
import { DesignService } from '@/services/DesignService'
import { ProgramService } from '@/services/ProgramService'
import { items, jobs, programMembers, vaultFiles } from '@/db/schema'
import { takeFirst } from '@/db/take-first'

// Import to register item types
import '@/items/registerItemTypes.server'

describe('generating CAD for a part', () => {
  const testDb = new TestDatabase()
  const app = new Hono().route('/api/v1/parts', partsCadRoutes)
  let founder: TestUser
  let programId: string
  let part: PersistedItem
  let vaultFileId: string

  beforeAll(async () => {
    await testDb.setup()
    await seedStandardPartLifecycle(testDb.db)
    // A composition root registers it; without one the job would be refused
    // for not existing.
    if (!JobTypeRegistry.hasType(parametricGenerationConfig.type)) {
      JobTypeRegistry.register(parametricGenerationConfig)
    }
  })

  afterAll(async () => {
    await testDb.teardown()
  })

  beforeEach(async () => {
    await testDb.beginTransaction()
    permissionService.clearCache()
    // `submit` connects before it writes the job row, and no broker runs in CI.
    vi.spyOn(RabbitMQClient, 'connect').mockResolvedValue(undefined)
    vi.spyOn(RabbitMQClient, 'publish').mockResolvedValue(undefined)

    founder = (await insertTestUserWithRole(testDb.db, 'Power User')).user
    const suffix = randomUUID().slice(0, 8).toUpperCase()
    programId = (
      await ProgramService.create(
        { name: 'CAD Program', code: `PCP-${suffix}` },
        founder.id,
      )
    ).id
    const design = await DesignService.create(
      {
        programId,
        name: 'CAD Design',
        code: `PCD-${suffix}`,
        designType: 'Engineering',
      },
      founder.id,
    )
    part = (await ItemService.create<BaseItem>(
      'Part',
      {
        itemType: 'Part',
        name: 'Plate',
        revision: '-',
        designId: design.id,
        partType: 'Manufacture',
      } as BaseItem,
      founder.id,
    )) as PersistedItem
    vaultFileId = takeFirst(
      await testDb.db
        .insert(vaultFiles)
        .values({
          itemId: part.id,
          fileName: 'model.step',
          originalFileName: 'model.step',
          fileSize: 4,
          mimeType: 'application/step',
          storagePath: `parts-cad-test/${suffix}/model.step`,
          fileHash: '0'.repeat(64),
          fileCategory: 'cad_model',
          uploadedBy: founder.id,
        })
        .returning(),
    ).id
  })

  afterEach(async () => {
    vi.restoreAllMocks()
    await testDb.rollback()
  })

  async function member(role: 'Power User' | 'View Only'): Promise<TestUser> {
    const { user } = await insertTestUserWithRole(testDb.db, role)
    await testDb.db
      .insert(programMembers)
      .values({ programId, userId: user.id, role: 'engineer' })
    return user
  }

  /** Both requests that end in a file on the part, and what each answered. */
  async function ask(user: TestUser) {
    const { sessionToken } = await SessionManager.createSession(user.id)
    const post = async (path: string, body: unknown) =>
      (
        await app.request(`/api/v1/parts/${part.id}/${path}`, {
          method: 'POST',
          headers: {
            Cookie: `session=${sessionToken}`,
            'Content-Type': 'application/json',
          },
          body: JSON.stringify(body),
        })
      ).status
    const statuses = [
      await post('generate-cad', {
        method: 'parametric',
        template: 'plate',
        parameters: { width: 10 },
      }),
      await post('generate-cad/convert', { vaultFileId }),
    ]
    const queued = await testDb.db
      .select({ id: jobs.id })
      .from(jobs)
      .where(eq(jobs.createdBy, user.id))
    return { statuses, queued: queued.length }
  }

  it('is queued for a member who may edit the part', async () => {
    expect(await ask(await member('Power User'))).toEqual({
      statuses: [201, 201],
      queued: 2,
    })
  })

  it('takes the permission to update parts', async () => {
    expect(await ask(await member('View Only'))).toEqual({
      statuses: [403, 403],
      queued: 0,
    })
  })

  it('is refused on a released part', async () => {
    await testDb.db
      .update(items)
      .set({ state: 'Released', revision: 'A' })
      .where(eq(items.id, part.id))

    const { statuses, queued } = await ask(await member('Power User'))

    expect(queued).toBe(0)
    for (const status of statuses) {
      expect(status).toBeGreaterThanOrEqual(400)
      expect(status).toBeLessThan(500)
    }
  })
})
