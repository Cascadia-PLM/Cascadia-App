// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Cascadia PLM LLC

/**
 * FileService — derivative provenance set by an upload
 *
 * Data-integrity gate. A converter records the file it generated a derivative
 * from; an upload may now record it too, so a connector exporting STEP from the
 * native DWG completes the chain without a converter in the middle. What the
 * link promises: it points at an undeleted file of the *same item*, it names
 * the version that file had, and a new version of the derivative claims only
 * what somebody said about it. What happens to links when a change order copies
 * and releases the rows is in `FileService.provenance.race.test.ts`.
 *
 * Bytes go to a throwaway directory under the OS temp dir, never the dev vault.
 *
 * Run: npx vitest run cascadia-api/src/vault/services/FileService.provenance.test.ts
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
import { eq } from 'drizzle-orm'
import { FileService } from './FileService'
import type { FileRecord } from '@cascadia/commons/vault/types'
import type { TestUser } from '@/__tests__/fixtures/users'
import { TestDatabase } from '@/__tests__/helpers/db'
import { insertTestUser } from '@/__tests__/fixtures/users'
import { insertTestPart } from '@/__tests__/fixtures/items'
import { vaultFiles } from '@/db/schema'
import { takeFirst } from '@/db/take-first'
import { LocalFileStorage, StorageFactory } from '@/vault/storage'
import { NotFoundError, ValidationError } from '@/errors'

const MIME = 'application/octet-stream'

describe('FileService — derivative provenance from an upload', () => {
  const testDb = new TestDatabase()

  let vaultRoot: string
  let storage: LocalFileStorage
  let user: TestUser
  let itemId: string
  let otherItemId: string
  let bytesWritten = 0

  beforeAll(async () => {
    await testDb.setup()
    vaultRoot = await mkdtemp(join(tmpdir(), 'cascadia-vault-provenance-'))
    storage = new LocalFileStorage(vaultRoot)
  })

  afterAll(async () => {
    await testDb.teardown()
    await rm(vaultRoot, { recursive: true, force: true })
  })

  beforeEach(async () => {
    await testDb.beginTransaction()
    vi.spyOn(StorageFactory, 'createFromSettings').mockResolvedValue(storage)

    user = await insertTestUser(testDb.db)
    itemId = (
      await insertTestPart(testDb.db, null, user.id, {
        itemNumber: `PROV-${randomUUID().slice(0, 8)}`,
      })
    ).item.id
    otherItemId = (
      await insertTestPart(testDb.db, null, user.id, {
        itemNumber: `OTHER-${randomUUID().slice(0, 8)}`,
      })
    ).item.id
  })

  afterEach(async () => {
    await testDb.rollback()
  })

  /** Distinct bytes per call, so no two uploads share a content hash. */
  const bytesFor = (name: string) => Buffer.from(`${name} #${++bytesWritten}`)

  async function upload(
    targetItemId: string,
    name: string,
    derivativeSourceFileId?: string,
  ): Promise<FileRecord> {
    const file = bytesFor(name)
    return FileService.uploadFile({
      itemId: targetItemId,
      file,
      metadata: { originalFileName: name, mimeType: MIME, size: file.length },
      uploadedBy: user.id,
      derivativeSourceFileId,
    })
  }

  async function checkIn(
    fileId: string,
    name: string,
    derivativeSourceFileId?: string,
  ): Promise<FileRecord> {
    const data = bytesFor(name)
    await FileService.checkOutFile(fileId, user.id)
    const next = await FileService.checkInFile(
      fileId,
      user.id,
      data,
      { originalFileName: name, mimeType: MIME, size: data.length },
      derivativeSourceFileId,
    )
    if (!next) throw new Error('check-in with new bytes made no version')
    return next
  }

  it('records the source and its version at upload time', async () => {
    const dwg = await upload(itemId, 'PN.dwg')
    const step = await upload(itemId, 'PN.step', dwg.id)

    expect(step.derivativeSourceFileId).toBe(dwg.id)
    expect(step.derivativeSourceFileVersion).toBe(dwg.fileVersion)
    expect(step.derivativeConverter).toBeNull()
  })

  it('builds a chain: GLB derived from the STEP derived from the DWG', async () => {
    const dwg = await upload(itemId, 'PN.dwg')
    const step = await upload(itemId, 'PN.step', dwg.id)
    const glb = await upload(itemId, 'PN.step.glb', step.id)

    expect(glb.derivativeSourceFileId).toBe(step.id)
    expect(glb.derivativeSourceFileVersion).toBe(step.fileVersion)
    // The middle link is recorded too, so the chain reaches the DWG.
    const stepRow = takeFirst(
      await testDb.db
        .select({ source: vaultFiles.derivativeSourceFileId })
        .from(vaultFiles)
        .where(eq(vaultFiles.id, step.id)),
    )
    expect(stepRow.source).toBe(dwg.id)
  })

  it('refuses a source that belongs to another item', async () => {
    const foreign = await upload(otherItemId, 'OTHER.dwg')

    await expect(upload(itemId, 'PN.step', foreign.id)).rejects.toBeInstanceOf(
      ValidationError,
    )
  })

  it('refuses a source that no longer exists', async () => {
    await expect(
      upload(itemId, 'PN.step', randomUUID()),
    ).rejects.toBeInstanceOf(NotFoundError)
  })

  it('refuses a deleted source', async () => {
    const dwg = await upload(itemId, 'PN.dwg')
    await FileService.deleteFile(dwg.id, user.id)

    await expect(upload(itemId, 'PN.step', dwg.id)).rejects.toBeInstanceOf(
      ValidationError,
    )
  })

  it('accepts an older version, and records that version', async () => {
    const dwg = await upload(itemId, 'PN.dwg')
    const next = await checkIn(dwg.id, 'PN.dwg')

    const late = await upload(itemId, 'PN.step', dwg.id)
    const current = await upload(itemId, 'PN.igs', next.id)

    expect(late.derivativeSourceFileVersion).toBe(1)
    expect(current.derivativeSourceFileVersion).toBe(2)
  })

  describe('a derivative checked in as a new version', () => {
    async function convertedStep() {
      const dwg = await upload(itemId, 'PN.dwg')
      const step = await upload(itemId, 'PN.step', dwg.id)
      await testDb.db
        .update(vaultFiles)
        .set({ derivativeConverter: 'tool', derivativeConverterVersion: '1' })
        .where(eq(vaultFiles.id, step.id))
      return { dwg, step }
    }

    it('records the source it was checked in with', async () => {
      const { dwg, step } = await convertedStep()
      const dwg2 = await checkIn(dwg.id, 'PN.dwg')

      const next = await checkIn(step.id, 'PN.step', dwg2.id)

      expect(next).toMatchObject({
        derivativeSourceFileId: dwg2.id,
        derivativeSourceFileVersion: 2,
        derivativeConverter: null,
        derivativeConverterVersion: null,
      })
    })

    it('keeps the source but claims no version or converter when nobody says', async () => {
      const { dwg, step } = await convertedStep()

      const next = await checkIn(step.id, 'PN.step')

      expect(next).toMatchObject({
        derivativeSourceFileId: dwg.id,
        derivativeSourceFileVersion: null,
        derivativeConverter: null,
        derivativeConverterVersion: null,
      })
    })

    it('refuses a bad source and leaves the file checked out and unchanged', async () => {
      const step = await upload(itemId, 'PN.step')
      const foreign = await upload(otherItemId, 'OTHER.dwg')

      for (const source of [step.id, foreign.id]) {
        await expect(
          checkIn(step.id, 'PN.step', source),
        ).rejects.toBeInstanceOf(ValidationError)
        const row = await FileService.getFileMetadata(step.id)
        expect(row).toMatchObject({ isLatestVersion: true, isCheckedOut: true })
        await FileService.checkInFile(step.id, user.id)
      }
    })
  })

  it('keeps everything when a machine rewrites the same content', async () => {
    const dwg = await upload(itemId, 'PN.dwg')
    const pdf = await upload(itemId, 'PN.pdf', dwg.id)

    const stamped = await FileService.replaceContent({
      fileId: pdf.id,
      data: bytesFor('stamped'),
      userId: user.id,
      action: 'watermark',
    })

    expect(stamped.fileVersion).toBe(2)
    expect(stamped.derivativeSourceFileId).toBe(dwg.id)
    expect(stamped.derivativeSourceFileVersion).toBe(1)
  })
})
