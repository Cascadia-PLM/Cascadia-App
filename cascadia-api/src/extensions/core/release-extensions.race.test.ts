// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Cascadia PLM LLC

/**
 * What core's release extensions guarantee, as consumers.
 *
 * Gate 1 (data integrity): these two replaced post-commit dispatches whose
 * failures were swallowed, and the whole argument for moving them is delivery —
 * every arm, retried, caught up, and visibly parked. An assertion that does not
 * exercise real delivery proves none of that.
 *
 * **On the concurrent harness, deliberately.** `seq` is assigned by the
 * sequencing trigger when the emitting transaction *commits*, so nothing
 * published inside the gate harness's rolled-back transaction is ever assigned
 * one — a consumer there is shown an empty log and passes every "nothing was
 * delivered" assertion for entirely the wrong reason. Real commits, and this
 * file owns its cleanup.
 *
 * **Cleanup is by captured event id, never by type.** This suite publishes real
 * `design.released` facts, so deleting by type would delete rows another suite
 * committed.
 *
 * **Assertions are scoped the same way.** Another suite's release can commit
 * between two of this file's, so a test states what it expects over its own
 * events and their own seqs — never the log's head at some later moment, and
 * never "everything submitted".
 *
 * The delivery guarantees themselves — every arm, in order, retried, parked
 * visibly — are exercised with a second extension over the same event in the
 * manufacturing package's `release-extensions.manufacturing.race.test.ts`.
 *
 * Each extension is built through its injectable `submit`, so the assertions
 * are about what was submitted rather than about a spy's call shape.
 */

import { randomUUID } from 'node:crypto'
import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest'
import { eq, inArray, max } from 'drizzle-orm'
import { createSupersededWatermarkExtension } from './superseded-watermarks'
import type { DesignReleasedPayload } from '@/events'
import type { ConsumedExtension } from '@/extensions'
import { ConcurrentTestDatabase } from '@/__tests__/helpers/concurrent-db'
import { db } from '@/db'
import { domainEvents, eventConsumers } from '@/db/schema'
import {
  DESIGN_RELEASED,
  drainEventConsumer,
  ensureDomainEventSequencing,
  publishDomainEvent,
} from '@/events'
import { asDomainEventConsumer } from '@/extensions'

interface ReleasedItemOverrides {
  changeType?: 'modified' | 'added' | 'deleted'
  previousItemId?: string | null
}

describe('core release extensions', () => {
  const concurrent = new ConcurrentTestDatabase()
  const publishedEventIds: Array<string> = []
  const createdConsumerIds: Array<string> = []
  const actorId = randomUUID()

  beforeAll(async () => {
    concurrent.setup()
    await ensureDomainEventSequencing(concurrent.db)
  })

  afterAll(async () => {
    await concurrent.teardown()
  })

  afterEach(async () => {
    if (publishedEventIds.length > 0) {
      await concurrent.db
        .delete(domainEvents)
        .where(inArray(domainEvents.id, publishedEventIds))
      publishedEventIds.length = 0
    }
    if (createdConsumerIds.length > 0) {
      await concurrent.db
        .delete(eventConsumers)
        .where(inArray(eventConsumers.id, createdConsumerIds))
      createdConsumerIds.length = 0
    }
    await concurrent.cleanup()
  })

  async function currentHead(): Promise<number> {
    const rows = await concurrent.db
      .select({ value: max(domainEvents.seq) })
      .from(domainEvents)
    return rows.at(0)?.value ?? 0
  }

  /** A consumer for one extension, with its cursor at the log's current head. */
  async function consumerFor(
    extension: ConsumedExtension<DesignReleasedPayload>,
    idSuffix: string,
  ) {
    const id = `${extension.id}.${idSuffix}`
    createdConsumerIds.push(id)
    await concurrent.db
      .insert(eventConsumers)
      .values({ id, lastSeq: await currentHead() })
      .onConflictDoNothing()
    return asDomainEventConsumer({ ...extension, id })
  }

  function releasePayload(
    branchId: string | null,
    items: Array<ReleasedItemOverrides>,
  ): DesignReleasedPayload {
    return {
      changeOrderId: randomUUID(),
      changeOrderLabel: 'ECO-000042 (Engineering Change Order)',
      designId: randomUUID(),
      branchId,
      targetBranchId: randomUUID(),
      mergeCommitId: randomUUID(),
      revisionsAssigned: { 'PN-1': 'B' },
      items: items.map((overrides, index) => ({
        itemId: randomUUID(),
        previousItemId:
          overrides.previousItemId === undefined
            ? randomUUID()
            : overrides.previousItemId,
        masterId: randomUUID(),
        itemNumber: `PN-${index + 1}`,
        name: `Part ${index + 1}`,
        itemType: 'Part',
        previousRevision: 'A',
        newRevision: 'B',
        changeType: overrides.changeType ?? 'modified',
        action: null,
      })),
    }
  }

  /** Publish one release fact in its own committed transaction, with its seq. */
  async function publishRelease(
    payload: DesignReleasedPayload,
  ): Promise<{ id: string; seq: number }> {
    const pending = await db.transaction((tx) =>
      publishDomainEvent(tx, DESIGN_RELEASED, {
        actorId,
        subject: { id: payload.designId },
        context: { designId: payload.designId },
        correlationId: payload.changeOrderId,
        payload,
      }),
    )
    publishedEventIds.push(pending.id)
    const row = await concurrent.db
      .select({ seq: domainEvents.seq })
      .from(domainEvents)
      .where(eq(domainEvents.id, pending.id))
      .then((rows) => rows.at(0))
    return { id: pending.id, seq: row?.seq ?? 0 }
  }

  /* ---------------------------------------------------------------- *
   * The watermark's own filtering
   * ---------------------------------------------------------------- */

  it('stamps only revisions this release superseded', async () => {
    const submissions: Array<string> = []
    const extension = createSupersededWatermarkExtension({
      submit: async (payload) => {
        submissions.push(payload.itemId)
        await Promise.resolve()
      },
    })
    const consumer = await consumerFor(extension, 'filtering')

    // An added item supersedes nothing, and a modified one with no previous
    // row (which the branchless `release` action produces) supersedes nothing
    // either. Neither should be stamped, and neither has files anyway — the
    // assertion that matters is that the filter runs before the file read.
    await publishRelease(
      releasePayload(randomUUID(), [
        { changeType: 'added', previousItemId: null },
        { changeType: 'modified', previousItemId: null },
        { changeType: 'deleted' },
      ]),
    )
    await drainEventConsumer(consumer)

    expect(submissions).toEqual([])
    const row = await concurrent.db
      .select()
      .from(eventConsumers)
      .where(eq(eventConsumers.id, consumer.id))
      .then((rows) => rows.at(0))
    expect(row?.failureCount).toBe(0)
  })
})
