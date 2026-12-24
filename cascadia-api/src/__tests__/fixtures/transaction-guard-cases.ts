// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Cascadia PLM LLC

/**
 * Every way to ask the pool for a connection, and every way to be holding one
 * already. Two suites run the product of them, one per test harness.
 */

import { randomUUID } from 'node:crypto'
import { eq, sql } from 'drizzle-orm'
import { autonomousDb, db, reserveConnection, withTx } from '@/db'
import { users } from '@/db/schema'

/** What code that forgot its `tx` does. */
export const POOL_REQUESTS: Array<[name: string, ask: () => Promise<unknown>]> =
  [
    ['a query', async () => db.select({ id: users.id }).from(users).limit(1)],
    [
      'a relational query',
      async () => db.query.users.findFirst({ columns: { id: true } }),
    ],
    [
      'a write',
      async () =>
        db
          .update(users)
          .set({ name: 'nobody' })
          .where(eq(users.id, randomUUID())),
    ],
    ['raw SQL', async () => db.execute(sql`select 1`)],
    ['a second transaction', () => db.transaction(() => Promise.resolve())],
    [
      'withTx without the transaction',
      () => withTx(undefined, () => Promise.resolve()),
    ],
    [
      'a connection of its own',
      async () => (await reserveConnection()).release(),
    ],
    [
      'a query on the autonomous handle',
      async () => autonomousDb.select({ id: users.id }).from(users).limit(1),
    ],
    [
      'a second transaction on the autonomous handle',
      () => autonomousDb.transaction(() => Promise.resolve()),
    ],
  ]

/** The places a transaction can be opened. */
export const OPENINGS: Array<
  [name: string, open: (body: () => Promise<unknown>) => Promise<unknown>]
> = [
  ['a transaction', (body) => db.transaction(body)],
  ['withTx', (body) => withTx(undefined, body)],
  [
    'a transaction of the autonomous handle',
    (b) => autonomousDb.transaction(b),
  ],
  ['a savepoint', (body) => db.transaction((tx) => tx.transaction(body))],
]
