// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Cascadia PLM LLC

/**
 * Working on a design while it is being cloned
 *
 * Gate 1. What an item's own tables say goes with the item, and the clone reads
 * it item by item. An item that is deleted in between would leave a copy that
 * says nothing: a part of no type, tracked in no way.
 *
 * The items are copied from one snapshot, and to PostgreSQL a transaction that
 * meets a newer version of a row than its snapshot has is one that has to start
 * over. Nobody who works on the source, or already in the clone, may end the
 * clone that way, or lose what they did.
 *
 * Run: npx vitest run cascadia-workers-job/src/handlers/design-clone.race.test.ts
 */

import { randomUUID } from 'node:crypto'
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest'
import { eq, inArray } from 'drizzle-orm'
import { ConcurrentTestDatabase } from '@cascadia/api/__tests__/helpers/concurrent-db'
import { designs, items, parts, tasks } from '@cascadia/api/db/schema'
import { ItemService } from '@cascadia/api/items/services/ItemService'
import { cloneDesignHandler } from './design-clone'
import type { SeededScope } from '@cascadia/api/__tests__/helpers/concurrent-db'
import type { TransactionClient } from '@cascadia/api/db'
import type { JobContext } from '@cascadia/api/jobs/types'

import '@cascadia/api/items/registerItemTypes.server'

describe('cloning a design while others work on it', () => {
  const concurrent = new ConcurrentTestDatabase()
  const designIds: Array<string> = []
  let scope: SeededScope
  let parent: { id: string }

  beforeAll(() => concurrent.setup())
  afterAll(async () => {
    // A task cannot be deleted while another one hangs under it
    await concurrent.db
      .update(tasks)
      .set({ parentTaskId: null })
      .where(
        inArray(
          tasks.itemId,
          concurrent.db
            .select({ id: items.id })
            .from(items)
            .where(inArray(items.designId, designIds)),
        ),
      )
    await concurrent.teardown()
  })

  const make = (
    itemType: string,
    values: Record<string, unknown> = {},
    designId = scope.designId,
  ) =>
    ItemService.create(
      itemType,
      {
        designId,
        itemNumber: `RACE-${randomUUID().slice(0, 8).toUpperCase()}`,
        name: itemType,
        ...values,
      } as never,
      scope.user.id,
    ) as Promise<{ id: string }>

  beforeEach(async () => {
    scope = await concurrent.seedScope('design-clone')
    designIds.push(scope.designId)
    parent = await make('Task', { name: 'Parent' })
    await make('Task', { name: 'Subtask', parentTaskId: parent.id })
  })

  /** A subtask cannot be copied while somebody holds its parent. */
  const holdParent = (tx: TransactionClient) =>
    tx.select().from(items).where(eq(items.id, parent.id)).for('update')

  /**
   * Clone the design while a transaction that has written is still open, and
   * have others do something once the clone has copied up to what that holds.
   * Answers with what is in the clone.
   */
  async function cloneDuring(
    write: (tx: TransactionClient) => Promise<unknown>,
    meanwhile?: (cloneId: string) => Promise<unknown>,
  ) {
    const said = () => Promise.resolve()
    const context: JobContext = {
      jobId: randomUUID(),
      attempt: 1,
      updateProgress: said,
      log: { debug: said, info: said, warn: said, error: said },
      signal: new AbortController().signal,
    }
    const outcome = await concurrent.overtakenBy(
      write,
      () =>
        cloneDesignHandler.execute(
          {
            sourceDesignId: scope.designId,
            targetCode: `RACE-${randomUUID().slice(0, 8).toUpperCase()}`,
            targetName: 'Clone',
            targetProgramId: scope.programId,
            userId: scope.user.id,
          },
          context,
        ),
      async () => {
        const [clone] = await concurrent.db
          .select({ id: designs.id })
          .from(designs)
          .where(eq(designs.cloneSourceDesignId, scope.designId))
        designIds.push(clone!.id)
        concurrent.trackDesign(clone!.id)
        await meanwhile?.(clone!.id)
      },
    )
    if (outcome.status === 'rejected') throw outcome.reason
    return concurrent.db
      .select({ name: items.name, trackingMode: parts.trackingMode })
      .from(items)
      .leftJoin(parts, eq(parts.itemId, items.id))
      .where(eq(items.designId, outcome.value.designId))
      .orderBy(items.name)
  }

  it('copies all there is to every item it began with', async () => {
    // Enough of them that, whatever the order, some are copied after the tasks
    const doomed = await Promise.all(
      Array.from({ length: 12 }, () =>
        make('Part', { trackingMode: 'serial' }),
      ),
    )
    const copies = await cloneDuring(async (tx) => {
      await tx.delete(items).where(
        inArray(
          items.id,
          doomed.map(({ id }) => id),
        ),
      )
      await holdParent(tx)
    })
    expect(
      copies.filter((copy) => copy.trackingMode === 'serial'),
    ).toHaveLength(doomed.length)
  })

  it('is finished however busy others are in it already, and keeps what they add', async () => {
    // Enough of them that something is added whenever the clone copies them
    await Promise.all(Array.from({ length: 60 }, () => make('Part')))
    let finished = false
    const added: Array<string> = []
    let adding: Promise<void> | undefined
    const addTo = async (cloneId: string) => {
      while (!finished) {
        added.push((await make('Part', { name: 'Added' }, cloneId)).id)
      }
    }
    const copies = await cloneDuring(holdParent, (cloneId) => {
      adding = addTo(cloneId)
      return Promise.resolve()
    }).finally(() => (finished = true))
    await adding

    expect(copies.filter(({ name }) => name !== 'Added')).toHaveLength(60 + 2)
    expect(
      await concurrent.db
        .select({ id: items.id })
        .from(items)
        .where(inArray(items.id, added)),
    ).toHaveLength(added.length)
  })

  it('is finished though what a copy names changes its number', async () => {
    const copies = await cloneDuring((tx) =>
      tx
        .update(items)
        .set({ itemNumber: `RACE-${randomUUID().slice(0, 8).toUpperCase()}` })
        .where(eq(items.id, parent.id)),
    )
    expect(copies.map(({ name }) => name)).toEqual(['Parent', 'Subtask'])
  })
})
