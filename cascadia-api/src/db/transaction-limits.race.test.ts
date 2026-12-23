// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Cascadia PLM LLC

/**
 * No transaction may sit idle for ever, and none is changed by that
 *
 * If a pool freezes in spite of everything, the transactions holding its
 * connections are idle: they have asked nothing of the server and never will.
 * A limit on that is what lets the server end them. It has to be on every
 * transaction, however it was opened, and must cost nothing else — a release
 * depends on running SERIALIZABLE, and a limit that stays on the connection
 * would follow it back into the pool.
 *
 * A pool of its own for each test, because the shared harness sets a limit on
 * one of its connections, and a test that landed on that one would pass.
 *
 * Run: npx vitest run cascadia-api/src/db/transaction-limits.race.test.ts
 */

import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { eq, sql } from 'drizzle-orm'
import type { TransactionClient } from '@/db'
import { insertTestUser } from '@/__tests__/fixtures/users'
import {
  SmallPoolDatabase,
  expectAllFinished,
} from '@/__tests__/helpers/small-pool'
import { autonomousDb, db, withTx } from '@/db'
import { users } from '@/db/schema'

const pool = new SmallPoolDatabase()

/** The longest a transaction may sit idle. */
const LONGEST_MS = 60_000

beforeAll(() => {
  pool.setup()
})

afterAll(async () => {
  await pool.teardown()
})

interface Settings {
  idleLimitMs: number
  isolation: string
  readOnly: string
}

/** What the server holds the current transaction to. Zero is no limit. */
async function settingsOf(
  handle: Pick<TransactionClient, 'execute'>,
): Promise<Settings> {
  const [row] = await handle.execute<{
    idleLimitMs: number
    isolation: string
    readOnly: string
  }>(sql`
    select (select setting::int from pg_settings
             where name = 'idle_in_transaction_session_timeout') as "idleLimitMs",
           current_setting('transaction_isolation') as "isolation",
           current_setting('transaction_read_only') as "readOnly"`)
  if (!row) throw new Error('the server did not answer')
  return row
}

/** Run one call on a fresh pool of one connection. */
async function alone<T>(call: () => Promise<T>): Promise<T> {
  const [answer] = expectAllFinished(await pool.together([call], 1))
  return answer!
}

function expectLimited(settings: Settings): void {
  expect(settings.idleLimitMs).toBeGreaterThan(0)
  expect(settings.idleLimitMs).toBeLessThanOrEqual(LONGEST_MS)
}

describe('a transaction may sit idle for a minute at most', () => {
  it.each<
    [
      string,
      (body: (tx: TransactionClient) => Promise<Settings>) => Promise<Settings>,
    ]
  >([
    ['opened on the shared handle', (body) => db.transaction(body)],
    ['opened by withTx', (body) => withTx(undefined, body)],
    [
      'opened on the autonomous handle',
      (body) => autonomousDb.transaction(body),
    ],
    [
      'and SERIALIZABLE',
      (body) => db.transaction(body, { isolationLevel: 'serializable' }),
    ],
    [
      'and REPEATABLE READ',
      (body) => db.transaction(body, { isolationLevel: 'repeatable read' }),
    ],
    [
      'and read-only',
      (body) => db.transaction(body, { accessMode: 'read only' }),
    ],
    [
      'inside a savepoint',
      (body) => db.transaction((tx) => tx.transaction(body)),
    ],
  ])('%s', async (_name, open) => {
    expectLimited(await alone(() => open(settingsOf)))
  })

  it('also after a savepoint in it has been rolled back', async () => {
    expectLimited(
      await alone(() =>
        db.transaction(async (tx) => {
          await tx
            .transaction(() => Promise.reject(new Error('changed my mind')))
            .catch(() => {})
          return settingsOf(tx)
        }),
      ),
    )
  })
})

describe('a nested write is over once it has settled', () => {
  /** Far more than one item writes, and about what a small release does. */
  const NESTED_WRITES = 200

  /**
   * How many transactions the connection has open, one inside the other: each
   * holds a lock on its own id from its first write until it ends.
   */
  async function openLevels(tx: TransactionClient): Promise<number> {
    const [row] = await tx.execute<{ levels: number }>(sql`
      select count(*)::int as "levels" from pg_locks
       where locktype = 'transactionid' and pid = pg_backend_pid()`)
    return row!.levels
  }

  // A level that stays open costs every later statement of the transaction,
  // and a place in the lock table all connections share.
  it.each<[string, (tx: TransactionClient) => Promise<unknown>]>([
    ['kept', () => Promise.resolve()],
    ['rolled back', () => Promise.reject(new Error('changed my mind'))],
    [
      'kept after one inside it was rolled back',
      (tx) =>
        tx
          .transaction(() => Promise.reject(new Error('changed my mind')))
          .catch(() => {}),
    ],
  ])('when it was %s', async (_how, settle) => {
    const user = await insertTestUser(pool.db)
    pool.trackUser(user.id)

    const levels = await alone(() =>
      db.transaction(async (tx) => {
        const rename = (handle: TransactionClient, name: string) =>
          handle.update(users).set({ name }).where(eq(users.id, user.id))
        await rename(tx, 'Ada')
        const before = await openLevels(tx)
        for (let i = 0; i < NESTED_WRITES; i++) {
          await tx
            .transaction(async (savepoint) => {
              await rename(savepoint, `Ada ${i}`)
              await settle(savepoint)
            })
            .catch(() => {})
        }
        return { before, after: await openLevels(tx) }
      }),
    )
    expect(levels.after).toBe(levels.before)
  })
})

describe('the limit changes nothing else', () => {
  it.each([
    ['serializable', { isolationLevel: 'serializable' }],
    ['repeatable read', { isolationLevel: 'repeatable read' }],
    ['read committed', { isolationLevel: 'read committed' }],
  ] as const)('a %s transaction is one', async (isolation, config) => {
    const settings = await alone(() => db.transaction(settingsOf, config))
    expect(settings.isolation).toBe(isolation)
  })

  it('a transaction that asks for nothing is read committed', async () => {
    const settings = await alone(() => db.transaction(settingsOf))
    expect(settings).toMatchObject({
      isolation: 'read committed',
      readOnly: 'off',
    })
  })

  it('a read-only transaction is one', async () => {
    const settings = await alone(() =>
      db.transaction(settingsOf, { accessMode: 'read only' }),
    )
    expect(settings.readOnly).toBe('on')
  })

  it('a rolled-back savepoint undoes its own writes and no others', async () => {
    const user = await insertTestUser(pool.db)
    pool.trackUser(user.id)

    await alone(() =>
      db.transaction(async (tx) => {
        await tx.update(users).set({ name: 'Ada' }).where(eq(users.id, user.id))
        await tx
          .transaction(async (savepoint) => {
            await savepoint
              .update(users)
              .set({ name: 'Grace' })
              .where(eq(users.id, user.id))
            throw new Error('changed my mind')
          })
          .catch(() => {})
      }),
    )

    const [stored] = await pool.db
      .select({ name: users.name })
      .from(users)
      .where(eq(users.id, user.id))
    expect(stored?.name).toBe('Ada')
  })

  it('the connection goes back to the pool without it', async () => {
    const [before, after] = await alone(async () => {
      const unused = await settingsOf(db)
      await db.transaction(settingsOf)
      return [unused, await settingsOf(db)]
    })
    expect(after).toEqual(before)
  })
})
