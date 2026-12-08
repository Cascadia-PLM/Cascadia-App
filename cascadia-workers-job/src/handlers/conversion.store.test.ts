// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Cascadia PLM LLC

/**
 * Storing a regenerated CAD derivative under the one-main-head rule
 *
 * Data-integrity gate, found live: converting a STEP that was already
 * converted failed the whole job with `duplicate key value violates unique
 * constraint "uq_vault_files_one_latest_main_head"`. Migration 0017 permits
 * exactly one branchless latest row per (item, lowercased file name,
 * applicability), and `storeGeneratedFile` used to insert every output — GLB,
 * STL, thumbnail — with `is_latest_version = true` without retiring the row
 * the previous conversion wrote. First-time conversions passed, which is why
 * it looked like a converter bug rather than a vault-write one; re-converting
 * an existing file is the path that exposes it.
 *
 * Invariants:
 * - a first-time output is one latest row (nothing to retire);
 * - a re-convert retires the previous main head in the same transaction as the
 *   insert, so exactly one latest row of that name remains and a failure
 *   cannot leave the file without one;
 * - the retired row loses the flags that only belong to the head;
 * - a retried attempt still converges on the row its earlier attempt wrote
 *   instead of adding a copy.
 *
 * These are real-database tests: the bug is a unique constraint and a
 * transaction, neither of which a mocked repository can reproduce honestly.
 * They need `TEST_DATABASE_URL` (see `cascadia-api/src/__tests__/README.md`).
 *
 * Run: npx vitest run cascadia-workers-job/src/handlers/conversion.store.test.ts
 */

import { createHash } from 'node:crypto'
import {
  afterAll,
  afterEach,
  beforeAll,
  beforeEach,
  describe,
  expect,
  it,
} from 'vitest'
import { and, eq, isNull } from 'drizzle-orm'
import { vaultFiles } from '@cascadia/api/db/schema/vault'
import { storeGeneratedFile } from './conversion'
import type { VaultStorage } from '@cascadia/api/vault/storage/types'
import type { TestUser } from '@/__tests__/fixtures/users'
import { TestDatabase } from '@/__tests__/helpers/db'
import { insertTestUser } from '@/__tests__/fixtures/users'
import { insertTestDocument } from '@/__tests__/fixtures/items'

/** The generated file a re-convert has to store over the previous one. */
const FILE_NAME = '10209.step.glb'
const JOB_OUTPUT_PREFIX = 'cad-output'

/** The vault is not what is under test: return a storage adapter that keeps nothing. */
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

describe('storeGeneratedFile — one latest main head per file', () => {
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
  afterEach(() => testDb.rollback())

  /**
   * One storage job's output, named the way a conversion names it. A fresh
   * job id in the path is what makes it a *new* conversion rather than a
   * retried attempt.
   */
  const store = (overrides: { storagePath?: string; data?: Buffer } = {}) =>
    storeGeneratedFile({
      itemId,
      branchId: null,
      storagePath:
        overrides.storagePath ??
        `${JOB_OUTPUT_PREFIX}/${crypto.randomUUID()}/${FILE_NAME}`,
      fileName: FILE_NAME,
      mimeType: 'model/gltf-binary',
      fileCategory: 'cad_model',
      data: overrides.data ?? Buffer.from('glb'),
      uploadedBy: user.id,
      applicability: null,
      metadata: { software: 'test-converter' },
      storage,
    })

  /** Every row this file has on main. */
  const rows = async () =>
    testDb.db
      .select()
      .from(vaultFiles)
      .where(
        and(
          eq(vaultFiles.itemId, itemId),
          eq(vaultFiles.originalFileName, FILE_NAME),
          isNull(vaultFiles.branchId),
        ),
      )

  it('stores a first-time output as the only latest row', async () => {
    const stored = await store()

    expect(stored.reused).toBe(false)
    const all = await rows()
    expect(all).toHaveLength(1)
    expect(all[0]?.id).toBe(stored.fileId)
    expect(all[0]?.isLatestVersion).toBe(true)
  })

  it('demotes the previous main head when the same file is converted again', async () => {
    const first = await store()

    // The conversion flow marks its output the item's primary model; a
    // superseded head must not keep that designation.
    await testDb.db
      .update(vaultFiles)
      .set({ isPrimaryModel: true })
      .where(eq(vaultFiles.id, first.fileId))

    const second = await store()

    expect(second.fileId).not.toBe(first.fileId)
    const all = await rows()
    expect(all).toHaveLength(2)
    const latest = all.filter((row) => row.isLatestVersion)
    expect(latest).toHaveLength(1)
    expect(latest[0]?.id).toBe(second.fileId)

    const retired = all.find((row) => row.id === first.fileId)
    expect(retired?.isLatestVersion).toBe(false)
    expect(retired?.isPrimaryModel).toBe(false)
  })

  it('refreshes a retried attempt on its own row instead of adding a copy', async () => {
    const storagePath = `${JOB_OUTPUT_PREFIX}/retried-attempt/${FILE_NAME}`
    const first = await store({ storagePath })
    const retriedData = Buffer.from('glb after retry')
    const retried = await store({ storagePath, data: retriedData })

    expect(retried.reused).toBe(true)
    expect(retried.fileId).toBe(first.fileId)
    const all = await rows()
    expect(all).toHaveLength(1)
    expect(all[0]?.isLatestVersion).toBe(true)
    // The retry rewrites hash and size to describe the bytes it just stored.
    expect(all[0]?.fileHash).toBe(
      createHash('sha256').update(retriedData).digest('hex'),
    )
    expect(all[0]?.fileSize).toBe(retriedData.length)
  })
})
