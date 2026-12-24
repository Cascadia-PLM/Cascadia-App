// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Cascadia PLM LLC

/**
 * Deleting an item while a reference or a line to it is being created
 *
 * Data-integrity gate. `design_cross_references.referenced_item_id` has no
 * foreign key, so the database does not stop a hard delete from stranding a
 * reference; `ItemService.delete` does, by looking for references first. A
 * look is a check-then-write: a reference committed after the delete looked
 * and before it deleted would name nothing once both commit. That is the
 * stranding the look exists to prevent, on a path no single-connection test
 * can reach — the header of `CheckoutService.race.test.ts` says why.
 *
 * Two row locks close it. The delete takes FOR UPDATE on the item before it
 * looks again inside its transaction, and
 * `CrossDesignReferenceService.createReference` takes FOR KEY SHARE on the
 * item it validates. The test holds the reference's transaction open at the
 * worst moment — its row written and its lock taken, but not committed, so
 * invisible to every look — and requires the delete to wait for it and then
 * refuse.
 *
 * Remove either lock and this fails. Without the reference's, nothing makes
 * the delete wait: it looks past the uncommitted row and finishes first.
 * Without the delete's, it waits only at its DELETE, after its look, and then
 * deletes the item the reference has just committed against.
 *
 * A line has a foreign key, and that is worse here: the delete would take the
 * line along, out of a change order nobody asked. The key's own FOR KEY SHARE
 * on the item is the line's half of the same lock.
 *
 * Run: npx vitest run cascadia-api/src/items/services/ItemService.delete.race.test.ts
 */

import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest'
import { eq, sql } from 'drizzle-orm'
import type { Part } from '@cascadia/commons/items/types/part'
import type { TransactionClient } from '@/db'
import { ConcurrentTestDatabase } from '@/__tests__/helpers/concurrent-db'
import { ChangeOrderService } from '@/items/services/ChangeOrderService'
import { ItemService } from '@/items/services/ItemService'
import { CheckoutService } from '@/services/CheckoutService'
import { CrossDesignReferenceService } from '@/services/CrossDesignReferenceService'
import { DesignService } from '@/services/DesignService'
import { ValidationError } from '@/errors'
import {
  changeOrderDesigns,
  designCrossReferences,
  itemRelationships,
} from '@/db/schema'

// Import to register item types
import '@/items/registerItemTypes.server'

describe('ItemService.delete — a reference or a line created while the delete runs', () => {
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

  /** Resolves once some backend is waiting on a lock that `pid` holds. */
  async function somethingWaitsOn(pid: number): Promise<void> {
    for (let attempt = 0; attempt < 200; attempt++) {
      const [row] = await concurrent.db.execute<{ waiting: number }>(
        sql`select count(*)::int as waiting from pg_stat_activity where ${pid} = any(pg_blocking_pids(pid))`,
      )
      if (row && row.waiting > 0) return
      await new Promise((resolve) => setTimeout(resolve, 25))
    }
    throw new Error(`Nothing waited on backend ${pid} within five seconds`)
  }

  async function draftPart(designId: string, userId: string): Promise<string> {
    const part = await ItemService.create<Part>(
      'Part',
      {
        itemType: 'Part',
        designId,
        revision: 'A',
        name: 'Referenced while deleted',
        partType: 'Manufacture',
      },
      userId,
    )
    return part.id!
  }

  /**
   * Deletes the part while a transaction that ran `write` is held open, and
   * holds that the delete waits for it and then refuses.
   */
  async function deleteWhile(
    partId: string,
    userId: string,
    write: (tx: TransactionClient) => Promise<unknown>,
  ): Promise<void> {
    let release: () => void = () => {}
    const released = new Promise<void>((resolve) => {
      release = () => resolve()
    })
    let written: (pid: number) => void = () => {}
    const isWritten = new Promise<number>((resolve) => {
      written = resolve
    })

    // The transaction, held at the worst moment: its row written and its lock
    // taken, nothing committed.
    const writing = concurrent.db.transaction(async (tx) => {
      const [backend] = await tx.execute<{ pid: number }>(
        sql`select pg_backend_pid() as pid`,
      )
      if (!backend) throw new Error('pg_backend_pid() returned no row')
      await write(tx)
      written(backend.pid)
      await released
    })

    try {
      const holder = await Promise.race([
        isWritten,
        writing.then(() => {
          throw new Error('The transaction ended before writing')
        }),
      ])

      const deleting = ItemService.delete(partId, userId)
      const finished = Symbol('the delete finished')
      const first = await Promise.race([
        deleting.then(
          () => finished,
          () => finished,
        ),
        somethingWaitsOn(holder),
      ])
      // Finishing while the row was still uncommitted means the delete looked
      // past it and went ahead.
      expect(first).not.toBe(finished)

      release()
      await writing
      await expect(deleting).rejects.toThrow(ValidationError)
    } finally {
      release()
      await writing.catch(() => {})
    }

    expect(await ItemService.findById(partId)).not.toBeNull()
  }

  it('waits for the reference to commit, then refuses and keeps both rows', async () => {
    const { user, programId, designId } =
      await concurrent.seedScope('xref-delete-race')
    const unique = `${Date.now()}-${Math.random().toString(36).slice(2, 6).toUpperCase()}`
    const referencing = await DesignService.create(
      {
        programId,
        name: 'Concurrent referencing design',
        code: `CRX-${unique}`,
        designType: 'Engineering',
      },
      user.id,
    )
    concurrent.trackDesign(referencing.id)

    const partId = await draftPart(designId, user.id)

    await deleteWhile(partId, user.id, (tx) =>
      CrossDesignReferenceService.createReference(
        { referencingDesignId: referencing.id, referencedItemId: partId },
        user.id,
        tx,
      ),
    )

    const rows = await concurrent.db
      .select()
      .from(designCrossReferences)
      .where(eq(designCrossReferences.referencedItemId, partId))
    expect(rows).toHaveLength(1)
  })

  it('waits for a line on a change order to commit, then refuses and keeps both rows', async () => {
    const { user, designId } = await concurrent.seedScope('line-delete-race')
    const partId = await draftPart(designId, user.id)
    const order = await ChangeOrderService.create(
      { revision: '-', changeType: 'ECO', name: 'Uses the part' },
      [designId],
      user.id,
    )
    const [link] = await concurrent.db
      .select({ branchId: changeOrderDesigns.branchId })
      .from(changeOrderDesigns)
      .where(eq(changeOrderDesigns.changeOrderId, order.id!))
    const { item: assembly } = await CheckoutService.createOnBranch(
      {
        itemType: 'Part',
        designId,
        itemNumber: `ASM-${designId.slice(0, 8)}`,
        name: 'Assembly',
      },
      link!.branchId!,
      'Create',
      user.id,
    )

    await deleteWhile(partId, user.id, (tx) =>
      tx.insert(itemRelationships).values({
        sourceId: assembly.id,
        targetId: partId,
        relationshipType: 'BOM',
        createdBy: user.id,
        modifiedBy: user.id,
      }),
    )

    const lines = await concurrent.db
      .select()
      .from(itemRelationships)
      .where(eq(itemRelationships.targetId, partId))
    expect(lines).toHaveLength(1)
  })
})
