// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Cascadia PLM LLC

/**
 * Whose files a new item version gets when several branches are open.
 *
 * A checkout used to leave the branch on main's own item row until the item was
 * first saved there, and open change orders in existing databases still hold
 * such checkouts (`checkOutShared`). A file uploaded there is stored on main's
 * row, and only its `branchId` says who may see it. Everything that mints a version from that
 * row has to read it: a file left out disappears from the item, and a file
 * wrongly taken is published by somebody else's release.
 *
 * Each case therefore names the whole file list, not just the file it is
 * about. Change order A, whose file is `A's secret`, is never released unless
 * the case says so.
 *
 * On `ConcurrentTestDatabase` because uploads need distinct `uploadedAt`s:
 * `now()` never moves inside `TestDatabase`'s single transaction.
 *
 * Run: npx vitest run cascadia-api/src/services/change-order-file-isolation.race.test.ts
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
import { Hono } from 'hono'
import { and, eq, inArray } from 'drizzle-orm'
import { LIFECYCLE_IDS } from '@cascadia/commons/items/lifecycle-ids'
import type { Part } from '@cascadia/commons/items/types/part'
import { ConcurrentTestDatabase } from '@/__tests__/helpers/concurrent-db'
import { checkOutShared } from '@/__tests__/fixtures/shared-checkout'
import { insertTestUserWithRole } from '@/__tests__/fixtures/users'
import { SessionManager } from '@/auth/session'
import { branchItems, changeOrderDesigns, items, vaultFiles } from '@/db/schema'
import { takeFirst } from '@/db/take-first'
import { ChangeOrderService } from '@/items/services/ChangeOrderService'
import { ItemService } from '@/items/services/ItemService'
import branchItemsRoutes from '@/server/routes/branch-items'
import changeOrdersRoutes from '@/server/routes/change-orders'
import filesRoutes from '@/server/routes/files'
import itemsRoutes from '@/server/routes/items'
import partsRoutes from '@/server/routes/parts'
import workspacesRoutes from '@/server/routes/workspaces'
import { BranchService } from '@/services/BranchService'
import { ChangeOrderMergeService } from '@/services/ChangeOrderMergeService'
import { CheckoutService } from '@/services/CheckoutService'
import { ConflictDetectionService } from '@/services/ConflictDetectionService'
import { DesignService } from '@/services/DesignService'
import { ProgramService } from '@/services/ProgramService'
import { FileService } from '@/vault/services/FileService'
import { LocalFileStorage, StorageFactory } from '@/vault/storage'
import '@/items/registerItemTypes.server'

const SECRET = "A's secret"

interface PartRef {
  id: string
  masterId: string
}
interface Eco {
  id: string
  branchId: string
}

const PUBLIC = ['drawing.pdf (public)']

describe('files of an item that several branches have open', () => {
  const concurrent = new ConcurrentTestDatabase()
  const bodies = new Map<string, string>()
  let vaultRoot: string
  /** Runs change order A. */
  let alice: string
  /** Runs change orders B and C. */
  let bob: string
  let designId: string
  let mainBranchId: string

  beforeAll(async () => {
    concurrent.setup()
    vaultRoot = await mkdtemp(join(tmpdir(), 'file-isolation-'))
  })

  afterAll(async () => {
    await concurrent.teardown()
    await rm(vaultRoot, { recursive: true, force: true })
  })

  beforeEach(async () => {
    vi.spyOn(StorageFactory, 'createFromSettings').mockResolvedValue(
      new LocalFileStorage(vaultRoot),
    )
    // Power User is the ordinary engineering role: no administrator here.
    alice = (await insertTestUserWithRole(concurrent.db, 'Power User')).user.id
    bob = (await insertTestUserWithRole(concurrent.db, 'Power User')).user.id
    concurrent.trackUser(alice)
    concurrent.trackUser(bob)
    const unique = `${Date.now()}-${Math.random().toString(36).slice(2, 6).toUpperCase()}`
    const program = await ProgramService.create(
      { name: 'File isolation', code: `FIS-${unique}` },
      alice,
    )
    concurrent.trackProgram(program.id)
    await ProgramService.addMember(program.id, bob, 'lead', alice)
    const design = await DesignService.create(
      {
        programId: program.id,
        name: 'File isolation',
        code: `FISD-${unique}`,
        designType: 'Engineering',
        // Named, because other suites commit a default of their own while they
        // run, and releasing over HTTP depends on the states being these.
        workflowPolicies: { ECO: LIFECYCLE_IDS.changeOrder },
      },
      alice,
    )
    concurrent.trackDesign(design.id)
    designId = design.id
    mainBranchId = (await BranchService.getMainBranch(designId))!.id
  })

  afterEach(async () => {
    vi.restoreAllMocks()
    await concurrent.cleanup()
  })

  async function draftPart(): Promise<PartRef> {
    const part = await ItemService.create<Part>(
      'Part',
      { itemType: 'Part', designId, name: 'Bracket', partType: 'Manufacture' },
      alice,
    )
    return { id: part.id!, masterId: part.masterId! }
  }

  const remember = (body: string) =>
    bodies.set(createHash('sha256').update(body).digest('hex'), body)

  async function upload(
    itemId: string,
    name: string,
    body: string,
    userId: string,
    branchId?: string,
  ) {
    remember(body)
    return FileService.uploadFile({
      itemId,
      branchId,
      file: Buffer.from(body),
      metadata: {
        originalFileName: name,
        mimeType: 'application/octet-stream',
        size: body.length,
      },
      uploadedBy: userId,
    })
  }

  async function ecoBranch(id: string): Promise<Eco> {
    const link = takeFirst(
      await concurrent.db
        .select({ branchId: changeOrderDesigns.branchId })
        .from(changeOrderDesigns)
        .where(eq(changeOrderDesigns.changeOrderId, id)),
    )
    return { id, branchId: link.branchId! }
  }

  async function changeOrder(name: string, userId: string): Promise<Eco> {
    const eco = await ChangeOrderService.create(
      { revision: 'A', changeType: 'ECO', name },
      [designId],
      userId,
    )
    return ecoBranch(eco.id!)
  }

  const checkOut = (eco: Eco, part: PartRef, userId: string) =>
    checkOutShared(eco.branchId, part, userId)

  async function branchRow(eco: Eco, part: PartRef) {
    return takeFirst(
      await concurrent.db
        .select()
        .from(branchItems)
        .where(
          and(
            eq(branchItems.branchId, eco.branchId),
            eq(branchItems.itemMasterId, part.masterId),
          ),
        ),
    )
  }

  const rowOn = async (eco: Eco, part: PartRef) =>
    (await branchRow(eco, part)).currentItemId!

  async function save(eco: Eco, part: PartRef, userId: string, name: string) {
    await CheckoutService.saveChanges(
      {
        branchId: eco.branchId,
        itemId: await rowOn(eco, part),
        changes: { name },
        commitMessage: 'edit',
      },
      userId,
    )
    return rowOn(eco, part)
  }

  const addToScope = (
    eco: Eco,
    itemId: string,
    changeAction: 'release' | 'revise',
    userId: string,
  ) =>
    ChangeOrderService.addAffectedItem(
      eco.id,
      { affectedItemId: itemId, changeAction },
      userId,
    )

  const release = (eco: Eco, userId: string) =>
    ChangeOrderMergeService.merge(eco.id, userId)

  /** The row main serves for the part. */
  async function mainRow(part: PartRef) {
    return takeFirst(
      await concurrent.db
        .select()
        .from(items)
        .where(
          and(eq(items.masterId, part.masterId), eq(items.isCurrent, true)),
        ),
    )
  }

  /** Current files of a row as a reader of the given branch (or main) sees them. */
  async function filesOf(itemId: string, branchId?: string) {
    const files = await FileService.listItemFilesAtContext(itemId, {
      branchId,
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

  const filesOn = async (eco: Eco, part: PartRef) =>
    filesOf(await rowOn(eco, part), eco.branchId)
  const filesOnMain = async (part: PartRef) => filesOf((await mainRow(part)).id)

  /** A workspace of Alice's, shaped like a change order without an item. */
  async function workspace(): Promise<Eco> {
    const ws = await BranchService.createWorkspaceBranch(designId, alice, 'ws')
    return { id: '', branchId: ws.id }
  }

  /** A part that exists only on the given branch. */
  async function createOn(eco: Eco): Promise<PartRef> {
    const { item } = await ItemService.createOnBranch(
      'Part',
      {
        itemType: 'Part',
        designId,
        name: 'New',
        partType: 'Manufacture',
      } as Part,
      eco.branchId,
      'create',
      alice,
    )
    return { id: item.id!, masterId: item.masterId! }
  }

  /** A draft part with one drawing, and change order A's file on main's row. */
  async function draftWithSecret() {
    const part = await draftPart()
    await upload(part.id, 'drawing.pdf', 'public', alice)
    const a = await changeOrder('A', alice)
    await checkOut(a, part, alice)
    await upload(part.id, 'secret.pdf', SECRET, alice, a.branchId)
    // The setup is sound: A sees its file, main does not.
    expect(await filesOf(part.id, a.branchId)).toContain(
      `secret.pdf (${SECRET})`,
    )
    expect(await filesOnMain(part)).toEqual(PUBLIC)
    return { part, a }
  }

  /** B edits and releases the part, and only the public file goes with it. */
  async function editAndRelease(part: PartRef) {
    const b = await changeOrder('B', bob)
    await checkOut(b, part, bob)
    await save(b, part, bob, 'B')
    expect(await filesOn(b, part)).toEqual(PUBLIC)
    await release(b, bob)
    expect(await filesOnMain(part)).toEqual(PUBLIC)
  }

  /** Every file row of the part, whoever can see it. */
  async function allFiles(part: PartRef) {
    return concurrent.db
      .select({
        id: vaultFiles.id,
        itemId: vaultFiles.itemId,
        branchId: vaultFiles.branchId,
        fileHash: vaultFiles.fileHash,
        thumbnailFileId: vaultFiles.thumbnailFileId,
      })
      .from(vaultFiles)
      .innerJoin(items, eq(items.id, vaultFiles.itemId))
      .where(eq(items.masterId, part.masterId))
  }

  async function checkIn(fileId: string, name: string, body: string) {
    remember(body)
    await FileService.checkOutFile(fileId, alice)
    await FileService.checkInFile(fileId, alice, Buffer.from(body), {
      originalFileName: name,
      mimeType: 'application/octet-stream',
      size: body.length,
    })
  }

  describe('the first save on a branch', () => {
    it("leaves another change order's upload behind", async () => {
      const { part } = await draftWithSecret()
      await editAndRelease(part)
    })

    it('leaves it behind after that change order has saved too', async () => {
      const { part, a } = await draftWithSecret()
      await save(a, part, alice, 'A')
      await editAndRelease(part)
      // Left behind, not lost: A still has both.
      expect(await filesOn(a, part)).toEqual([
        ...PUBLIC,
        `secret.pdf (${SECRET})`,
      ])
    })

    it('leaves it behind after that checkout was cancelled', async () => {
      const { part, a } = await draftWithSecret()
      await CheckoutService.cancelCheckout(part.masterId, a.branchId, alice)
      await editAndRelease(part)
    })

    it('leaves it behind after that branch was archived', async () => {
      const { part, a } = await draftWithSecret()
      await BranchService.archiveBranch(a.branchId, undefined, alice)
      await editAndRelease(part)
    })

    it("leaves a workspace's upload behind", async () => {
      const part = await draftPart()
      await upload(part.id, 'drawing.pdf', 'public', alice)
      const ws = await workspace()
      await checkOut(ws, part, alice)
      await upload(part.id, 'secret.pdf', SECRET, alice, ws.branchId)
      await editAndRelease(part)
    })

    it("takes main's files and the branch's own", async () => {
      const part = await draftPart()
      await upload(part.id, 'no branch.pdf', 'one', alice)
      await upload(part.id, 'main branch.pdf', 'two', alice, mainBranchId)
      const a = await changeOrder('A', alice)
      await checkOut(a, part, alice)
      await upload(part.id, 'own.pdf', 'three', alice, a.branchId)
      const all = [
        'main branch.pdf (two)',
        'no branch.pdf (one)',
        'own.pdf (three)',
      ]

      await save(a, part, alice, 'A')
      expect(await filesOn(a, part)).toEqual(all)
      await release(a, alice)
      expect(await filesOnMain(part)).toEqual(all)
    })
  })

  describe('a file of the same name on both', () => {
    async function sameName() {
      const part = await draftPart()
      await upload(part.id, 'bracket.step', 'public', alice)
      const a = await changeOrder('A', alice)
      await checkOut(a, part, alice)
      const own = await upload(
        part.id,
        'bracket.step',
        SECRET,
        alice,
        a.branchId,
      )
      return { part, a, own }
    }

    it.each([
      ['uploaded once', false],
      ['with a second version checked in', true],
    ])("keeps main's when A's is %s", async (_label, secondVersion) => {
      const { part, own } = await sameName()
      if (secondVersion) await checkIn(own.id, 'bracket.step', "A's second")
      expect(await filesOnMain(part)).toEqual(['bracket.step (public) primary'])

      const b = await changeOrder('B', bob)
      await checkOut(b, part, bob)
      await save(b, part, bob, 'B')
      expect(await filesOn(b, part)).toEqual(['bracket.step (public) primary'])
      await release(b, bob)
      expect(await filesOnMain(part)).toEqual(['bracket.step (public) primary'])
    })

    it("releases B's own version, with A's not even in the history", async () => {
      const { part } = await sameName()
      const b = await changeOrder('B', bob)
      await checkOut(b, part, bob)
      const copy = await save(b, part, bob, 'B')
      await upload(copy, 'bracket.step', "B's version", bob, b.branchId)
      await release(b, bob)

      expect(await filesOnMain(part)).toEqual([
        "bracket.step (B's version) primary",
      ])
      const history = await FileService.listItemFilesAtContext(
        (await mainRow(part)).id,
        { mainBranchId },
      )
      expect(history.map((file) => bodies.get(file.fileHash)).sort()).toEqual([
        "B's version",
        'public',
      ])
    })
  })

  it("carries a new version of main's own file to every branch", async () => {
    // A version checked in belongs where the file does, so one checked in on
    // main's file never leaves main, or anyone else, without a current one.
    const part = await draftPart()
    const file = await upload(part.id, 'bracket.step', 'first', alice)
    await checkIn(file.id, 'bracket.step', 'second')
    const onMain = await filesOnMain(part)
    expect(onMain).toEqual(['bracket.step (second)'])
    const b = await changeOrder('B', bob)
    await checkOut(b, part, bob)
    await save(b, part, bob, 'B')
    expect(await filesOn(b, part)).toEqual(onMain)
  })

  describe('previews and designations', () => {
    /**
     * What a conversion run on A's branch writes: a preview tagged with A,
     * linked from the model it depicts and from the converted output.
     */
    async function convertOnA(itemId: string, sourceId: string, a: Eco) {
      const preview = await upload(
        itemId,
        'thumbnail.png',
        'preview',
        alice,
        a.branchId,
      )
      const output = await upload(
        itemId,
        'bracket.glb',
        "A's output",
        alice,
        a.branchId,
      )
      await concurrent.db
        .update(vaultFiles)
        .set({ fileCategory: 'thumbnail' })
        .where(eq(vaultFiles.id, preview.id))
      await concurrent.db
        .update(vaultFiles)
        .set({ thumbnailFileId: preview.id })
        .where(inArray(vaultFiles.id, [sourceId, output.id]))
    }

    it("keeps the preview of main's model when another branch made it", async () => {
      const part = await draftPart()
      const model = await upload(part.id, 'bracket.step', 'public', alice)
      const a = await changeOrder('A', alice)
      await checkOut(a, part, alice)
      await convertOnA(part.id, model.id, a)

      const b = await changeOrder('B', bob)
      await checkOut(b, part, bob)
      const copy = await save(b, part, bob, 'B')
      const files = (await allFiles(part)).filter((f) => f.itemId === copy)
      expect(files.map((f) => bodies.get(f.fileHash)).sort()).toEqual([
        'preview',
        'public',
      ])
      const linked = files.find((f) => bodies.get(f.fileHash) === 'public')!
      expect(files.map((f) => f.id)).toContain(linked.thumbnailFileId)
      expect(await FileService.getItemThumbnailFileId(copy)).toBe(
        linked.thumbnailFileId,
      )
    })

    it("leaves the preview of A's own model behind", async () => {
      const part = await draftPart()
      await upload(part.id, 'drawing.pdf', 'public', alice)
      const a = await changeOrder('A', alice)
      await checkOut(a, part, alice)
      const model = await upload(
        part.id,
        'secret.step',
        SECRET,
        alice,
        a.branchId,
      )
      await convertOnA(part.id, model.id, a)
      await editAndRelease(part)
      expect(
        await FileService.getItemThumbnailFileId((await mainRow(part)).id),
      ).toBeNull()
    })

    it("keeps main's files when A designated its own as primary and thumbnail", async () => {
      const part = await draftPart()
      await upload(part.id, 'bracket.step', 'public', alice)
      await upload(part.id, 'photo.png', 'public photo', alice)
      const a = await changeOrder('A', alice)
      await checkOut(a, part, alice)
      const model = await upload(
        part.id,
        'secret.step',
        SECRET,
        alice,
        a.branchId,
      )
      const photo = await upload(
        part.id,
        'secret.png',
        'secret photo',
        alice,
        a.branchId,
      )
      await FileService.setPrimaryModel(model.id, alice)
      await FileService.setItemThumbnail(photo.id, alice)

      const b = await changeOrder('B', bob)
      await checkOut(b, part, bob)
      await save(b, part, bob, 'B')
      await release(b, bob)
      // The designation itself moved on the shared row when A made it, so
      // main's model is unflagged by then. No file is lost over it.
      expect(await filesOnMain(part)).toEqual([
        'bracket.step (public)',
        'photo.png (public photo)',
      ])
    })
  })

  describe('a released item', () => {
    /** A released part with one drawing. */
    async function releasedPart() {
      const part = await draftPart()
      await upload(part.id, 'drawing.pdf', 'public', alice)
      const first = await changeOrder('first release', alice)
      await addToScope(first, part.id, 'release', alice)
      await release(first, alice)
      const row = await mainRow(part)
      expect(row.state).toBe('Released')
      return { part, row }
    }

    it("is revised without another change order's upload", async () => {
      const { part, row } = await releasedPart()
      const a = await changeOrder('A', alice)
      await checkOut(a, part, alice)
      expect(await rowOn(a, part)).toBe(row.id)
      await upload(row.id, 'secret.pdf', SECRET, alice, a.branchId)

      const b = await changeOrder('B', bob)
      await addToScope(b, row.id, 'revise', bob)
      expect(await filesOn(b, part)).toEqual(PUBLIC)
      await release(b, bob)
      expect(await filesOnMain(part)).toEqual(PUBLIC)
    })

    it("is revised with the change order's own upload", async () => {
      const { part, row } = await releasedPart()
      const a = await changeOrder('A', alice)
      await checkOut(a, part, alice)
      await upload(row.id, 'own.pdf', 'own', alice, a.branchId)
      await ChangeOrderService.createRevisionWorkingCopy(row, a.branchId, alice)
      expect(await rowOn(a, part)).not.toBe(row.id)
      expect(await filesOn(a, part)).toEqual([...PUBLIC, 'own.pdf (own)'])
    })
  })

  it("ItemService.revise takes main's files and no branch's", async () => {
    const { part } = await draftWithSecret()
    await upload(part.id, 'main branch.pdf', 'two', alice, mainBranchId)
    const next = await ItemService.revise(part.id, 'B', bob)
    expect(await filesOf(next.id!)).toEqual([
      ...PUBLIC,
      'main branch.pdf (two)',
    ])
  })

  describe('a release that mints the released row itself', () => {
    it("takes only its own files from main's row", async () => {
      // A change recorded against a row that already has a formal revision:
      // how branches looked before working copies, and still handled.
      const { part } = await draftWithSecret()
      await concurrent.db
        .update(items)
        .set({ revision: 'A' })
        .where(eq(items.id, part.id))
      const b = await changeOrder('B', bob)
      await checkOut(b, part, bob)
      await upload(part.id, 'own.pdf', 'own', bob, b.branchId)
      await concurrent.db
        .update(branchItems)
        .set({ changeType: 'modified' })
        .where(eq(branchItems.id, (await branchRow(b, part)).id))
      await release(b, bob)

      expect((await mainRow(part)).id).not.toBe(part.id)
      expect(await filesOnMain(part)).toEqual([...PUBLIC, 'own.pdf (own)'])
    })

    it('takes every file of an item created on the branch', async () => {
      const a = await changeOrder('A', alice)
      const part = await createOn(a)
      await upload(part.id, 'new.pdf', 'new', alice, a.branchId)
      // Adopted from a workspace before adoption moved the files along.
      const ws = await workspace()
      await upload(part.id, 'older.pdf', 'older', alice, ws.branchId)
      await release(a, alice)

      expect((await mainRow(part)).id).not.toBe(part.id)
      expect(await filesOnMain(part)).toEqual([
        'new.pdf (new)',
        'older.pdf (older)',
      ])
    })

    it('can do so because no other change order can check that item out', async () => {
      const a = await changeOrder('A', alice)
      const part = await createOn(a)
      const b = await changeOrder('B', bob)
      await expect(
        CheckoutService.checkout(
          { branchId: b.branchId, itemMasterId: part.masterId },
          bob,
        ),
      ).rejects.toThrow()
    })
  })

  describe.each(['rebaseItem', 'pullChangesFromMain'] as const)(
    'ConflictDetectionService.%s',
    (method) => {
      it("keeps the branch's files and leaves another's behind", async () => {
        const part = await draftPart()
        await upload(part.id, 'drawing.pdf', 'public', alice)
        // B copies before A uploads, so B's release has nothing to leave out.
        const b = await changeOrder('B', bob)
        await checkOut(b, part, bob)
        await save(b, part, bob, 'B')
        const c = await changeOrder('C', bob)
        await checkOut(c, part, bob)
        await upload(part.id, 'own.pdf', 'own', bob, c.branchId)
        const a = await changeOrder('A', alice)
        await checkOut(a, part, alice)
        await upload(part.id, 'secret.pdf', SECRET, alice, a.branchId)
        await release(b, bob)

        const result = await ConflictDetectionService[method](
          (await branchRow(c, part)).id,
          (await mainRow(part)).id,
          bob,
        )
        expect(result.success).toBe(true)
        expect(await rowOn(c, part)).not.toBe(part.id)
        expect(await filesOn(c, part)).toEqual([...PUBLIC, 'own.pdf (own)'])
      })
    },
  )

  it.each([
    ['A', 'B'],
    ['B', 'A'],
  ])('two change orders release, %s before %s', async (firstName) => {
    const part = await draftPart()
    await upload(part.id, 'drawing.pdf', 'public', alice)
    const a = { eco: await changeOrder('A', alice), user: alice, file: 'a.pdf' }
    const b = { eco: await changeOrder('B', bob), user: bob, file: 'b.pdf' }
    for (const { eco, user, file } of [a, b]) {
      await checkOut(eco, part, user)
      await upload(part.id, file, file, user, eco.branchId)
    }
    // Different fields, so that the second one has no conflict to resolve.
    await save(a.eco, part, alice, 'A')
    await CheckoutService.saveChanges(
      {
        branchId: b.eco.branchId,
        itemId: part.id,
        changes: { description: 'B' },
        commitMessage: 'edit',
      },
      bob,
    )
    const [first, second] = firstName === 'A' ? [a, b] : [b, a]

    await release(first.eco, first.user)
    expect(await filesOnMain(part)).toEqual(
      [`${first.file} (${first.file})`, ...PUBLIC].sort(),
    )
    // The other one still has its own file, and still not the first's.
    expect(await filesOn(second.eco, part)).toEqual(
      [`${second.file} (${second.file})`, ...PUBLIC].sort(),
    )
    // It has to take in what main released meanwhile before it may follow.
    const rebased = await ConflictDetectionService.rebaseItem(
      (await branchRow(second.eco, part)).id,
      (await mainRow(part)).id,
      second.user,
    )
    expect(rebased.success).toBe(true)
    await release(second.eco, second.user)
    const released = await filesOnMain(part)
    expect(released).toContain(`${second.file} (${second.file})`)
    expect(released).toContain(PUBLIC[0])
  })

  describe('a workspace taken over by a change order', () => {
    const adopt = (eco: Eco, ws: Eco) =>
      ChangeOrderService.adoptWorkspaceItems(eco.id, ws.branchId, alice)

    it('brings the files of an item edited there', async () => {
      const part = await draftPart()
      await upload(part.id, 'drawing.pdf', 'public', alice)
      const ws = await workspace()
      await checkOut(ws, part, alice)
      const copy = await save(ws, part, alice, 'ws')
      await upload(copy, 'ws.pdf', 'from ws', alice, ws.branchId)
      const a = await changeOrder('A', alice)
      await adopt(a, ws)

      const both = [...PUBLIC, 'ws.pdf (from ws)']
      expect(await filesOn(a, part)).toEqual(both)
      await release(a, alice)
      expect(await filesOnMain(part)).toEqual(both)
    })

    it('brings a file uploaded before the first save', async () => {
      const part = await draftPart()
      const ws = await workspace()
      await checkOut(ws, part, alice)
      await upload(part.id, 'ws.pdf', 'from ws', alice, ws.branchId)
      const a = await changeOrder('A', alice)
      await adopt(a, ws)
      expect(await filesOn(a, part)).toEqual(['ws.pdf (from ws)'])
      await save(a, part, alice, 'A')
      expect(await filesOn(a, part)).toEqual(['ws.pdf (from ws)'])
      await release(a, alice)
      expect(await filesOnMain(part)).toEqual(['ws.pdf (from ws)'])
    })

    it('brings the files of an item created there', async () => {
      const ws = await workspace()
      const part = await createOn(ws)
      await upload(part.id, 'ws.pdf', 'from ws', alice, ws.branchId)
      const a = await changeOrder('A', alice)
      await adopt(a, ws)
      expect(await filesOn(a, part)).toEqual(['ws.pdf (from ws)'])
      await release(a, alice)
      expect(await filesOnMain(part)).toEqual(['ws.pdf (from ws)'])
    })

    it('replaces the file of the same name at release', async () => {
      // Uploaded before the first save, so the original stays on main's row
      // and the working copy holds a copy. Both have to change hands for the
      // release to know the upload started here.
      const part = await draftPart()
      await upload(part.id, 'bracket.step', 'old', alice)
      const ws = await workspace()
      await checkOut(ws, part, alice)
      await upload(part.id, 'bracket.step', 'new', alice, ws.branchId)
      await save(ws, part, alice, 'ws')
      const a = await changeOrder('A', alice)
      await adopt(a, ws)
      await release(a, alice)
      expect(await filesOnMain(part)).toEqual(['bracket.step (new) primary'])
    })

    it('replaces it when a second version was checked in', async () => {
      // The first version is what shows where the file started, and it is no
      // longer current.
      const part = await draftPart()
      await upload(part.id, 'bracket.step', 'old', alice)
      const ws = await workspace()
      await checkOut(ws, part, alice)
      const copy = await save(ws, part, alice, 'ws')
      const file = await upload(copy, 'bracket.step', 'new', alice, ws.branchId)
      await checkIn(file.id, 'bracket.step', 'newer')
      const a = await changeOrder('A', alice)
      await adopt(a, ws)
      await release(a, alice)
      expect(await filesOnMain(part)).toEqual(['bracket.step (newer) primary'])
    })

    it("moves every version and deleted file, and nobody else's", async () => {
      const taken = await draftPart()
      const skipped = await draftPart()
      const ws = await workspace()
      for (const part of [taken, skipped]) {
        await checkOut(ws, part, alice)
        const file = await upload(part.id, 'f.pdf', 'v1', alice, ws.branchId)
        await checkIn(file.id, 'f.pdf', 'v2')
        const gone = await upload(part.id, 'g.pdf', 'gone', alice, ws.branchId)
        await FileService.deleteFile(gone.id, alice)
        await save(ws, part, alice, 'ws')
      }
      // Main's file and another change order's, on the same row.
      const pub = await upload(taken.id, 'public.pdf', 'public', alice)
      const b = await changeOrder('B', bob)
      await checkOut(b, taken, bob)
      const bobs = await upload(taken.id, 'b.pdf', 'b', bob, b.branchId)
      const a = await changeOrder('A', alice)
      await checkOut(a, skipped, alice)
      expect(await adopt(a, ws)).toEqual({ itemsAdopted: 1, itemsSkipped: 1 })

      const tags = async (part: PartRef) =>
        new Map((await allFiles(part)).map((file) => [file.id, file.branchId]))
      const moved = await tags(taken)
      expect(moved.get(pub.id)).toBeNull()
      expect(moved.get(bobs.id)).toBe(b.branchId)
      moved.delete(pub.id)
      moved.delete(bobs.id)
      // Two versions, the deleted file, and the working copy's one.
      expect([...moved.values()]).toEqual(Array(4).fill(a.branchId))
      expect([...(await tags(skipped)).values()]).toEqual(
        Array(4).fill(ws.branchId),
      )
    })
  })

  /** The same through the routes, with two ordinary users signed in. */
  describe('over HTTP', () => {
    const app = new Hono()
      .route('/api/v1/items', itemsRoutes)
      .route('/api/v1/parts', partsRoutes)
      .route('/api/v1/change-orders', changeOrdersRoutes)
      .route('/api/v1/branch-items', branchItemsRoutes)
      .route('/api/v1/files', filesRoutes)
      .route('/api/v1/workspaces', workspacesRoutes)
    const cookies = new Map<string, string>()

    beforeEach(async () => {
      cookies.clear()
      for (const user of [alice, bob]) {
        const { sessionToken } = await SessionManager.createSession(user)
        cookies.set(user, `session=${sessionToken}`)
      }
    })

    async function call(
      user: string,
      method: string,
      path: string,
      body?: unknown,
    ) {
      const form = body instanceof FormData
      const res = await app.request(`/api/v1${path}`, {
        method,
        headers: {
          Cookie: cookies.get(user)!,
          ...(form ? {} : { 'Content-Type': 'application/json' }),
        },
        body: form
          ? body
          : body === undefined
            ? undefined
            : JSON.stringify(body),
      })
      const json = (await res.json()) as { data?: any; error?: any }
      return { status: res.status, data: json.data, error: json.error }
    }

    async function ok(...args: Parameters<typeof call>) {
      const res = await call(...args)
      expect(
        res.status,
        `${args[1]} ${args[2]}: ${JSON.stringify(res.error)}`,
      ).toBeLessThan(300)
      return res.data
    }

    /** The form the web app's FileUploadZone posts. */
    function uploadForm(name: string, body: string, branchId?: string) {
      remember(body)
      const form = new FormData()
      if (branchId) form.append('branchId', branchId)
      form.append('file_0', new File([body], name))
      return form
    }

    async function httpDraft(): Promise<PartRef> {
      const { item } = await ok(alice, 'POST', '/items', {
        itemType: 'Part',
        designId,
        name: 'Bracket',
        partType: 'Manufacture',
      })
      await ok(
        alice,
        'POST',
        `/items/${item.id}/files/upload`,
        uploadForm('drawing.pdf', 'public'),
      )
      return { id: item.id, masterId: item.masterId }
    }

    async function httpEco(user: string, name: string) {
      const { changeOrder: eco } = await ok(user, 'POST', '/change-orders', {
        name,
        changeType: 'ECO',
        priority: 'medium',
        reasonForChange: name,
        designIds: [designId],
      })
      return ecoBranch(eco.id)
    }

    /** Answers with the row to edit on the branch. */
    async function httpCheckout(user: string, eco: Eco, itemId: string) {
      const { branchItem } = await ok(
        user,
        'POST',
        `/items/${itemId}/checkout`,
        { branchId: eco.branchId },
      )
      return branchItem.currentItemId as string
    }

    async function httpRelease(user: string, eco: Eco) {
      for (const toStateId of ['InReview', 'Approved']) {
        await ok(user, 'POST', `/change-orders/${eco.id}/workflow/transition`, {
          toStateId,
        })
      }
    }

    async function httpFiles(itemId: string, branchId?: string) {
      const query = new URLSearchParams({ mainBranchId })
      if (branchId) query.set('branchId', branchId)
      const { files } = await ok(bob, 'GET', `/items/${itemId}/files?${query}`)
      return (files as Array<{ originalFileName: string; fileHash: string }>)
        .map((f) => `${f.originalFileName} (${bodies.get(f.fileHash) ?? '?'})`)
        .sort()
    }

    async function httpSecret() {
      const part = await httpDraft()
      const a = await httpEco(alice, 'A')
      const copy = await httpCheckout(alice, a, part.id)
      const secret = () => uploadForm('secret.pdf', SECRET, a.branchId)
      // Not on main's row, which is where it once had to go
      const refused = await call(
        alice,
        'POST',
        `/items/${part.id}/files/upload`,
        secret(),
      )
      expect(refused.status).toBeGreaterThanOrEqual(400)
      expect(refused.status).toBeLessThan(500)
      const { files } = await ok(
        alice,
        'POST',
        `/items/${copy}/files/upload`,
        secret(),
      )
      expect(files[0]).toMatchObject({ itemId: copy, branchId: a.branchId })
      return { part, a, copy }
    }

    it('A edits and uploads, B edits and releases', async () => {
      const { part, a, copy: copyOfA } = await httpSecret()
      // Different fields: the same one would be a conflict that blocks the
      // release until somebody resolves it.
      await ok(alice, 'PUT', `/parts/${copyOfA}`, { description: 'A' })
      await ok(alice, 'POST', `/items/${copyOfA}/checkin`, {
        branchId: a.branchId,
      })

      const b = await httpEco(bob, 'B')
      const copy = await httpCheckout(bob, b, part.id)
      expect(copy).not.toBe(part.id)
      await ok(bob, 'PUT', `/parts/${copy}`, { name: 'B' })
      expect(await rowOn(b, part)).toBe(copy)
      expect(await httpFiles(copy, b.branchId)).toEqual(PUBLIC)
      await httpRelease(bob, b)
      expect(await httpFiles((await mainRow(part)).id)).toEqual(PUBLIC)
      expect(await httpFiles(await rowOn(a, part), a.branchId)).toEqual([
        ...PUBLIC,
        `secret.pdf (${SECRET})`,
      ])
    })

    it('B releases the draft as it stands, C revises it', async () => {
      const { part } = await httpSecret()
      const b = await httpEco(bob, 'B')
      await ok(bob, 'POST', `/change-orders/${b.id}/affected-items`, {
        affectedItemId: part.id,
        changeAction: 'release',
      })
      await httpRelease(bob, b)
      const released = await mainRow(part)
      expect(released.state).toBe('Released')
      expect(await httpFiles(released.id)).toEqual(PUBLIC)

      const c = await httpEco(bob, 'C')
      await ok(bob, 'POST', `/change-orders/${c.id}/affected-items`, {
        affectedItemId: released.id,
        changeAction: 'revise',
      })
      expect(await httpFiles(await rowOn(c, part), c.branchId)).toEqual(PUBLIC)
      await httpRelease(bob, c)
      expect(await httpFiles((await mainRow(part)).id)).toEqual(PUBLIC)
    })

    it("refuses to check out main's file from a change order", async () => {
      // What keeps a version made on a branch off main's own file, where the
      // branch is still on main's row.
      const part = await httpDraft()
      const a = await httpEco(alice, 'A')
      await checkOut(a, part, alice)
      const drawing = (await FileService.listItemFiles(part.id)).find(
        (file) => file.originalFileName === 'drawing.pdf',
      )!
      const res = await call(
        alice,
        'POST',
        `/files/${drawing.id}/checkout?branchId=${a.branchId}`,
        {},
      )
      expect(res.status, JSON.stringify(res.error)).toBe(400)
      expect(await httpFiles(part.id)).toEqual(PUBLIC)
    })

    it("nor from one that has the item's own version", async () => {
      const { part, a } = await httpSecret()
      const drawing = (await FileService.listItemFiles(part.id)).find(
        (file) => file.originalFileName === 'drawing.pdf',
      )!
      const res = await call(
        alice,
        'POST',
        `/files/${drawing.id}/checkout?branchId=${a.branchId}`,
        {},
      )
      expect(res.error).toMatchObject({ code: 'BRANCH_PROTECTED' })
      expect(await httpFiles(part.id)).toEqual(PUBLIC)
    })

    it.each(['convert-to-change-order', 'merge-to-change-order'])(
      'a workspace is handed over with %s and deleted',
      async (route) => {
        const part = await httpDraft()
        const { workspaceId } = await ok(alice, 'POST', '/workspaces', {
          designId,
          workspaceName: 'ws',
        })
        const at = { id: '', branchId: workspaceId as string }
        const copy = await httpCheckout(alice, at, part.id)
        await ok(
          alice,
          'POST',
          `/items/${copy}/files/upload`,
          uploadForm('early.pdf', 'before the save', workspaceId),
        )
        await ok(alice, 'PUT', `/items/${copy}?branchId=${workspaceId}`, {
          name: 'ws',
        })
        await ok(
          alice,
          'POST',
          `/items/${copy}/files/upload`,
          uploadForm('late.pdf', 'after the save', workspaceId),
        )

        const target =
          route === 'merge-to-change-order' ? await httpEco(alice, 'A') : null
        const { ecoId } = await ok(
          alice,
          'POST',
          `/workspaces/${workspaceId}/${route}`,
          {
            ...(target ? { ecoId: target.id } : { ecoTitle: 'A' }),
            deleteWorkspace: true,
          },
        )
        const a = await ecoBranch(ecoId)
        const all = [
          ...PUBLIC,
          'early.pdf (before the save)',
          'late.pdf (after the save)',
        ]
        expect(await httpFiles(await rowOn(a, part), a.branchId)).toEqual(all)
        await release(a, alice)
        expect(await httpFiles((await mainRow(part)).id)).toEqual(all)
      },
    )
  })
})
