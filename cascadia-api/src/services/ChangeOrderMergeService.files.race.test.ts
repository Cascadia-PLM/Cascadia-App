// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Cascadia PLM LLC

/**
 * Which files an item has after a change order releases.
 *
 * Every case here is a real release: create the change order, check the item
 * out, save, upload, merge. The rows are never built by hand, because their
 * shape is what decides the outcome and it is easy to get wrong. The first
 * save on a branch mints a *new item row* and copies the files onto it, and
 * that row is the one the merge releases. The originals stay behind on the
 * superseded row, so the copies are the only files the released item has.
 *
 * A dedicated file on `ConcurrentTestDatabase` because the order of uploads
 * matters: inside `TestDatabase`'s single transaction `now()` never moves, so
 * every upload would carry the same `uploadedAt`.
 *
 * Run: npx vitest run cascadia-api/src/services/ChangeOrderMergeService.files.race.test.ts
 */

import { createHash } from 'node:crypto'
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
import { and, eq, isNull } from 'drizzle-orm'
import type { Part } from '@cascadia/commons/items/types/part'
import type { OptionApplicability } from '@cascadia/commons/types/variants'
import { checkOutShared } from '@/__tests__/fixtures/shared-checkout'
import { ConcurrentTestDatabase } from '@/__tests__/helpers/concurrent-db'
import { branchItems, changeOrderDesigns, items, vaultFiles } from '@/db/schema'
import { takeFirst } from '@/db/take-first'
import { ChangeOrderService } from '@/items/services/ChangeOrderService'
import { ItemService } from '@/items/services/ItemService'
import { BranchService } from '@/services/BranchService'
import { ChangeOrderMergeService } from '@/services/ChangeOrderMergeService'
import { CheckoutService } from '@/services/CheckoutService'
import { ConflictDetectionService } from '@/services/ConflictDetectionService'
import { FileService } from '@/vault/services/FileService'
import { LocalFileStorage, StorageFactory } from '@/vault/storage'
import '@/items/registerItemTypes.server'

describe('files after a change order releases', () => {
  const concurrent = new ConcurrentTestDatabase()
  const bodies = new Map<string, string>()
  let vaultRoot: string
  let userId: string
  let designId: string
  let mainBranchId: string

  beforeAll(async () => {
    concurrent.setup()
    vaultRoot = await mkdtemp(join(tmpdir(), 'release-files-'))
  })

  afterAll(async () => {
    await concurrent.teardown()
    await rm(vaultRoot, { recursive: true, force: true })
  })

  beforeEach(async () => {
    vi.spyOn(StorageFactory, 'createFromSettings').mockResolvedValue(
      new LocalFileStorage(vaultRoot),
    )
    const scope = await concurrent.seedScope('release-files')
    userId = scope.user.id
    designId = scope.designId
    const main = await BranchService.getMainBranch(designId)
    if (!main) throw new Error('main branch missing')
    mainBranchId = main.id
  })

  afterEach(async () => {
    vi.restoreAllMocks()
    await concurrent.cleanup()
  })

  interface PartRef {
    id: string
    masterId: string
  }

  async function partOnMain(name = 'Bracket'): Promise<PartRef> {
    const part = await ItemService.create<Part>(
      'Part',
      {
        itemType: 'Part',
        designId,
        revision: 'A',
        name,
        partType: 'Manufacture',
      },
      userId,
    )
    await concurrent.db.insert(branchItems).values({
      branchId: mainBranchId,
      itemMasterId: part.masterId!,
      currentItemId: part.id!,
      baseItemId: part.id!,
      changeType: null,
    })
    return { id: part.id!, masterId: part.masterId! }
  }

  async function upload(
    itemId: string,
    name: string,
    body: string,
    options: { branchId?: string; thumbnail?: boolean } = {},
  ) {
    bodies.set(createHash('sha256').update(body).digest('hex'), body)
    return FileService.uploadFile({
      itemId,
      branchId: options.branchId,
      file: Buffer.from(body),
      metadata: {
        originalFileName: name,
        mimeType: name.endsWith('.png')
          ? 'image/png'
          : 'application/octet-stream',
        size: body.length,
      },
      uploadedBy: userId,
      isItemThumbnail: options.thumbnail,
    })
  }

  async function checkInNewVersion(fileId: string, name: string, body: string) {
    bodies.set(createHash('sha256').update(body).digest('hex'), body)
    await FileService.checkOutFile(fileId, userId)
    await FileService.checkInFile(fileId, userId, Buffer.from(body), {
      originalFileName: name,
      mimeType: 'application/octet-stream',
      size: body.length,
    })
  }

  async function changeOrder(label = 'change') {
    const eco = await ChangeOrderService.create(
      { revision: 'A', changeType: 'ECO', name: label },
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

  async function checkOut(branchId: string, part: PartRef) {
    await CheckoutService.checkout(
      { branchId, itemMasterId: part.masterId },
      userId,
    )
  }

  /** Save an edit, which mints the working copy; returns that item row's id. */
  async function save(branchId: string, part: PartRef, name = 'Edited') {
    await CheckoutService.saveChanges(
      {
        branchId,
        itemId: await currentItemId(branchId, part),
        changes: { name },
        commitMessage: 'edit',
      },
      userId,
    )
    return currentItemId(branchId, part)
  }

  async function edit(branchId: string, part: PartRef, name?: string) {
    await checkOut(branchId, part)
    return save(branchId, part, name)
  }

  async function currentItemId(branchId: string, part: PartRef) {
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

  async function copyOn(itemId: string, name: string, body?: string) {
    const rows = await concurrent.db
      .select()
      .from(vaultFiles)
      .where(
        and(
          eq(vaultFiles.itemId, itemId),
          eq(vaultFiles.originalFileName, name),
          eq(vaultFiles.isLatestVersion, true),
          isNull(vaultFiles.deletedAt),
        ),
      )
    return takeFirst(
      rows.filter((row) => !body || bodies.get(row.fileHash) === body),
    )
  }

  /** The item's current files as a reader on main sees them. */
  async function currentFiles(itemId: string) {
    const files = await FileService.listItemFilesAtContext(itemId, {
      mainBranchId,
    })
    return files
      .filter((file) => file.isLatestVersion)
      .map(
        (file) =>
          `${file.originalFileName} (${bodies.get(file.fileHash) ?? '?'})` +
          (file.isPrimaryModel ? ' primary' : '') +
          (file.isItemThumbnail ? ' thumbnail' : ''),
      )
      .sort()
  }

  async function releasedFiles(part: PartRef) {
    return currentFiles(await currentItemId(mainBranchId, part))
  }

  const release = (eco: { id: string }) =>
    ChangeOrderMergeService.merge(eco.id, userId)

  describe('a file uploaded over an existing one', () => {
    it('replaces it, and stays the primary model', async () => {
      const part = await partOnMain()
      await upload(part.id, 'bracket.step', 'old')
      const eco = await changeOrder()
      const copy = await edit(eco.branchId, part)
      await upload(copy, 'bracket.step', 'new', { branchId: eco.branchId })
      await release(eco)

      expect(await releasedFiles(part)).toEqual(['bracket.step (new) primary'])
    })

    it('replaces it, and stays the item thumbnail', async () => {
      const part = await partOnMain()
      await upload(part.id, 'photo.png', 'old', { thumbnail: true })
      const eco = await changeOrder()
      const copy = await edit(eco.branchId, part)
      await upload(copy, 'photo.png', 'new', { branchId: eco.branchId })
      await release(eco)

      expect(await releasedFiles(part)).toEqual(['photo.png (new) thumbnail'])
    })

    it('matches the name whatever its case', async () => {
      const part = await partOnMain()
      await upload(part.id, 'bracket.step', 'old')
      const eco = await changeOrder()
      const copy = await edit(eco.branchId, part)
      await upload(copy, 'Bracket.STEP', 'new', { branchId: eco.branchId })
      await release(eco)

      expect(await releasedFiles(part)).toEqual(['Bracket.STEP (new) primary'])
    })

    it('keeps the newest when it is uploaded more than once', async () => {
      const part = await partOnMain()
      await upload(part.id, 'bracket.step', 'old')
      const eco = await changeOrder()
      const copy = await edit(eco.branchId, part)
      await upload(copy, 'bracket.step', 'first try', {
        branchId: eco.branchId,
      })
      await upload(copy, 'bracket.step', 'second try', {
        branchId: eco.branchId,
      })
      await release(eco)

      expect(await releasedFiles(part)).toEqual([
        'bracket.step (second try) primary',
      ])
    })

    it('replaces it when the upload is checked in again before release', async () => {
      const part = await partOnMain()
      await upload(part.id, 'bracket.step', 'old')
      const eco = await changeOrder()
      const copy = await edit(eco.branchId, part)
      const uploaded = await upload(copy, 'bracket.step', 'new', {
        branchId: eco.branchId,
      })
      await checkInNewVersion(uploaded.id, 'bracket.step', 'newer')
      await release(eco)

      expect(await releasedFiles(part)).toEqual([
        'bracket.step (newer) primary',
      ])
    })

    it('replaces a file that was uploaded in the main branch context', async () => {
      const part = await partOnMain()
      await upload(part.id, 'bracket.step', 'old', { branchId: mainBranchId })
      const eco = await changeOrder()
      const copy = await edit(eco.branchId, part)
      await upload(copy, 'bracket.step', 'new', { branchId: eco.branchId })
      await release(eco)

      expect(await releasedFiles(part)).toEqual(['bracket.step (new) primary'])
    })

    it('leaves the file alone when the upload is deleted again', async () => {
      const part = await partOnMain()
      await upload(part.id, 'bracket.step', 'old')
      const eco = await changeOrder()
      const copy = await edit(eco.branchId, part)
      const uploaded = await upload(copy, 'bracket.step', 'new', {
        branchId: eco.branchId,
      })
      await FileService.deleteFile(uploaded.id, userId)
      await release(eco)

      expect(await releasedFiles(part)).toEqual(['bracket.step (old) primary'])
    })

    it('replaces only the file for the same configuration', async () => {
      const part = await partOnMain()
      const large: OptionApplicability = {
        any: [{ all: [{ family: 'size', values: ['L'] }] }],
      }
      await upload(part.id, 'drawing.pdf', 'common')
      const eco = await changeOrder()
      const copy = await edit(eco.branchId, part)
      const uploaded = await upload(copy, 'drawing.pdf', 'large', {
        branchId: eco.branchId,
      })
      await concurrent.db
        .update(vaultFiles)
        .set({ applicability: large })
        .where(eq(vaultFiles.id, uploaded.id))
      await release(eco)

      expect(await releasedFiles(part)).toEqual([
        'drawing.pdf (common)',
        'drawing.pdf (large)',
      ])
    })
  })

  it('holds for an item released, then revised, through affected items', async () => {
    const part = await partOnMain()
    await upload(part.id, 'bracket.step', 'old')
    await upload(part.id, 'drawing.pdf', 'pdf')
    const first = await changeOrder('first release')
    await ChangeOrderService.addAffectedItem(
      first.id,
      { affectedItemId: part.id, changeAction: 'release' },
      userId,
    )
    await release(first)
    expect(await releasedFiles(part)).toEqual([
      'bracket.step (old) primary',
      'drawing.pdf (pdf)',
    ])

    const eco = await changeOrder('revision')
    const released = await currentItemId(mainBranchId, part)
    await ChangeOrderService.addAffectedItem(
      eco.id,
      { affectedItemId: released, changeAction: 'revise' },
      userId,
    )
    const copy = await currentItemId(eco.branchId, part)
    expect(copy).not.toBe(released)
    await upload(copy, 'bracket.step', 'new', { branchId: eco.branchId })
    await release(eco)

    expect(await releasedFiles(part)).toEqual([
      'bracket.step (new) primary',
      'drawing.pdf (pdf)',
    ])
  })

  describe('a file nobody touched', () => {
    it('stays current when only the item is edited', async () => {
      const part = await partOnMain()
      await upload(part.id, 'bracket.step', 'cad')
      await upload(part.id, 'drawing.pdf', 'pdf')
      await upload(part.id, 'photo.png', 'png', { thumbnail: true })
      const eco = await changeOrder()
      await edit(eco.branchId, part)
      await release(eco)

      expect(await releasedFiles(part)).toEqual([
        'bracket.step (cad) primary',
        'drawing.pdf (pdf)',
        'photo.png (png) thumbnail',
      ])
    })

    it('stays current when another file is revised', async () => {
      const part = await partOnMain()
      await upload(part.id, 'bracket.step', 'old')
      await upload(part.id, 'drawing.pdf', 'pdf')
      const eco = await changeOrder()
      const copy = await edit(eco.branchId, part)
      await upload(copy, 'bracket.step', 'new', { branchId: eco.branchId })
      await release(eco)

      expect(await releasedFiles(part)).toEqual([
        'bracket.step (new) primary',
        'drawing.pdf (pdf)',
      ])
    })

    it('stays current beside another of the same name', async () => {
      const part = await partOnMain()
      await upload(part.id, 'scan.pdf', 'page 1')
      await upload(part.id, 'scan.pdf', 'page 2')
      const eco = await changeOrder()
      await edit(eco.branchId, part)
      await release(eco)

      expect(await releasedFiles(part)).toEqual([
        'scan.pdf (page 1)',
        'scan.pdf (page 2)',
      ])
    })

    it('stays current when another of the same name is checked in', async () => {
      const part = await partOnMain()
      await upload(part.id, 'scan.pdf', 'page 1')
      await upload(part.id, 'scan.pdf', 'page 2')
      const eco = await changeOrder()
      const copy = await edit(eco.branchId, part)
      const first = await copyOn(copy, 'scan.pdf', 'page 1')
      await checkInNewVersion(first.id, 'scan.pdf', 'page 1 rescanned')
      await release(eco)

      expect(await releasedFiles(part)).toEqual([
        'scan.pdf (page 1 rescanned)',
        'scan.pdf (page 2)',
      ])
    })

    it('stays current when it reached main after the change order was opened', async () => {
      const part = await partOnMain()
      const eco = await changeOrder()
      await upload(part.id, 'scan.pdf', 'page 1')
      await upload(part.id, 'scan.pdf', 'page 2')
      await edit(eco.branchId, part)
      await release(eco)

      expect(await releasedFiles(part)).toEqual([
        'scan.pdf (page 1)',
        'scan.pdf (page 2)',
      ])
    })

    it('stays current on another item in the same release', async () => {
      const part = await partOnMain('Bracket')
      const other = await partOnMain('Plate')
      await upload(part.id, 'model.step', 'bracket old')
      await upload(other.id, 'model.step', 'plate')
      const eco = await changeOrder()
      const copy = await edit(eco.branchId, part, 'Bracket 2')
      await edit(eco.branchId, other, 'Plate 2')
      await upload(copy, 'model.step', 'bracket new', {
        branchId: eco.branchId,
      })
      await release(eco)

      expect(await releasedFiles(part)).toEqual([
        'model.step (bracket new) primary',
      ])
      expect(await releasedFiles(other)).toEqual(['model.step (plate) primary'])
    })

    it('does not come back when it was deleted on the branch', async () => {
      const part = await partOnMain()
      await upload(part.id, 'bracket.step', 'cad')
      await upload(part.id, 'drawing.pdf', 'pdf')
      const eco = await changeOrder()
      const copy = await edit(eco.branchId, part)
      await FileService.deleteFile(
        (await copyOn(copy, 'drawing.pdf')).id,
        userId,
      )
      await release(eco)

      expect(await releasedFiles(part)).toEqual(['bracket.step (cad) primary'])
    })
  })

  /**
   * The converter names every preview `thumbnail.png` whatever it converted,
   * so two models on one item have two previews of the same name.
   */
  it("keeps one model's generated preview when another model is converted", async () => {
    const part = await partOnMain()
    const preview = async (
      itemId: string,
      modelId: string,
      body: string,
      branchId: string | null,
    ) => {
      const hash = createHash('sha256').update(body).digest('hex')
      bodies.set(hash, body)
      const row = takeFirst(
        await concurrent.db
          .insert(vaultFiles)
          .values({
            itemId,
            branchId,
            fileName: 'thumbnail.png',
            originalFileName: 'thumbnail.png',
            fileSize: body.length,
            mimeType: 'image/png',
            fileHash: hash,
            storagePath: `conversions/${modelId}/${hash}/thumbnail.png`,
            uploadedBy: userId,
            fileCategory: 'thumbnail',
          })
          .returning({ id: vaultFiles.id }),
      )
      await concurrent.db
        .update(vaultFiles)
        .set({ thumbnailFileId: row.id })
        .where(eq(vaultFiles.id, modelId))
    }
    const lid = await upload(part.id, 'lid.step', 'lid')
    const box = await upload(part.id, 'box.step', 'box')
    await preview(part.id, lid.id, 'lid preview', null)
    await preview(part.id, box.id, 'box preview', null)

    const eco = await changeOrder('first')
    const copy = await edit(eco.branchId, part, 'One')
    const newLid = await upload(copy, 'lid.step', 'lid 2', {
      branchId: eco.branchId,
    })
    await preview(copy, newLid.id, 'lid 2 preview', eco.branchId)
    await release(eco)

    // The loss only shows a revision later: a checkout carries current files,
    // so a preview moved into history is not there to be carried.
    const next = await changeOrder('second')
    await edit(next.branchId, part, 'Two')
    await release(next)

    const released = await currentItemId(mainBranchId, part)
    const previewOf = async (name: string) => {
      const model = await copyOn(released, name)
      if (!model.thumbnailFileId) return null
      const file = await FileService.getFileMetadata(model.thumbnailFileId)
      return file ? bodies.get(file.fileHash) : null
    }
    expect(await previewOf('lid.step')).toBe('lid 2 preview')
    expect(await previewOf('box.step')).toBe('box preview')
  })

  it('holds across one release after another', async () => {
    const part = await partOnMain()
    await upload(part.id, 'bracket.step', 'one')
    await upload(part.id, 'drawing.pdf', 'pdf')
    for (const body of ['two', 'three']) {
      const eco = await changeOrder(body)
      const copy = await edit(eco.branchId, part, body)
      await upload(copy, 'bracket.step', body, { branchId: eco.branchId })
      await release(eco)
    }

    expect(await releasedFiles(part)).toEqual([
      'bracket.step (three) primary',
      'drawing.pdf (pdf)',
    ])
  })

  it('holds when the working copy was rebased onto a newer release', async () => {
    const part = await partOnMain()
    await upload(part.id, 'bracket.step', 'old')
    await upload(part.id, 'scan.pdf', 'page 1')
    await upload(part.id, 'scan.pdf', 'page 2')
    const mine = await changeOrder('mine')
    const copy = await edit(mine.branchId, part, 'Mine')
    const uploaded = await upload(copy, 'bracket.step', 'mine', {
      branchId: mine.branchId,
    })
    // Two versions, because a rebase carries only the latest onto the new copy.
    await checkInNewVersion(uploaded.id, 'bracket.step', 'mine, fixed')
    const theirs = await changeOrder('theirs')
    await edit(theirs.branchId, part, 'Theirs')
    await release(theirs)
    const tracked = takeFirst(
      await concurrent.db
        .select({ id: branchItems.id })
        .from(branchItems)
        .where(
          and(
            eq(branchItems.branchId, mine.branchId),
            eq(branchItems.itemMasterId, part.masterId),
          ),
        ),
    )
    const rebased = await ConflictDetectionService.rebaseItem(
      tracked.id,
      await currentItemId(mainBranchId, part),
      userId,
      { name: 'Mine' },
    )
    expect(rebased.success).toBe(true)
    await release(mine)

    expect(await releasedFiles(part)).toEqual([
      'bracket.step (mine, fixed) primary',
      'scan.pdf (page 1)',
      'scan.pdf (page 2)',
    ])
  })

  /**
   * A branch used to stay on main's row until the item was first saved there,
   * so an upload landed beside the originals rather than beside copies. Open
   * change orders in existing databases still hold some.
   */
  describe('a file uploaded before the item was first saved', () => {
    it('replaces the original when the item is never saved', async () => {
      const part = await partOnMain('Bracket')
      const other = await partOnMain('Plate')
      await upload(part.id, 'bracket.step', 'old', { branchId: mainBranchId })
      await upload(part.id, 'drawing.pdf', 'pdf')
      const eco = await changeOrder()
      await checkOutShared(eco.branchId, part, userId)
      await upload(part.id, 'bracket.step', 'new', { branchId: eco.branchId })
      await edit(eco.branchId, other)
      await release(eco)

      expect(await releasedFiles(part)).toEqual([
        'bracket.step (new) primary',
        'drawing.pdf (pdf)',
      ])
    })

    it('replaces it on the new revision and leaves the old revision its own', async () => {
      const part = await partOnMain()
      await upload(part.id, 'bracket.step', 'old')
      const eco = await changeOrder()
      await checkOutShared(eco.branchId, part, userId)
      const uploaded = await upload(part.id, 'bracket.step', 'new', {
        branchId: eco.branchId,
      })
      await checkInNewVersion(uploaded.id, 'bracket.step', 'newer')
      await save(eco.branchId, part)
      await release(eco)

      expect(await releasedFiles(part)).toEqual([
        'bracket.step (newer) primary',
      ])
      expect(await currentFiles(part.id)).toContain(
        'bracket.step (old) primary',
      )
    })
  })

  it('leaves a new item its files', async () => {
    const eco = await changeOrder()
    const { item } = await ItemService.createOnBranch(
      'Part',
      {
        itemType: 'Part',
        designId,
        name: 'New part',
        partType: 'Manufacture',
      } as Part,
      eco.branchId,
      'create',
      userId,
    )
    await upload(item.id!, 'new.step', 'cad', { branchId: eco.branchId })
    await upload(item.id!, 'new.pdf', 'pdf', { branchId: eco.branchId })
    await release(eco)

    const row = takeFirst(
      await concurrent.db
        .select({ id: items.id })
        .from(items)
        .where(
          and(eq(items.masterId, item.masterId!), eq(items.isCurrent, true)),
        ),
    )
    expect(await currentFiles(row.id)).toEqual([
      'new.pdf (pdf)',
      'new.step (cad) primary',
    ])
  })
})
