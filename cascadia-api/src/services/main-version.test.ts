// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Cascadia PLM LLC

/**
 * Which version of a draft main holds.
 *
 * Gate 1. Everything that starts from main asks `mainVersions`: a checkout, a
 * release, a conflict, a clone. Main does not track every draft it shows, and a
 * draft made on the branch `main` itself is told from a branch's copy only by
 * where it was committed. An answer that misses the draft leaves an item nobody
 * can work with; one that takes a left-over for it brings back what was deleted.
 *
 * Run: npx vitest run cascadia-api/src/services/main-version.test.ts
 */

import {
  afterAll,
  afterEach,
  beforeAll,
  beforeEach,
  describe,
  expect,
  it,
} from 'vitest'
import { eq } from 'drizzle-orm'
import { BranchService } from './BranchService'
import { CheckoutService } from './CheckoutService'
import { DesignService } from './DesignService'
import { DesignTransferService } from './DesignTransferService'
import { mainVersions } from './main-version'
import type { Part } from '@cascadia/commons/items/types/part'
import { TestDatabase } from '@/__tests__/helpers/db'
import { saveBesideDraft } from '@/__tests__/fixtures/second-draft'
import { StructureScenario } from '@/__tests__/fixtures/structure-scenario'
import { branches, items } from '@/db/schema'
import { ItemTypeRegistry } from '@/items/registry'
import { ChangeOrderService } from '@/items/services/ChangeOrderService'
import { ItemService } from '@/items/services/ItemService'
import '@/items/registerItemTypes.server'

describe('the version main holds of a draft', () => {
  const testDb = new TestDatabase()
  let s: StructureScenario
  let library: string

  beforeAll(async () => {
    await testDb.setup()
    await ItemTypeRegistry.reload()
  })

  afterAll(async () => {
    await testDb.teardown()
  })

  beforeEach(async () => {
    await testDb.beginTransaction()
    s = new StructureScenario(testDb)
    await s.start()
    const made = await DesignService.create(
      {
        programId: s.programId,
        name: 'Library',
        code: `LIB-${Math.random().toString(36).slice(2, 10).toUpperCase()}`,
        designType: 'Library',
      },
      s.user.id,
    )
    library = made.id
  })

  afterEach(async () => {
    await testDb.rollback()
  })

  const held = async (designId: string, masterId: string) =>
    (await mainVersions(designId, [masterId])).get(masterId)

  /** On main, under a checkout there, as a client does that names the branch. */
  async function saveOnMain(
    item: { id: string; masterId: string },
    designId: string,
    description: string,
  ): Promise<string> {
    const main = (await BranchService.getMainBranch(designId))!
    const checkout = { branchId: main.id, itemMasterId: item.masterId }
    await CheckoutService.checkout(checkout, s.user.id)
    const { item: saved } = await CheckoutService.saveChanges(
      {
        branchId: main.id,
        itemId: item.id,
        changes: { description },
        commitMessage: description,
      },
      s.user.id,
    )
    await CheckoutService.checkin(item.masterId, main.id, s.user.id)
    return saved.id
  }

  async function createOnMain(name: string) {
    const part: Partial<Part> = {
      itemNumber: `${name}-${s.designId.slice(0, 8)}`,
      name,
      designId: s.designId,
      partType: 'Manufacture',
    }
    const { item } = await ItemService.createOnBranch(
      'Part',
      part as Part,
      s.mainBranchId,
      name,
      s.user.id,
    )
    return { ...s.item('NUT'), id: item.id!, masterId: item.masterId! }
  }

  it.each([
    ['saved', ['save']],
    ['saved and moved', ['save', 'library']],
    ['saved here, there and here', ['save', 'library', 'save', 'home', 'save']],
    ['saved with an earlier version', ['old save', 'save']],
    ['saved with an earlier version and moved', ['old save', 'library']],
    ['... and saved again', ['old save', 'library', 'save']],
    ['... and moved back', ['old save', 'library', 'home', 'save']],
    ['moved, then saved with an earlier version', ['library', 'old save']],
    ['created on the branch main', ['create', 'save']],
    ['created on the branch main and moved', ['create', 'library', 'save']],
  ])('is the one last worked on, and is released: %s', async (_what, steps) => {
    await s.part('NUT')
    let item = s.item('NUT')
    let designId = s.designId
    let said: string | null = null
    for (const [at, step] of steps.entries()) {
      if (step === 'create') item = await createOnMain('BOLT')
      else if (step === 'library' || step === 'home') {
        designId = step === 'home' ? s.designId : library
        await DesignTransferService.moveDesign(
          item.id,
          designId,
          'refuse',
          s.user.id,
        )
      } else {
        said = `${step} ${at}`
        const save = step === 'save' ? saveOnMain : null
        const id = save
          ? await save(item, designId, said)
          : await saveBesideDraft(item.id, said, s.user.id)
        // One row is the draft, whoever saves it
        if (save) expect(id).toBe(item.id)
        item = { ...item, id }
      }

      for (const design of [s.designId, library]) {
        expect((await held(design, item.masterId))?.id).toBe(
          design === designId ? item.id : undefined,
        )
      }
    }

    const order = await ChangeOrderService.create(
      { revision: '-', changeType: 'ECO', name: 'First release' },
      [designId],
      s.user.id,
    )
    await ChangeOrderService.addAffectedItem(
      order.id!,
      { affectedItemId: item.id, changeAction: 'release' },
      s.user.id,
    )
    const { branchItem } = await ChangeOrderService.checkoutItem(
      order.id!,
      item.id,
      s.user.id,
    )
    await ItemService.update(
      branchItem.currentItemId!,
      { name: 'Released' },
      s.user.id,
    )
    await s.release({ id: order.id!, branchId: branchItem.branchId })

    const released = await held(designId, item.masterId)
    expect(released).toMatchObject({ revision: 'A', name: 'Released' })
    expect(await ItemService.findById(released!.id)).toMatchObject({
      description: said,
    })
  })

  describe('is none, when', () => {
    async function deleteByOrder(masterId: string) {
      const order = await s.order('Obsolete')
      await CheckoutService.deleteOnBranch(
        masterId,
        order.branchId,
        'Gone',
        s.user.id,
      )
      await s.release(order)
    }

    it('a change order has deleted what an earlier version saved and released', async () => {
      await s.part('NUT')
      const { id, masterId } = s.item('NUT')
      await saveBesideDraft(id, 'before the release', s.user.id)
      const order = await s.order('First release')
      await s.open(order, 'NUT')
      await s.release(order)
      expect((await held(s.designId, masterId))?.revision).toBe('A')

      await deleteByOrder(masterId)

      expect(await held(s.designId, masterId)).toBeUndefined()
    })

    it('the item has been released in the design an earlier version moved only a draft of it from', async () => {
      await s.part('NUT')
      const { id, masterId } = s.item('NUT')
      const second = await saveBesideDraft(id, 'moved', s.user.id)
      await testDb.db
        .update(items)
        .set({ designId: library })
        .where(eq(items.id, second))
      expect((await held(library, masterId))?.id).toBe(second)

      await s.releaseAll()

      // Another release from there would take the revision out of service
      expect(await held(library, masterId)).toBeUndefined()
      expect((await held(s.designId, masterId))?.revision).toBe('A')
    })

    it('a change order has deleted a draft created on the branch main', async () => {
      await s.part('NUT')
      const { id, masterId } = await createOnMain('BOLT')
      await s.releaseAll()
      expect((await held(s.designId, masterId))?.id).toBe(id)

      await deleteByOrder(masterId)

      expect(await held(s.designId, masterId)).toBeUndefined()
    })

    it('only what a closed change order made of it is left', async () => {
      await s.part('NUT')
      const { id, masterId } = s.item('NUT')
      const order = await s.order('Cancelled')
      await s.lock(order, 'NUT')
      const copy = await s.on(order, 'NUT')
      expect(copy).not.toBe(id)
      await CheckoutService.checkin(masterId, order.branchId, s.user.id)
      await testDb.db
        .update(branches)
        .set({ isArchived: true })
        .where(eq(branches.id, order.branchId))
      await DesignTransferService.moveDesign(id, library, 'refuse', s.user.id)

      expect(await held(s.designId, masterId)).toBeUndefined()
      expect((await held(library, masterId))?.id).toBe(id)
    })

    it('only a replaced revision is left', async () => {
      await s.part('NUT')
      const { id, masterId } = s.item('NUT')
      await testDb.db
        .update(items)
        .set({ revision: 'A', isCurrent: false })
        .where(eq(items.id, id))

      expect(await held(s.designId, masterId)).toBeUndefined()
    })
  })
})
