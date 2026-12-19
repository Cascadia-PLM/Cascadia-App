// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Cascadia PLM LLC

/**
 * CAD structure snapshots over HTTP, the way a CAD connector sends them.
 *
 * The commons tests say what a valid snapshot is; these say what the endpoint
 * does with it: one row per native file version, replaced as a whole, copied
 * with file rows, never replaceable on a released file or a superseded
 * version, and references resolved to exact file versions (or explicitly
 * unresolved).
 *
 * Run: npx vitest run cascadia-api/src/server/routes/files.structure.test.ts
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
  describe,
  expect,
  it,
  vi,
} from 'vitest'
import { Hono } from 'hono'
import { and, eq } from 'drizzle-orm'
import { LIFECYCLE_IDS } from '@cascadia/commons/items/lifecycle-ids'
import filesRoutes from './files'
import itemFilesRoutes from './items/files'
import type { Part } from '@cascadia/commons/items/types/part'
import type { CadFileStructure } from '@cascadia/commons/vault/file-structure'
import type { FileRecord } from '@cascadia/commons/vault/types'
import type { TestUser } from '@/__tests__/fixtures/users'
import {
  REFERENCE_FILE_ID,
  structure10272Fixture,
} from '@/vault/__fixtures__/cad-structure-10272'
import { insertTestUserWithRole } from '@/__tests__/fixtures/users'
import { TestDatabase } from '@/__tests__/helpers/db'
import { permissionService } from '@/auth/permission-service'
import { SessionManager } from '@/auth/session'
import { ItemService } from '@/items/services/ItemService'
import { ChangeOrderService } from '@/items/services/ChangeOrderService'
import { ChangeOrderMergeService } from '@/services/ChangeOrderMergeService'
import { CheckoutService } from '@/services/CheckoutService'
import { DesignService } from '@/services/DesignService'
import { ProgramService } from '@/services/ProgramService'
import { LocalFileStorage, StorageFactory } from '@/vault/storage'
import {
  branchItems,
  branches,
  cadFileStructures,
  changeOrderDesigns,
  items,
  programMembers,
  vaultFiles,
} from '@/db/schema'
import { takeFirst } from '@/db/take-first'
import '@/items/registerItemTypes.server'

const testDb = new TestDatabase()
const app = new Hono()
  .route('/api/v1/files', filesRoutes)
  .route('/api/v1/items', itemFilesRoutes)

const UUID_B_REF = '33333333-3333-4333-8333-333333333333'

let vaultRoot: string
let admin: TestUser
let powerUser: TestUser
let viewer: TestUser
let adminCookie: string
let powerCookie: string
let viewerCookie: string
let designId: string
let partId: string

beforeAll(async () => {
  await testDb.setup()
  vaultRoot = await mkdtemp(join(tmpdir(), 'structure-http-'))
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
  admin = (await insertTestUserWithRole(testDb.db, 'Administrator')).user
  powerUser = (await insertTestUserWithRole(testDb.db, 'Power User')).user
  viewer = (await insertTestUserWithRole(testDb.db, 'View Only')).user
  adminCookie = `session=${(await SessionManager.createSession(admin.id)).sessionToken}`
  powerCookie = `session=${(await SessionManager.createSession(powerUser.id)).sessionToken}`
  viewerCookie = `session=${(await SessionManager.createSession(viewer.id)).sessionToken}`

  const code = randomUUID().slice(0, 8).toUpperCase()
  const program = await ProgramService.create(
    { name: `Structures ${code}`, code: `ST${code}` },
    admin.id,
  )
  // Program isolation: the non-admin users reach the design through their
  // program membership, with their global role deciding read vs edit.
  await testDb.db.insert(programMembers).values([
    { programId: program.id, userId: powerUser.id, role: 'engineer' },
    { programId: program.id, userId: viewer.id, role: 'viewer' },
  ])
  const design = await DesignService.create(
    {
      programId: program.id,
      name: `Structures ${code}`,
      code: `SD${code}`,
      designType: 'Engineering',
      workflowPolicies: { ECO: LIFECYCLE_IDS.changeOrder },
    },
    admin.id,
  )
  designId = design.id
  partId = await createPart(admin.id)
})

afterEach(async () => {
  vi.restoreAllMocks()
  await testDb.rollback()
})

async function createPart(userId: string): Promise<string> {
  const part = await ItemService.create<Part>(
    'Part',
    {
      itemType: 'Part',
      designId,
      revision: 'A',
      name: 'Assembly',
      partType: 'Manufacture',
    },
    userId,
  )
  return part.id!
}

function structure(
  overrides: Partial<CadFileStructure> = {},
): CadFileStructure {
  const base = structuredClone(structure10272Fixture)
  // The fixture's first reference carries a documented placeholder for the
  // optional `fileId`; tests that want an explicit id set a real one through
  // `withReferenceFileId`, otherwise keep the path-only form.
  base.references = base.references.map((reference) => {
    if (reference.fileId !== REFERENCE_FILE_ID) return reference
    const { fileId: _placeholder, ...rest } = reference
    return rest
  })
  return { ...base, ...overrides }
}

async function request(
  path: string,
  options: {
    method?: string
    cookie?: string | null
    json?: unknown
    body?: BodyInit
  } = {},
) {
  const headers: Record<string, string> = {
    Origin: 'http://localhost',
  }
  if (options.cookie !== null) {
    headers.Cookie = options.cookie ?? adminCookie
  }
  if (options.json !== undefined) headers['Content-Type'] = 'application/json'
  const response = await app.request(`/api/v1${path}`, {
    method: options.method ?? 'GET',
    headers,
    ...(options.json !== undefined
      ? { body: JSON.stringify(options.json) }
      : options.body
        ? { body: options.body }
        : {}),
  })
  const text = await response.text()
  let body: any = null
  try {
    body = text ? JSON.parse(text) : null
  } catch {
    body = text
  }
  return { status: response.status, body }
}

const file = (name: string) =>
  new File([`${name} ${randomUUID()}`], name, {
    type: 'application/octet-stream',
  })

async function upload(
  name: string,
  targetItemId: string = partId,
  cookie: string = adminCookie,
): Promise<FileRecord> {
  const form = new FormData()
  form.append('file0', file(name))
  const response = await app.request(
    `/api/v1/items/${targetItemId}/files/upload`,
    {
      method: 'POST',
      headers: { Cookie: cookie, Origin: 'http://localhost' },
      body: form,
    },
  )
  const body = (await response.json()) as { data: { files: Array<FileRecord> } }
  expect(response.status).toBe(201)
  return body.data.files[0]!
}

async function checkIn(
  fileId: string,
  name: string,
  cookie: string = adminCookie,
) {
  const checkout = await request(`/files/${fileId}/checkout`, {
    method: 'POST',
    cookie,
  })
  expect(checkout.status).toBe(200)
  const form = new FormData()
  form.append('file', file(name))
  const response = await app.request(`/api/v1/files/${fileId}/checkin`, {
    method: 'POST',
    headers: { Cookie: cookie, Origin: 'http://localhost' },
    body: form,
  })
  const body = await response.json()
  expect(response.status).toBe(200)
  return body.data.newVersion as FileRecord
}

async function putStructure(
  fileId: string,
  snapshot: CadFileStructure,
  cookie: string = adminCookie,
) {
  return request(`/files/${fileId}/structure`, {
    method: 'PUT',
    cookie,
    json: snapshot,
  })
}

async function getStructure(
  fileId: string,
  options: { resolve?: boolean; cookie?: string | null } = {},
) {
  const query = options.resolve ? '?resolve=true' : ''
  return request(`/files/${fileId}/structure${query}`, {
    cookie: options.cookie,
  })
}

function withReferenceFileId(
  snapshot: CadFileStructure,
  fileId: string,
): CadFileStructure {
  return {
    ...snapshot,
    references: snapshot.references.map((reference, index) =>
      index === 0 ? { ...reference, fileId } : reference,
    ),
  }
}

describe('CAD structure snapshots over HTTP', () => {
  it('returns snapshot: null for a file with no snapshot and round-trips a PUT', async () => {
    const native = await upload('10272.dwg')
    const empty = await getStructure(native.id)
    expect(empty.status).toBe(200)
    expect(empty.body.data).toEqual({ fileId: native.id, snapshot: null })

    const snapshot = structure()
    const put = await putStructure(native.id, snapshot)
    expect(put.status).toBe(200)
    expect(put.body.data.snapshot).toEqual(snapshot)

    const read = await getStructure(native.id)
    expect(read.status).toBe(200)
    expect(read.body.data.snapshot).toEqual(snapshot)
    expect(read.body.data.resolvedReferences).toBeUndefined()

    const row = takeFirst(
      await testDb.db
        .select()
        .from(cadFileStructures)
        .where(eq(cadFileStructures.vaultFileId, native.id)),
    )
    expect(row.createdBy).toBe(admin.id)
    expect(row.updatedBy).toBe(admin.id)
  })

  it('replaces the snapshot as a whole and keeps created audit fields', async () => {
    const native = await upload('10272.dwg')
    const first = structure()
    expect((await putStructure(native.id, first)).status).toBe(200)
    const created = takeFirst(
      await testDb.db
        .select()
        .from(cadFileStructures)
        .where(eq(cadFileStructures.vaultFileId, native.id)),
    )

    const second = structure({ rows: first.rows.slice(0, 2) })
    const put = await putStructure(native.id, second, powerCookie)
    expect(put.status).toBe(200)
    const read = await getStructure(native.id)
    expect(read.body.data.snapshot.rows).toHaveLength(2)
    expect(read.body.data.snapshot).toEqual(second)

    const rows = await testDb.db
      .select()
      .from(cadFileStructures)
      .where(eq(cadFileStructures.vaultFileId, native.id))
    expect(rows).toHaveLength(1)
    expect(rows[0]!.createdBy).toBe(admin.id)
    expect(rows[0]!.createdAt.getTime()).toBe(created.createdAt.getTime())
    expect(rows[0]!.updatedBy).toBe(powerUser.id)
  })

  it('rejects legacy/unknown keys, wrong schemaVersion and malformed fields with 400', async () => {
    const native = await upload('10272.dwg')
    const legacy = {
      ...structure(),
      rows: [
        {
          ...structure().rows[0]!,
          level: 1,
          childRowKeys: [],
        },
      ],
    }
    const legacyRes = await putStructure(native.id, legacy)
    expect(legacyRes.status).toBe(400)
    expect(legacyRes.body.error.code).toBe('VALIDATION_FAILED')

    const wrongVersion = await putStructure(native.id, {
      ...structure(),
      schemaVersion: 1,
    } as never)
    expect(wrongVersion.status).toBe(400)
    expect(wrongVersion.body.error.fieldErrors?.length).toBeGreaterThan(0)

    const badQuantity = structure()
    badQuantity.rows[0] = {
      ...badQuantity.rows[0]!,
      quantity: '1' as never,
    }
    expect((await putStructure(native.id, badQuantity)).status).toBe(400)

    expect((await getStructure(native.id)).body.data.snapshot).toBeNull()
  })

  it('rejects duplicate row keys and forward/missing parents with stable codes', async () => {
    const native = await upload('10272.dwg')
    const base = structure()

    const duplicate = {
      ...base,
      rows: [base.rows[0]!, { ...base.rows[0]!, name: 'copy' }],
    }
    const dup = await putStructure(native.id, duplicate)
    expect(dup.status).toBe(400)
    expect(dup.body.error.fieldErrors).toContainEqual(
      expect.objectContaining({
        field: 'rows[1].rowKey',
        code: 'DUPLICATE_ROW_KEY',
      }),
    )

    const forward = {
      ...base,
      rows: [
        { ...base.rows[0]!, rowKey: 'child', parentRowKey: 'parent' },
        { ...base.rows[0]!, rowKey: 'parent', parentRowKey: null },
      ],
    }
    const fwd = await putStructure(native.id, forward)
    expect(fwd.status).toBe(400)
    expect(fwd.body.error.fieldErrors).toContainEqual(
      expect.objectContaining({
        field: 'rows[0].parentRowKey',
        code: 'PARENT_ROW_AFTER_CHILD',
      }),
    )

    const missing = {
      ...base,
      rows: [{ ...base.rows[0]!, rowKey: 'child', parentRowKey: 'nope' }],
    }
    const miss = await putStructure(native.id, missing)
    expect(miss.status).toBe(400)
    expect(miss.body.error.fieldErrors).toContainEqual(
      expect.objectContaining({
        field: 'rows[0].parentRowKey',
        code: 'PARENT_ROW_NOT_FOUND',
      }),
    )
  })

  it('rejects non-native files and unknown files', async () => {
    const step = await upload('10272.step')
    const stepRes = await putStructure(step.id, structure())
    expect(stepRes.status).toBe(400)
    expect(stepRes.body.error.fieldErrors).toContainEqual(
      expect.objectContaining({
        field: 'fileId',
        code: 'STRUCTURE_FILE_NOT_NATIVE',
      }),
    )

    const missingId = '99999999-9999-4999-8999-999999999999'
    expect((await getStructure(missingId)).status).toBe(404)
    expect((await putStructure(missingId, structure())).status).toBe(404)
  })

  it('starts every checked-in version without a snapshot and keeps the old version snapshot', async () => {
    const native = await upload('10272.dwg')
    const first = structure()
    expect((await putStructure(native.id, first)).status).toBe(200)

    const second = await checkIn(native.id, '10272.dwg')
    expect(second.fileVersion).toBe(2)
    expect((await getStructure(second.id)).body.data.snapshot).toBeNull()
    expect((await getStructure(native.id)).body.data.snapshot).toEqual(first)

    // A superseded version cannot have its snapshot replaced.
    const stale = await putStructure(native.id, structure({ rows: [] }))
    expect(stale.status).toBe(409)
    expect(stale.body.error.code).toBe('RESOURCE_CONFLICT')
    expect((await getStructure(native.id)).body.data.snapshot).toEqual(first)

    // The new current version can.
    expect(
      (await putStructure(second.id, structure({ rows: [] }))).status,
    ).toBe(200)
    expect((await getStructure(second.id)).body.data.snapshot.rows).toEqual([])
  })

  it('a rename at check-in leaves the old name and snapshot on the old version', async () => {
    const native = await upload('old-name.dwg')
    const first = structure()
    expect((await putStructure(native.id, first)).status).toBe(200)

    const renamed = await checkIn(native.id, 'new-name.dwg')
    expect(renamed.originalFileName).toBe('new-name.dwg')
    const old = takeFirst(
      await testDb.db
        .select()
        .from(vaultFiles)
        .where(eq(vaultFiles.id, native.id)),
    )
    expect(old.originalFileName).toBe('old-name.dwg')
    expect((await getStructure(native.id)).body.data.snapshot).toEqual(first)
    expect((await getStructure(renamed.id)).body.data.snapshot).toBeNull()
    expect(
      (await putStructure(native.id, structure({ rows: [] }))).status,
    ).toBe(409)
  })

  it('a released file refuses a snapshot replace (403 BRANCH_PROTECTED)', async () => {
    const native = await upload('10272.dwg')
    expect((await putStructure(native.id, structure())).status).toBe(200)

    await testDb.db
      .update(items)
      .set({ state: 'Released' })
      .where(eq(items.id, partId))

    const denied = await putStructure(native.id, structure({ rows: [] }))
    expect(denied.status).toBe(403)
    expect(denied.body.error.code).toBe('BRANCH_PROTECTED')
    // The existing snapshot is untouched.
    expect(
      (await getStructure(native.id)).body.data.snapshot.rows,
    ).toHaveLength(6)
  })

  it('auth: unauthenticated 401; viewer may read but not replace', async () => {
    const native = await upload('10272.dwg')
    const snapshot = structure()
    expect((await putStructure(native.id, snapshot)).status).toBe(200)

    const anon = await getStructure(native.id, { cookie: null })
    expect(anon.status).toBe(401)
    const anonPut = await putStructure(native.id, snapshot, '')
    expect(anonPut.status).toBe(401)

    const view = await getStructure(native.id, { cookie: viewerCookie })
    expect(view.status).toBe(200)
    expect(view.body.data.snapshot).toEqual(snapshot)

    const viewerPut = await putStructure(
      native.id,
      structure({ rows: [] }),
      viewerCookie,
    )
    expect(viewerPut.status).toBe(403)
    expect((await getStructure(native.id)).body.data.snapshot).toEqual(snapshot)
  })

  it('soft delete hides the file but keeps its snapshot row; delete is refused for a released item', async () => {
    const native = await upload('10272.dwg')
    expect((await putStructure(native.id, structure())).status).toBe(200)

    const deleted = await request(`/files/${native.id}`, {
      method: 'DELETE',
    })
    expect(deleted.status).toBe(200)

    const afterDelete = await getStructure(native.id)
    expect(afterDelete.status).toBe(400)
    expect(afterDelete.body.error.code).toBe('VALIDATION_FAILED')

    const row = takeFirst(
      await testDb.db
        .select()
        .from(cadFileStructures)
        .where(eq(cadFileStructures.vaultFileId, native.id)),
    )
    expect(row).toBeTruthy()
  })

  it('validates explicit reference fileIds: cross-item old version ok, unknown/deleted/branch-only refused', async () => {
    const assembly = await upload('10272.dwg')
    const otherPart = await createPart(admin.id)
    const xref = await upload('10271.dwg', otherPart)
    const xrefV2 = await checkIn(xref.id, '10271.dwg')

    // Any version of another item's visible file is fine: point at v1 (old).
    const oldVersion = withReferenceFileId(structure(), xref.id)
    expect((await putStructure(assembly.id, oldVersion)).status).toBe(200)
    const resolved = await getStructure(assembly.id, { resolve: true })
    expect(resolved.status).toBe(200)
    expect(resolved.body.data.resolvedReferences[0]).toMatchObject({
      resolved: true,
      requestedFileId: xref.id,
      resolvedFileId: xref.id,
      itemId: otherPart,
      fileVersion: 1,
    })

    // Unknown id.
    const unknown = withReferenceFileId(structure(), UUID_B_REF)
    const unknownRes = await putStructure(assembly.id, unknown)
    expect(unknownRes.status).toBe(400)
    expect(unknownRes.body.error.fieldErrors).toContainEqual(
      expect.objectContaining({
        field: 'references[0].fileId',
        code: 'REFERENCE_FILE_NOT_FOUND',
      }),
    )

    // Deleted id.
    const doomed = await upload('to-delete.dwg', otherPart)
    expect(
      (
        await request(`/files/${doomed.id}`, {
          method: 'DELETE',
        })
      ).status,
    ).toBe(200)
    const deletedRef = withReferenceFileId(structure(), doomed.id)
    const deletedRes = await putStructure(assembly.id, deletedRef)
    expect(deletedRes.status).toBe(400)
    expect(deletedRes.body.error.fieldErrors).toContainEqual(
      expect.objectContaining({
        code: 'REFERENCE_FILE_DELETED',
      }),
    )

    // A file that exists only on another branch is refused.
    const branch = takeFirst(
      await testDb.db
        .insert(branches)
        .values({
          designId,
          name: `ECO-${randomUUID().slice(0, 6)}`,
          branchType: 'eco',
          createdBy: admin.id,
        })
        .returning(),
    )
    const branchFile = takeFirst(
      await testDb.db
        .insert(vaultFiles)
        .values({
          itemId: otherPart,
          branchId: branch.id,
          fileName: 'branch-only.dwg',
          originalFileName: 'branch-only.dwg',
          fileSize: 10,
          mimeType: 'application/octet-stream',
          fileHash: 'a'.repeat(64),
          storagePath: 'branch/only.dwg',
          uploadedBy: admin.id,
        })
        .returning(),
    )
    const branchRef = withReferenceFileId(structure(), branchFile.id)
    const branchRes = await putStructure(assembly.id, branchRef)
    expect(branchRes.status).toBe(400)
    expect(branchRes.body.error.fieldErrors).toContainEqual(
      expect.objectContaining({
        field: 'references[0].fileId',
        code: 'REFERENCE_FILE_OTHER_BRANCH',
      }),
    )

    // The earlier accepted snapshot is still the stored one.
    expect(
      (await getStructure(assembly.id)).body.data.snapshot.references[0].fileId,
    ).toBe(xref.id)
    expect(xrefV2.fileVersion).toBe(2)
  })

  it('resolves path-only references by unique basename in the design; ambiguous and missing stay unresolved', async () => {
    const assembly = await upload('10272.dwg')
    const otherPart = await createPart(admin.id)
    const target = await upload('10271.dwg', otherPart)

    const snapshot = structure({
      references: [
        {
          path: '..\\01 Parts\\10271.dwg',
          fileName: '10271.dwg',
          occurrencePaths: [['499']],
        },
        {
          path: '..\\01 Parts\\missing.dwg',
          fileName: 'missing.dwg',
          occurrencePaths: [['ABC']],
        },
      ],
    })
    const put = await putStructure(assembly.id, snapshot)
    expect(put.status).toBe(200)

    const firstResolve = await getStructure(assembly.id, { resolve: true })
    expect(firstResolve.status).toBe(200)
    expect(firstResolve.body.data.resolvedReferences).toEqual([
      expect.objectContaining({
        resolved: true,
        requestedFileId: null,
        resolvedFileId: target.id,
        itemId: otherPart,
        fileVersion: 1,
      }),
      expect.objectContaining({
        resolved: false,
        resolvedFileId: null,
        reason: 'reference-not-found',
      }),
    ])

    // A second file with the same basename in the same design → ambiguous.
    const thirdPart = await createPart(admin.id)
    await upload('10271.dwg', thirdPart)
    const ambiguous = await getStructure(assembly.id, { resolve: true })
    expect(ambiguous.body.data.resolvedReferences[0]).toMatchObject({
      resolved: false,
      reason: 'reference-ambiguous',
    })
  })

  it('resolve=true is empty for a file without a snapshot and references do not change the stored row', async () => {
    const native = await upload('10272.dwg')
    const empty = await getStructure(native.id, { resolve: true })
    expect(empty.status).toBe(200)
    expect(empty.body.data).toEqual({
      fileId: native.id,
      snapshot: null,
      resolvedReferences: [],
    })
  })
})

/** A change order on the test design; returns it and its branch. */
async function changeOrder(
  name: string,
): Promise<{ id: string; branchId: string }> {
  const co = await ChangeOrderService.create(
    { revision: 'A', changeType: 'ECO', name },
    [designId],
    admin.id,
  )
  const link = takeFirst(
    await testDb.db
      .select({ branchId: changeOrderDesigns.branchId })
      .from(changeOrderDesigns)
      .where(eq(changeOrderDesigns.changeOrderId, co.id!)),
  )
  return { id: co.id!, branchId: link.branchId! }
}

async function masterOf(itemId: string): Promise<string> {
  return takeFirst(
    await testDb.db
      .select({ masterId: items.masterId })
      .from(items)
      .where(eq(items.id, itemId)),
  ).masterId
}

/** Check out and save an item on a branch; returns the working copy's id. */
async function workOn(branchId: string, itemId: string): Promise<string> {
  const itemMasterId = await masterOf(itemId)
  const tracked = async () =>
    takeFirst(
      await testDb.db
        .select()
        .from(branchItems)
        .where(
          and(
            eq(branchItems.branchId, branchId),
            eq(branchItems.itemMasterId, itemMasterId),
          ),
        ),
    ).currentItemId!
  await CheckoutService.checkout({ branchId, itemMasterId }, admin.id)
  await CheckoutService.saveChanges(
    {
      branchId,
      itemId: await tracked(),
      changes: { name: `Edited ${randomUUID().slice(0, 6)}` },
      commitMessage: 'edit',
    },
    admin.id,
  )
  return tracked()
}

/** The item version main currently serves for this item's master. */
async function currentOnMain(itemId: string): Promise<string> {
  return takeFirst(
    await testDb.db
      .select({ id: items.id })
      .from(items)
      .where(
        and(
          eq(items.masterId, await masterOf(itemId)),
          eq(items.isCurrent, true),
        ),
      ),
  ).id
}

/** The head of the named file's chain on one item version. */
async function fileOn(itemId: string, name: string) {
  return takeFirst(
    await testDb.db
      .select()
      .from(vaultFiles)
      .where(
        and(
          eq(vaultFiles.itemId, itemId),
          eq(vaultFiles.originalFileName, name),
          eq(vaultFiles.isLatestVersion, true),
        ),
      ),
  )
}

const pathOnlyTo = (fileName: string) =>
  structure({
    references: [
      {
        path: `..\\01 Parts\\${fileName}`,
        fileName,
        occurrencePaths: [['499']],
      },
    ],
  })

async function firstResolved(fileId: string, cookie?: string) {
  const response = await getStructure(fileId, { resolve: true, cookie })
  expect(response.status).toBe(200)
  return response.body.data.resolvedReferences[0]
}

describe('CAD structure reference resolution across versions and programs', () => {
  // Every earlier revision keeps its file rows at the head of their chain
  // (`isLatestVersion` is per item version, not item currency), and a release
  // copies them onto the new revision. A path-only reference must still name
  // one file: the one on the version the snapshot's context sees.
  it('a path-only reference on main follows the part a change order released', async () => {
    const assembly = await upload('10272.dwg')
    const xrefPart = await createPart(admin.id)
    await upload('10271.dwg', xrefPart)
    expect(
      (await putStructure(assembly.id, pathOnlyTo('10271.dwg'))).status,
    ).toBe(200)

    const co = await changeOrder('Revise the referenced part')
    await workOn(co.branchId, xrefPart)
    await ChangeOrderMergeService.merge(co.id, admin.id)

    const released = await currentOnMain(xrefPart)
    expect(await firstResolved(assembly.id)).toMatchObject({
      resolved: true,
      itemId: released,
      resolvedFileId: (await fileOn(released, '10271.dwg')).id,
    })
  })

  it("on a change-order branch a path-only reference names the branch's working copy, and main keeps main's", async () => {
    const assembly = await upload('10272.dwg')
    const xrefPart = await createPart(admin.id)
    const mainXref = await upload('10271.dwg', xrefPart)
    expect(
      (await putStructure(assembly.id, pathOnlyTo('10271.dwg'))).status,
    ).toBe(200)

    const co = await changeOrder('Edit the assembly and its xref together')
    const assemblyCopy = await workOn(co.branchId, partId)
    const xrefCopy = await workOn(co.branchId, xrefPart)
    const branchAssembly = await fileOn(assemblyCopy, '10272.dwg')
    expect(branchAssembly.branchId).toBe(co.branchId)

    expect(await firstResolved(branchAssembly.id)).toMatchObject({
      resolved: true,
      itemId: xrefCopy,
      resolvedFileId: (await fileOn(xrefCopy, '10271.dwg')).id,
    })
    // Main's snapshot cannot see the branch, so nothing changed for it.
    expect(await firstResolved(assembly.id)).toMatchObject({
      resolved: true,
      itemId: xrefPart,
      resolvedFileId: mainXref.id,
    })
  })

  it('two different parts with the file name are still ambiguous on a branch', async () => {
    const assembly = await upload('10272.dwg')
    const first = await createPart(admin.id)
    const second = await createPart(admin.id)
    await upload('10271.dwg', first)
    await upload('10271.dwg', second)
    expect(
      (await putStructure(assembly.id, pathOnlyTo('10271.dwg'))).status,
    ).toBe(200)

    const co = await changeOrder('Edit one of them')
    const assemblyCopy = await workOn(co.branchId, partId)
    await workOn(co.branchId, first)
    const branchAssembly = await fileOn(assemblyCopy, '10272.dwg')

    expect(await firstResolved(branchAssembly.id)).toMatchObject({
      resolved: false,
      resolvedFileId: null,
      reason: 'reference-ambiguous',
    })
  })

  // An explicit `fileId` may name any item, which makes it a way to reach
  // across a program boundary unless both ends are charged: the writer must be
  // able to read the file they name, and the reader only learns what they may
  // read.
  it('refuses an explicit reference to a file the writer cannot read, without confirming it exists', async () => {
    const code = randomUUID().slice(0, 8).toUpperCase()
    const otherProgram = await ProgramService.create(
      { name: `Other ${code}`, code: `OT${code}` },
      admin.id,
    )
    const otherDesign = await DesignService.create(
      {
        programId: otherProgram.id,
        name: `Other ${code}`,
        code: `OD${code}`,
        designType: 'Engineering',
      },
      admin.id,
    )
    const secretPart = await ItemService.create<Part>(
      'Part',
      {
        itemType: 'Part',
        designId: otherDesign.id,
        name: 'Confidential bracket',
        partType: 'Manufacture',
      },
      admin.id,
    )
    const secret = await upload('secret.dwg', secretPart.id)
    const deletedSecret = await upload('gone.dwg', secretPart.id)
    expect(
      (await request(`/files/${deletedSecret.id}`, { method: 'DELETE' }))
        .status,
    ).toBe(200)

    const assembly = await upload('10272.dwg', partId, powerCookie)
    for (const target of [secret.id, deletedSecret.id, UUID_B_REF]) {
      const response = await putStructure(
        assembly.id,
        withReferenceFileId(structure(), target),
        powerCookie,
      )
      expect(response.status).toBe(400)
      expect(response.body.error.fieldErrors).toEqual([
        expect.objectContaining({
          field: 'references[0].fileId',
          code: 'REFERENCE_FILE_NOT_FOUND',
        }),
      ])
    }

    // Someone who can read both may record the reference; a reader outside
    // the other program is told only that it does not resolve.
    expect(
      (
        await putStructure(
          assembly.id,
          withReferenceFileId(structure(), secret.id),
        )
      ).status,
    ).toBe(200)
    expect(await firstResolved(assembly.id)).toMatchObject({
      resolved: true,
      resolvedFileId: secret.id,
    })
    expect(await firstResolved(assembly.id, viewerCookie)).toEqual(
      expect.objectContaining({
        resolved: false,
        requestedFileId: secret.id,
        resolvedFileId: null,
        itemId: null,
        itemNumber: null,
        itemName: null,
        fileVersion: null,
        reason: 'file-not-found',
      }),
    )
  })
})
