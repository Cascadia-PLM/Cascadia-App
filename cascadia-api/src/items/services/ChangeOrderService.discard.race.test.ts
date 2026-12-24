// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Cascadia PLM LLC

/**
 * Discarding a change while somebody checks it out
 *
 * Data-integrity gate. Taking an item out of a change order deletes the
 * working copy's place on the branch, and with it the work of whoever holds it
 * checked out. So the discard refuses while another user does — which is a
 * check followed by a write, and a checkout that commits between the two has
 * to be seen as well. The row lock both take is what makes that so.
 *
 * Run: npx vitest run cascadia-api/src/items/services/ChangeOrderService.discard.race.test.ts
 */

import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest'
import { and, eq } from 'drizzle-orm'
import type { Part } from '@cascadia/commons/items/types/part'
import { ConcurrentTestDatabase } from '@/__tests__/helpers/concurrent-db'
import { insertTestUserWithRole } from '@/__tests__/fixtures/users'
import { ChangeOrderService } from '@/items/services/ChangeOrderService'
import { ItemService } from '@/items/services/ItemService'
import { ResourceLockedError } from '@/errors'
import {
  branchItems,
  changeOrderAffectedItems,
  changeOrderDesigns,
} from '@/db/schema'
import { takeFirst } from '@/db/take-first'

import '@/items/registerItemTypes.server'

describe('taking an item out of a change order under real concurrency', () => {
  const concurrent = new ConcurrentTestDatabase()

  beforeAll(() => {
    concurrent.setup()
  })

  afterAll(async () => {
    await concurrent.teardown()
  })

  afterEach(async () => {
    await concurrent.cleanup()
  })

  /** A change order whose branch carries a new part, and a second engineer. */
  async function seed({ listed }: { listed: boolean }) {
    const { user, designId } = await concurrent.seedScope('eco-discard')
    const { user: colleague } = await insertTestUserWithRole(
      concurrent.db,
      'User',
    )
    concurrent.trackUser(colleague.id)
    const changeOrder = await ChangeOrderService.create(
      { revision: 'A', changeType: 'ECO', name: 'Discard race' },
      [designId],
      user.id,
    )
    const { branchId } = takeFirst(
      await concurrent.db
        .select({ branchId: changeOrderDesigns.branchId })
        .from(changeOrderDesigns)
        .where(eq(changeOrderDesigns.changeOrderId, changeOrder.id!)),
    )
    const { item } = await ItemService.createOnBranch(
      'Part',
      {
        itemType: 'Part',
        designId,
        revision: 'A',
        name: 'Work in progress',
        partType: 'Manufacture',
      } as Part,
      branchId!,
      'draft',
      user.id,
    )
    const scope = eq(changeOrderAffectedItems.changeOrderId, changeOrder.id!)
    if (!listed) {
      await concurrent.db.delete(changeOrderAffectedItems).where(scope)
    }
    const row = and(
      eq(branchItems.branchId, branchId!),
      eq(branchItems.itemMasterId, item.masterId!),
    )
    return {
      user,
      changeOrderId: changeOrder.id!,
      masterId: item.masterId!,
      /** Somebody else takes the checkout, in a transaction of their own. */
      checkOut: (
        tx: Parameters<Parameters<typeof concurrent.db.transaction>[0]>[0],
      ) =>
        tx
          .update(branchItems)
          .set({ checkedOutBy: colleague.id, checkedOutAt: new Date() })
          .where(row),
      colleague,
      left: async () => ({
        holders: (
          await concurrent.db.select().from(branchItems).where(row)
        ).map((r) => r.checkedOutBy),
        listed: (
          await concurrent.db
            .select()
            .from(changeOrderAffectedItems)
            .where(scope)
        ).length,
      }),
    }
  }

  it('sees a checkout that commits while it decides', async () => {
    const s = await seed({ listed: true })

    const outcome = await concurrent.overtakenBy(s.checkOut, () =>
      ChangeOrderService.removeAffectedItemByMasterId(
        s.changeOrderId,
        s.masterId,
        s.user.id,
        { discardBranchChanges: true },
      ),
    )

    expect(outcome).toMatchObject({
      status: 'rejected',
      reason: expect.any(ResourceLockedError),
    })
    expect(await s.left()).toEqual({ holders: [s.colleague.id], listed: 1 })
  })

  it.each([true, false])(
    'sees it when a conflict is skipped as well (listed in the scope: %s)',
    async (listed) => {
      const s = await seed({ listed })

      const outcome = await concurrent.overtakenBy(s.checkOut, () =>
        ChangeOrderService.resolveConflicts(
          s.changeOrderId,
          [{ itemId: s.masterId, resolution: 'skip' }],
          s.user.id,
        ),
      )

      expect(outcome).toMatchObject({
        status: 'fulfilled',
        value: [{ success: false }],
      })
      expect(await s.left()).toEqual({
        holders: [s.colleague.id],
        listed: listed ? 1 : 0,
      })
    },
  )
})
