// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Cascadia PLM LLC

/**
 * Storing a converted derivative: it records what it was generated from
 *
 * Data-integrity gate. A conversion writes a `vault_files` row for a file the
 * PDM did not have before, and until the provenance columns existed nothing on
 * that row said which source file/version the converter read. A PDM that
 * cannot say which drawing a mesh came from is not the source of truth, and the
 * derivative chain is now also what the file list uses to put a source before
 * its derivatives.
 *
 * Invariants:
 * - a first-time converted output carries the source row's id and version and
 *   the converter identity/release;
 * - a retried attempt (same job storage path) converges on the row the earlier
 *   attempt wrote and refreshes its provenance with the bytes;
 * - a generated file with no source (a thumbnail) records no provenance rather
 *   than inventing one.
 *
 * Real-database tests: the store helper writes rows, which a mock cannot
 * exercise honestly. They need `TEST_DATABASE_URL`.
 *
 * Run: npx vitest run cascadia-workers-job/src/handlers/conversion.store.test.ts
 */

import {
  afterAll,
  afterEach,
  beforeAll,
  beforeEach,
  describe,
  expect,
  it,
} from 'vitest'
import { eq } from 'drizzle-orm'
import { vaultFiles } from '@cascadia/api/db/schema/vault'
import { TestDatabase } from '@test/helpers/db'
import { insertTestUser } from '@test/fixtures/users'
import { insertTestDocument } from '@test/fixtures/items'
import { storeGeneratedFile } from './conversion'
import type { DerivativeSource } from './conversion'
import type { VaultStorage } from '@cascadia/api/vault/storage/types'
import type { TestUser } from '@test/fixtures/users'

const FILE_NAME = '10209.step.glb'

const SOURCE: DerivativeSource = {
  sourceFileId: '11111111-1111-4111-8111-111111111111',
  sourceFileVersion: 3,
  converter: 'occt-wasm',
  converterVersion: 'v8.0.2-wasm.2-cascadia.3',
}

/** The vault is not what is under test: a storage adapter that keeps nothing. */
function memoryStorage(): VaultStorage {
  return {
    type: 'local',
    store: () => Promise.resolve(),
    retrieve: () => Promise.resolve(Buffer.alloc(0)),
    createReadStream: () => Promise.resolve(new ReadableStream()),
    delete: () => Promise.resolve(),
    exists: () => Promise.resolve(true),
    getSize: () => Promise.resolve(0),
  }
}

describe('storeGeneratedFile — derivative provenance', () => {
  const testDb = new TestDatabase()
  let user: TestUser
  let itemId: string
  let storage: VaultStorage

  beforeAll(() => testDb.setup())
  afterAll(() => testDb.teardown())

  beforeEach(async () => {
    await testDb.beginTransaction()
    user = await insertTestUser(testDb.db)
    const { item } = await insertTestDocument(testDb.db, null, user.id)
    itemId = item.id
    storage = memoryStorage()
  })

  afterEach(async () => {
    await testDb.rollback()
  })

  function store(options: {
    storagePath?: string
    derivative?: DerivativeSource
  }) {
    return storeGeneratedFile({
      itemId,
      branchId: null,
      storagePath: options.storagePath ?? `cad-output/job-1/${FILE_NAME}`,
      fileName: FILE_NAME,
      mimeType: 'model/gltf-binary',
      fileCategory: 'cad_model',
      data: Buffer.from('glb bytes'),
      uploadedBy: user.id,
      applicability: null,
      metadata: { software: 'occt-wasm' },
      ...(options.derivative && { derivative: options.derivative }),
      storage,
    })
  }

  async function rowsForItem() {
    return testDb.db
      .select({
        id: vaultFiles.id,
        isLatestVersion: vaultFiles.isLatestVersion,
        derivativeSourceFileId: vaultFiles.derivativeSourceFileId,
        derivativeSourceFileVersion: vaultFiles.derivativeSourceFileVersion,
        derivativeConverter: vaultFiles.derivativeConverter,
        derivativeConverterVersion: vaultFiles.derivativeConverterVersion,
      })
      .from(vaultFiles)
      .where(eq(vaultFiles.itemId, itemId))
  }

  it('records the source id/version and the converter on a converted output', async () => {
    const stored = await store({ derivative: SOURCE })

    const rows = await rowsForItem()
    expect(rows).toHaveLength(1)
    expect(rows[0]?.id).toBe(stored.fileId)
    expect(rows[0]?.isLatestVersion).toBe(true)
    expect(rows[0]?.derivativeSourceFileId).toBe(SOURCE.sourceFileId)
    expect(rows[0]?.derivativeSourceFileVersion).toBe(SOURCE.sourceFileVersion)
    expect(rows[0]?.derivativeConverter).toBe('occt-wasm')
    expect(rows[0]?.derivativeConverterVersion).toBe(SOURCE.converterVersion)
  })

  it('converges a retried attempt on one row and refreshes the provenance', async () => {
    const first = await store({ derivative: SOURCE })
    const retried = await store({
      derivative: { ...SOURCE, sourceFileVersion: 4 },
    })

    expect(retried.fileId).toBe(first.fileId)
    expect(retried.reused).toBe(true)
    const rows = await rowsForItem()
    expect(rows).toHaveLength(1)
    expect(rows[0]?.derivativeSourceFileVersion).toBe(4)
  })

  it('writes no provenance for a generated file with no source', async () => {
    await storeGeneratedFile({
      itemId,
      branchId: null,
      storagePath: 'cad-output/job-1/thumbnail.png',
      fileName: 'thumbnail.png',
      mimeType: 'image/png',
      fileCategory: 'thumbnail',
      data: Buffer.from('png bytes'),
      uploadedBy: user.id,
      applicability: null,
      metadata: {},
      storage,
    })

    const rows = await rowsForItem()
    expect(rows).toHaveLength(1)
    expect(rows[0]?.derivativeSourceFileId).toBeNull()
    expect(rows[0]?.derivativeConverter).toBeNull()
  })
})
