// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Cascadia PLM LLC

/**
 * Stamping a file by hand while a change order releases its item
 *
 * Data-integrity gate. The stamp somebody asked for is an edit of the item
 * like any other, and rendering it takes time. When the item is released in
 * between, the released file stays what it was at the release.
 *
 * Run: npx vitest run cascadia-workers-job/src/handlers/watermark.race.test.ts
 */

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
import { vaultFiles } from '@cascadia/api/db/schema/vault'
import { ItemEditPolicy } from '@cascadia/api/items/services/ItemEditPolicy'
import { ChangeOrderService } from '@cascadia/api/items/services/ChangeOrderService'
import { ItemService } from '@cascadia/api/items/services/ItemService'
import { watermarkPdfPayloadSchema } from '@cascadia/api/jobs/definitions/watermark/types'
import { ChangeOrderMergeService } from '@cascadia/api/services/ChangeOrderMergeService'
import { FileService } from '@cascadia/api/vault/services/FileService'
import { LocalFileStorage, StorageFactory } from '@cascadia/api/vault/storage'
import { ConcurrentTestDatabase } from '@test/helpers/concurrent-db'
import { watermarkPdfHandler } from './watermark'
import type { JobContext } from '@cascadia/api/jobs/types'
import type { Part } from '@cascadia/commons/items/types/part'
import '@cascadia/api/items/registerItemTypes.server'

const ONE_PAGE = Buffer.from(`%PDF-1.4
1 0 obj
<< /Type /Catalog /Pages 2 0 R >>
endobj
2 0 obj
<< /Type /Pages /Kids [3 0 R] /Count 1 >>
endobj
3 0 obj
<< /Type /Page /Parent 2 0 R /MediaBox [0 0 200 200] >>
endobj
trailer
<< /Root 1 0 R /Size 4 >>
%%EOF
`)

describe('a stamp asked for before a release and written after it', () => {
  const concurrent = new ConcurrentTestDatabase()
  let vaultRoot: string

  beforeAll(async () => {
    concurrent.setup()
    vaultRoot = await mkdtemp(join(tmpdir(), 'watermark-race-'))
  })

  afterAll(async () => {
    await concurrent.teardown()
    await rm(vaultRoot, { recursive: true, force: true })
  })

  beforeEach(() => {
    vi.spyOn(StorageFactory, 'createFromSettings').mockResolvedValue(
      new LocalFileStorage(vaultRoot),
    )
  })

  afterEach(async () => {
    vi.restoreAllMocks()
    await concurrent.cleanup()
  })

  it('leaves the released file as it is', async () => {
    const { user, designId } = await concurrent.seedScope('watermark')
    const part = await ItemService.create<Part>(
      'Part',
      { itemType: 'Part', designId, name: 'Bracket', partType: 'Manufacture' },
      user.id,
    )
    const drawing = await FileService.uploadFile({
      itemId: part.id!,
      file: ONE_PAGE,
      metadata: {
        originalFileName: 'drawing.pdf',
        mimeType: 'application/pdf',
        size: ONE_PAGE.length,
      },
      uploadedBy: user.id,
    })
    const order = await ChangeOrderService.create(
      { revision: 'A', changeType: 'ECO', name: 'Release the bracket' },
      [designId],
      user.id,
    )
    await ChangeOrderService.addAffectedItem(
      order.id!,
      { affectedItemId: part.id!, changeAction: 'release' },
      user.id,
    )

    // The job asks when it starts and once more when it has rendered. The
    // release comes in after the second answer.
    const judge = ItemEditPolicy.requireContentEditable.bind(ItemEditPolicy)
    let asked = 0
    vi.spyOn(ItemEditPolicy, 'requireContentEditable').mockImplementation(
      async (...args) => {
        const verdict = await judge(...args)
        if (++asked === 2) {
          await ChangeOrderMergeService.merge(order.id!, user.id)
        }
        return verdict
      },
    )
    const log = () => Promise.resolve()
    const result = await watermarkPdfHandler.execute(
      watermarkPdfPayloadSchema.parse({
        fileIds: [drawing.id],
        text: 'DRAFT',
        userId: user.id,
        requireEditable: true,
      }),
      {
        signal: new AbortController().signal,
        updateProgress: log,
        log: { debug: log, info: log, warn: log, error: log },
      } as unknown as JobContext,
    )

    expect(asked).toBe(2)
    expect(result).toMatchObject({
      filesStamped: 0,
      failed: [{ fileId: drawing.id }],
    })
    const files = await concurrent.db
      .select({
        id: vaultFiles.id,
        isLatestVersion: vaultFiles.isLatestVersion,
      })
      .from(vaultFiles)
      .where(eq(vaultFiles.itemId, part.id!))
    expect(files).toEqual([{ id: drawing.id, isLatestVersion: true }])
  })
})
