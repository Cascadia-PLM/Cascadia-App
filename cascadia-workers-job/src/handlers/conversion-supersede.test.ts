// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Cascadia PLM LLC

/**
 * A conversion replaces the meshes made from the same file before it
 *
 * Data-integrity gate. Every conversion inserts new rows. Left at that, four
 * check-ins of one part leave four current GLBs and four current STLs, all but
 * one pair showing a shape the part no longer has. Demoting too much is the
 * worse failure: it would take a file somebody supplied, or main's own, off
 * the item without a word.
 *
 * Invariants:
 * - after any sequence of conversions of one file, one GLB and one STL of it
 *   are current, made from its newest converted version; the others are kept
 *   as history under one run of version numbers;
 * - what no converter made from that file is untouched: an uploaded mesh, one
 *   of another source, item or branch, one somebody has checked out;
 * - a retry changes nothing but its own row, and a late older conversion ends
 *   up as history and not as the primary model;
 * - a release and a new item version carry one current mesh of a file.
 *
 * Run: npx vitest run cascadia-workers-job/src/handlers/conversion-supersede.test.ts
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
import { and, eq } from 'drizzle-orm'
import {
  branches,
  designs,
  jobs,
  programs,
  vaultFiles,
} from '@cascadia/api/db/schema'
import { takeFirst } from '@cascadia/api/db/take-first'
import { FileService } from '@cascadia/api/vault/services/FileService'
import { ConcurrentTestDatabase } from '@cascadia/api/__tests__/helpers/concurrent-db'
import { TestDatabase } from '@test/helpers/db'
import { insertTestUser, insertTestUserWithRole } from '@test/fixtures/users'
import { insertTestDocument } from '@test/fixtures/items'
import { storeGeneratedFile } from './conversion'
import type { VaultStorage } from '@cascadia/api/vault/storage/types'
import type { TestUser } from '@test/fixtures/users'

type Row = typeof vaultFiles.$inferSelect
type Db = TestDatabase['db']

/** The vault is not what is under test: a storage adapter that keeps nothing. */
const storage: VaultStorage = {
  type: 'local',
  store: () => Promise.resolve(),
  retrieve: () => Promise.resolve(Buffer.alloc(0)),
  createReadStream: () => Promise.resolve(new ReadableStream()),
  delete: () => Promise.resolve(),
  exists: () => Promise.resolve(true),
  getSize: () => Promise.resolve(0),
}

/** When a job was requested or a file uploaded, in order of the argument. */
const at = (minute: number) => new Date(Date.UTC(2026, 0, 1, 0, minute))

async function addFile(db: Db, values: Partial<Row> & { itemId: string }) {
  const name = values.fileName ?? 'bracket.step'
  return takeFirst(
    await db
      .insert(vaultFiles)
      .values({
        fileName: name,
        originalFileName: name,
        fileSize: 10,
        mimeType: 'application/step',
        fileHash: 'a'.repeat(64),
        storagePath: `files/${randomUUID()}/${name}`,
        uploadedBy: values.uploadedBy!,
        fileCategory: 'cad_model',
        ...values,
      })
      .returning(),
  )
}

/** Store one output of a job the way the handler does. */
function storeOutput(
  source: Row,
  options: {
    job: string
    format?: 'glb' | 'stl'
    itemId?: string
    branchId?: string | null
  },
) {
  const { job, format = 'glb' } = options
  const fileName = `${source.fileName}.${format}`
  return storeGeneratedFile({
    itemId: options.itemId ?? source.itemId,
    branchId:
      options.branchId === undefined ? source.branchId : options.branchId,
    storagePath: `cad-output/${job}/${fileName}`,
    fileName,
    mimeType: format === 'glb' ? 'model/gltf-binary' : 'model/stl',
    fileCategory: 'cad_model',
    data: Buffer.from(`${job} ${format}`),
    uploadedBy: source.uploadedBy,
    applicability: source.applicability,
    metadata: {},
    derivative: {
      sourceFileId: source.id,
      sourceFileVersion: source.fileVersion,
      converter: 'occt-wasm',
      converterVersion: null,
    },
    makePrimary: format === 'glb',
    storage,
  })
}

describe('a conversion and the meshes made before it', () => {
  const testDb = new TestDatabase()
  let user: TestUser
  let itemId: string
  let minute: number

  beforeAll(() => testDb.setup())
  afterAll(() => testDb.teardown())

  beforeEach(async () => {
    await testDb.beginTransaction()
    minute = 0
    user = await insertTestUser(testDb.db)
    itemId = await newItem()
  })

  afterEach(async () => {
    await testDb.rollback()
  })

  async function newItem() {
    return (await insertTestDocument(testDb.db, null, user.id)).item.id
  }

  const upload = (values: Partial<Row> = {}) =>
    addFile(testDb.db, {
      itemId,
      uploadedBy: user.id,
      uploadedAt: at(minute++),
      ...values,
    })

  async function patch(id: string, values: Partial<Row>) {
    await testDb.db.update(vaultFiles).set(values).where(eq(vaultFiles.id, id))
  }

  /** A new version of a file, as a check-in leaves the two rows. */
  async function checkIn(previous: Row) {
    await patch(previous.id, { isLatestVersion: false })
    return upload({
      itemId: previous.itemId,
      branchId: previous.branchId,
      fileName: previous.fileName,
      applicability: previous.applicability,
      fileVersion: previous.fileVersion + 1,
    })
  }

  async function requestJob() {
    const job = takeFirst(
      await testDb.db
        .insert(jobs)
        .values({
          type: 'conversion.cad.step-to-stl',
          payload: {},
          createdAt: at(minute++),
        })
        .returning({ id: jobs.id }),
    )
    return job.id
  }

  /** Both outputs of one conversion. */
  async function convert(
    source: Row,
    options: { job?: string; itemId?: string; branchId?: string | null } = {},
  ) {
    const job = options.job ?? (await requestJob())
    const glb = await storeOutput(source, { ...options, job })
    const stl = await storeOutput(source, { ...options, job, format: 'stl' })
    return { job, glb, stl }
  }

  async function row(id: string) {
    return takeFirst(
      await testDb.db.select().from(vaultFiles).where(eq(vaultFiles.id, id)),
    )
  }

  async function currentMeshes(ofItem = itemId, branchId?: string | null) {
    const rows = await testDb.db
      .select()
      .from(vaultFiles)
      .where(
        and(
          eq(vaultFiles.itemId, ofItem),
          eq(vaultFiles.isLatestVersion, true),
        ),
      )
    return rows
      .filter((file) => /\.(glb|stl)$/.test(file.fileName))
      .filter((file) => branchId === undefined || file.branchId === branchId)
      .map((file) => file.id)
      .sort()
  }

  const ids = (made: { glb: { fileId: string }; stl: { fileId: string } }) =>
    [made.glb.fileId, made.stl.fileId].sort()

  /** A design's main branch and a change order's. */
  async function twoBranches() {
    const unique = randomUUID().slice(0, 8)
    const program = takeFirst(
      await testDb.db
        .insert(programs)
        .values({ name: unique, code: unique, createdBy: user.id })
        .returning(),
    )
    const design = takeFirst(
      await testDb.db
        .insert(designs)
        .values({
          programId: program.id,
          name: unique,
          code: unique,
          createdBy: user.id,
        })
        .returning(),
    )
    const [main, eco] = await testDb.db
      .insert(branches)
      .values([
        {
          designId: design.id,
          name: 'main',
          branchType: 'main',
          createdBy: user.id,
        },
        {
          designId: design.id,
          name: `eco/${unique}`,
          branchType: 'eco',
          createdBy: user.id,
        },
      ])
      .returning()
    return { main: main!.id, eco: eco!.id }
  }

  it('leaves one GLB and one STL current after every check-in, the rest as history', async () => {
    let source = await upload()
    let last = await convert(source)
    for (let i = 0; i < 3; i++) {
      source = await checkIn(source)
      last = await convert(source)
    }

    expect(await currentMeshes()).toEqual(ids(last))
    const history = await FileService.listFileVersions(last.glb.fileId)
    expect(history.map((v) => v.fileVersion)).toEqual([4, 3, 2, 1])
    expect((await FileService.getPrimaryModel(itemId))?.id).toBe(
      last.glb.fileId,
    )
  })

  it('replaces the meshes of the same version converted again', async () => {
    const source = await upload()
    await convert(source)
    const again = await convert(source)

    expect(await currentMeshes()).toEqual(ids(again))
  })

  it('replaces only the format it makes again, but every format of an older version', async () => {
    const source = await upload()
    const first = await convert(source)
    const glb = await storeOutput(source, { job: await requestJob() })
    expect(await currentMeshes()).toEqual([glb.fileId, first.stl.fileId].sort())

    const next = await checkIn(source)
    const stl = await storeOutput(next, {
      job: await requestJob(),
      format: 'stl',
    })
    expect(await currentMeshes()).toEqual([stl.fileId])
    // The GLB was what the 3D view opened; the item must not lose its model.
    expect((await FileService.getPrimaryModel(itemId))?.id).toBe(stl.fileId)
  })

  it('replaces what the Python converter made from the file', async () => {
    const source = await upload()
    const python = await convert(source)
    for (const id of ids(python)) {
      await patch(id, { derivativeConverter: 'pythonocc-core' })
    }
    const next = await convert(await checkIn(source))

    expect(await currentMeshes()).toEqual(ids(next))
  })

  it('leaves a mesh a person supplied, even under the same name and source', async () => {
    const source = await upload()
    const theirs = await upload({
      fileName: 'bracket.step.glb',
      derivativeSourceFileId: source.id,
      derivativeSourceFileVersion: 1,
    })
    const made = await convert(await checkIn(source))

    expect(await currentMeshes()).toEqual([...ids(made), theirs.id].sort())
  })

  it('leaves the meshes of a separate file of the same name', async () => {
    const one = await upload()
    const other = await upload()
    const fromOne = await convert(one)
    const fromOther = await convert(other)
    expect(await currentMeshes()).toEqual(
      [...ids(fromOne), ...ids(fromOther)].sort(),
    )

    // Which of the two the first version belongs to can no longer be told.
    const next = await convert(await checkIn(one))
    expect(await currentMeshes()).toEqual(
      [...ids(fromOne), ...ids(fromOther), ...ids(next)].sort(),
    )
  })

  it('leaves the meshes of another item', async () => {
    const source = await upload()
    const otherItem = await newItem()
    const kept = await convert(source, { itemId: otherItem })
    await convert(await checkIn(source))

    expect(await currentMeshes(otherItem)).toEqual(ids(kept))
  })

  it('leaves a mesh that is checked out, lock and all, until it is checked in', async () => {
    const source = await upload()
    const first = await convert(source)
    await FileService.checkOutFile(first.glb.fileId, user.id)
    const second = await convert(await checkIn(source))

    expect(await row(first.glb.fileId)).toMatchObject({
      isLatestVersion: true,
      isCheckedOut: true,
      checkedOutBy: user.id,
    })
    expect(await currentMeshes()).toEqual(
      [first.glb.fileId, ...ids(second)].sort(),
    )
    expect((await FileService.getPrimaryModel(itemId))?.id).toBe(
      second.glb.fileId,
    )
  })

  describe('retries and order', () => {
    it('a retry updates its own row and supersedes nothing', async () => {
      const source = await upload()
      const first = await convert(source)
      const retried = await convert(source, { job: first.job })

      expect(ids(retried)).toEqual(ids(first))
      expect(await currentMeshes()).toEqual(ids(first))
    })

    it('a retry does not bring back a mesh a newer conversion replaced', async () => {
      const source = await upload()
      const old = await convert(source)
      const current = await convert(await checkIn(source))
      const retried = await convert(source, { job: old.job })

      expect(retried.glb).toMatchObject({ reused: true, isCurrent: false })
      expect(await currentMeshes()).toEqual(ids(current))
      expect((await FileService.getPrimaryModel(itemId))?.id).toBe(
        current.glb.fileId,
      )
    })

    it('a conversion of an older version that finishes late is history', async () => {
      const source = await upload()
      const lateJob = await requestJob()
      const current = await convert(await checkIn(source))
      const late = await convert(source, { job: lateJob })

      expect(late.glb.isCurrent).toBe(false)
      expect(await currentMeshes()).toEqual(ids(current))
      expect((await FileService.getPrimaryModel(itemId))?.id).toBe(
        current.glb.fileId,
      )
    })

    it('of two conversions of one version, the one requested last wins', async () => {
      const source = await upload()
      const lateJob = await requestJob()
      const current = await convert(source)
      await convert(source, { job: lateJob })

      expect(await currentMeshes()).toEqual(ids(current))
    })
  })

  describe('branches', () => {
    it("does not touch main's files when a change order converts on main's row", async () => {
      const { main, eco } = await twoBranches()
      const source = await upload()
      const onMain = await convert(source)
      const before = [
        await row(onMain.glb.fileId),
        await row(onMain.stl.fileId),
      ]

      const first = await convert(source, { branchId: eco })
      const second = await convert(source, { branchId: eco })

      expect([
        await row(onMain.glb.fileId),
        await row(onMain.stl.fileId),
      ]).toEqual(before)
      expect(await currentMeshes(itemId, eco)).toEqual(ids(second))
      expect((await row(first.glb.fileId)).fileVersion).toBe(1)

      // Files on no branch and files tagged with main are both main's.
      const again = await convert(source, { branchId: main })
      expect(await currentMeshes(itemId, null)).toEqual([])
      expect(await currentMeshes(itemId, main)).toEqual(ids(again))
      expect(await currentMeshes(itemId, eco)).toEqual(ids(second))
    })

    it("a release in place puts the change order's mesh in place of main's", async () => {
      const { eco } = await twoBranches()
      const source = await upload()
      await convert(source)
      await convert(source, { branchId: eco })
      const last = await convert(source, { branchId: eco })
      await FileService.promoteFilesToMain(eco, [itemId])

      expect(await currentMeshes()).toEqual(ids(last))
      expect((await FileService.getPrimaryModel(itemId))?.id).toBe(
        last.glb.fileId,
      )
    })

    it('goes on from the copies on a new version of the item', async () => {
      const { eco } = await twoBranches()
      const source = await upload()
      const onMain = await convert(source)
      const workingCopy = await newItem()
      await FileService.copyFilesToItem({
        sourceItemId: itemId,
        targetItemId: workingCopy,
        visibleOn: { branchId: eco },
        branchId: eco,
      })
      const copiedSource = takeFirst(
        await testDb.db
          .select()
          .from(vaultFiles)
          .where(
            and(
              eq(vaultFiles.itemId, workingCopy),
              eq(vaultFiles.fileName, source.fileName),
            ),
          ),
      )
      const made = await convert(await checkIn(copiedSource))

      expect(await currentMeshes(workingCopy)).toEqual(ids(made))
      expect((await row(made.glb.fileId)).fileVersion).toBe(2)
      expect(await currentMeshes()).toEqual(ids(onMain))

      await FileService.promoteFilesToMain(eco, [workingCopy])
      expect(await currentMeshes(workingCopy)).toEqual(ids(made))
    })

    it('a file that replaced another at a release replaces its meshes too', async () => {
      const { eco } = await twoBranches()
      const old = await checkIn(await upload())
      await convert(old)
      const replacement = await upload({ branchId: eco })
      await FileService.promoteFilesToMain(eco, [itemId])
      const made = await convert(await row(replacement.id))

      expect(await currentMeshes()).toEqual(ids(made))
    })
  })

  it('follows a source to the next version of its own item', async () => {
    // A document's STEP converted onto a part: the part's meshes name the row
    // on the document version they were made from.
    const document = await insertTestDocument(testDb.db, null, user.id)
    const revised = await insertTestDocument(testDb.db, null, user.id, {
      masterId: document.item.masterId,
      revision: 'B',
    })
    const source = await upload({ itemId: document.item.id })
    await convert(source, { itemId })
    await FileService.copyFilesToItem({
      sourceItemId: document.item.id,
      targetItemId: revised.item.id,
      visibleOn: 'every-branch',
    })
    const copied = takeFirst(
      await testDb.db
        .select()
        .from(vaultFiles)
        .where(eq(vaultFiles.itemId, revised.item.id)),
    )
    const made = await convert(await checkIn(copied), { itemId })

    expect(await currentMeshes()).toEqual(ids(made))
  })
})

describe('conversions finishing at the same moment', () => {
  const concurrent = new ConcurrentTestDatabase()

  beforeAll(() => concurrent.setup())
  afterAll(() => concurrent.teardown())
  afterEach(() => concurrent.cleanup())

  it('leave one current mesh, under distinct version numbers', async () => {
    const { user } = await insertTestUserWithRole(concurrent.db, 'User')
    concurrent.trackUser(user.id)
    const { item } = await insertTestDocument(concurrent.db, null, user.id)
    const source = await addFile(concurrent.db, {
      itemId: item.id,
      uploadedBy: user.id,
    })
    await Promise.all(
      Array.from({ length: 4 }, () =>
        storeOutput(source, { job: randomUUID() }),
      ),
    )

    const meshes = (
      await concurrent.db
        .select()
        .from(vaultFiles)
        .where(eq(vaultFiles.itemId, item.id))
    ).filter((file) => file.id !== source.id)
    expect(meshes.filter((file) => file.isLatestVersion)).toHaveLength(1)
    expect(meshes.filter((file) => file.isPrimaryModel)).toHaveLength(1)
    expect(meshes.map((file) => file.fileVersion).sort()).toEqual([1, 2, 3, 4])
  })
})
