// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Cascadia PLM LLC

/**
 * What main changes in the row a branch started from is not released over.
 *
 * An item that was never released is edited on main where it stands, so the
 * version a branch took its copy from and the version main holds stay one row.
 * Whoever compares the two by their id finds nothing, and the branch's release
 * puts its copy in place of what a colleague wrote meanwhile. The rule is the
 * one for an item main released again: what only main changed is taken in, what
 * both changed is asked about, and until then nothing is released.
 *
 * Data-integrity gate: the loss is silent, and is found on the released
 * revision if at all.
 *
 * A race file because what happened first decides here, and inside the one
 * transaction of an ordinary test everything happens at the same moment.
 *
 * Run: npx vitest run cascadia-api/src/services/changed-in-place.race.test.ts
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
import { and, eq, isNotNull } from 'drizzle-orm'
import type { Part } from '@cascadia/commons/items/types/part'
import type { Order } from '@/__tests__/fixtures/structure-scenario'
import { ConcurrentTestDatabase } from '@/__tests__/helpers/concurrent-db'
import { seedStandardPartLifecycle } from '@/__tests__/fixtures/lifecycles'
import { StructureScenario } from '@/__tests__/fixtures/structure-scenario'
import {
  branchItems,
  itemRelationships,
  items,
  parts,
  vaultFiles,
} from '@/db/schema'
import { takeFirst } from '@/db/take-first'
import { MergeConflictError } from '@/errors'
import { ItemTypeRegistry } from '@/items/registry'
import { ChangeOrderService } from '@/items/services/ChangeOrderService'
import { ItemRelationshipService } from '@/items/services/ItemRelationshipService'
import { ItemService } from '@/items/services/ItemService'
import { BranchService } from '@/services/BranchService'
import { ChangeOrderMergeService } from '@/services/ChangeOrderMergeService'
import { CheckoutService } from '@/services/CheckoutService'
import { ConflictDetectionService } from '@/services/ConflictDetectionService'
import { mainVersions } from '@/services/main-version'
import { FileService } from '@/vault/services/FileService'
import { LocalFileStorage, StorageFactory } from '@/vault/storage'
import '@/items/registerItemTypes.server'

describe('an item main changed in the very row a branch started from', () => {
  const concurrent = new ConcurrentTestDatabase()
  const s = new StructureScenario(concurrent)
  let vaultRoot: string
  let workspace: string

  beforeAll(async () => {
    concurrent.setup()
    await seedStandardPartLifecycle(concurrent.db)
    await ItemTypeRegistry.reload()
    vaultRoot = await mkdtemp(join(tmpdir(), 'changed-in-place-'))
  })

  afterAll(async () => {
    await concurrent.teardown()
    await rm(vaultRoot, { recursive: true, force: true })
  })

  beforeEach(async () => {
    vi.spyOn(StorageFactory, 'createFromSettings').mockResolvedValue(
      new LocalFileStorage(vaultRoot),
    )
    await s.start()
    concurrent.trackUser(s.user.id)
    concurrent.trackProgram(s.programId)
    concurrent.trackDesign(s.designId)

    for (const name of ['BOLT', 'NUT', 'PIN']) await s.part(name)
    await s.part('PLATE', { description: 'as made', material: 'steel' })
    await s.addOnMain('PLATE', { to: 'BOLT', quantity: '3', findNumber: 10 })
    await s.addOnMain('PLATE', { to: 'PIN', quantity: '1' })
    await attach('drawing.txt', 'first')

    // A workspace holds nobody up, so main goes on being edited
    const branch = await BranchService.createWorkspaceBranch(
      s.designId,
      s.user.id,
      'trial',
    )
    workspace = branch.id
    await save({ weight: '7' })
  })

  afterEach(async () => {
    vi.restoreAllMocks()
    await concurrent.cleanup()
  })

  // --- on main ---------------------------------------------------------------

  const main = () => s.item('PLATE').id

  const edit = (changes: Partial<Part>) =>
    ItemService.update<Part>(main(), changes, s.user.id)

  const attach = (
    name: string,
    body: string,
    itemId = main(),
    branchId = itemId === main() ? undefined : workspace,
  ) =>
    FileService.uploadFile({
      itemId,
      branchId,
      file: Buffer.from(body),
      metadata: {
        originalFileName: name,
        mimeType: 'text/plain',
        size: body.length,
      },
      uploadedBy: s.user.id,
    })

  const fileOf = async (name: string, itemId = main()) =>
    takeFirst(
      (await FileService.listItemFiles(itemId)).filter(
        (file) => file.originalFileName === name && file.isLatestVersion,
      ),
    ).id

  const detach = async (name: string, itemId?: string) =>
    FileService.deleteFile(await fileOf(name, itemId), s.user.id)

  /** A new version of a file, which takes the place of the one before. */
  const checkIn = async (name: string, body: string, itemId?: string) => {
    const id = await fileOf(name, itemId)
    await FileService.checkOutFile(id, s.user.id)
    await FileService.checkInFile(id, s.user.id, Buffer.from(body), {
      originalFileName: name,
      mimeType: 'text/plain',
      size: body.length,
    })
  }

  const lineTo = async (child: string, itemId = main()) =>
    takeFirst(
      (
        await concurrent.db
          .select()
          .from(itemRelationships)
          .where(eq(itemRelationships.sourceId, itemId))
      ).filter((row) => row.targetId === s.item(child).id),
    ).id

  const requantify = async (
    child: string,
    quantity: string,
    itemId?: string,
  ) => {
    await ItemRelationshipService.updateRelationship(
      await lineTo(child, itemId),
      s.user.id,
      { quantity },
    )
  }

  // --- on the branch ---------------------------------------------------------

  const copy = async (branchId = workspace) =>
    (await s.rowOn(branchId, 'PLATE')).currentItemId

  async function save(changes: Partial<Part>): Promise<void> {
    await CheckoutService.checkout(
      { branchId: workspace, itemMasterId: s.item('PLATE').masterId },
      s.user.id,
    )
    await CheckoutService.saveChanges(
      {
        branchId: workspace,
        itemId: main(),
        changes,
        commitMessage: 'Trial',
      },
      s.user.id,
    )
  }

  /** The workspace becomes a change order, with what it holds. */
  async function order(): Promise<Order> {
    const made = await s.order('From the workspace')
    await ChangeOrderService.adoptWorkspaceItems(made.id, workspace, s.user.id)
    return made
  }

  // --- what there is ---------------------------------------------------------

  /**
   * The items of a branch that main changed. What is settled for all of them at
   * once is what comparing each by itself says of it, and so is the rest.
   */
  async function changedOnMain(branchId: string): Promise<Array<string>> {
    const rows = await concurrent.db
      .select()
      .from(branchItems)
      .where(
        and(
          eq(branchItems.branchId, branchId),
          isNotNull(branchItems.changeType),
        ),
      )
    const onMain = await mainVersions(
      s.designId,
      rows.map((row) => row.itemMasterId),
    )
    const together = await ConflictDetectionService.changesOnMain(rows, onMain)
    for (const row of rows) {
      const alone = await ConflictDetectionService['compareWithMain'](
        row,
        onMain.get(row.itemMasterId),
      )
      expect(together.get(row.id) ?? null).toEqual(alone)
    }
    return rows
      .filter((row) => together.has(row.id))
      .map((row) => row.itemMasterId)
  }

  /** What stands in the way of the release: field, ours and theirs of each. */
  async function questions(of: Order) {
    await changedOnMain(of.branchId)
    const found = await ConflictDetectionService.detectConflictsForChangeOrder(
      of.id,
    )
    // The preview says the same, and the release does
    const { allConflicts } = await ChangeOrderMergeService.previewMerge(of.id)
    expect(allConflicts.length > 0).toBe(found.hasBlockingConflicts)
    if (found.hasBlockingConflicts) {
      await expect(s.release(of)).rejects.toBeInstanceOf(MergeConflictError)
    }
    return found.conflicts
      .filter((conflict) => conflict.severity === 'error')
      .flatMap((conflict) => [
        conflict.conflictType,
        ...conflict.fieldConflicts
          .filter((field) => field.fieldName !== 'weight')
          .map((field) => field.fieldName.split(/[ ]+(?=.*-)/)[0]),
      ])
  }

  const settle = async (of: Order, resolution: 'keep_ours' | 'keep_theirs') => {
    const outcomes = await ChangeOrderService.resolveConflicts(
      of.id,
      [{ itemId: s.item('PLATE').masterId, resolution }],
      s.user.id,
    )
    expect(outcomes).toEqual([
      { itemId: s.item('PLATE').masterId, resolution, success: true },
    ])
    expect(await questions(of)).toEqual([])
  }

  async function released(of: Order) {
    await s.release(of)
    const id = await s.onMain('PLATE')
    const item = (await ItemService.findById(id)) as unknown as Part
    const files = await FileService.listItemFiles(id)
    return {
      name: item.name,
      description: item.description,
      material: item.material,
      weight: Number(item.weight),
      lines: await s.lines(id),
      files: await Promise.all(
        files
          .filter((file) => file.isLatestVersion)
          .map(async (file) =>
            (await FileService.downloadFile(file.id, s.user.id)).toString(),
          ),
      ),
    }
  }

  const AS_MADE = {
    name: 'PLATE',
    description: 'as made',
    material: 'steel',
    weight: 7,
    lines: ['BOM BOLT, qty 3, find 10', 'BOM PIN, qty 1'],
    files: ['first'],
  }

  // --- the rule --------------------------------------------------------------

  it('is no question while main has left it alone', async () => {
    const of = await order()
    expect(await questions(of)).toEqual([])
    expect(await released(of)).toEqual(AS_MADE)
  })

  it('is no question because main changed it before the copy was taken', async () => {
    // Everything beforeEach did to main's row came before the copy. The branch
    // changing the same afterwards is its own doing.
    await save({ description: 'by the branch' })
    await requantify('BOLT', '5', await copy())
    await detach('drawing.txt', await copy())

    const of = await order()
    expect(await questions(of)).toEqual([])
    expect(await released(of)).toEqual({
      ...AS_MADE,
      description: 'by the branch',
      lines: ['BOM BOLT, qty 5, find 10', 'BOM PIN, qty 1'],
      files: [],
    })
  })

  const onlyMain: Array<
    [string, () => Promise<unknown>, Partial<typeof AS_MADE>]
  > = [
    [
      'a field',
      () => edit({ description: 'by main' }),
      { description: 'by main' },
    ],
    [
      'a quantity',
      () => requantify('BOLT', '9'),
      { lines: ['BOM BOLT, qty 9, find 10', 'BOM PIN, qty 1'] },
    ],
    [
      'a new line',
      () => s.addOnMain('PLATE', { to: 'NUT', quantity: '2' }),
      {
        lines: ['BOM BOLT, qty 3, find 10', 'BOM NUT, qty 2', 'BOM PIN, qty 1'],
      },
    ],
    [
      'a line taken out',
      async () =>
        ItemRelationshipService.removeRelationship(
          await lineTo('PIN'),
          s.user.id,
        ),
      { lines: ['BOM BOLT, qty 3, find 10'] },
    ],
    [
      'a new file',
      () => attach('notes.txt', 'notes'),
      { files: ['first', 'notes'] },
    ],
    ['a file taken out', () => detach('drawing.txt'), { files: [] }],
  ]

  it.each(onlyMain)(
    'keeps what only main changed, %s, whoever changed other things',
    async (_, change, left) => {
      await change()
      await save({ material: 'brass' })

      const of = await order()
      expect((await questions(of))[0]).toBe('concurrent_modification')

      await settle(of, 'keep_ours')
      const result = await released(of)
      expect({ ...result, files: result.files.sort() }).toEqual({
        ...AS_MADE,
        material: 'brass',
        ...left,
      })
    },
  )

  /** As a sync of CAD properties writes a description. */
  async function unrecorded(id: string, description: string) {
    await concurrent.db
      .update(parts)
      .set({ description })
      .where(eq(parts.itemId, id))
    await concurrent.db
      .update(items)
      .set({ modifiedAt: new Date() })
      .where(eq(items.id, id))
  }

  const both: Array<
    [
      string,
      () => Promise<unknown>,
      () => Promise<unknown>,
      { ours: Partial<typeof AS_MADE>; theirs: Partial<typeof AS_MADE> },
    ]
  > = [
    [
      'a field',
      () => save({ description: 'by the branch' }),
      () => edit({ description: 'by main' }),
      {
        ours: { description: 'by the branch' },
        theirs: { description: 'by main' },
      },
    ],
    [
      'a quantity',
      async () => requantify('BOLT', '5', await copy()),
      () => requantify('BOLT', '9'),
      {
        ours: { lines: ['BOM BOLT, qty 5, find 10', 'BOM PIN, qty 1'] },
        theirs: { lines: ['BOM BOLT, qty 9, find 10', 'BOM PIN, qty 1'] },
      },
    ],
    [
      'a line one of them took out',
      async () =>
        ItemRelationshipService.removeRelationship(
          await lineTo('PIN', await copy()),
          s.user.id,
        ),
      () => requantify('PIN', '4'),
      {
        ours: { lines: ['BOM BOLT, qty 3, find 10'] },
        theirs: { lines: ['BOM BOLT, qty 3, find 10', 'BOM PIN, qty 4'] },
      },
    ],
    [
      'a file',
      async () => attach('drawing.txt', 'by the branch', await copy()),
      () => checkIn('drawing.txt', 'by main'),
      { ours: { files: ['by the branch'] }, theirs: { files: ['by main'] } },
    ],
    [
      'a file one of them took out',
      async () => attach('drawing.txt', 'by the branch', await copy()),
      () => detach('drawing.txt'),
      { ours: { files: ['by the branch'] }, theirs: { files: [] } },
    ],
    // Which of them wrote it is what the history does not say
    [
      'a field, on main without a commit,',
      () => save({ leadTimeDays: 5 }),
      async () => {
        await edit({ weightUnit: 'lb' })
        await unrecorded(main(), 'by main')
      },
      { ours: {}, theirs: { description: 'by main' } },
    ],
    [
      'a field, on the branch without a commit,',
      async () => {
        await save({ leadTimeDays: 5 })
        await unrecorded(await copy(), 'by the branch')
      },
      () => edit({ weightUnit: 'lb' }),
      { ours: { description: 'by the branch' }, theirs: {} },
    ],
  ]

  describe.each(['ours', 'theirs'] as const)('answered with %s', (side) => {
    it.each(both)(
      'asks about %s that both changed',
      async (_, us, them, is) => {
        await us()
        await them()

        const of = await order()
        expect((await questions(of))[0]).toBe('field_conflict')

        await settle(of, side === 'ours' ? 'keep_ours' : 'keep_theirs')
        expect(await released(of)).toEqual({ ...AS_MADE, ...is[side] })
      },
    )
  })

  it('asks again when main changes it again after the answer', async () => {
    await save({ description: 'by the branch' })
    await edit({ description: 'by main' })
    expect(
      await ConflictDetectionService.rebaseItem(
        (await s.rowOn(workspace, 'PLATE')).id,
        main(),
        s.user.id,
        { description: 'by the branch' },
      ),
    ).toMatchObject({ success: true })

    await edit({ description: 'by main, again' })
    const of = await order()
    expect(await questions(of)).toEqual(['field_conflict', 'description'])
  })

  it('asks when the row was written to and nothing says what for', async () => {
    await save({ material: 'brass' })
    await concurrent.db
      .update(items)
      .set({ name: 'By a script', modifiedAt: new Date() })
      .where(eq(items.id, main()))

    const of = await order()
    expect((await questions(of))[0]).toBe('field_conflict')
    await settle(of, 'keep_theirs')
    expect(await released(of)).toEqual({
      ...AS_MADE,
      material: 'brass',
      name: 'By a script',
    })
  })

  it('is no question because a file nobody touched was converted', async () => {
    // The way the converter stores one: named after its source's stored name
    const drawing = await FileService.getFileMetadata(
      await fileOf('drawing.txt'),
    )
    const model = await attach('drawing.glb', 'model')
    await concurrent.db
      .update(vaultFiles)
      .set({
        fileName: `${drawing!.fileName}.glb`,
        derivativeSourceFileId: drawing!.id,
      })
      .where(eq(vaultFiles.id, model.id))
    expect(await questions(await order())).toEqual([])
  })

  it('is told of many items together as of each by itself', async () => {
    const mainOf = (name: string) => s.item(name).id
    const onWorkspace = async (name: string) =>
      (await s.rowOn(workspace, name)).currentItemId
    const setDirectly = (
      name: string,
      values: Partial<typeof items.$inferInsert>,
    ) =>
      concurrent.db
        .update(items)
        .set(values)
        .where(eq(items.id, mainOf(name)))
    const elsewhere = async (name: string, changes?: Partial<Part>) => {
      const other = await s.order(`Releases ${name}`)
      await ChangeOrderService.addAffectedItem(
        other.id,
        { affectedItemId: mainOf(name), changeAction: 'release' },
        s.user.id,
      )
      if (changes) {
        await s.lock(other, name)
        await s.edit(other, name, changes)
      }
      await s.release(other)
    }

    const LEFT_ALONE: Record<string, () => Promise<unknown>> = {
      UNTOUCHED: () => Promise.resolve(),
      // What the branch does to its own copy is no change on main
      'BRANCH-FILE': async () =>
        attach('own.txt', 'own', await onWorkspace('BRANCH-FILE')),
      'BRANCH-FILE-OUT': async () =>
        detach('drawing.txt', await onWorkspace('BRANCH-FILE-OUT')),
      'BRANCH-DROPS-IT': () =>
        CheckoutService.deleteOnBranch(
          s.item('BRANCH-DROPS-IT').masterId,
          workspace,
          'Not needed',
          s.user.id,
        ),
      'RELEASED-IN-PLACE': () => elsewhere('RELEASED-IN-PLACE'),
    }
    const CHANGED: Record<string, () => Promise<unknown>> = {
      FIELD: () =>
        ItemService.update<Part>(
          mainOf('FIELD'),
          { description: 'by main' },
          s.user.id,
        ),
      'UNRECORDED-FIELD': () =>
        unrecorded(mainOf('UNRECORDED-FIELD'), 'by main'),
      LINE: () => s.addOnMain('LINE', { to: 'NUT', quantity: '2' }),
      'NEW-FILE': async () =>
        attach('notes.txt', 'notes', mainOf('NEW-FILE'), s.mainBranchId),
      'FILE-VERSION': () =>
        checkIn('drawing.txt', 'second', mainOf('FILE-VERSION')),
      'FILE-OUT': () => detach('drawing.txt', mainOf('FILE-OUT')),
      RETIRED: () => setDirectly('RETIRED', { state: 'Obsolete' }),
      DELETED: () => setDirectly('DELETED', { isDeleted: true }),
      'RELEASED-ELSEWHERE': () =>
        elsewhere('RELEASED-ELSEWHERE', { description: 'by a colleague' }),
    }
    const all = { ...LEFT_ALONE, ...CHANGED }
    for (const name of Object.keys(all)) {
      await s.part(name)
      await attach('drawing.txt', name, mainOf(name), s.mainBranchId)
      await s.lock({ id: '', branchId: workspace }, name)
    }
    // The releases last: main takes no direct edit after one
    const inOrder = Object.keys(all).sort(
      (one, other) =>
        Number(one.startsWith('RELEASED')) -
        Number(other.startsWith('RELEASED')),
    )
    for (const name of inOrder) await all[name]!()

    expect((await changedOnMain(workspace)).sort()).toEqual(
      Object.keys(CHANGED)
        .map((name) => s.item(name).masterId)
        .sort(),
    )
  })

  it('counts a release of that row as no change', async () => {
    const plain = await s.order('Release as it stands')
    await ChangeOrderService.addAffectedItem(
      plain.id,
      { affectedItemId: main(), changeAction: 'release' },
      s.user.id,
    )
    await s.release(plain)
    const of = await order()
    expect(await questions(of)).toEqual([])
    expect(await released(of)).toEqual(AS_MADE)
  })

  describe('and that another change order has released since', () => {
    /** Main then holds another row, and the one the copy was taken of is history. */
    async function releaseElsewhere(changes: Partial<Part>): Promise<void> {
      const elsewhere = await s.order('A colleague')
      await ChangeOrderService.addAffectedItem(
        elsewhere.id,
        { affectedItemId: main(), changeAction: 'release' },
        s.user.id,
      )
      await s.lock(elsewhere, 'PLATE')
      await CheckoutService.saveChanges(
        {
          branchId: elsewhere.branchId,
          itemId: main(),
          changes,
          commitMessage: 'A colleague',
        },
        s.user.id,
      )
      await s.release(elsewhere)
      expect(await s.onMain('PLATE')).not.toBe(main())
    }

    /** Adopting does not list an item whose version main has replaced. */
    async function orderWithPlate(): Promise<Order> {
      const of = await order()
      await ChangeOrderService.addAffectedItem(
        of.id,
        { affectedItemId: await copy(of.branchId), changeAction: 'release' },
        s.user.id,
      )
      return of
    }

    it.each(onlyMain)(
      'keeps what only main changed before that, %s',
      async (_, change, left) => {
        await change()
        await save({ material: 'brass' })
        await releaseElsewhere({ name: 'PLATE, released' })

        const of = await orderWithPlate()
        expect((await questions(of))[0]).toBe('concurrent_modification')

        await settle(of, 'keep_ours')
        const result = await released(of)
        expect({ ...result, files: result.files.sort() }).toEqual({
          ...AS_MADE,
          name: 'PLATE, released',
          material: 'brass',
          ...left,
        })
      },
    )

    it.each(both)(
      'asks about %s that the branch changed and main before that',
      async (_, us, them, is) => {
        await us()
        await them()
        await releaseElsewhere({ name: 'PLATE, released' })

        const of = await orderWithPlate()
        expect((await questions(of))[0]).toBe('field_conflict')

        await settle(of, 'keep_ours')
        expect(await released(of)).toEqual({
          ...AS_MADE,
          name: 'PLATE, released',
          ...is.ours,
        })
      },
    )

    it('asks about what is written to the released revision as well', async () => {
      await releaseElsewhere({ name: 'PLATE, released' })
      const revision = await s.onMain('PLATE')
      const of = await s.order('The next revision')
      await ChangeOrderService.addAffectedItem(
        of.id,
        { affectedItemId: revision, changeAction: 'revise' },
        s.user.id,
      )
      expect(await questions(of)).toEqual([])
      await unrecorded(revision, 'by main')
      expect(await questions(of)).toEqual(['field_conflict', 'description'])
    })

    it('is no question where main only released it', async () => {
      await save({ description: 'by the branch', weight: '8.5' })
      await save({ description: 'by the branch, again' })
      await requantify('BOLT', '5', await copy())
      await detach('drawing.txt', await copy())
      await releaseElsewhere({ name: 'PLATE' })

      const of = await orderWithPlate()
      expect(await questions(of)).toEqual([])
      expect(await released(of)).toEqual({
        ...AS_MADE,
        description: 'by the branch, again',
        weight: 8.5,
        lines: ['BOM BOLT, qty 5, find 10', 'BOM PIN, qty 1'],
        files: [],
      })
    })
  })
})
