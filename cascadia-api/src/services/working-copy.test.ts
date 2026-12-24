// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Cascadia PLM LLC

/**
 * On a branch that is not main nobody writes to a row main also holds.
 *
 * Data-integrity gate (branching, checkout). A checkout of a released item
 * gave the branch a copy; one of a draft left the branch pointing at main's
 * row. Its fields went to a copy with the first save, but lines, files and
 * sources went straight to main, and stayed there when the change order was
 * cancelled. These cases hold every way a branch takes an item up to one
 * rule, and then follow the copy: it leaves no trace when nothing was done
 * with it, stays when something was, and an item given up can come back.
 *
 * Run: npx vitest run cascadia-api/src/services/working-copy.test.ts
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
import { and, asc, eq, isNull } from 'drizzle-orm'
import { RevisionService } from './RevisionService'
import type { Order } from '@/__tests__/fixtures/structure-scenario'
import type { FirstRelease } from '@/services/first-release'
import type { Part } from '@cascadia/commons/items/types/part'
import { checkOutShared } from '@/__tests__/fixtures/shared-checkout'
import { StructureScenario } from '@/__tests__/fixtures/structure-scenario'
import { TestDatabase } from '@/__tests__/helpers/db'
import { insertTestUserWithRole } from '@/__tests__/fixtures/users'
import {
  branchItems,
  branches,
  changeOrderAffectedItems,
  changeOrderDesigns,
  itemRelationships,
  items,
  programMembers,
  vaultFileAnnotations,
  vaultFiles,
} from '@/db/schema'
import { takeFirst } from '@/db/take-first'
import { MergeConflictError, NotFoundError, ValidationError } from '@/errors'
import { ChangeOrderService } from '@/items/services/ChangeOrderService'
import { ItemRelationshipService } from '@/items/services/ItemRelationshipService'
import { ItemService } from '@/items/services/ItemService'
import { BranchService } from '@/services/BranchService'
import { ChangeOrderMergeService } from '@/services/ChangeOrderMergeService'
import { CheckoutService } from '@/services/CheckoutService'
import { DesignService } from '@/services/DesignService'
import {
  clearDraftFollowers,
  registerDraftFollower,
} from '@/services/first-release'
import { UsageService } from '@/services/UsageService'
import { untouchedCopies } from '@/services/working-copy'
import '@/items/registerItemTypes.server'

const testDb = new TestDatabase()
const s = new StructureScenario(testDb)

beforeAll(async () => {
  await testDb.setup()
})
afterAll(async () => {
  await testDb.teardown()
})
beforeEach(async () => {
  await testDb.beginTransaction()
  await s.start()
})
afterEach(async () => {
  await testDb.rollback()
})

/** A draft assembly on main with one line, and a part to swap in. */
async function draftAssembly(): Promise<void> {
  await s.part('ASM')
  await s.part('BOLT')
  await s.part('NUT')
  await s.addOnMain('ASM', { to: 'BOLT', quantity: '4' })
}

/**
 * The version main holds. A draft made on main has no branch row there until a
 * release names one.
 */
async function onMain(name: string): Promise<string> {
  const [row] = await testDb.db
    .select({ currentItemId: branchItems.currentItemId })
    .from(branchItems)
    .where(
      and(
        eq(branchItems.branchId, s.mainBranchId),
        eq(branchItems.itemMasterId, s.item(name).masterId),
      ),
    )
  return row?.currentItemId ?? s.item(name).id
}

const linesOnMain = async (name: string) => s.lines(await onMain(name))

/** Add a line to the order's version of an item, naming main's child. */
const addLine = async (
  order: Order,
  parent: string,
  child: string,
  quantity: string,
) =>
  ItemRelationshipService.addRelationship(
    await s.on(order, parent),
    await onMain(child),
    'BOM',
    s.user.id,
    { quantity },
  )

/** Check items out from the change order's page. */
async function openOn(order: Order, ...names: Array<string>): Promise<void> {
  for (const name of names) {
    await ChangeOrderService.checkoutItem(
      order.id,
      await onMain(name),
      s.user.id,
    )
  }
}

const nameOf = async (itemId: string) =>
  takeFirst(
    await testDb.db
      .select({ name: items.name })
      .from(items)
      .where(eq(items.id, itemId)),
  ).name

async function branchRow(order: Order, name: string) {
  const [row] = await testDb.db
    .select()
    .from(branchItems)
    .where(
      and(
        eq(branchItems.branchId, order.branchId),
        eq(branchItems.itemMasterId, s.item(name).masterId),
      ),
    )
  return row
}

const cancelCheckout = (order: Order, name: string) =>
  CheckoutService.cancelCheckout(
    s.item(name).masterId,
    order.branchId,
    s.user.id,
  )

/** Files main shows for an item: no branch's, and not deleted. */
async function filesOnMain(name: string): Promise<Array<string>> {
  const rows = await testDb.db
    .select({ name: vaultFiles.originalFileName })
    .from(vaultFiles)
    .where(
      and(
        eq(vaultFiles.itemId, await onMain(name)),
        isNull(vaultFiles.branchId),
        isNull(vaultFiles.deletedAt),
      ),
    )
  return rows.map((row) => row.name).sort()
}

async function attach(
  itemId: string,
  fileName: string,
  branchId: string | null,
): Promise<string> {
  const hash = randomUUID()
  const { id } = takeFirst(
    await testDb.db
      .insert(vaultFiles)
      .values({
        itemId,
        branchId,
        fileName,
        originalFileName: fileName,
        fileSize: 10,
        mimeType: 'application/octet-stream',
        fileHash: hash,
        storageType: 'local',
        storagePath: `working-copy/${hash}`,
        uploadedBy: s.user.id,
      })
      .returning({ id: vaultFiles.id }),
  )
  return id
}

/** A remark a colleague drew on a file some days ago. */
async function remarkOn(fileId: string, contents: string): Promise<void> {
  const { user } = await insertTestUserWithRole(testDb.db, 'User')
  const { itemId } = takeFirst(
    await testDb.db
      .select({ itemId: vaultFiles.itemId })
      .from(vaultFiles)
      .where(eq(vaultFiles.id, fileId)),
  )
  const drawn = new Date('2026-03-02T08:30:00.000Z')
  await testDb.db.insert(vaultFileAnnotations).values({
    fileId,
    itemId,
    pageNumber: 1,
    kind: 'note',
    geometry: { x: 0.25, y: 0.5 },
    color: '#f59e0b',
    contents,
    authorId: user.id,
    createdAt: drawn,
    updatedAt: drawn,
  })
}

/** The remarks on the files of one version, by file, in every word of them. */
async function remarksOf(itemId: string) {
  const rows = await testDb.db
    .select({ file: vaultFiles.originalFileName, remark: vaultFileAnnotations })
    .from(vaultFileAnnotations)
    .innerJoin(vaultFiles, eq(vaultFiles.id, vaultFileAnnotations.fileId))
    .where(eq(vaultFiles.itemId, itemId))
    .orderBy(asc(vaultFileAnnotations.contents))
  return rows.map(({ file, remark }) => {
    expect(remark.itemId).toBe(itemId)
    const { id: _id, fileId: _fileId, itemId: _itemId, ...said } = remark
    return { file, ...said }
  })
}

/** A checkout as databases hold them from before a draft got a copy. */
const sharedCheckout = (order: Order, name: string) =>
  checkOutShared(order.branchId, s.item(name), s.user.id)

describe('a branch works on a row of its own', () => {
  const ways: Array<[string, (order: Order) => Promise<unknown>]> = [
    ['a checkout', (order) => s.lock(order, 'ASM')],
    ['a checkout on the change order', (order) => openOn(order, 'ASM')],
    [
      'a change to its structure',
      async (order) => {
        await ChangeOrderService.addAffectedItem(
          order.id,
          { affectedItemId: await onMain('ASM'), changeAction: 'release' },
          s.user.id,
        )
        await ChangeOrderService.applyBomChange(
          order.id,
          {
            action: 'add',
            parentItemId: await onMain('ASM'),
            childItemId: await onMain('NUT'),
            quantity: 1,
          },
          s.user.id,
        )
      },
    ],
  ]

  it.each(ways)('for a draft after %s', async (_way, take) => {
    await draftAssembly()
    const order = await s.order('First')

    await take(order)

    const row = await s.rowOn(order.branchId, 'ASM')
    expect(row.currentItemId).not.toBe(await onMain('ASM'))
    expect(row).toMatchObject({
      changeType: 'modified',
      baseItemId: await onMain('ASM'),
    })
    expect(await linesOnMain('ASM')).toEqual(['BOM BOLT, qty 4'])
  })

  it('and answers a checkout with it, the second time as the first', async () => {
    await draftAssembly()
    const order = await s.order('First')
    const checkout = () =>
      CheckoutService.checkout(
        { branchId: order.branchId, itemMasterId: s.item('ASM').masterId },
        s.user.id,
      )

    const first = await checkout()

    expect(first.currentItemId).toBe(await s.on(order, 'ASM'))
    expect((await checkout()).currentItemId).toBe(first.currentItemId)
  })

  it('so nothing done there is on main, during the work or after it ends', async () => {
    await draftAssembly()
    const order = await s.order('First')
    await s.lock(order, 'ASM')

    await s.edit(order, 'ASM', { name: 'Renamed on the order' })
    await s.remove(order, 'ASM', { to: 'BOLT' })
    await addLine(order, 'ASM', 'NUT', '7')

    expect(await s.linesOn(order, 'ASM')).toEqual(['BOM NUT, qty 7'])
    const main = async () => [
      await nameOf(await onMain('ASM')),
      await linesOnMain('ASM'),
    ]
    expect(await main()).toEqual(['ASM', ['BOM BOLT, qty 4']])

    await ChangeOrderService.cancel(order.id, s.user.id)
    expect(await main()).toEqual(['ASM', ['BOM BOLT, qty 4']])
  })

  it('takes main’s version, whether or not a commit records it', async () => {
    await draftAssembly()
    // What main holds is its branch rows: a part copied between designs is
    // tracked there without a commit that names it.
    const twin = takeFirst(
      await testDb.db
        .insert(items)
        .values({
          itemType: 'Part',
          itemNumber: `TWIN-${randomUUID().slice(0, 8)}`,
          revision: '-',
          name: 'Twin',
          state: 'Draft',
          masterId: randomUUID(),
          designId: s.designId,
          createdBy: s.user.id,
          modifiedBy: s.user.id,
        })
        .returning(),
    )
    await testDb.db.insert(branchItems).values({
      branchId: s.mainBranchId,
      itemMasterId: twin.masterId,
      currentItemId: twin.id,
    })
    const order = await s.order('First')
    const checkout = () =>
      CheckoutService.checkout(
        { branchId: order.branchId, itemMasterId: twin.masterId },
        s.user.id,
      )

    expect((await checkout()).baseItemId).toBe(twin.id)

    // And main's rows also say when it holds an item no more
    await CheckoutService.cancelCheckout(
      twin.masterId,
      order.branchId,
      s.user.id,
    )
    await testDb.db
      .update(branchItems)
      .set({ currentItemId: null, changeType: 'deleted' })
      .where(
        and(
          eq(branchItems.branchId, s.mainBranchId),
          eq(branchItems.itemMasterId, twin.masterId),
        ),
      )
    await expect(checkout()).rejects.toBeInstanceOf(NotFoundError)
  })
})

describe('a checkout from before the rule, on main’s own row', () => {
  let order: Order

  beforeEach(async () => {
    await draftAssembly()
    order = await s.order('Opened before')
    await sharedCheckout(order, 'ASM')
  })

  it('refuses a line, and writes it once the item is checked out again', async () => {
    const add = () => addLine(order, 'ASM', 'NUT', '1')
    await expect(add()).rejects.toBeInstanceOf(ValidationError)
    expect(await linesOnMain('ASM')).toEqual(['BOM BOLT, qty 4'])

    await s.lock(order, 'ASM')
    await add()

    expect(await s.linesOn(order, 'ASM')).toEqual([
      'BOM BOLT, qty 4',
      'BOM NUT, qty 1',
    ])
    expect(await linesOnMain('ASM')).toEqual(['BOM BOLT, qty 4'])
  })

  it('gives a field its own row with the save', async () => {
    await s.edit(order, 'ASM', { name: 'Renamed on the order' })

    expect(await s.on(order, 'ASM')).not.toBe(await onMain('ASM'))
    expect(await nameOf(await s.on(order, 'ASM'))).toBe('Renamed on the order')
    expect(await nameOf(await onMain('ASM'))).toBe('ASM')
  })

  it.each([
    ['checked out again', () => s.lock(order, 'ASM')],
    ['saved under the checkout it had', () => Promise.resolve()],
  ])(
    'goes on with a copy the rebase of that time made, and with the lines it left on main, %s',
    async (_how, first) => {
      await s.lock(order, 'ASM')
      const copy = await s.on(order, 'ASM')
      // It had main's fields and the branch's lines, and the item still counted
      // as unchanged
      await testDb.db
        .delete(itemRelationships)
        .where(eq(itemRelationships.sourceId, copy))
      await addLine(order, 'ASM', 'NUT', '2')
      await testDb.db
        .update(branchItems)
        .set({ changeType: null })
        .where(eq(branchItems.branchId, order.branchId))

      await first()
      await s.edit(order, 'ASM', { name: 'Goes on' })

      expect(await branchRow(order, 'ASM')).toMatchObject({
        currentItemId: copy,
        baseItemId: await onMain('ASM'),
        changeType: 'modified',
      })
      expect(await s.linesOn(order, 'ASM')).toEqual(
        expect.arrayContaining([
          ...(await linesOnMain('ASM')),
          expect.stringContaining('NUT'),
        ]),
      )
    },
  )
})

describe('a cancelled checkout', () => {
  let order: Order

  beforeEach(async () => {
    await draftAssembly()
    await remarkOn(
      await attach(s.item('ASM').id, 'drawing.pdf', null),
      'Too thin',
    )
    order = await s.order('First')
    await s.lock(order, 'ASM')
  })

  it('leaves no trace of a draft nobody changed', async () => {
    const copy = await s.on(order, 'ASM')

    const shown = await cancelCheckout(order, 'ASM')

    expect(shown.currentItemId).toBe(await onMain('ASM'))
    expect(await branchRow(order, 'ASM')).toBeUndefined()
    expect(await ItemService.findById(copy)).toBeNull()
    // Main is free again
    await CheckoutService.checkout(
      { branchId: s.mainBranchId, itemMasterId: s.item('ASM').masterId },
      s.user.id,
    )
    await ItemService.update<Part>(
      await onMain('ASM'),
      { name: 'Renamed on main' },
      s.user.id,
    )
    expect(await nameOf(await onMain('ASM'))).toBe('Renamed on main')
  })

  const drawingOnTheOrder = async () =>
    takeFirst(
      await testDb.db
        .select({ id: vaultFiles.id })
        .from(vaultFiles)
        .where(eq(vaultFiles.itemId, await s.on(order, 'ASM'))),
    ).id

  const changes: Array<[string, () => Promise<unknown>]> = [
    ['a field', () => s.edit(order, 'ASM', { name: 'Renamed' })],
    ['a new line', () => addLine(order, 'ASM', 'NUT', '1')],
    [
      'a changed line',
      () => s.change(order, 'ASM', { to: 'BOLT' }, { quantity: '5' }),
    ],
    ['a removed line', () => s.remove(order, 'ASM', { to: 'BOLT' })],
    [
      'a file',
      async () => attach(await s.on(order, 'ASM'), 'note.txt', order.branchId),
    ],
    [
      'a file taken away',
      async () =>
        testDb.db
          .update(vaultFiles)
          .set({ deletedAt: new Date() })
          .where(eq(vaultFiles.itemId, await s.on(order, 'ASM'))),
    ],
    [
      'a remark on a file',
      async () => remarkOn(await drawingOnTheOrder(), 'Round this corner'),
    ],
    [
      'a remark put in other words',
      async () =>
        testDb.db
          .update(vaultFileAnnotations)
          .set({ contents: 'Thick enough', updatedAt: new Date() })
          .where(eq(vaultFileAnnotations.fileId, await drawingOnTheOrder())),
    ],
    [
      'a remark taken away',
      async () =>
        testDb.db
          .delete(vaultFileAnnotations)
          .where(eq(vaultFileAnnotations.fileId, await drawingOnTheOrder())),
    ],
    [
      'a line of another item that names it',
      async () =>
        testDb.db.insert(itemRelationships).values({
          sourceId: s.item('NUT').id,
          targetId: await s.on(order, 'ASM'),
          relationshipType: 'Reference',
          createdBy: s.user.id,
        }),
    ],
  ]

  it.each(changes)('keeps a draft’s copy with %s', async (_what, change) => {
    await change()
    const copy = await s.on(order, 'ASM')
    const lines = await s.lines(copy)

    const shown = await cancelCheckout(order, 'ASM')

    expect(shown.currentItemId).toBe(copy)
    expect(await branchRow(order, 'ASM')).toMatchObject({
      currentItemId: copy,
      checkedOutBy: null,
    })
    expect(await s.lines(copy)).toEqual(lines)
  })

  it('keeps the copy of a released item, which is to be its next revision', async () => {
    await cancelCheckout(order, 'ASM')
    await s.releaseAll()
    const next = await s.order('Next')
    await s.lock(next, 'ASM')
    const copy = await s.on(next, 'ASM')

    await cancelCheckout(next, 'ASM')

    expect(await s.on(next, 'ASM')).toBe(copy)
  })
})

describe('an item the branch deletes', () => {
  it('is neither checked out nor saved there, until it is taken off', async () => {
    await draftAssembly()
    await s.releaseAll()
    const order = await s.order('Deletes it')
    await CheckoutService.deleteOnBranch(
      s.item('ASM').masterId,
      order.branchId,
      'No longer needed',
      s.user.id,
    )
    const released = await onMain('ASM')

    await expect(s.lock(order, 'ASM')).rejects.toBeInstanceOf(ValidationError)
    // As a database can hold it: a deletion somebody has checked out
    await testDb.db
      .update(branchItems)
      .set({ checkedOutBy: s.user.id })
      .where(
        and(
          eq(branchItems.branchId, order.branchId),
          eq(branchItems.itemMasterId, s.item('ASM').masterId),
        ),
      )
    await expect(
      CheckoutService.saveChanges(
        {
          itemId: released,
          branchId: order.branchId,
          changes: { name: 'Overwritten' },
          commitMessage: 'Save',
        },
        s.user.id,
      ),
    ).rejects.toBeInstanceOf(ValidationError)
    expect(await nameOf(released)).toBe('ASM')

    await testDb.db
      .update(branchItems)
      .set({ checkedOutBy: null })
      .where(eq(branchItems.branchId, order.branchId))
    await ChangeOrderService.removeAffectedItemByMasterId(
      order.id,
      s.item('ASM').masterId,
      s.user.id,
      { discardBranchChanges: true },
    )
    await s.lock(order, 'ASM')
    expect(await branchRow(order, 'ASM')).toMatchObject({
      changeType: 'modified',
    })
  })
})

describe('an item given up on a branch can come back', () => {
  const takeOff = (order: Order, name: string) =>
    ChangeOrderService.removeAffectedItemByMasterId(
      order.id,
      s.item(name).masterId,
      s.user.id,
      { discardBranchChanges: true },
    )

  describe.each(['never released', 'released'])('%s', (kind) => {
    let order: Order

    beforeEach(async () => {
      await draftAssembly()
      if (kind === 'released') await s.releaseAll()
      order = await s.order('Changes its mind')
      await s.lock(order, 'ASM')
      await s.edit(order, 'ASM', { name: 'First try' })
    })

    const again: Array<[string, () => Promise<unknown>]> = [
      ['by a checkout', () => s.lock(order, 'ASM')],
      ['on the change order', () => openOn(order, 'ASM')],
      [
        'as an affected item',
        async () => {
          await ChangeOrderService.addAffectedItem(
            order.id,
            {
              affectedItemId: await onMain('ASM'),
              changeAction: kind === 'released' ? 'revise' : 'release',
            },
            s.user.id,
          )
          await s.lock(order, 'ASM')
        },
      ],
    ]

    it.each(again)('after it was taken off, %s', async (_how, putBack) => {
      const main = await onMain('ASM')
      await CheckoutService.checkin(
        s.item('ASM').masterId,
        order.branchId,
        s.user.id,
      )
      await takeOff(order, 'ASM')

      await putBack()

      // From main's version, not from the one that was given up
      expect(await nameOf(await s.on(order, 'ASM'))).toBe('ASM')
      await s.edit(order, 'ASM', { name: 'Second try' })
      expect(await nameOf(await s.on(order, 'ASM'))).toBe('Second try')
      expect(await nameOf(main)).toBe('ASM')
    })

    it('when an earlier version of the application left it half registered', async () => {
      // The row of the copy stayed, and the branch forgot it
      await testDb.db
        .delete(branchItems)
        .where(eq(branchItems.branchId, order.branchId))

      await s.lock(order, 'ASM')
      await s.edit(order, 'ASM', { name: 'Second try' })

      expect(await nameOf(await s.on(order, 'ASM'))).toBe('Second try')
    })
  })

  it('on a workspace', async () => {
    await draftAssembly()
    const workspace = await BranchService.createWorkspaceBranch(
      s.designId,
      s.user.id,
      'Try things',
    )
    const { masterId } = s.item('ASM')
    const checkout = () =>
      CheckoutService.checkout(
        { branchId: workspace.id, itemMasterId: masterId },
        s.user.id,
      )
    const first = await checkout()
    await CheckoutService.saveChanges(
      {
        itemId: first.currentItemId!,
        branchId: workspace.id,
        changes: { name: 'First try' },
        commitMessage: 'Save',
      },
      s.user.id,
    )
    await CheckoutService.checkin(masterId, workspace.id, s.user.id)
    await BranchService.removeWorkspaceItem(workspace.id, masterId, s.user.id)

    const second = await checkout()

    expect(second.currentItemId).not.toBe(first.currentItemId)
    expect(await nameOf(second.currentItemId!)).toBe('ASM')
  })

  it.each(['never released', 'released'])(
    'on a workspace whose changes went to a change order, %s',
    async (kind) => {
      await draftAssembly()
      if (kind === 'released') await s.releaseAll()
      const workspace = await BranchService.createWorkspaceBranch(
        s.designId,
        s.user.id,
        'Try things',
      )
      const { masterId } = s.item('ASM')
      const edit = async (name: string) => {
        const { currentItemId } = await CheckoutService.checkout(
          { branchId: workspace.id, itemMasterId: masterId },
          s.user.id,
        )
        await ItemService.update<Part>(currentItemId!, { name }, s.user.id)
        return currentItemId!
      }
      const order = await s.order('Takes them')
      const moved = await edit('First try')
      await ChangeOrderService.adoptWorkspaceItems(
        order.id,
        workspace.id,
        s.user.id,
      )

      const second = await edit('Second try')

      expect(await s.on(order, 'ASM')).toBe(moved)
      expect(await nameOf(moved)).toBe('First try')
      expect(await nameOf(second)).toBe('Second try')
      await s.release(order)
      expect(await nameOf(await onMain('ASM'))).toBe('First try')
    },
  )

  it('and a new part under the number it had', async () => {
    await draftAssembly()
    const order = await s.order('Makes a new part')
    const itemNumber = `NEW-${randomUUID().slice(0, 8)}`
    const create = () =>
      CheckoutService.createOnBranch(
        {
          designId: s.designId,
          itemNumber,
          itemType: 'Part',
          name: 'New part',
        },
        order.branchId,
        'Add a part',
        s.user.id,
      )
    const first = await create()
    await CheckoutService.checkin(
      first.item.masterId,
      order.branchId,
      s.user.id,
    ).catch(() => {})
    await ChangeOrderService.removeAffectedItemByMasterId(
      order.id,
      first.item.masterId,
      s.user.id,
      { discardBranchChanges: true },
    )

    const second = await create()

    expect(second.item).toMatchObject({
      itemNumber,
      revision: RevisionService.getWorkingRevision(order.branchId),
    })
    expect(second.item.masterId).not.toBe(first.item.masterId)
  })

  it('and a part pulled in from another design', async () => {
    await draftAssembly()
    const target = await DesignService.create(
      {
        programId: s.programId,
        name: 'Takes parts over',
        code: `STRT-${randomUUID().slice(0, 8).toUpperCase()}`,
        designType: 'Engineering',
      },
      s.user.id,
    )
    const order = await ChangeOrderService.create(
      { revision: '-', changeType: 'ECO', name: 'Pulls parts in' },
      [target.id],
      s.user.id,
    )
    const { branchId } = takeFirst(
      await testDb.db
        .select({ branchId: changeOrderDesigns.branchId })
        .from(changeOrderDesigns)
        .where(eq(changeOrderDesigns.changeOrderId, order.id!)),
    )
    const pullIn = () =>
      UsageService.createUsageSubtree(
        {
          rootItemId: s.item('ASM').id,
          targetDesignId: target.id,
          branchId: branchId!,
        },
        s.user.id,
      )
    const first = await pullIn()
    for (const { masterId } of first.items) {
      await ChangeOrderService.removeAffectedItemByMasterId(
        order.id!,
        masterId,
        s.user.id,
        { discardBranchChanges: true },
      )
    }

    const second = await pullIn()

    const numbers = (result: typeof first) =>
      result.items.map((item) => item.itemNumber).sort()
    expect(numbers(second)).toEqual(numbers(first))
  })
})

describe('files attached on a branch to a row main holds', () => {
  /** As databases hold them: uploaded while the branch shared main's draft. */
  async function legacyUpload(order: Order, fileName: string): Promise<void> {
    await sharedCheckout(order, 'ASM')
    await attach(s.item('ASM').id, fileName, order.branchId)
  }

  const filesOf = async (itemId: string) =>
    (
      await testDb.db
        .select({
          name: vaultFiles.originalFileName,
          branchId: vaultFiles.branchId,
        })
        .from(vaultFiles)
        .where(and(eq(vaultFiles.itemId, itemId), isNull(vaultFiles.deletedAt)))
    ).map((file) => (file.branchId ? `${file.name} (branch)` : file.name))

  it('never reach a revision somebody else releases, nor main’s draft', async () => {
    await draftAssembly()
    const other = await s.order('Attaches a file')
    await legacyUpload(other, 'other.txt')
    await s.part('SCREW')
    await openOn(other, 'SCREW')
    const mine = await s.order('Releases it')
    await openOn(mine, 'ASM')
    await s.release(mine)

    // The other order gives ASM up, and releases what it has left
    await CheckoutService.cancelCheckout(
      s.item('ASM').masterId,
      other.branchId,
      s.user.id,
    )
    await s.release(other)

    expect(await filesOnMain('ASM')).toEqual([])
    expect(await filesOf(s.item('ASM').id)).toEqual([])
  })

  const ends: Array<[string, (order: Order) => Promise<unknown>]> = [
    ['the checkout is cancelled', (order) => cancelCheckout(order, 'ASM')],
    [
      'the item is taken off',
      async (order) => {
        await testDb.db
          .update(branchItems)
          .set({ checkedOutBy: null })
          .where(eq(branchItems.branchId, order.branchId))
        await ChangeOrderService.removeAffectedItemByMasterId(
          order.id,
          s.item('ASM').masterId,
          s.user.id,
          { discardBranchChanges: true },
        )
      },
    ],
    [
      'the change order is cancelled',
      (order) => ChangeOrderService.cancel(order.id, s.user.id),
    ],
    [
      'the branch is archived',
      async (order) => {
        await testDb.db
          .update(branchItems)
          .set({ checkedOutBy: null })
          .where(eq(branchItems.branchId, order.branchId))
        await BranchService.archiveBranch(order.branchId)
      },
    ],
  ]

  it.each(ends)('go when %s', async (_how, end) => {
    await draftAssembly()
    await attach(s.item('ASM').id, 'drawing.pdf', null)
    const order = await s.order('Gives it up')
    await legacyUpload(order, 'note.txt')

    await end(order)

    expect(await filesOf(s.item('ASM').id)).toEqual(['drawing.pdf'])
  })

  it('are published with the item when its change order releases it', async () => {
    await draftAssembly()
    const order = await s.order('Releases it')
    await openOn(order, 'ASM')
    await attach(await s.on(order, 'ASM'), 'note.txt', order.branchId)

    await s.release(order)

    expect(await filesOnMain('ASM')).toEqual(['note.txt'])
  })

  it('are published with the draft the change order releases where it stands', async () => {
    await draftAssembly()
    const order = await s.order('Releases it')
    await legacyUpload(order, 'note.txt')

    const preview = await ChangeOrderMergeService.previewMerge(order.id)
    expect(preview.issues.filter((issue) => issue.blocks)).toEqual([])
    await s.release(order)

    expect(await filesOnMain('ASM')).toEqual(['note.txt'])
  })

  describe('are not lost to a release that has no use for them', () => {
    let order: Order

    beforeEach(async () => {
      await draftAssembly()
      order = await s.order('Attaches a file')
      await legacyUpload(order, 'note.txt')
    })

    /** Another change order releases the item, as it stands or changed. */
    async function releasedElsewhere(changes?: Partial<Part>): Promise<void> {
      const other = await s.order('Releases it')
      if (changes) {
        await openOn(other, 'ASM')
        await s.edit(other, 'ASM', changes)
      } else {
        await ChangeOrderService.addAffectedItem(
          other.id,
          { affectedItemId: await onMain('ASM'), changeAction: 'release' },
          s.user.id,
        )
      }
      await s.release(other)
    }

    async function refusesToRelease(): Promise<void> {
      const preview = await ChangeOrderMergeService.previewMerge(order.id)
      expect(preview.issues.filter((issue) => issue.blocks)).toHaveLength(1)
      expect(preview.canRelease).toBe(false)
      await expect(s.release(order)).rejects.toBeInstanceOf(ValidationError)
      expect(await filesOf(s.item('ASM').id)).toEqual(['note.txt (branch)'])
    }

    it.each([
      ['alone', []],
      ['among other changes', ['SCREW']],
    ])(
      '%s, until the item is checked out again',
      async (_how, others: Array<string>) => {
        for (const name of others) {
          await s.part(name)
          await openOn(order, name)
          await s.edit(order, name, { name: 'Changed' })
        }
        await releasedElsewhere()
        await refusesToRelease()

        await s.lock(order, 'ASM')
        expect(await filesOf(await s.on(order, 'ASM'))).toEqual([
          'note.txt (branch)',
        ])
        await s.release(order)

        expect(await filesOnMain('ASM')).toEqual(['note.txt'])
        // What is left on the version before belongs to nobody
        expect(await filesOf(s.item('ASM').id)).toEqual([])
      },
    )

    it('until the item is taken off', async () => {
      await s.part('SCREW')
      await openOn(order, 'SCREW')
      await releasedElsewhere()
      await refusesToRelease()

      await ChangeOrderService.removeAffectedItemByMasterId(
        order.id,
        s.item('ASM').masterId,
        s.user.id,
        { discardBranchChanges: true },
      )
      await s.release(order)

      expect(await filesOf(s.item('ASM').id)).toEqual([])
    })

    it('also where main holds another row by then, and the branch none', async () => {
      // A checkout cancelled before giving an item up took the files along
      await testDb.db
        .delete(branchItems)
        .where(eq(branchItems.branchId, order.branchId))
      await releasedElsewhere({ name: 'Changed' })
      expect(await onMain('ASM')).not.toBe(s.item('ASM').id)
      await refusesToRelease()

      await s.lock(order, 'ASM')
      await s.release(order)

      expect(await filesOnMain('ASM')).toEqual(['note.txt'])
    })
  })
})

describe('listed for its first release, which another change order makes', () => {
  let order: Order

  const listed = async () =>
    takeFirst(
      await testDb.db
        .select({
          action: changeOrderAffectedItems.changeAction,
          itemId: changeOrderAffectedItems.affectedItemId,
          from: changeOrderAffectedItems.currentRevision,
          to: changeOrderAffectedItems.targetRevision,
          approved: changeOrderAffectedItems.initialRevisionOverride,
        })
        .from(changeOrderAffectedItems)
        .where(eq(changeOrderAffectedItems.changeOrderId, order.id)),
    )

  beforeEach(async () => {
    await draftAssembly()
    order = await s.order('Lists it')
  })

  it.each<[string, () => Promise<unknown>]>([
    [
      'only listed',
      () =>
        ChangeOrderService.addAffectedItem(
          order.id,
          { affectedItemId: s.item('ASM').id, changeAction: 'release' },
          s.user.id,
        ),
    ],
    [
      'opened and given back',
      async () => {
        await s.lock(order, 'ASM')
        await cancelCheckout(order, 'ASM')
      },
    ],
  ])(
    'an item %s becomes the next revision once it is opened',
    async (_how, list) => {
      await list()
      await testDb.db
        .update(changeOrderAffectedItems)
        .set({ initialRevisionOverride: 'F' })
        .where(eq(changeOrderAffectedItems.changeOrderId, order.id))
      const other = await s.order('Releases it')
      await s.lock(other, 'ASM')
      await s.edit(other, 'ASM', { name: 'By the other' })
      await s.release(other)
      const released = await onMain('ASM')
      expect((await listed()).action).toBe('release')

      await s.lock(order, 'ASM')
      expect(await listed()).toEqual({
        action: 'revise',
        itemId: released,
        from: 'A',
        to: 'B',
        approved: null,
      })
      await s.release(order)

      expect(await onMain('ASM')).not.toBe(released)
      const [now] = await testDb.db
        .select({ revision: items.revision, name: items.name })
        .from(items)
        .where(eq(items.id, await onMain('ASM')))
      expect(now).toEqual({ revision: 'B', name: 'By the other' })
    },
  )

  it('stays so when it is opened as the draft it is', async () => {
    await s.lock(order, 'ASM')
    await cancelCheckout(order, 'ASM')
    const before = await listed()

    await s.lock(order, 'ASM')

    expect(before.action).toBe('release')
    expect(await listed()).toEqual(before)
  })
})

describe('the remarks on a draft’s files', () => {
  it('go with it to its first release, and stay with that revision', async () => {
    await draftAssembly()
    await remarkOn(
      await attach(s.item('ASM').id, 'drawing.pdf', null),
      'Too thin',
    )
    const drawn = await remarksOf(s.item('ASM').id)
    expect(drawn).toHaveLength(1)

    const order = await s.order('First')
    await s.lock(order, 'ASM')
    const copy = await s.on(order, 'ASM')
    expect(await remarksOf(copy)).toEqual(drawn)
    // And main's draft, which others go on looking at, has them still
    expect(await remarksOf(s.item('ASM').id)).toEqual(drawn)

    await s.edit(order, 'ASM', { name: 'Edited' })
    await s.release(order)
    const released = await onMain('ASM')
    expect(await remarksOf(released)).toEqual(drawn)

    // The review of that revision is over: the next begins with clean files
    const next = await s.order('Next')
    await s.lock(next, 'ASM')
    await s.edit(next, 'ASM', { name: 'Edited again' })
    expect(await remarksOf(await s.on(next, 'ASM'))).toEqual([])
    expect(await remarksOf(released)).toEqual(drawn)
  })
})

describe('the first release', () => {
  const revisionOnMain = async (name: string) =>
    takeFirst(
      await testDb.db
        .select({ revision: items.revision })
        .from(items)
        .where(eq(items.id, await onMain(name))),
    ).revision

  const approve = (order: Order, name: string, approvedRevision: string) =>
    testDb.db
      .update(changeOrderAffectedItems)
      .set({ initialRevisionOverride: approvedRevision })
      .where(
        and(
          eq(changeOrderAffectedItems.changeOrderId, order.id),
          eq(
            changeOrderAffectedItems.affectedItemMasterId,
            s.item(name).masterId,
          ),
        ),
      )

  const planned = async (order: Order, name: string) => {
    const preview = await ChangeOrderMergeService.previewMerge(order.id)
    const number = s.item(name).itemNumber
    return preview.designs
      .flatMap((design) => design.items)
      .find((item) => item.itemNumber === number)?.newRevision
  }

  it('gives the initial revision, edited or not, as the preview says', async () => {
    await draftAssembly()
    const order = await s.order('First')
    await openOn(order, 'ASM')
    await s.edit(order, 'ASM', { name: 'Edited' })
    await ChangeOrderService.addAffectedItem(
      order.id,
      { affectedItemId: await onMain('BOLT'), changeAction: 'release' },
      s.user.id,
    )
    await openOn(order, 'NUT')
    const first = RevisionService.getInitialRevision()
    const plans = [
      await planned(order, 'ASM'),
      await planned(order, 'BOLT'),
      await planned(order, 'NUT'),
    ]

    await s.release(order)

    const given = [
      await revisionOnMain('ASM'),
      await revisionOnMain('BOLT'),
      await revisionOnMain('NUT'),
    ]
    expect(given).toEqual([first, first, first])
    expect(plans).toEqual(given)
  })

  it('gives the revision an administrator approved, edited or not', async () => {
    await draftAssembly()
    const order = await s.order('First')
    await openOn(order, 'ASM', 'BOLT', 'NUT')
    await s.edit(order, 'ASM', { name: 'Edited' })
    await approve(order, 'ASM', 'F')
    await approve(order, 'NUT', 'F')
    const plans = [
      await planned(order, 'ASM'),
      await planned(order, 'BOLT'),
      await planned(order, 'NUT'),
    ]

    await s.release(order)

    const given = [
      await revisionOnMain('ASM'),
      await revisionOnMain('BOLT'),
      await revisionOnMain('NUT'),
    ]
    expect(given).toEqual(['F', RevisionService.getInitialRevision(), 'F'])
    expect(plans).toEqual(given)
  })
})

describe('opening a draft changes nothing, so a release', () => {
  let first: Order
  let second: Order

  /** The released versions of an item, whatever became of them. */
  const releasedAs = async (name: string) =>
    (
      await testDb.db
        .select({ revision: items.revision })
        .from(items)
        .where(eq(items.masterId, s.item(name).masterId))
        .orderBy(asc(items.revision))
    )
      .map(({ revision }) => revision)
      .filter((revision) => !RevisionService.isWorkingRevision(revision))

  const toBeReleased = async (order: Order) => {
    const preview = await ChangeOrderMergeService.previewMerge(order.id)
    return {
      items: preview.designs.flatMap((design) =>
        design.items.map((item) => `${item.itemNumber} ${item.newRevision}`),
      ),
      conflicts: preview.allConflicts
        .filter((conflict) => conflict.conflictType !== 'no_changes')
        .map((conflict) => conflict.itemNumber),
    }
  }

  beforeEach(async () => {
    await draftAssembly()
    first = await s.order('First')
    second = await s.order('Second')
    await s.lock(second, 'ASM')
  })

  it.each<[string, () => Promise<void>]>([
    [
      'changed',
      async () => {
        await s.lock(first, 'ASM')
        await s.edit(first, 'ASM', { name: 'By the first' })
      },
    ],
    ['only opened', () => s.lock(first, 'ASM')],
    [
      'only listed',
      async () => {
        await ChangeOrderService.addAffectedItem(
          first.id,
          { affectedItemId: await onMain('ASM'), changeAction: 'release' },
          s.user.id,
        )
      },
    ],
  ])(
    'leaves alone what another change order %s and released before',
    async (_what, take) => {
      await take()
      await s.release(first)
      const released = await onMain('ASM')
      expect(await releasedAs('ASM')).toEqual(['A'])

      expect(await toBeReleased(second)).toEqual({ items: [], conflicts: [] })
      await ChangeOrderService.assertReleaseGates(second.id)
      await s.release(second)

      expect(await onMain('ASM')).toBe(released)
      expect(await releasedAs('ASM')).toEqual(['A'])
      expect((await branchRow(second, 'ASM'))?.checkedOutBy).toBeFalsy()
    },
  )

  it('has what names the copies it takes away followed once, however many', async () => {
    await s.lock(second, 'BOLT')
    await s.lock(first, 'ASM')
    await s.lock(first, 'BOLT')
    await s.release(first)
    const copies = [await s.on(second, 'ASM'), await s.on(second, 'BOLT')]
    const asked: Array<FirstRelease['successors']> = []
    registerDraftFollower((_tx, { successors }) => {
      asked.push(successors)
      return Promise.resolve()
    })

    try {
      await s.release(second)
    } finally {
      clearDraftFollowers()
    }

    expect(asked).toEqual([
      new Map([
        [copies[0], await onMain('ASM')],
        [copies[1], await onMain('BOLT')],
      ]),
    ])
  })

  it('shows main’s version once its checkout is cancelled', async () => {
    await s.lock(first, 'ASM')
    await s.edit(first, 'ASM', { name: 'By the first' })
    await s.release(first)

    const shown = await cancelCheckout(second, 'ASM')

    expect(shown.currentItemId).toBe(await onMain('ASM'))
    expect(await nameOf(shown.currentItemId!)).toBe('By the first')
  })

  it('still stops at a change made to it on both', async () => {
    await s.lock(first, 'ASM')
    await s.edit(first, 'ASM', { name: 'By the first' })
    await s.edit(second, 'ASM', { description: 'By the second' })
    await s.release(first)

    expect((await toBeReleased(second)).conflicts).toEqual([
      s.item('ASM').itemNumber,
    ])
    await expect(s.release(second)).rejects.toBeInstanceOf(MergeConflictError)
  })

  it('and that is asked of any number of rows, more than one statement can name', async () => {
    await s.lock(first, 'ASM')
    const row = await s.rowOn(first.branchId, 'ASM')
    const others = Array.from({ length: 70_000 }, () => ({
      ...row,
      id: randomUUID(),
    }))

    expect(await untouchedCopies([...others, row])).toEqual(new Set([row.id]))
  })
})

describe('an item several branches track', () => {
  it('answers for the branch that is named, then for the reader’s own', async () => {
    await draftAssembly()
    const colleague = (await insertTestUserWithRole(testDb.db, 'User')).user
    await testDb.db.insert(programMembers).values({
      programId: s.programId,
      userId: colleague.id,
      role: 'engineer',
      invitedBy: s.user.id,
    })
    // Whichever order the rows are found in, so both ways round
    for (const [mine, theirs] of [
      [await s.order('One'), await s.order('Two')],
      [await s.order('Three'), await s.order('Four')].reverse(),
    ] as Array<[Order, Order]>) {
      await sharedCheckout(mine, 'ASM')
      await sharedCheckout(theirs, 'ASM')
      await testDb.db
        .update(branchItems)
        .set({ checkedOutBy: colleague.id })
        .where(eq(branchItems.branchId, theirs.branchId))
      const { id } = s.item('ASM')
      const branchFor = async (
        reader: Parameters<typeof ItemService.getItemBranchInfo>[1],
      ) => (await ItemService.getItemBranchInfo(id, reader))?.branchId

      expect(await branchFor({ userId: s.user.id })).toBe(mine.branchId)
      expect(await branchFor({ userId: colleague.id })).toBe(theirs.branchId)
      expect(
        await branchFor({ userId: s.user.id, branchId: theirs.branchId }),
      ).toBe(theirs.branchId)

      // Out of the way of the other two
      for (const { branchId } of [mine, theirs]) {
        await testDb.db
          .update(branches)
          .set({ isArchived: true })
          .where(eq(branches.id, branchId))
      }
    }
  })
})
