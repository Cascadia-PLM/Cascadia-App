// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Cascadia PLM LLC

/**
 * Derivative links over HTTP, the way a CAD connector sends them.
 *
 * The service tests say what a link means. This one says the two form fields
 * reach it: `<name>_derivativeSourceFileId` on an upload and
 * `derivativeSourceFileId` on a check-in. A field nobody reads is not an
 * error, so only a round trip shows it.
 *
 * Run: npx vitest run cascadia-api/src/server/routes/files.provenance.test.ts
 */

import { randomUUID } from 'node:crypto'
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import {
  afterAll,
  afterEach,
  beforeAll,
  beforeEach,
  expect,
  it,
  vi,
} from 'vitest'
import { Hono } from 'hono'
import filesRoutes from './files'
import itemFilesRoutes from './items/files'
import type { Part } from '@cascadia/commons/items/types/part'
import type { FileRecord } from '@cascadia/commons/vault/types'
import { insertTestUserWithRole } from '@/__tests__/fixtures/users'
import { TestDatabase } from '@/__tests__/helpers/db'
import { permissionService } from '@/auth/permission-service'
import { SessionManager } from '@/auth/session'
import { ItemService } from '@/items/services/ItemService'
import { DesignService } from '@/services/DesignService'
import { ProgramService } from '@/services/ProgramService'
import { LocalFileStorage, StorageFactory } from '@/vault/storage'
import '@/items/registerItemTypes.server'

const testDb = new TestDatabase()
const app = new Hono()
  .route('/api/v1/files', filesRoutes)
  .route('/api/v1/items', itemFilesRoutes)

let vaultRoot: string
let cookie: string
let itemId: string

beforeAll(async () => {
  await testDb.setup()
  vaultRoot = await mkdtemp(join(tmpdir(), 'provenance-http-'))
})

afterAll(async () => {
  await testDb.teardown()
  await rm(vaultRoot, { recursive: true, force: true })
})

beforeEach(async () => {
  await testDb.beginTransaction()
  permissionService.clearCache()
  vi.spyOn(StorageFactory, 'createFromSettings').mockResolvedValue(
    new LocalFileStorage(vaultRoot),
  )
  const { user } = await insertTestUserWithRole(testDb.db, 'Power User')
  const { sessionToken } = await SessionManager.createSession(user.id)
  cookie = `session=${sessionToken}`

  const code = randomUUID().slice(0, 8).toUpperCase()
  const program = await ProgramService.create(
    { name: `Links ${code}`, code: `LP${code}` },
    user.id,
  )
  const design = await DesignService.create(
    {
      programId: program.id,
      name: `Links ${code}`,
      code: `LD${code}`,
      designType: 'Engineering',
    },
    user.id,
  )
  const part = await ItemService.create<Part>(
    'Part',
    {
      itemType: 'Part',
      designId: design.id,
      revision: 'A',
      name: 'Bracket',
      partType: 'Manufacture',
    },
    user.id,
  )
  itemId = part.id!
})

afterEach(async () => {
  vi.restoreAllMocks()
  await testDb.rollback()
})

async function post(path: string, fields: Record<string, string | File> = {}) {
  const body = new FormData()
  for (const [name, value] of Object.entries(fields)) body.append(name, value)
  const response = await app.request(`/api/v1${path}`, {
    method: 'POST',
    headers: { Cookie: cookie, Origin: 'http://localhost' },
    ...(Object.keys(fields).length > 0 ? { body } : {}),
  })
  return { status: response.status, body: await response.json() }
}

const file = (name: string) => new File([`${name} ${randomUUID()}`], name)

async function upload(name: string, from?: string): Promise<FileRecord> {
  const { status, body } = await post(`/items/${itemId}/files/upload`, {
    file0: file(name),
    ...(from ? { file0_derivativeSourceFileId: from } : {}),
  })
  expect(status).toBe(201)
  return body.data.files[0]
}

async function checkIn(id: string, name: string, from?: string) {
  expect((await post(`/files/${id}/checkout`)).status).toBe(200)
  return post(`/files/${id}/checkin`, {
    file: file(name),
    ...(from ? { derivativeSourceFileId: from } : {}),
  })
}

it('records the source a connector sends, on upload and on check-in', async () => {
  const native = await upload('bracket.FCStd')
  const step = await upload('bracket.step', native.id)
  expect(step).toMatchObject({
    derivativeSourceFileId: native.id,
    derivativeSourceFileVersion: 1,
  })

  const native2 = (await checkIn(native.id, 'bracket.FCStd')).body.data
    .newVersion
  const step2 = (await checkIn(step.id, 'bracket.step', native2.id)).body.data
    .newVersion
  expect(step2).toMatchObject({
    fileVersion: 2,
    derivativeSourceFileId: native2.id,
    derivativeSourceFileVersion: 2,
  })
})

it('answers 400 to a source that is not a file id or not this item', async () => {
  const step = await upload('bracket.step')
  expect((await checkIn(step.id, 'bracket.step', 'not-an-id')).status).toBe(400)
  expect((await post(`/files/${step.id}/checkin`)).status).toBe(200)
  expect((await checkIn(step.id, 'bracket.step', step.id)).status).toBe(400)
})
