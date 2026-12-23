// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Cascadia PLM LLC

/**
 * Taking main's version into a change order while somebody else is at it
 *
 * Data-integrity gate. A rebase and a pull rewrite the working copy from the
 * version main holds, and only while nobody else has the copy checked out.
 * Both are asked before the merge is worked out, which reads files, lines and
 * settings and takes its time — and asked again in the transaction that
 * writes. The second answer is the one that counts: a colleague's checkout or
 * another release that lands in between must not be written over. Leave it out
 * and every other suite passes; these do not.
 *
 * Run: npx vitest run cascadia-api/src/services/ConflictDetectionService.overtaken.race.test.ts
 */

import {
  afterAll,
  afterEach,
  beforeAll,
  describe,
  expect,
  it,
  vi,
} from 'vitest'
import { and, eq } from 'drizzle-orm'
import type { Part } from '@cascadia/commons/items/types/part'
import { ConcurrentTestDatabase } from '@/__tests__/helpers/concurrent-db'
import { insertTestUserWithRole } from '@/__tests__/fixtures/users'
import {
  branchItems,
  changeOrderDesigns,
  commits,
  itemVersions,
  items,
} from '@/db/schema'
import { takeFirst } from '@/db/take-first'
import { ConflictError, ResourceLockedError } from '@/errors'
import { ChangeOrderService } from '@/items/services/ChangeOrderService'
import { ItemService } from '@/items/services/ItemService'
import { BranchService } from '@/services/BranchService'
import { ChangeOrderMergeService } from '@/services/ChangeOrderMergeService'
import { CheckoutService } from '@/services/CheckoutService'
import { ConflictDetectionService } from '@/services/ConflictDetectionService'

import '@/items/registerItemTypes.server'

describe('taking main in under real concurrency', () => {
  const concurrent = new ConcurrentTestDatabase()

  beforeAll(() => {
    concurrent.setup()
  })

  afterAll(async () => {
    await concurrent.teardown()
  })

  afterEach(async () => {
    vi.restoreAllMocks()
    await concurrent.cleanup()
  })

  /**
   * A change order that revises a part, and main one release ahead of it:
   * what a rebase and a pull are for.
   */
  async function seed() {
    const { user, designId } = await concurrent.seedScope('take-main-in')
    const { user: colleague } = await insertTestUserWithRole(
      concurrent.db,
      'User',
    )
    concurrent.trackUser(colleague.id)
    const main = await BranchService.getMainBranch(designId)
    const part = await ItemService.create<Part>(
      'Part',
      {
        itemType: 'Part',
        designId,
        revision: 'A',
        name: 'Bracket',
        partType: 'Manufacture',
      },
      user.id,
    )
    await concurrent.db.insert(branchItems).values({
      branchId: main!.id,
      itemMasterId: part.masterId!,
      currentItemId: part.id!,
      baseItemId: part.id!,
    })

    const rowOn = (branchId: string) =>
      concurrent.db
        .select()
        .from(branchItems)
        .where(
          and(
            eq(branchItems.branchId, branchId),
            eq(branchItems.itemMasterId, part.masterId!),
          ),
        )
        .then(takeFirst)

    /** A change order with a working copy of what main holds now. */
    async function changeOrder(name: string, changes: Partial<Part>) {
      const order = await ChangeOrderService.create(
        { revision: 'A', changeType: 'ECO', name },
        [designId],
        user.id,
      )
      const { branchId } = takeFirst(
        await concurrent.db
          .select({ branchId: changeOrderDesigns.branchId })
          .from(changeOrderDesigns)
          .where(eq(changeOrderDesigns.changeOrderId, order.id!)),
      )
      const itemMasterId = part.masterId!
      await CheckoutService.checkout(
        { branchId: branchId!, itemMasterId },
        user.id,
      )
      await CheckoutService.saveChanges(
        {
          branchId: branchId!,
          itemId: (await rowOn(branchId!)).currentItemId!,
          changes,
          commitMessage: 'edit',
        },
        user.id,
      )
      await CheckoutService.checkin(itemMasterId, branchId!, user.id)
      return {
        branchId: branchId!,
        copyId: (await rowOn(branchId!)).currentItemId!,
        release: () => ChangeOrderMergeService.merge(order.id!, user.id),
      }
    }

    const ours = await changeOrder('Ours', { name: 'Ours' })
    const first = await changeOrder('Released first', { description: 'First' })
    await first.release()
    const target = await rowOn(ours.branchId)
    const mainItemId = (await rowOn(main!.id)).currentItemId!
    expect(mainItemId).not.toBe(target.baseItemId)

    return {
      user,
      colleague,
      target,
      mainItemId,
      changeOrder,
      checkOut: (client: Pick<typeof concurrent.db, 'update'>) =>
        client
          .update(branchItems)
          .set({ checkedOutBy: colleague.id, checkedOutAt: new Date() })
          .where(eq(branchItems.id, target.id)),
      /** Everything either operation writes, besides who holds the checkout. */
      written: async () => {
        const {
          checkedOutBy: _by,
          checkedOutAt: _at,
          ...row
        } = await rowOn(ours.branchId)
        return {
          row,
          versions: await concurrent.db
            .select()
            .from(items)
            .where(eq(items.id, ours.copyId)),
          commits: await concurrent.db
            .select({ id: commits.id, versions: itemVersions.itemId })
            .from(commits)
            .leftJoin(itemVersions, eq(itemVersions.commitId, commits.id))
            .where(eq(commits.branchId, ours.branchId))
            .orderBy(commits.id),
        }
      },
      holder: async () => (await rowOn(ours.branchId)).checkedOutBy,
    }
  }

  /** Have something happen, and commit, before the next transaction opens. */
  function beforeItWrites(event: () => Promise<unknown>) {
    const open = concurrent.db.transaction.bind(concurrent.db)
    vi.spyOn(concurrent.db, 'transaction').mockImplementationOnce(
      async (...args: Parameters<typeof open>) => {
        await event()
        return open(...args)
      },
    )
  }

  type TakeIn = (
    branchItemId: string,
    mainItemId: string,
    userId: string,
  ) => Promise<{ success: boolean }>
  const takeIn: Record<'rebase' | 'pull', TakeIn> = {
    rebase: (...named) => ConflictDetectionService.rebaseItem(...named),
    pull: (...named) => ConflictDetectionService.pullChangesFromMain(...named),
  }

  describe.each(['rebase', 'pull'] as const)('a %s', (action) => {
    it('is refused by a checkout made after it was let in', async () => {
      const s = await seed()
      const before = await s.written()
      beforeItWrites(() => s.checkOut(concurrent.db))

      await expect(
        takeIn[action](s.target.id, s.mainItemId, s.user.id),
      ).rejects.toThrow(ResourceLockedError)

      expect(await s.holder()).toBe(s.colleague.id)
      expect(await s.written()).toEqual(before)
    })

    it('waits for a checkout being made, and does not write over it', async () => {
      const s = await seed()
      const before = await s.written()

      const outcome = await concurrent.overtakenBy(s.checkOut, () =>
        takeIn[action](s.target.id, s.mainItemId, s.user.id),
      )

      expect(outcome.status).toBe('rejected')
      expect(await s.holder()).toBe(s.colleague.id)
      expect(await s.written()).toEqual(before)
    })

    it('is refused when main has moved on since it was let in', async () => {
      const s = await seed()
      const next = await s.changeOrder('Released in between', {
        description: 'In between',
      })
      const before = await s.written()
      beforeItWrites(next.release)

      await expect(
        takeIn[action](s.target.id, s.mainItemId, s.user.id),
      ).rejects.toThrow(ConflictError)

      expect(await s.written()).toEqual(before)
    })

    it('takes main’s version in when nobody interferes', async () => {
      const s = await seed()

      expect(
        await takeIn[action](s.target.id, s.mainItemId, s.user.id),
      ).toMatchObject({ success: true })

      expect((await s.written()).row.baseItemId).toBe(s.mainItemId)
    })
  })
})
