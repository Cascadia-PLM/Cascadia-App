// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Cascadia PLM LLC

/**
 * The guard on the transaction rule, under the harness most suites use
 *
 * `TestDatabase` is one connection inside one transaction, so a service that
 * forgets to pass its `tx` on works perfectly there: the query lands on the
 * connection the transaction has. That is how such code gets written, reviewed
 * and shipped. The guard is what makes every one of those suites a detector,
 * so it has to speak up here, where nothing else would — and to keep quiet
 * about the transaction the harness itself holds around each test.
 *
 * Data-integrity gate: what it prevents is a pool whose connections all wait
 * for each other, which nothing but a restart ends.
 *
 * Run: npx vitest run cascadia-api/src/db/transaction-guard.test.ts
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
import {
  OPENINGS,
  POOL_REQUESTS,
} from '@/__tests__/fixtures/transaction-guard-cases'
import { insertTestUser } from '@/__tests__/fixtures/users'
import { TestDatabase } from '@/__tests__/helpers/db'
import { db } from '@/db'
import { users } from '@/db/schema'

const testDb = new TestDatabase()

beforeAll(() => {
  testDb.setup()
})

afterAll(async () => {
  await testDb.teardown()
})

beforeEach(async () => {
  await testDb.beginTransaction()
})

afterEach(async () => {
  await testDb.rollback()
})

describe('inside a transaction, the pool is refused', () => {
  it.each(POOL_REQUESTS)('to %s', async (_name, ask) => {
    await expect(db.transaction(ask)).rejects.toThrow()
  })

  it.each(OPENINGS)('to a query inside %s', async (_name, open) => {
    await expect(
      open(async () => db.select({ id: users.id }).from(users).limit(1)),
    ).rejects.toThrow()
  })
})

describe('the harness’s own transaction is not one the application opened', () => {
  it.each(POOL_REQUESTS)('so a test may make %s', async (_name, ask) => {
    await expect(ask()).resolves.not.toThrow()
  })

  it('and what a transaction does with its own handle is unaffected', async () => {
    const user = await insertTestUser(testDb.db)

    await db.transaction(async (tx) => {
      await tx.update(users).set({ name: 'Ada' }).where(eq(users.id, user.id))
      await tx.transaction(async (savepoint) => {
        const [row] = await savepoint
          .select({ name: users.name })
          .from(users)
          .where(eq(users.id, user.id))
        expect(row?.name).toBe('Ada')
      })
    })

    const [stored] = await db
      .select({ name: users.name })
      .from(users)
      .where(eq(users.id, user.id))
    expect(stored?.name).toBe('Ada')
  })
})
