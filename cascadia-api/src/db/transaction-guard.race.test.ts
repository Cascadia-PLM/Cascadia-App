// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Cascadia PLM LLC

/**
 * The guard on the transaction rule, on a pool with connections to spare
 *
 * A second connection is there for the taking, as it is in production until
 * the pool is busy. So nothing here freezes, and only the guard can tell code
 * that keeps the rule from code that has been lucky so far.
 *
 * Half of the file is what the guard must leave alone. Being inside a
 * transaction is a property of a flow of calls, not of the process and not of
 * a promise that happened to start there: a request running beside a
 * transaction, and work that outlives the transaction it was started in, hold
 * no connection and may ask for one.
 *
 * Run: npx vitest run cascadia-api/src/db/transaction-guard.race.test.ts
 */

import { setTimeout as sleep } from 'node:timers/promises'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { eq } from 'drizzle-orm'
import {
  OPENINGS,
  POOL_REQUESTS,
} from '@/__tests__/fixtures/transaction-guard-cases'
import { insertTestUser } from '@/__tests__/fixtures/users'
import { ConcurrentTestDatabase } from '@/__tests__/helpers/concurrent-db'
import { signal } from '@/__tests__/helpers/small-pool'
import { currentTransaction, db } from '@/db'
import { users } from '@/db/schema'

const concurrent = new ConcurrentTestDatabase()

beforeAll(() => {
  concurrent.setup()
})

afterAll(async () => {
  await concurrent.teardown()
})

const anyUser = async () => db.select({ id: users.id }).from(users).limit(1)

describe('inside a transaction, the pool is refused', () => {
  it.each(POOL_REQUESTS)('to %s', async (_name, ask) => {
    await expect(db.transaction(ask)).rejects.toThrow()
  })

  it.each(OPENINGS)('to a query inside %s', async (_name, open) => {
    await expect(open(anyUser)).rejects.toThrow()
  })

  it('however far from the opening the query is made', async () => {
    await expect(
      db.transaction(async () => {
        await sleep(5)
        return Promise.all([Promise.resolve().then(() => anyUser())])
      }),
    ).rejects.toThrow()
  })

  it('and still is once a savepoint inside it has ended', async () => {
    await expect(
      db.transaction(async (tx) => {
        await tx.transaction(() => Promise.resolve())
        return anyUser()
      }),
    ).rejects.toThrow()
  })

  it('and nobody is handed a savepoint that has ended', async () => {
    const ended = signal()

    await db.transaction(async (tx) => {
      let outliving: Promise<unknown> = Promise.resolve()
      await tx.transaction(() => {
        outliving = ended.given.then(() => currentTransaction())
        return Promise.resolve()
      })
      ended.give()

      await expect(outliving).rejects.toThrow()
    })
  })

  it('so what the transaction had written is undone', async () => {
    const user = await insertTestUser(concurrent.db)
    concurrent.trackUser(user.id)

    await db
      .transaction(async (tx) => {
        await tx.update(users).set({ name: 'Ada' }).where(eq(users.id, user.id))
        await anyUser()
      })
      .catch(() => {})

    const [stored] = await db
      .select({ name: users.name })
      .from(users)
      .where(eq(users.id, user.id))
    expect(stored?.name).toBe(user.name)
  })
})

describe('outside a transaction, the pool is free', () => {
  it('to a flow running beside somebody else’s transaction', async () => {
    const done = signal()
    const open = signal()
    const transaction = db.transaction(async () => {
      open.give()
      await done.given
    })
    await open.given

    try {
      for (const [, ask] of POOL_REQUESTS) {
        await expect(ask()).resolves.not.toThrow()
      }
    } finally {
      done.give()
      await transaction
    }
  })

  it('to the caller, once its transaction has committed', async () => {
    await db.transaction(async (tx) => tx.select().from(users).limit(1))

    for (const [, ask] of POOL_REQUESTS) {
      await expect(ask()).resolves.not.toThrow()
    }
  })

  it('to the caller, once its transaction has been rolled back', async () => {
    await expect(
      db.transaction(() => Promise.reject(new Error('changed my mind'))),
    ).rejects.toThrow('changed my mind')

    for (const [, ask] of POOL_REQUESTS) {
      await expect(ask()).resolves.not.toThrow()
    }
  })

  it.each([
    ['committed', () => Promise.resolve()],
    ['been rolled back', () => Promise.reject(new Error('changed my mind'))],
  ])(
    'to work started in a transaction that has %s since',
    async (_ending, end) => {
      const ended = signal()
      let outliving: Promise<unknown> = Promise.resolve()

      await db
        .transaction(() => {
          outliving = ended.given.then(async () => {
            for (const [, ask] of POOL_REQUESTS) await ask()
          })
          return end()
        })
        .catch(() => {})
      ended.give()

      await expect(outliving).resolves.not.toThrow()
    },
  )

  it('to many flows, each taking its turn in and out of transactions', async () => {
    const turns = Array.from({ length: 12 }, async () => {
      await anyUser()
      await db.transaction(async (tx) => tx.select().from(users).limit(1))
      await anyUser()
    })

    await expect(Promise.all(turns)).resolves.toHaveLength(12)
  })
})
