// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Cascadia PLM LLC

/**
 * Derivative links through a change order.
 *
 * The first save on a branch copies an item's current files onto a new item
 * row, and that row is what the release puts on main. A link is a file id, so
 * it has to follow the copies, and it names one version while only current
 * versions are copied. Every case here is a real check-out, save and release,
 * and asks the question the file list asks: which file is primary?
 *
 * On `ConcurrentTestDatabase` because the order of uploads matters, and inside
 * `TestDatabase`'s single transaction `now()` never moves.
 *
 * Run: npx vitest run cascadia-api/src/vault/services/FileService.provenance.race.test.ts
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
import { and, eq } from 'drizzle-orm'
import { primaryFileIds } from '@cascadia/commons/vault/file-provenance'
import { FileService } from './FileService'
import type { Part } from '@cascadia/commons/items/types/part'
import type { FileRecord } from '@cascadia/commons/vault/types'
import { ConcurrentTestDatabase } from '@/__tests__/helpers/concurrent-db'
import { branchItems, changeOrderDesigns } from '@/db/schema'
import { takeFirst } from '@/db/take-first'
import { ChangeOrderService } from '@/items/services/ChangeOrderService'
import { ItemService } from '@/items/services/ItemService'
import { BranchService } from '@/services/BranchService'
import { ChangeOrderMergeService } from '@/services/ChangeOrderMergeService'
import { CheckoutService } from '@/services/CheckoutService'
import { LocalFileStorage, StorageFactory } from '@/vault/storage'
import '@/items/registerItemTypes.server'

describe('derivative links through a change order', () => {
  const concurrent = new ConcurrentTestDatabase()
  let vaultRoot: string
  let userId: string
  let designId: string
  let mainBranchId: string
  let part: { id: string; masterId: string }

  beforeAll(async () => {
    concurrent.setup()
    vaultRoot = await mkdtemp(join(tmpdir(), 'provenance-release-'))
  })

  afterAll(async () => {
    await concurrent.teardown()
    await rm(vaultRoot, { recursive: true, force: true })
  })

  beforeEach(async () => {
    vi.spyOn(StorageFactory, 'createFromSettings').mockResolvedValue(
      new LocalFileStorage(vaultRoot),
    )
    const scope = await concurrent.seedScope('provenance')
    userId = scope.user.id
    designId = scope.designId
    const main = await BranchService.getMainBranch(designId)
    if (!main) throw new Error('main branch missing')
    mainBranchId = main.id

    const created = await ItemService.create<Part>(
      'Part',
      {
        itemType: 'Part',
        designId,
        revision: 'A',
        name: 'Bracket',
        partType: 'Manufacture',
      },
      userId,
    )
    part = { id: created.id!, masterId: created.masterId! }
    await concurrent.db.insert(branchItems).values({
      branchId: mainBranchId,
      itemMasterId: part.masterId,
      currentItemId: part.id,
      baseItemId: part.id,
      changeType: null,
    })
  })

  afterEach(async () => {
    vi.restoreAllMocks()
    await concurrent.cleanup()
  })

  const bytes = (name: string) => {
    const file = Buffer.from(`${name} ${randomUUID()}`)
    return {
      file,
      metadata: {
        originalFileName: name,
        mimeType: 'application/octet-stream',
        size: file.length,
      },
    }
  }

  const upload = (
    itemId: string,
    name: string,
    options: { from?: string; branchId?: string } = {},
  ) =>
    FileService.uploadFile({
      itemId,
      branchId: options.branchId,
      ...bytes(name),
      uploadedBy: userId,
      derivativeSourceFileId: options.from,
    })

  async function checkIn(fileId: string, name: string, from?: string) {
    const { file, metadata } = bytes(name)
    await FileService.checkOutFile(fileId, userId)
    const next = await FileService.checkInFile(
      fileId,
      userId,
      file,
      metadata,
      from,
    )
    if (!next) throw new Error('check-in made no version')
    return next
  }

  /** Native, a STEP exported from it, and the GLB the converter would make. */
  async function chain(itemId: string, branchId?: string) {
    const native = await upload(itemId, 'bracket.FCStd', { branchId })
    const step = await upload(itemId, 'bracket.step', {
      branchId,
      from: native.id,
    })
    await convert(itemId, step.id, branchId)
    return { native, step }
  }

  async function convert(itemId: string, from: string, branchId?: string) {
    const glb = await upload(itemId, 'bracket.step.glb', { branchId, from })
    await FileService.setPrimaryModel(glb.id, userId)
  }

  async function changeOrder() {
    const eco = await ChangeOrderService.create(
      { revision: 'A', changeType: 'ECO', name: 'change' },
      [designId],
      userId,
    )
    const link = takeFirst(
      await concurrent.db
        .select({ branchId: changeOrderDesigns.branchId })
        .from(changeOrderDesigns)
        .where(eq(changeOrderDesigns.changeOrderId, eco.id!)),
    )
    if (!link.branchId) throw new Error('change-order branch missing')
    return { id: eco.id!, branchId: link.branchId }
  }

  const checkOut = (branchId: string) =>
    CheckoutService.checkout({ branchId, itemMasterId: part.masterId }, userId)

  /** Check out and save, which copies the files; returns the new item row. */
  async function edit(branchId: string) {
    await checkOut(branchId)
    await CheckoutService.saveChanges(
      {
        branchId,
        itemId: await currentItemId(branchId),
        changes: { name: 'Edited' },
        commitMessage: 'edit',
      },
      userId,
    )
    return currentItemId(branchId)
  }

  async function currentItemId(branchId: string) {
    const row = takeFirst(
      await concurrent.db
        .select({ id: branchItems.currentItemId })
        .from(branchItems)
        .where(
          and(
            eq(branchItems.branchId, branchId),
            eq(branchItems.itemMasterId, part.masterId),
          ),
        ),
    )
    if (!row.id) throw new Error('branch item has no current row')
    return row.id
  }

  const list = (itemId: string, branchId?: string) =>
    FileService.listItemFilesAtContext(itemId, { mainBranchId, branchId })

  const primaryOf = (files: Array<FileRecord>) => {
    const ids = primaryFileIds(files)
    return files
      .filter((file) => ids.has(file.id))
      .map((file) => `${file.originalFileName} v${file.fileVersion}`)
  }

  const current = (files: Array<FileRecord>, name: string) =>
    takeFirst(
      files.filter(
        (file) => file.originalFileName === name && file.isLatestVersion,
      ),
    )

  it('points the copies at each other', async () => {
    await chain(part.id)
    const eco = await changeOrder()
    const files = await list(await edit(eco.branchId), eco.branchId)

    const native = current(files, 'bracket.FCStd')
    const step = current(files, 'bracket.step')
    expect(step).toMatchObject({
      derivativeSourceFileId: native.id,
      derivativeSourceFileVersion: 1,
    })
    expect(current(files, 'bracket.step.glb').derivativeSourceFileId).toBe(
      step.id,
    )
    expect(primaryOf(files)).toEqual(['bracket.FCStd v1'])
  })

  it('points a copy at the current native when its own source was an older version', async () => {
    const { native } = await chain(part.id)
    await checkIn(native.id, 'bracket.FCStd')
    expect(primaryOf(await list(part.id))).toEqual(['bracket.FCStd v2'])

    const eco = await changeOrder()
    const files = await list(await edit(eco.branchId), eco.branchId)

    // Only v2 was copied, so the link goes there; the version says v1 still.
    expect(current(files, 'bracket.step')).toMatchObject({
      derivativeSourceFileId: current(files, 'bracket.FCStd').id,
      derivativeSourceFileVersion: 1,
    })
    expect(primaryOf(files)).toEqual(['bracket.FCStd v2'])
  })

  it('releases a chain that was checked in again on the change order', async () => {
    await chain(part.id)
    const eco = await changeOrder()
    const copy = await edit(eco.branchId)
    const files = await list(copy, eco.branchId)
    const native = await checkIn(
      current(files, 'bracket.FCStd').id,
      'bracket.FCStd',
    )
    const step = await checkIn(
      current(files, 'bracket.step').id,
      'bracket.step',
      native.id,
    )
    await convert(copy, step.id, eco.branchId)
    await ChangeOrderMergeService.merge(eco.id, userId)

    const released = await list(await currentItemId(mainBranchId))
    expect(current(released, 'bracket.step')).toMatchObject({
      derivativeSourceFileId: current(released, 'bracket.FCStd').id,
      derivativeSourceFileVersion: 2,
    })
    expect(primaryOf(released)).toEqual(['bracket.FCStd v2'])
  })

  it('follows a native that was uploaded afresh over the old one', async () => {
    const { native } = await chain(part.id)
    await checkIn(native.id, 'bracket.FCStd')
    const eco = await changeOrder()
    const copy = await edit(eco.branchId)
    const fresh = await upload(copy, 'bracket.FCStd', {
      branchId: eco.branchId,
    })
    await ChangeOrderMergeService.merge(eco.id, userId)

    // The release retired v2 in favour of the upload, which is a v1 again.
    const released = await list(await currentItemId(mainBranchId))
    expect(current(released, 'bracket.FCStd').id).toBe(fresh.id)
    expect(primaryOf(released)).toEqual(['bracket.FCStd v1'])
  })

  it('refuses a source that exists only on an open change order', async () => {
    const eco = await changeOrder()
    await checkOut(eco.branchId)
    // Not saved yet, so this file sits on main's own row.
    const unreleased = await upload(part.id, 'new.FCStd', {
      branchId: eco.branchId,
    })

    await expect(
      upload(part.id, 'new.step', { from: unreleased.id }),
    ).rejects.toMatchObject({ message: expect.stringContaining('branch') })
    await expect(
      upload(part.id, 'new.step', {
        from: unreleased.id,
        branchId: eco.branchId,
      }),
    ).resolves.toMatchObject({ derivativeSourceFileId: unreleased.id })
  })

  it('accepts a source on main for a file on the change order', async () => {
    const native = await upload(part.id, 'bracket.FCStd', {
      branchId: mainBranchId,
    })
    const eco = await changeOrder()
    await checkOut(eco.branchId)

    await expect(
      upload(part.id, 'bracket.step', {
        from: native.id,
        branchId: eco.branchId,
      }),
    ).resolves.toMatchObject({ derivativeSourceFileId: native.id })
  })
})
