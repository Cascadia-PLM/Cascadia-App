// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Cascadia PLM LLC

/**
 * Design clone: CAD structure snapshots follow the cloned file rows.
 *
 * The clone handler inserts vault_files rows directly (it does not go through
 * FileService.copyFilesToItem), so it copies snapshots itself. A reference to
 * a file that is part of the clone set must follow its copy; a reference to a
 * file outside the clone (another design) keeps its recorded id; a deleted
 * source file copies neither its row nor its snapshot.
 *
 * Run: npx vitest run cascadia-workers-job/src/handlers/design-clone.structure.test.ts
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
import { TestDatabase } from '@test/helpers/db'
import { insertTestUser } from '@test/fixtures/users'
import {
  cadFileStructures,
  itemVersions,
  items,
  parts,
  programs,
  vaultFiles,
} from '@cascadia/api/db/schema'
import { takeFirst } from '@cascadia/api/db/take-first'
import { ItemTypeRegistry } from '@cascadia/api/items/registry'
import { DesignService } from '@cascadia/api/services/DesignService'
import { LifecycleService } from '@cascadia/api/services/LifecycleService'
import type { CadFileStructure } from '@cascadia/commons/vault/file-structure'
import type { TestUser } from '@test/fixtures/users'
import type { JobContext } from '@cascadia/api/jobs/types'
import { cloneDesignHandler } from './design-clone'

import '@cascadia/api/items/registerItemTypes.server'

function jobContext(): JobContext {
  return {
    jobId: randomUUID(),
    attempt: 1,
    updateProgress: () => Promise.resolve(),
    log: {
      debug: () => Promise.resolve(),
      info: () => Promise.resolve(),
      warn: () => Promise.resolve(),
      error: () => Promise.resolve(),
    },
    signal: new AbortController().signal,
  }
}

function snapshot(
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

describe('cloneDesignHandler — structure snapshots', () => {
  const testDb = new TestDatabase()
  let user: TestUser
  let programId: string
  let uniquePrefix: string

  beforeAll(async () => {
    await testDb.setup()
    await ItemTypeRegistry.reload()
  })

  afterAll(async () => {
    await testDb.teardown()
  })

  beforeEach(async () => {
    await testDb.beginTransaction()
    uniquePrefix = `DCS${Date.now()}-${Math.random().toString(36).slice(2, 6).toUpperCase()}`
    user = await insertTestUser(testDb.db)
    const program = takeFirst(
      await testDb.db
        .insert(programs)
        .values({
          name: 'Clone Structure Program',
          code: `PROG-${uniquePrefix}`,
          createdBy: user.id,
        })
        .returning(),
    )
    programId = program.id
  })

  afterEach(async () => {
    await testDb.rollback()
  })

  async function createDesign(code: string) {
    return DesignService.create(
      {
        programId,
        name: `Design ${code}`,
        code,
        designType: 'Engineering',
      },
      user.id,
    )
  }

  async function addPart(
    designId: string,
    commitId: string,
    suffix: string,
  ): Promise<string> {
    const item = takeFirst(
      await testDb.db
        .insert(items)
        .values({
          masterId: randomUUID(),
          designId,
          itemNumber: `${uniquePrefix}-${suffix}`,
          revision: 'A',
          itemType: 'Part',
          name: `Part ${suffix}`,
          state: await LifecycleService.getInitialStateId('Part'),
          isCurrent: true,
          commitId,
          createdBy: user.id,
          modifiedBy: user.id,
        })
        .returning(),
    )
    await testDb.db.insert(itemVersions).values({
      itemId: item.id,
      commitId,
      changeType: 'added',
    })
    await testDb.db.insert(parts).values({
      itemId: item.id,
      partType: 'Manufacture',
    })
    return item.id
  }

  async function addFile(itemId: string, name: string) {
    return takeFirst(
      await testDb.db
        .insert(vaultFiles)
        .values({
          itemId,
          fileName: name,
          originalFileName: name,
          fileSize: 100,
          mimeType: 'application/octet-stream',
          fileHash: 'c'.repeat(64),
          storagePath: `clone/${randomUUID()}-${name}`,
          uploadedBy: user.id,
        })
        .returning(),
    )
  }

  async function addSnapshot(vaultFileId: string, structure: CadFileStructure) {
    await testDb.db.insert(cadFileStructures).values({
      vaultFileId,
      snapshot: structure,
      createdBy: user.id,
      updatedBy: user.id,
    })
  }

  it('copies snapshots for cloned files and remaps references inside the clone set', async () => {
    const source = await createDesign(`${uniquePrefix}-SRC`)
    const initialCommit = source.initialCommit
    if (!initialCommit)
      throw new Error('Engineering design needs an initial commit')

    const assemblyId = await addPart(source.id, initialCommit.id, 'ASSY')
    const xrefId = await addPart(source.id, initialCommit.id, 'XREF')

    // An external item in another design (not cloned) and a deleted source file.
    const externalDesign = await createDesign(`${uniquePrefix}-EXT`)
    if (!externalDesign.initialCommit) throw new Error('missing initial commit')
    const externalItemId = await addPart(
      externalDesign.id,
      externalDesign.initialCommit.id,
      'EXT',
    )

    const assemblyFile = await addFile(assemblyId, '10272.dwg')
    const xrefFile = await addFile(xrefId, '10271.dwg')
    const externalFile = await addFile(externalItemId, '10292.dwg')
    const deletedFile = takeFirst(
      await testDb.db
        .insert(vaultFiles)
        .values({
          itemId: assemblyId,
          fileName: 'old.dwg',
          originalFileName: 'old.dwg',
          fileSize: 10,
          mimeType: 'application/octet-stream',
          fileHash: 'd'.repeat(64),
          storagePath: `clone/${randomUUID()}-old.dwg`,
          uploadedBy: user.id,
          deletedAt: new Date(),
          deletedBy: user.id,
          isLatestVersion: false,
        })
        .returning(),
    )

    await addSnapshot(
      assemblyFile.id,
      snapshot([
        {
          path: '..\\10271.dwg',
          fileName: '10271.dwg',
          occurrencePaths: [['499']],
          fileId: xrefFile.id,
        },
        {
          path: '..\\10292.dwg',
          fileName: '10292.dwg',
          occurrencePaths: [['ABC']],
          fileId: externalFile.id,
        },
        {
          path: 'path-only.dwg',
          fileName: 'path-only.dwg',
          occurrencePaths: [],
        },
      ]),
    )
    await addSnapshot(
      xrefFile.id,
      snapshot([
        {
          path: '..\\10272.dwg',
          fileName: '10272.dwg',
          occurrencePaths: [['X']],
          fileId: assemblyFile.id,
        },
      ]),
    )
    await addSnapshot(deletedFile.id, snapshot([]))

    const result = await cloneDesignHandler.execute(
      {
        sourceDesignId: source.id,
        targetCode: `${uniquePrefix}-TGT`,
        targetName: 'Cloned Design',
        userId: user.id,
      },
      jobContext(),
    )
    expect(result.itemsCloned).toBe(2)
    expect(result.filesReferenced).toBe(2)

    const clonedItems = await testDb.db
      .select()
      .from(items)
      .where(eq(items.designId, result.designId))
    const clonedAssembly = clonedItems.find(
      (item) => item.usageOf === assemblyId,
    )!
    const clonedXref = clonedItems.find((item) => item.usageOf === xrefId)!
    expect(clonedAssembly).toBeTruthy()
    expect(clonedXref).toBeTruthy()

    const clonedAssemblyFile = takeFirst(
      await testDb.db
        .select()
        .from(vaultFiles)
        .where(
          and(
            eq(vaultFiles.itemId, clonedAssembly.id),
            eq(vaultFiles.originalFileName, '10272.dwg'),
          ),
        ),
    )!
    const clonedXrefFile = takeFirst(
      await testDb.db
        .select()
        .from(vaultFiles)
        .where(
          and(
            eq(vaultFiles.itemId, clonedXref.id),
            eq(vaultFiles.originalFileName, '10271.dwg'),
          ),
        ),
    )!

    const copiedAssembly = takeFirst(
      await testDb.db
        .select()
        .from(cadFileStructures)
        .where(eq(cadFileStructures.vaultFileId, clonedAssemblyFile.id)),
    )
    const copiedXref = takeFirst(
      await testDb.db
        .select()
        .from(cadFileStructures)
        .where(eq(cadFileStructures.vaultFileId, clonedXrefFile.id)),
    )
    expect(copiedAssembly).toBeTruthy()
    expect(copiedXref).toBeTruthy()

    // References inside the clone set follow the copies; the external file and
    // the path-only reference keep what the connector recorded.
    expect(
      copiedAssembly!.snapshot.references.map((ref) => ref.fileId),
    ).toEqual([clonedXrefFile.id, externalFile.id, undefined])
    expect(copiedXref!.snapshot.references[0]?.fileId).toBe(
      clonedAssemblyFile.id,
    )

    // Deleted source file: no cloned row (and its original snapshot is not
    // copied onto anything in the clone — the clone's snapshots are only the
    // two copied files').
    const snapshotsInClone = await testDb.db
      .select({ vaultFileId: cadFileStructures.vaultFileId })
      .from(cadFileStructures)
    const cloneFileIds = new Set(
      (
        await testDb.db
          .select({ id: vaultFiles.id })
          .from(vaultFiles)
          .where(eq(vaultFiles.itemId, clonedAssembly.id))
      ).map((row) => row.id),
    )
    const clonedXrefFiles = await testDb.db
      .select({ id: vaultFiles.id })
      .from(vaultFiles)
      .where(eq(vaultFiles.itemId, clonedXref.id))
    for (const row of clonedXrefFiles) cloneFileIds.add(row.id)
    const cloneSnapshots = snapshotsInClone.filter((row) =>
      cloneFileIds.has(row.vaultFileId),
    )
    expect(cloneSnapshots).toHaveLength(2)
    expect(
      cloneSnapshots.some((row) => row.vaultFileId === deletedFile.id),
    ).toBe(false)
    // The deleted source file keeps its own original snapshot row.
    expect(
      (
        await testDb.db
          .select()
          .from(cadFileStructures)
          .where(eq(cadFileStructures.vaultFileId, deletedFile.id))
      ).length,
    ).toBe(1)
    const clonedFiles = await testDb.db
      .select()
      .from(vaultFiles)
      .where(eq(vaultFiles.itemId, clonedAssembly.id))
    expect(clonedFiles.map((file) => file.originalFileName)).toEqual([
      '10272.dwg',
    ])

    // Source snapshots are unchanged.
    const originalAssembly = takeFirst(
      await testDb.db
        .select()
        .from(cadFileStructures)
        .where(eq(cadFileStructures.vaultFileId, assemblyFile.id)),
    )
    expect(originalAssembly!.snapshot.references[0]?.fileId).toBe(xrefFile.id)
    const externalSnapshots = await testDb.db
      .select()
      .from(cadFileStructures)
      .where(eq(cadFileStructures.vaultFileId, externalFile.id))
    expect(externalSnapshots).toHaveLength(0)
  })
})
