// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Cascadia PLM LLC

/**
 * FileService + structure snapshots: copied file rows carry their snapshots,
 * and references inside the snapshot follow the copy set the same way source
 * links do. Also the service-level payload ceiling (the HTTP path has its own
 * test for status/field shape).
 *
 * Run: npx vitest run cascadia-api/src/vault/services/FileService.structure.test.ts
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
import { eq } from 'drizzle-orm'
import { FileService } from './FileService'
import { FileStructureService } from './FileStructureService'
import type { CadFileStructure } from '@cascadia/commons/vault/file-structure'
import type { TestUser } from '@/__tests__/fixtures/users'
import { insertTestUser } from '@/__tests__/fixtures/users'
import { insertTestPart } from '@/__tests__/fixtures/items'
import { TestDatabase } from '@/__tests__/helpers/db'
import { cadFileStructures, vaultFiles } from '@/db/schema'
import { takeFirst } from '@/db/take-first'
import { ValidationError } from '@/errors'
import { LocalFileStorage, StorageFactory } from '@/vault/storage'

const testDb = new TestDatabase()

let user: TestUser
let vaultRoot: string

beforeAll(async () => {
  await testDb.setup()
  vaultRoot = '/tmp/cascadia-structure-copy-test'
})

afterAll(async () => {
  await testDb.teardown()
})

beforeEach(async () => {
  await testDb.beginTransaction()
  user = await insertTestUser(testDb.db)
  vi.spyOn(StorageFactory, 'createFromSettings').mockResolvedValue(
    new LocalFileStorage(vaultRoot),
  )
})

afterEach(async () => {
  vi.restoreAllMocks()
  await testDb.rollback()
})

function fileRow(itemId: string, name: string) {
  return {
    itemId,
    fileName: name,
    originalFileName: name,
    fileSize: 100,
    mimeType: 'application/octet-stream',
    fileHash: 'b'.repeat(64),
    storagePath: `test/${randomUUID()}-${name}`,
    uploadedBy: user.id,
  }
}

function snapshotWithRefs(
  references: CadFileStructure['references'],
): CadFileStructure {
  return {
    schemaVersion: 2,
    cadSystem: 'BricsCAD V27.1',
    generator: 'cascadia-bricscad-connector/1.5.15',
    rows: [
      {
        rowKey: 'r1',
        cadLine: '1',
        parentRowKey: null,
        class: 'external',
        name: '10271',
        label: '10271',
        quantity: 1,
        occurrencePaths: [['499']],
      },
    ],
    references,
  }
}

async function insertSnapshot(fileId: string, snapshot: CadFileStructure) {
  await testDb.db.insert(cadFileStructures).values({
    vaultFileId: fileId,
    snapshot,
    createdBy: user.id,
    updatedBy: user.id,
  })
}

describe('FileService + structure snapshots', () => {
  it('copyFilesToItem copies snapshots and remaps references inside the copy set', async () => {
    const source = await insertTestPart(testDb.db, null, user.id)
    const target = await insertTestPart(testDb.db, null, user.id)
    const unrelated = await insertTestPart(testDb.db, null, user.id)

    const { item: other } = await insertTestPart(testDb.db, null, user.id)
    const sourceA = takeFirst(
      await testDb.db
        .insert(vaultFiles)
        .values(fileRow(source.item.id, '10272.dwg'))
        .returning(),
    )
    const sourceB = takeFirst(
      await testDb.db
        .insert(vaultFiles)
        .values(fileRow(source.item.id, '10271.dwg'))
        .returning(),
    )
    const sourceOther = takeFirst(
      await testDb.db
        .insert(vaultFiles)
        .values(fileRow(other.id, '10292.dwg'))
        .returning(),
    )
    // An unrelated item's file must never receive a snapshot.
    await testDb.db
      .insert(vaultFiles)
      .values(fileRow(unrelated.item.id, '10293.dwg'))

    const snapshotA = snapshotWithRefs([
      {
        path: '..\\10271.dwg',
        fileName: '10271.dwg',
        occurrencePaths: [['499']],
        fileId: sourceB.id,
      },
      {
        path: '..\\10292.dwg',
        fileName: '10292.dwg',
        occurrencePaths: [['ABC']],
        fileId: sourceOther.id,
      },
      {
        path: '..\\path-only.dwg',
        fileName: 'path-only.dwg',
        occurrencePaths: [],
      },
    ])
    const snapshotB = snapshotWithRefs([
      {
        path: '..\\10272.dwg',
        fileName: '10272.dwg',
        occurrencePaths: [['X']],
        fileId: sourceA.id,
      },
    ])
    await insertSnapshot(sourceA.id, snapshotA)
    await insertSnapshot(sourceB.id, snapshotB)

    const copied = await FileService.copyFilesToItem({
      sourceItemId: source.item.id,
      targetItemId: target.item.id,
      visibleOn: { branchId: null },
      branchId: null,
    })
    expect(copied).toBe(2)

    const targetFiles = await testDb.db
      .select()
      .from(vaultFiles)
      .where(eq(vaultFiles.itemId, target.item.id))
    expect(targetFiles).toHaveLength(2)
    const targetA = targetFiles.find(
      (file) => file.originalFileName === '10272.dwg',
    )!
    const targetB = targetFiles.find(
      (file) => file.originalFileName === '10271.dwg',
    )!

    const copiedA = takeFirst(
      await testDb.db
        .select()
        .from(cadFileStructures)
        .where(eq(cadFileStructures.vaultFileId, targetA.id)),
    )
    const copiedB = takeFirst(
      await testDb.db
        .select()
        .from(cadFileStructures)
        .where(eq(cadFileStructures.vaultFileId, targetB.id)),
    )
    expect(copiedA.snapshot.references.map((r) => r.fileId)).toEqual([
      targetB.id, // followed its copy
      sourceOther.id, // outside the set keeps the recorded id
      undefined,
    ])
    expect(copiedB.snapshot.references.map((r) => r.fileId)).toEqual([
      targetA.id,
    ])
    // Audit columns travel with the copied snapshot.
    expect(copiedA.createdBy).toBe(user.id)

    // Only the two copied file rows have snapshots.
    const allSnapshots = await testDb.db
      .select({ vaultFileId: cadFileStructures.vaultFileId })
      .from(cadFileStructures)
    const targetSnapshots = allSnapshots.filter(
      (row) => row.vaultFileId === targetA.id || row.vaultFileId === targetB.id,
    )
    expect(targetSnapshots).toHaveLength(2)

    // Source snapshots are untouched.
    const sourceSnapshotA = takeFirst(
      await testDb.db
        .select()
        .from(cadFileStructures)
        .where(eq(cadFileStructures.vaultFileId, sourceA.id)),
    )
    expect(sourceSnapshotA.snapshot).toEqual(snapshotA)
  })

  it('a subset copy keeps the recorded reference id for files not copied', async () => {
    const source = await insertTestPart(testDb.db, null, user.id)
    const target = await insertTestPart(testDb.db, null, user.id)
    const sourceA = takeFirst(
      await testDb.db
        .insert(vaultFiles)
        .values(fileRow(source.item.id, '10272.dwg'))
        .returning(),
    )
    const sourceB = takeFirst(
      await testDb.db
        .insert(vaultFiles)
        .values(fileRow(source.item.id, '10271.dwg'))
        .returning(),
    )
    await insertSnapshot(
      sourceA.id,
      snapshotWithRefs([
        {
          path: '..\\10271.dwg',
          fileName: '10271.dwg',
          occurrencePaths: [],
          fileId: sourceB.id,
        },
      ]),
    )

    const copied = await FileService.copyFilesToItem({
      sourceItemId: source.item.id,
      targetItemId: target.item.id,
      visibleOn: { branchId: null },
      branchId: null,
      only: new Set([sourceA.id]),
    })
    expect(copied).toBe(1)

    const targetA = takeFirst(
      await testDb.db
        .select()
        .from(vaultFiles)
        .where(eq(vaultFiles.itemId, target.item.id)),
    )
    const copiedA = takeFirst(
      await testDb.db
        .select()
        .from(cadFileStructures)
        .where(eq(cadFileStructures.vaultFileId, targetA.id)),
    )
    expect(copiedA.snapshot.references.map((r) => r.fileId)).toEqual([
      sourceB.id,
    ])
  })

  it('rejects a snapshot whose serialized payload exceeds the cap', async () => {
    const part = await insertTestPart(testDb.db, null, user.id)
    const native = takeFirst(
      await testDb.db
        .insert(vaultFiles)
        .values(fileRow(part.item.id, '10272.dwg'))
        .returning(),
    )
    const big = 'x'.repeat(4000)
    const properties: Record<string, string> = {}
    for (let i = 0; i < 500; i++) properties[`key_${i}`] = big
    const huge: CadFileStructure = {
      schemaVersion: 2,
      cadSystem: 'BricsCAD V27.1',
      generator: 'cascadia-bricscad-connector/1.5.15',
      rows: Array.from({ length: 5 }, (_, i) => ({
        rowKey: `r${i}`,
        class: 'local',
        name: `r${i}`,
        label: `r${i}`,
        quantity: 1,
        occurrencePaths: [],
        properties,
      })),
      references: [],
    }
    let caught: unknown
    try {
      await FileStructureService.putStructure({
        fileId: native.id,
        snapshot: huge,
        userId: user.id,
      })
    } catch (error) {
      caught = error
    }
    expect(caught).toBeInstanceOf(ValidationError)
    expect((caught as ValidationError).fieldErrors).toContainEqual(
      expect.objectContaining({
        field: 'snapshot',
        code: 'SNAPSHOT_TOO_LARGE',
      }),
    )
    expect(
      await testDb.db
        .select()
        .from(cadFileStructures)
        .where(eq(cadFileStructures.vaultFileId, native.id)),
    ).toHaveLength(0)
  })
})
