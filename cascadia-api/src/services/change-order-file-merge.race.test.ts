// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Cascadia PLM LLC

/**
 * Two change orders with one part open, both changing its files, released one
 * after the other.
 *
 * The second has to take in what the first released before it may follow. Its
 * fields always were merged then; its files were not, so its release dropped
 * whatever the first one had added. A is always the order that releases first
 * and B the one that follows, and every case asks what main has at the end.
 *
 * Every step is a real one, through the services, on `ConcurrentTestDatabase`
 * because the order of uploads matters: inside `TestDatabase`'s single
 * transaction `now()` never moves.
 *
 * Run: npx vitest run cascadia-api/src/services/change-order-file-merge.race.test.ts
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
import { and, eq } from 'drizzle-orm'
import type { Part } from '@cascadia/commons/items/types/part'
import type { OptionApplicability } from '@cascadia/commons/types/variants'
import { checkOutShared } from '@/__tests__/fixtures/shared-checkout'
import { ConcurrentTestDatabase } from '@/__tests__/helpers/concurrent-db'
import { branchItems, changeOrderDesigns, vaultFiles } from '@/db/schema'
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

interface Order {
  id: string
  branchId: string
}

describe('files of a part that two change orders release in turn', () => {
  const concurrent = new ConcurrentTestDatabase()
  let vaultRoot: string
  let userId: string
  let designId: string
  let mainBranchId: string
  let part: { id: string; masterId: string }
  let a: Order
  let b: Order

  beforeAll(async () => {
    concurrent.setup()
    vaultRoot = await mkdtemp(join(tmpdir(), 'file-merge-'))
  })

  afterAll(async () => {
    await concurrent.teardown()
    await rm(vaultRoot, { recursive: true, force: true })
  })

  beforeEach(async () => {
    vi.spyOn(StorageFactory, 'createFromSettings').mockResolvedValue(
      new LocalFileStorage(vaultRoot),
    )
    const scope = await concurrent.seedScope('file-merge')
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
    await upload(part.id, 'bracket.step', 'old')
    await upload(part.id, 'notes.txt', 'notes')
    a = await changeOrder('A')
    b = await changeOrder('B')
  })

  afterEach(async () => {
    vi.restoreAllMocks()
    await concurrent.cleanup()
  })

  // --- steps ---------------------------------------------------------------

  /** A file's content is its body, so a listing can show which one it is. */
  const bytes = (name: string, body: string) => ({
    file: Buffer.from(body),
    metadata: {
      originalFileName: name,
      mimeType: name.endsWith('.png')
        ? 'image/png'
        : 'application/octet-stream',
      size: body.length,
    },
  })

  const upload = (
    itemId: string,
    name: string,
    body: string,
    options: {
      order?: Order
      applicability?: OptionApplicability
      thumbnail?: boolean
      sourceId?: string
    } = {},
  ) =>
    FileService.uploadFile({
      itemId,
      branchId: options.order?.branchId,
      ...bytes(name, body),
      uploadedBy: userId,
      applicability: options.applicability,
      isItemThumbnail: options.thumbnail,
      derivativeSourceFileId: options.sourceId,
    })

  async function changeOrder(name: string): Promise<Order> {
    const order = await ChangeOrderService.create(
      { revision: 'A', changeType: 'ECO', name },
      [designId],
      userId,
    )
    const link = takeFirst(
      await concurrent.db
        .select({ branchId: changeOrderDesigns.branchId })
        .from(changeOrderDesigns)
        .where(eq(changeOrderDesigns.changeOrderId, order.id!)),
    )
    if (!link.branchId) throw new Error('change-order branch missing')
    return { id: order.id!, branchId: link.branchId }
  }

  async function rowOn(branchId: string) {
    const row = takeFirst(
      await concurrent.db
        .select()
        .from(branchItems)
        .where(
          and(
            eq(branchItems.branchId, branchId),
            eq(branchItems.itemMasterId, part.masterId),
          ),
        ),
    )
    if (!row.currentItemId) throw new Error('branch item has no current row')
    return { ...row, currentItemId: row.currentItemId }
  }

  const checkOut = (order: Order) =>
    CheckoutService.checkout(
      { branchId: order.branchId, itemMasterId: part.masterId },
      userId,
    )

  /** Check out and save, which gives the order its own copy of the part. */
  async function open(order: Order, changes: Record<string, unknown>) {
    await checkOut(order)
    await CheckoutService.saveChanges(
      {
        branchId: order.branchId,
        itemId: (await rowOn(order.branchId)).currentItemId,
        changes,
        commitMessage: 'edit',
      },
      userId,
    )
  }

  /** Both orders get their copy now, so neither sees the other's files. */
  async function openBoth() {
    await open(a, { name: 'Bracket by A' })
    await open(b, { description: 'described by B' })
  }

  async function fileOn(order: Order, name: string) {
    const { currentItemId } = await rowOn(order.branchId)
    return takeFirst(
      (await FileService.listItemFiles(currentItemId)).filter(
        (file) => file.originalFileName === name && file.isLatestVersion,
      ),
    )
  }

  const add = async (order: Order, name: string, body: string, options = {}) =>
    upload((await rowOn(order.branchId)).currentItemId, name, body, {
      order,
      ...options,
    })

  async function checkIn(
    order: Order,
    name: string,
    body: string,
    newName = name,
  ) {
    const { id } = await fileOn(order, name)
    await FileService.checkOutFile(id, userId)
    const { file, metadata } = bytes(newName, body)
    await FileService.checkInFile(id, userId, file, metadata)
  }

  const remove = async (order: Order, name: string) =>
    FileService.deleteFile((await fileOn(order, name)).id, userId)

  const release = (order: Order) =>
    ChangeOrderMergeService.merge(order.id, userId)

  /**
   * A converted model as the converter stores one: named after the stored name
   * of its source, which is not always the name it was uploaded under.
   */
  async function convert(order: Order, source: string, body: string) {
    const from = await fileOn(order, source)
    const name = `${from.fileName}.glb`
    const glb = await add(order, name, body, { sourceId: from.id })
    await concurrent.db
      .update(vaultFiles)
      .set({ fileName: name })
      .where(eq(vaultFiles.id, glb.id))
    await FileService.setPrimaryModel(glb.id, userId)
  }

  /** A CAD file with the preview the converter makes of it. */
  async function addWithPreview(order: Order, name: string) {
    const file = await add(order, name, name)
    const preview = await add(order, 'thumbnail.png', `preview of ${name}`)
    await concurrent.db
      .update(vaultFiles)
      .set({ fileCategory: 'thumbnail' })
      .where(eq(vaultFiles.id, preview.id))
    await concurrent.db
      .update(vaultFiles)
      .set({ thumbnailFileId: preview.id })
      .where(eq(vaultFiles.id, file.id))
    return preview
  }

  /** What a release has done to the PDFs of the revision it replaced. */
  async function stamp(name: string) {
    const old = takeFirst(
      (await FileService.listItemFiles(part.id)).filter(
        (file) => file.originalFileName === name && !file.branchId,
      ),
    )
    await FileService.replaceContent({
      fileId: old.id,
      data: Buffer.from('drawing, SUPERSEDED'),
      userId,
      action: 'watermark',
    })
  }

  const rebase = async (
    order: Order,
    resolutions?: Record<string, unknown>,
  ) => {
    const { currentItemId } = await rowOn(mainBranchId)
    return ConflictDetectionService.rebaseItem(
      (await rowOn(order.branchId)).id,
      currentItemId,
      userId,
      resolutions,
    )
  }

  async function resolve(
    order: Order,
    resolution: 'keep_ours' | 'keep_theirs',
    fieldResolutions?: Record<string, 'ours' | 'theirs'>,
  ) {
    const outcomes = await ChangeOrderService.resolveConflicts(
      order.id,
      [{ itemId: part.masterId, resolution, fieldResolutions }],
      userId,
    )
    expect(outcomes).toEqual([
      { itemId: part.masterId, resolution, success: true },
    ])
  }

  // --- what there is -------------------------------------------------------

  const show = async (itemId: string, branchId?: string) => {
    const files = await FileService.listItemFilesAtContext(itemId, {
      mainBranchId,
      branchId,
    })
    return Promise.all(
      files.map(async (file) => ({
        ...file,
        shown:
          `${file.originalFileName}: ` +
          (await FileService.downloadFile(file.id, userId)).toString(),
      })),
    )
  }

  const current = async (itemId: string, branchId?: string) =>
    (await show(itemId, branchId))
      .filter((file) => file.isLatestVersion)
      .map((file) => file.shown)
      .sort()

  const onMain = async () => current((await rowOn(mainBranchId)).currentItemId)

  const on = async (order: Order) =>
    current((await rowOn(order.branchId)).currentItemId, order.branchId)

  async function historyOnMain() {
    const files = await show((await rowOn(mainBranchId)).currentItemId)
    return files
      .filter((file) => !file.isLatestVersion)
      .map((file) => file.shown)
      .sort()
  }

  async function blocking(order: Order) {
    const { conflicts } =
      await ConflictDetectionService.detectConflictsForChangeOrder(order.id)
    return conflicts
      .filter((conflict) => conflict.severity === 'error')
      .map((conflict) => ({
        type: conflict.conflictType,
        names: conflict.fieldConflicts.map((field) => field.fieldName),
      }))
  }

  // --- cases ---------------------------------------------------------------

  describe('a file the first one added', () => {
    it.each(['rebase', 'pull', 'keep ours', 'keep theirs'])(
      'is in the second release after: %s',
      async (how) => {
        await openBoth()
        await add(a, 'a.pdf', 'from A')
        await add(b, 'b.pdf', 'from B')
        await release(a)

        if (how === 'rebase') {
          expect((await rebase(b)).success).toBe(true)
        } else if (how === 'pull') {
          const pulled = await ConflictDetectionService.pullChangesFromMain(
            (await rowOn(b.branchId)).id,
            (await rowOn(mainBranchId)).currentItemId,
            userId,
          )
          expect(pulled.success).toBe(true)
        } else {
          await resolve(b, how === 'keep ours' ? 'keep_ours' : 'keep_theirs')
        }
        await release(b)

        expect(await onMain()).toEqual([
          'a.pdf: from A',
          'b.pdf: from B',
          'bracket.step: old',
          'notes.txt: notes',
        ])
      },
    )

    it('is there too when the second had not saved the part yet', async () => {
      await open(a, { name: 'Bracket by A' })
      await add(a, 'a.pdf', 'from A')
      await checkOut(b)
      await add(b, 'b.pdf', 'from B')
      await release(a)

      expect((await rebase(b)).success).toBe(true)
      expect(await on(b)).toEqual([
        'a.pdf: from A',
        'b.pdf: from B',
        'bracket.step: old',
        'notes.txt: notes',
      ])
    })

    it('is there when it was uploaded before its order first saved', async () => {
      // The upload lands on the old revision's own row and stays on it, so the
      // version both started from has the file by now and B never did.
      await open(b, { description: 'described by B' })
      await checkOutShared(a.branchId, part, userId)
      await upload(part.id, 'a.pdf', 'from A', { order: a })
      await open(a, { name: 'Bracket by A' })
      await release(a)

      expect((await rebase(b)).success).toBe(true)
      await release(b)
      expect(await onMain()).toContain('a.pdf: from A')
    })

    it('keeps its preview', async () => {
      await openBoth()
      const preview = await addWithPreview(a, 'housing.step')
      // Every preview has the one name, and that is nothing to ask about.
      await addWithPreview(b, 'lever.step')
      await release(a)
      expect((await rebase(b)).success).toBe(true)

      const copy = await fileOn(b, 'housing.step')
      const copied = takeFirst(
        await concurrent.db
          .select()
          .from(vaultFiles)
          .where(eq(vaultFiles.id, copy.thumbnailFileId!)),
      )
      expect(copied).toMatchObject({
        itemId: copy.itemId,
        storagePath: preview.storagePath,
      })
    })

    it('comes from every release since, not only the last', async () => {
      const c = await changeOrder('C')
      await openBoth()
      await add(a, 'a.pdf', 'from A')
      await checkIn(a, 'notes.txt', 'notes by A')
      await release(a)
      await open(c, { name: 'Bracket by C' })
      await add(c, 'c.pdf', 'from C')
      await release(c)

      expect((await rebase(b)).success).toBe(true)
      await release(b)
      expect(await onMain()).toEqual([
        'a.pdf: from A',
        'bracket.step: old',
        'c.pdf: from C',
        'notes.txt: notes by A',
      ])
    })

    it("does not bring a third order's unreleased one", async () => {
      const c = await changeOrder('C')
      await openBoth()
      await add(a, 'a.pdf', 'from A')
      await release(a)
      await checkOut(c)
      await add(c, 'secret.pdf', 'from C')

      expect((await blocking(b))[0]?.names).not.toContain('File secret.pdf')
      await rebase(b)
      expect(await on(b)).toEqual([
        'a.pdf: from A',
        'bracket.step: old',
        'notes.txt: notes',
      ])
    })
  })

  describe('a change only one of them made', () => {
    const cases: Array<
      [string, (order: Order) => Promise<unknown>, Array<string>]
    > = [
      [
        'uploaded over',
        (order) => add(order, 'bracket.step', 'new'),
        ['bracket.step: new', 'notes.txt: notes'],
      ],
      [
        'checked in',
        (order) => checkIn(order, 'bracket.step', 'new'),
        ['bracket.step: new', 'notes.txt: notes'],
      ],
      [
        'checked in under another name',
        (order) => checkIn(order, 'bracket.step', 'new', 'housing.step'),
        ['housing.step: new', 'notes.txt: notes'],
      ],
      [
        'deleted',
        (order) => remove(order, 'bracket.step'),
        ['notes.txt: notes'],
      ],
    ]

    it.each(cases)('by the first: %s', async (_, change, expected) => {
      await openBoth()
      await change(a)
      await release(a)

      expect((await rebase(b)).success).toBe(true)
      await release(b)
      expect(await onMain()).toEqual(expected)
    })

    it.each(cases)('by the second: %s', async (_, change, expected) => {
      await openBoth()
      await change(b)
      await release(a)

      expect((await rebase(b)).success).toBe(true)
      await release(b)
      expect(await onMain()).toEqual(expected)
    })

    it('keeps the replaced version in the history', async () => {
      await openBoth()
      await checkIn(a, 'bracket.step', 'new')
      await release(a)
      await rebase(b)
      await release(b)

      expect(await historyOnMain()).toEqual(['bracket.step: old'])
    })
  })

  describe('a file both changed', () => {
    beforeEach(async () => {
      await openBoth()
      await checkIn(a, 'bracket.step', 'by A')
      await checkIn(b, 'bracket.step', 'by B')
      await checkIn(a, 'notes.txt', 'notes by A')
      await checkIn(b, 'notes.txt', 'notes by B')
      await release(a)
    })

    it('is asked about, and nothing is merged until it is answered', async () => {
      expect(await blocking(b)).toEqual([
        {
          type: 'field_conflict',
          names: ['File bracket.step', 'File notes.txt'],
        },
      ])
      await expect(release(b)).rejects.toThrow(/modified on main/)

      const before = await on(b)
      const refused = await rebase(b)
      expect(refused).toMatchObject({
        success: false,
        manualResolutionRequired: true,
      })
      // An answer to another question is not an answer to this one.
      expect(await rebase(b, { name: 'Bracket by A' })).toMatchObject({
        success: false,
        manualResolutionRequired: true,
      })
      const pulled = await ConflictDetectionService.pullChangesFromMain(
        (await rowOn(b.branchId)).id,
        (await rowOn(mainBranchId)).currentItemId,
        userId,
      )
      expect(pulled).toMatchObject({
        success: false,
        error: expect.stringContaining('File bracket.step, File notes.txt'),
      })
      expect(await on(b)).toEqual(before)
    })

    it("keeps the second's, with the first's in the history", async () => {
      await resolve(b, 'keep_ours')
      await release(b)

      expect(await onMain()).toEqual([
        'bracket.step: by B',
        'notes.txt: notes by B',
      ])
      expect(await historyOnMain()).toEqual([
        'bracket.step: by A',
        'bracket.step: old',
        'notes.txt: notes',
        'notes.txt: notes by A',
      ])
    })

    it("takes the first's, with the second's in the history", async () => {
      await resolve(b, 'keep_theirs')
      await release(b)

      expect(await onMain()).toEqual([
        'bracket.step: by A',
        'notes.txt: notes by A',
      ])
      expect(await historyOnMain()).toContain('bracket.step: by B')
    })

    it('can be answered file by file, once every file has an answer', async () => {
      const before = await on(b)
      const [half] = await ChangeOrderService.resolveConflicts(
        b.id,
        [
          {
            itemId: part.masterId,
            resolution: 'keep_ours',
            fieldResolutions: { 'File notes.txt': 'theirs' },
          },
        ],
        userId,
      )
      expect(half).toMatchObject({
        success: false,
        error: expect.stringContaining('File bracket.step') as string,
      })
      expect(await on(b)).toEqual(before)

      await resolve(b, 'keep_ours', {
        'File notes.txt': 'theirs',
        'File bracket.step': 'ours',
      })
      await release(b)

      expect(await onMain()).toEqual([
        'bracket.step: by B',
        'notes.txt: notes by A',
      ])
    })

    it('is not asked about again after the next release', async () => {
      await resolve(b, 'keep_ours')
      const c = await changeOrder('C')
      await open(c, { name: 'Bracket by C' })
      await release(c)

      expect((await rebase(b)).success).toBe(true)
      await release(b)
      expect(await onMain()).toEqual([
        'bracket.step: by B',
        'notes.txt: notes by B',
      ])
    })
  })

  it('does not ask about the same content uploaded twice', async () => {
    await openBoth()
    await checkIn(a, 'bracket.step', 'same')
    await add(b, 'bracket.step', 'same')
    await release(a)

    expect((await rebase(b)).success).toBe(true)
    expect(await on(b)).toEqual(['bracket.step: same', 'notes.txt: notes'])

    // Nor later, when B has moved on from the content they had in common.
    await checkIn(b, 'bracket.step', 'later by B')
    const c = await changeOrder('C')
    await open(c, { name: 'Bracket by C' })
    await release(c)
    expect((await rebase(b)).success).toBe(true)
    await release(b)
    expect(await onMain()).toEqual([
      'bracket.step: later by B',
      'notes.txt: notes',
    ])
  })

  it('takes names that differ only in case for one file', async () => {
    await openBoth()
    await add(a, 'a.pdf', 'by A')
    await add(b, 'A.PDF', 'by B')
    await release(a)

    expect((await blocking(b))[0]?.names).toEqual(['File a.pdf'])
    await resolve(b, 'keep_theirs')
    expect(await on(b)).toContain('a.pdf: by A')
    expect(await on(b)).not.toContain('A.PDF: by B')
  })

  it('asks when one renamed a file and the other changed it', async () => {
    await openBoth()
    await checkIn(a, 'bracket.step', 'by A', 'housing.step')
    await checkIn(b, 'bracket.step', 'by B')
    await release(a)

    expect((await blocking(b))[0]?.names).toEqual(['File bracket.step'])
    await resolve(b, 'keep_theirs')
    await release(b)
    expect(await onMain()).toEqual(['housing.step: by A', 'notes.txt: notes'])
    expect(await historyOnMain()).toEqual(['bracket.step: old'])
  })

  describe.each([
    ['changed', 'deleted'],
    ['deleted', 'changed'],
  ])('a file the first %s and the second %s', (first) => {
    it.each([
      ['keep_ours', first === 'changed' ? 'deleted' : 'changed'],
      ['keep_theirs', first],
    ] as const)('%s leaves it %s', async (resolution, outcome) => {
      const [changer, deleter] = first === 'changed' ? [a, b] : [b, a]
      await openBoth()
      await checkIn(changer, 'bracket.step', 'new')
      await remove(deleter, 'bracket.step')
      await release(a)

      expect(await blocking(b)).toEqual([
        { type: 'field_conflict', names: ['File bracket.step'] },
      ])
      await resolve(b, resolution)
      await release(b)
      expect(await onMain()).toEqual(
        outcome === 'deleted'
          ? ['notes.txt: notes']
          : ['bracket.step: new', 'notes.txt: notes'],
      )
    })
  })

  it('keeps files for different options apart', async () => {
    const size = (value: string): OptionApplicability => ({
      any: [{ all: [{ family: 'size', values: [value] }] }],
    })
    await concurrent.db.delete(vaultFiles).where(eq(vaultFiles.itemId, part.id))
    vi.spyOn(FileService, 'normalizeApplicability').mockImplementation(
      (_item, applicability) => Promise.resolve(applicability ?? null),
    )
    await openBoth()
    await add(a, 'drawing.pdf', 'small by A', { applicability: size('s') })
    await add(b, 'drawing.pdf', 'small by B', { applicability: size('s') })
    await add(a, 'drawing.pdf', 'large by A', { applicability: size('l') })
    await release(a)

    expect(await blocking(b)).toEqual([
      { type: 'field_conflict', names: ['File drawing.pdf (size: s)'] },
    ])
    await resolve(b, 'keep_ours')
    expect(await on(b)).toEqual([
      'drawing.pdf: large by A',
      'drawing.pdf: small by B',
    ])
  })

  describe('a converted model', () => {
    const source = 'left arm.step'
    const models = async () =>
      (await onMain()).filter((shown) => shown.startsWith('left'))

    beforeEach(async () => {
      await upload(part.id, source, 'old')
      await openBoth()
    })

    it.each([
      ['keep_ours', 'B'],
      ['keep_theirs', 'A'],
    ] as const)('goes with its source: %s', async (resolution, kept) => {
      for (const [order, who] of [
        [a, 'A'],
        [b, 'B'],
      ] as const) {
        await checkIn(order, source, `step by ${who}`)
        await convert(order, source, `model by ${who}`)
      }
      await release(a)

      expect((await blocking(b))[0]?.names).toEqual([`File ${source}`])
      await resolve(b, resolution)
      await release(b)
      expect(await models()).toEqual([
        `left arm.step: step by ${kept}`,
        `left_arm.step.glb: model by ${kept}`,
      ])
    })

    it('does not outlive the source it was made from', async () => {
      await checkIn(a, source, 'step by A')
      await checkIn(b, source, 'step by B')
      await convert(b, source, 'model by B')
      await release(a)
      await resolve(b, 'keep_theirs')
      await release(b)

      // A's was never converted. B's model would show a shape B gave up.
      expect(await models()).toEqual(['left arm.step: step by A'])
    })

    it('is nothing to ask about when both converted the same source', async () => {
      await convert(a, source, 'model by A')
      await convert(b, source, 'model by B')
      await release(a)

      expect((await rebase(b)).success).toBe(true)
      expect(await on(b)).toEqual([
        'bracket.step: old',
        'left arm.step: old',
        'left_arm.step.glb: model by B',
        'notes.txt: notes',
      ])
    })

    it("is the first's when only the first converted it", async () => {
      await convert(a, source, 'model by A')
      await release(a)

      expect((await rebase(b)).success).toBe(true)
      await release(b)
      expect(await models()).toEqual([
        'left arm.step: old',
        'left_arm.step.glb: model by A',
      ])
    })
  })

  describe('what a file was made from', () => {
    /** The source a file on B names, if it is a row of B's own. */
    async function sourceOnB(name: string) {
      const { currentItemId } = await rowOn(b.branchId)
      const { derivativeSourceFileId } = await fileOn(b, name)
      return (await show(currentItemId, b.branchId)).find(
        (file) => file.id === derivativeSourceFileId,
      )
    }

    it('is the copy the second already had', async () => {
      await openBoth()
      await convert(a, 'bracket.step', 'model')
      await release(a)
      await rebase(b)

      expect(await sourceOnB('bracket.step.glb')).toMatchObject({
        shown: 'bracket.step: old',
        isLatestVersion: true,
      })
    })

    it('is the one taken over with it', async () => {
      await openBoth()
      await checkIn(a, 'bracket.step', 'by A')
      await convert(a, 'bracket.step', 'model')
      await release(a)
      await rebase(b)

      expect((await sourceOnB('bracket.step.glb'))?.shown).toBe(
        'bracket.step: by A',
      )
    })

    it("is the first's version when the second kept its own", async () => {
      await openBoth()
      await checkIn(a, 'bracket.step', 'by A')
      const { id } = await fileOn(a, 'bracket.step')
      await add(a, 'flat.dxf', 'flat', { sourceId: id })
      await checkIn(b, 'bracket.step', 'by B')
      await release(a)
      await resolve(b, 'keep_ours')

      expect(await sourceOnB('flat.dxf')).toMatchObject({
        shown: 'bracket.step: by A',
        isLatestVersion: false,
      })
    })

    it("is the second's own upload of the same content", async () => {
      await openBoth()
      const { id } = await add(a, 'arm.step', 'arm')
      await add(a, 'flat.dxf', 'flat', { sourceId: id })
      const own = await add(b, 'arm.step', 'arm')
      await release(a)
      await rebase(b)

      expect((await sourceOnB('flat.dxf'))?.id).toBe(own.id)
    })

    it('stays on another part when that is where it is', async () => {
      const other = await ItemService.create<Part>(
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
      const { id } = await upload(other.id!, 'bracket.step', 'assembly')
      await openBoth()
      const model = await add(a, 'model.glb', 'model')
      await concurrent.db
        .update(vaultFiles)
        .set({ derivativeSourceFileId: id })
        .where(eq(vaultFiles.id, model.id))
      await release(a)
      await rebase(b)

      expect((await fileOn(b, 'model.glb')).derivativeSourceFileId).toBe(id)
    })
  })

  describe('the primary model and the item thumbnail', () => {
    const marked = async (flag: 'isPrimaryModel' | 'isItemThumbnail') =>
      (await show((await rowOn(mainBranchId)).currentItemId))
        .filter((file) => file[flag] && file.isLatestVersion)
        .map((file) => file.shown)

    it("are the first's when only the first chose", async () => {
      await openBoth()
      await convert(a, 'bracket.step', 'model')
      await add(a, 'photo.png', 'photo', { thumbnail: true })
      await release(a)
      await rebase(b)
      await release(b)

      expect(await marked('isPrimaryModel')).toEqual([
        'bracket.step.glb: model',
      ])
      expect(await marked('isItemThumbnail')).toEqual(['photo.png: photo'])
    })

    it('are gone when the first took them away', async () => {
      await upload(part.id, 'photo.png', 'photo', { thumbnail: true })
      await openBoth()
      await FileService.clearItemThumbnail(
        (await rowOn(a.branchId)).currentItemId,
        userId,
      )
      await release(a)
      await rebase(b)
      await release(b)

      expect(await marked('isItemThumbnail')).toEqual([])
    })

    it('stay put when the file the first chose was not kept', async () => {
      const arm = await upload(part.id, 'arm.step', 'arm')
      await FileService.setPrimaryModel(arm.id, userId)
      await openBoth()
      await checkIn(a, 'bracket.step', 'by A')
      await FileService.setPrimaryModel(
        (await fileOn(a, 'bracket.step')).id,
        userId,
      )
      await checkIn(b, 'bracket.step', 'by B')
      await release(a)
      await resolve(b, 'keep_ours')
      await release(b)

      expect(await marked('isPrimaryModel')).toEqual(['arm.step: arm'])
    })

    it("are the second's when both chose", async () => {
      await openBoth()
      for (const [order, who] of [
        [a, 'A'],
        [b, 'B'],
      ] as const) {
        const model = await add(order, `${who}.step`, 'model')
        await FileService.setPrimaryModel(model.id, userId)
        await add(order, `${who}.png`, 'photo', { thumbnail: true })
      }
      await release(a)
      expect((await rebase(b)).success).toBe(true)
      await release(b)

      expect(await marked('isPrimaryModel')).toEqual(['B.step: model'])
      expect(await marked('isItemThumbnail')).toEqual(['B.png: photo'])
    })
  })

  it('tells the second about a release that only touched files', async () => {
    await open(a, { name: 'Bracket' })
    await open(b, { description: 'described by B' })
    await add(a, 'a.pdf', 'from A')
    await release(a)

    await expect(release(b)).rejects.toThrow(/modified on main/)
    expect(await blocking(b)).toEqual([
      {
        type: 'concurrent_modification',
        names: ['description', 'File a.pdf'],
      },
    ])

    await rebase(b)
    expect(await blocking(b)).toEqual([])
  })

  it('leaves a file somebody is editing alone, and says so', async () => {
    await openBoth()
    await checkIn(a, 'bracket.step', 'by A')
    await release(a)
    const held = await fileOn(b, 'bracket.step')
    await FileService.checkOutFile(held.id, userId)

    await expect(rebase(b)).rejects.toThrow(/bracket\.step is locked/)
    // All of it waits: the part still has the base it had.
    expect((await rowOn(b.branchId)).baseItemId).toBe(part.id)
    expect(await fileOn(b, 'bracket.step')).toMatchObject({
      id: held.id,
      isCheckedOut: true,
    })

    await FileService.checkInFile(held.id, userId)
    expect((await rebase(b)).success).toBe(true)
    expect(await on(b)).toContain('bracket.step: by A')
  })

  it('leaves the SUPERSEDED stamp to the revision it belongs to', async () => {
    await upload(part.id, 'drawing.pdf', 'drawing')
    await open(a, { name: 'Bracket by A' })
    // B has not saved, so it is still on the row the stamp goes on.
    await checkOutShared(b.branchId, part, userId)
    await release(a)
    await stamp('drawing.pdf')

    expect((await rebase(b)).success).toBe(true)
    expect(await on(b)).toContain('drawing.pdf: drawing')
    expect(await current(part.id)).toContain('drawing.pdf: drawing, SUPERSEDED')
  })

  it('does not take a stamp for a change somebody made', async () => {
    await upload(part.id, 'drawing.pdf', 'drawing')
    await open(a, { name: 'Bracket by A' })
    await checkOut(b)
    await add(b, 'drawing.pdf', 'drawing by B')
    await release(a)
    await stamp('drawing.pdf')

    expect((await rebase(b)).success).toBe(true)
    expect(await on(b)).toContain('drawing.pdf: drawing by B')
    expect(await on(b)).not.toContain('drawing.pdf: drawing, SUPERSEDED')
  })

  it('does not release the stamp when the stamped row was copied', async () => {
    await upload(part.id, 'drawing.pdf', 'drawing')
    await open(a, { name: 'Bracket by A' })
    await checkOutShared(b.branchId, part, userId)
    await release(a)
    await stamp('drawing.pdf')
    await open(b, { description: 'described by B' })
    expect(await on(b)).toContain('drawing.pdf: drawing, SUPERSEDED')

    expect((await rebase(b)).success).toBe(true)
    await release(b)
    expect(await onMain()).toContain('drawing.pdf: drawing')
  })
})
