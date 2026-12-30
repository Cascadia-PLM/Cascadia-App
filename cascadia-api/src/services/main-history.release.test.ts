// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Cascadia PLM LLC

/**
 * What main's history says main holds is what the releases left there.
 *
 * Main's contents can be read two ways: from the version main tracks for each
 * item, which every release writes, and by resolving the commits of main's
 * line, which every list, structure, baseline and clone does. The two have to
 * agree after any sequence of releases, whichever order the change orders were
 * opened in and whatever was taken off them before they released.
 *
 * Data-integrity gate: a list that disagrees hands out a superseded revision,
 * or an edit nobody released, as the version to start the next change from.
 *
 * Run: npx vitest run cascadia-api/src/services/main-history.release.test.ts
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
import type { Order } from '@/__tests__/fixtures/structure-scenario'
import { TestDatabase } from '@/__tests__/helpers/db'
import { seedStandardPartLifecycle } from '@/__tests__/fixtures/lifecycles'
import { StructureScenario } from '@/__tests__/fixtures/structure-scenario'
import { branchItems, branches } from '@/db/schema'
import { takeFirst } from '@/db/take-first'
import { ItemTypeRegistry } from '@/items/registry'
import { ChangeOrderService } from '@/items/services/ChangeOrderService'
import { CheckoutService } from '@/services/CheckoutService'
import { VersionResolver } from '@/services/VersionResolver'
import '@/items/registerItemTypes.server'

describe('what the history of main says main holds', () => {
  const testDb = new TestDatabase()
  const s = new StructureScenario(testDb)

  beforeAll(async () => {
    await testDb.setup()
    await seedStandardPartLifecycle(testDb.db)
    await ItemTypeRegistry.reload()
  })

  afterAll(async () => {
    await testDb.teardown()
  })

  beforeEach(async () => {
    await testDb.beginTransaction()
    await s.start()
    for (const name of ['PLATE', 'BOLT', 'NUT']) await s.part(name)
  })

  afterEach(async () => {
    await testDb.rollback()
  })

  /** Change an item on a change order of its own, and release that. */
  async function revise(name: string, to: string): Promise<void> {
    const order = await s.order(`Revise ${name}`)
    await change(order, name, to)
    await s.release(order)
  }

  async function change(order: Order, name: string, to: string) {
    await s.open(order, name)
    await s.edit(order, name, { name: to })
  }

  /** What main tracks, as the releases wrote it. */
  async function tracked(): Promise<Array<string>> {
    const rows = await testDb.db
      .select({ id: branchItems.currentItemId })
      .from(branchItems)
      .where(eq(branchItems.branchId, s.mainBranchId))
    return rows.map((row) => String(row.id)).sort()
  }

  /** What every reader of main's history finds, by the way it asks. */
  async function read(): Promise<Record<string, Array<string>>> {
    const main = takeFirst(
      await testDb.db
        .select({ head: branches.headCommitId })
        .from(branches)
        .where(eq(branches.id, s.mainBranchId)),
    )
    const later = await s.order('A later change order')
    const ids = (rows: Array<{ id: string } | null>) =>
      rows.flatMap((row) => (row ? [row.id] : [])).sort()
    const items = ['PLATE', 'BOLT', 'NUT'].map((name) => s.item(name).masterId)
    return {
      'the list at the head commit': ids(
        (await VersionResolver.getItemsAtCommit(main.head!)).items,
      ),
      'the same list, sorted by a column': ids(
        (
          await VersionResolver.getItemsAtCommit(main.head!, {
            sortField: 'name',
          })
        ).items,
      ),
      'the list on a new change order': ids(
        (await VersionResolver.getBranchItems(later.branchId)).items,
      ),
      'each item, at the head commit': ids(
        await Promise.all(
          items.map((masterId) =>
            VersionResolver.getItemAtCommit(masterId, main.head!),
          ),
        ),
      ),
      'each item on its own': ids(
        await Promise.all(
          items.map((masterId) =>
            VersionResolver.getReleasedVersion(masterId, s.designId),
          ),
        ),
      ),
    }
  }

  async function expectHistoryIsWhatMainHolds(except?: string): Promise<void> {
    const holds = await tracked()
    expect(holds).not.toEqual([])
    for (const [reader, found] of Object.entries(await read())) {
      if (reader !== except) expect(found, reader).toEqual(holds)
    }
  }

  it('is the newest release of each item, however long the last change order was open', async () => {
    await s.releaseAll()
    const early = await s.order('Opened first, released last')
    await change(early, 'NUT', 'Nut by the early one')

    await revise('PLATE', 'Plate, second')
    // Enough releases on main that the point the early branch was cut at is
    // nearer through that branch than along main
    for (let i = 0; i < 6; i++) await revise('BOLT', `Bolt ${i}`)
    await s.release(early)

    await expectHistoryIsWhatMainHolds()
  })

  it('leaves out an edit that was taken off the change order before its release', async () => {
    await s.releaseAll()
    const order = await s.order('Two items, one of them dropped')
    await change(order, 'PLATE', 'Never released')
    await change(order, 'NUT', 'Nut, second')
    // Main moves on meanwhile, so its own record of the plate is further back
    // than the branch's record of the edit
    for (let i = 0; i < 3; i++) await revise('BOLT', `Bolt ${i}`)
    await ChangeOrderService.removeAffectedItemByMasterId(
      order.id,
      s.item('PLATE').masterId,
      s.user.id,
      { discardBranchChanges: true },
    )
    await s.release(order)

    await expectHistoryIsWhatMainHolds()
  })

  it('keeps an item whose deletion was taken off the change order before its release', async () => {
    await s.releaseAll()
    const order = await s.order('One deletion, dropped')
    await change(order, 'NUT', 'Nut, second')
    await CheckoutService.deleteOnBranch(
      s.item('PLATE').masterId,
      order.branchId,
      'Delete the plate',
      s.user.id,
    )
    for (let i = 0; i < 3; i++) await revise('BOLT', `Bolt ${i}`)
    await ChangeOrderService.removeAffectedItemByMasterId(
      order.id,
      s.item('PLATE').masterId,
      s.user.id,
      { discardBranchChanges: true },
    )
    await s.release(order)

    await expectHistoryIsWhatMainHolds()
  })

  // A deletion is recorded on the row it deletes, and an item that was opened
  // before leaves the branch's copy behind as well. Either way the revision
  // before the deleted one is still there to be mistaken for main's.
  it.each([
    { how: 'as it stood on main', opened: false },
    { how: 'after it was opened on the change order', opened: true },
  ])('has nothing of an item deleted $how', async ({ opened }) => {
    await s.releaseAll()
    await revise('PLATE', 'Plate, second')
    const order = await s.order('Retire the plate')
    if (opened) await s.open(order, 'PLATE')
    await CheckoutService.deleteOnBranch(
      s.item('PLATE').masterId,
      order.branchId,
      'Delete the plate',
      s.user.id,
    )
    await s.release(order)

    // Asked for an item main has lost, `getReleasedVersion` answers with the
    // last revision released before: what the page of such an item shows.
    await expectHistoryIsWhatMainHolds('each item on its own')
    expect(await tracked()).toHaveLength(2)
  })
})
