// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Cascadia PLM LLC

/**
 * What a write carries along without depending on it
 *
 * Some of what happens inside a transaction is a courtesy: the commit that
 * records the creation of an item, the cached threads an edge makes stale. The
 * code around it says so — a failure is logged and the write goes on. That
 * held while those queries ran on a connection of their own. On the
 * transaction's connection a failed query refuses every one after it, the
 * COMMIT included, so the courtesy needs a savepoint to stay one.
 *
 * A failure that was another transaction's doing is not one to go on after: the
 * write is refused as a whole, and has its commit when it is sent again.
 *
 * And a cache is told of a write when there is a write to be told of: a reader
 * who comes back before the commit finds the old rows and stores them again,
 * with nothing left to invalidate them.
 *
 * Run: npx vitest run cascadia-api/src/db/transaction-side-effects.race.test.ts
 */

import { randomUUID } from 'node:crypto'
import { setTimeout as sleep } from 'node:timers/promises'
import {
  afterAll,
  afterEach,
  beforeAll,
  describe,
  expect,
  it,
  vi,
} from 'vitest'
import { eq, sql } from 'drizzle-orm'
import type { Part } from '@cascadia/commons/items/types/part'
import type { TransactionClient } from '@/db'
import { createDesign, createPart } from '@/__tests__/fixtures/pool-scenarios'
import { ConcurrentTestDatabase } from '@/__tests__/helpers/concurrent-db'
import { db } from '@/db'
import { isTransactionConflict } from '@/db/retry'
import { items, threadPathCache } from '@/db/schema'
import {
  enablementSource,
  isExtensionEnabled,
  resetExtensionEnablementCache,
} from '@/extensions/enablement'
import { ItemService } from '@/items/services/ItemService'
import { JobService } from '@/jobs/JobService'
import { RabbitMQClient } from '@/jobs/rabbitmq/client'
import { BranchService } from '@/services/BranchService'
import { CommitService } from '@/services/CommitService'
import { ThreadCacheService } from '@/services/ThreadCacheService'
import { ThreadService } from '@/services/ThreadService'
import { UsageService } from '@/services/UsageService'

// Import to register item types and job types
import '@/items/registerItemTypes.server'
import '@/jobs/definitions/register'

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
 * A query the database refuses, on the connection the caller was asked to use:
 * the transaction's when it was handed one, the pool's when it was not.
 */
async function refusedQuery(...given: Array<unknown>): Promise<never> {
  const tx = given.find(
    (value): value is TransactionClient =>
      typeof value === 'object' && value !== null && 'rollback' in value,
  )
  await (tx ?? db).execute(sql`select 1 / 0`)
  throw new Error('the database divided by zero')
}

const storedItem = async (id: string) => {
  const [row] = await concurrent.db
    .select({ name: items.name })
    .from(items)
    .where(eq(items.id, id))
  return row
}

describe('a failure the write was written to survive', () => {
  it('does not cost a new item, when its creation cannot be recorded', async () => {
    const scope = await concurrent.seedScope('best-effort')
    vi.spyOn(BranchService, 'getMainBranch').mockImplementation(refusedQuery)

    const part = await createPart(scope, { name: 'Bracket' })

    expect(await storedItem(part.id)).toEqual({ name: 'Bracket' })
  })

  it('does not cost an edit, when it cannot be recorded', async () => {
    const scope = await concurrent.seedScope('best-effort')
    const part = await createPart(scope, { name: 'Bracket' })
    vi.spyOn(BranchService, 'getMainBranch').mockImplementation(refusedQuery)

    await ItemService.update<Part>(
      part.id,
      { name: 'Bracket, left' },
      scope.user.id,
      // The gate asks for the main branch too, and is not the subject.
      { bypassBranchProtection: true },
    )

    expect(await storedItem(part.id)).toEqual({ name: 'Bracket, left' })
  })

  it('does not cost a copy, when the thread cache cannot be told', async () => {
    const scope = await concurrent.seedScope('best-effort')
    const part = await createPart(scope, { name: 'Bracket' })
    const targetDesignId = await createDesign(concurrent, scope)
    vi.spyOn(ThreadCacheService, 'invalidateForItems').mockImplementation(
      refusedQuery,
    )

    const { usage } = await UsageService.createUsage(
      { definitionId: part.id, targetDesignId },
      scope.user.id,
    )

    expect(await storedItem(usage.id)).toEqual({ name: 'Bracket' })
  })

  it.each<[string, () => Promise<unknown>]>([
    [
      'a job cannot be queued',
      async () => {
        vi.spyOn(RabbitMQClient, 'connect').mockResolvedValue(undefined)
        await expect(
          // By nobody the database knows
          JobService.submit('maintenance.cache.cleanup', {}, randomUUID()),
        ).rejects.toThrow()
      },
    ],
    [
      'the extension switch cannot be read',
      async () => {
        resetExtensionEnablementCache()
        vi.spyOn(enablementSource, 'read').mockImplementation(refusedQuery)
        expect(await isExtensionEnabled({ id: 'test.any' })).toBe(true)
      },
    ],
  ])('does not cost the rest of a transaction, when %s', async (_, fail) => {
    const scope = await concurrent.seedScope('best-effort')
    const part = await createPart(scope, { name: 'Bracket' })

    await db.transaction(async (tx) => {
      await fail()
      await tx
        .update(items)
        .set({ name: 'Bracket, left' })
        .where(eq(items.id, part.id))
    })

    expect(await storedItem(part.id)).toEqual({ name: 'Bracket, left' })
  })
})

/**
 * The two refusals that are about the moment and not about the query: another
 * transaction was in the way. Sent again, the same write succeeds, so none of
 * it may stay behind without its commit.
 */
describe.each([
  ['a deadlock', '40P01'],
  ['a serialization failure', '40001'],
])('%s while a write is being recorded', (_what, code) => {
  /** Lose to another transaction, on the connection the commit is written on. */
  function loseWhileRecording(): void {
    vi.spyOn(CommitService, 'create').mockImplementation(
      async (_input, _userId, tx) => {
        await tx!.execute(
          sql.raw(
            `do $$ begin raise exception using errcode = '${code}'; end $$`,
          ),
        )
        throw new Error('the database raised nothing')
      },
    )
  }

  it('refuses a new item and leaves none', async () => {
    const scope = await concurrent.seedScope('lost-race')
    loseWhileRecording()

    await expect(createPart(scope)).rejects.toSatisfy(isTransactionConflict)

    const stored = await concurrent.db
      .select({ id: items.id })
      .from(items)
      .where(eq(items.designId, scope.designId))
    expect(stored).toEqual([])
  })

  it('refuses an edit and leaves the item as it was', async () => {
    const scope = await concurrent.seedScope('lost-race')
    const part = await createPart(scope, { name: 'Bracket' })
    const wholeRow = () =>
      concurrent.db.select().from(items).where(eq(items.id, part.id))
    const before = await wholeRow()
    loseWhileRecording()

    await expect(
      ItemService.update<Part>(
        part.id,
        { name: 'Bracket, left' },
        scope.user.id,
      ),
    ).rejects.toSatisfy(isTransactionConflict)

    expect(await wholeRow()).toEqual(before)
  })
})

describe('a cached thread', () => {
  it('is dropped by the write that changes it, and not before that commits', async () => {
    const scope = await concurrent.seedScope('thread-cache')
    const part = await createPart(scope)
    const targetDesignId = await createDesign(concurrent, scope)
    const request = { itemId: part.id }
    await ThreadCacheService.cacheThread(
      request,
      await ThreadService.getThread(request),
      1,
    )
    const isDropped = async () => {
      const [entry] = await concurrent.db
        .select({ invalidatedAt: threadPathCache.invalidatedAt })
        .from(threadPathCache)
        .where(eq(threadPathCache.rootItemId, part.id))
      return entry?.invalidatedAt !== null
    }

    let droppedBeforeCommit = true
    await db.transaction(async (tx) => {
      await UsageService.createUsage(
        { definitionId: part.id, targetDesignId },
        scope.user.id,
        tx,
      )
      // Long enough for anything nobody waits for to have happened.
      await sleep(300)
      droppedBeforeCommit = await isDropped()
    })

    expect(droppedBeforeCommit).toBe(false)
    await vi.waitFor(async () => expect(await isDropped()).toBe(true))
  })
})
