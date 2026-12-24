// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Cascadia PLM LLC

/**
 * What a transaction keeps to itself until it has committed
 *
 * Data-integrity gate. A cache that is cleared, or a message that is sent, for
 * a write that is then rolled back tells others about something that never
 * happened; for one that is not there yet, it lets them act on the old rows.
 * And a process-wide cache filled from inside a transaction would hand its
 * uncommitted rows to every other request.
 *
 * On `ConcurrentTestDatabase`, because the subject is what is committed when.
 *
 * Run: npx vitest run cascadia-api/src/db/after-commit.race.test.ts
 */

import { randomUUID } from 'node:crypto'
import {
  afterAll,
  afterEach,
  beforeAll,
  describe,
  expect,
  it,
  vi,
} from 'vitest'
import { eq } from 'drizzle-orm'
import { LIFECYCLE_IDS } from '@cascadia/commons/items/lifecycle-ids'
import type { TestUser } from '@/__tests__/fixtures/users'
import type { TransactionClient } from '@/db'
import { insertTestUser } from '@/__tests__/fixtures/users'
import { ConcurrentTestDatabase } from '@/__tests__/helpers/concurrent-db'
import { afterCommit, db, withTx } from '@/db'
import { itemTypeConfigs, settings, users } from '@/db/schema'
import { lifecycleDefinitions } from '@/db/schema/lifecycles'
import {
  EXTENSIONS_DISABLED_SETTING_KEY,
  isExtensionEnabled,
  resetExtensionEnablementCache,
} from '@/extensions/enablement'
import { ItemTypeRegistry } from '@/items/registry'

// Import to register item types
import '@/items/registerItemTypes.server'

const concurrent = new ConcurrentTestDatabase()
const changedMyMind = new Error('changed my mind')
let user: TestUser

beforeAll(async () => {
  concurrent.setup()
  user = await insertTestUser(concurrent.db)
  concurrent.trackUser(user.id)
})

afterEach(() => {
  vi.restoreAllMocks()
})

afterAll(async () => {
  await concurrent.teardown()
})

/** The name as anybody outside the transaction reads it. */
async function committedName(): Promise<string | null | undefined> {
  const [row] = await concurrent.db
    .select({ name: users.name })
    .from(users)
    .where(eq(users.id, user.id))
  return row?.name
}

describe('work left for after the commit', () => {
  it('runs at once where there is no transaction', async () => {
    const done: Array<string> = []

    await afterCommit(() => void done.push('now'))

    expect(done).toEqual(['now'])
  })

  it('waits for the outermost transaction, and finds what it wrote', async () => {
    const name = `Renamed ${randomUUID()}`
    const found: Array<string | null | undefined> = []

    await db.transaction(async (tx) => {
      await withTx(tx, async (same) => {
        await same.update(users).set({ name }).where(eq(users.id, user.id))
        await same.transaction(async () => {
          await afterCommit(async () => {
            found.push(await committedName())
          })
        })
      })
      expect(found).toEqual([])
    })

    expect(found).toEqual([name])
  })

  it('never runs for a transaction that is rolled back', async () => {
    const work = vi.fn()

    await expect(
      db.transaction(async () => {
        await afterCommit(work)
        throw changedMyMind
      }),
    ).rejects.toBe(changedMyMind)

    expect(work).not.toHaveBeenCalled()
  })

  it('never runs for a savepoint that is rolled back, and does for the rest', async () => {
    const done: Array<string> = []

    await db.transaction(async (tx) => {
      await afterCommit(() => void done.push('before'))
      await tx
        .transaction(async (savepoint) => {
          await afterCommit(() => void done.push('inside'))
          await savepoint.transaction(() =>
            afterCommit(() => void done.push('deeper')),
          )
          throw changedMyMind
        })
        .catch(() => undefined)
      await afterCommit(() => void done.push('after'))
    })

    expect(done).toEqual(['before', 'after'])
  })

  it('does not fail the caller, whose write is committed', async () => {
    const name = `Renamed ${randomUUID()}`
    const next = vi.fn()

    await db.transaction(async (tx) => {
      await tx.update(users).set({ name }).where(eq(users.id, user.id))
      await afterCommit(() => Promise.reject(new Error('the cache is gone')))
      await afterCommit(next)
    })

    expect(next).toHaveBeenCalledTimes(1)
    expect(await committedName()).toBe(name)
  })
})

describe('what a transaction reads for itself', () => {
  it('is its own lifecycle assignment, and nobody else gets it', async () => {
    const assigned = async () =>
      (await ItemTypeRegistry.getAssignedDefinitionForType('Document'))?.id
    expect(await assigned()).toBe(LIFECYCLE_IDS.document)
    // Past the interval after which the shared copy is read again.
    const later = Date.now() + 60_000
    vi.spyOn(Date, 'now').mockReturnValue(later)

    await expect(
      db.transaction(async (tx) => {
        await tx
          .update(itemTypeConfigs)
          .set({ config: { lifecycleDefinitionId: LIFECYCLE_IDS.part } })
          .where(eq(itemTypeConfigs.itemType, 'Document'))
        expect(await assigned()).toBe(LIFECYCLE_IDS.part)
        throw changedMyMind
      }),
    ).rejects.toBe(changedMyMind)

    expect(await assigned()).toBe(LIFECYCLE_IDS.document)
  })

  describe('is its own lifecycle, edited in place', () => {
    const EDITED = 'Edited by the transaction'
    const nameRead = async () =>
      (await ItemTypeRegistry.getAssignedDefinitionForType('Document'))?.name
    const edit = (tx: TransactionClient) =>
      tx
        .update(lifecycleDefinitions)
        .set({ name: EDITED })
        .where(eq(lifecycleDefinitions.id, LIFECYCLE_IDS.document))

    it('and nobody else gets it', async () => {
      const before = await nameRead()
      expect(before).not.toBe(EDITED)
      ItemTypeRegistry.invalidateLifecycleCache()

      await expect(
        db.transaction(async (tx) => {
          await edit(tx)
          expect(await nameRead()).toBe(EDITED)
          throw changedMyMind
        }),
      ).rejects.toBe(changedMyMind)

      expect(await nameRead()).toBe(before)
    })

    it('though it had read it before the edit', async () => {
      ItemTypeRegistry.invalidateLifecycleCache()

      await expect(
        db.transaction(async (tx) => {
          expect(await nameRead()).not.toBe(EDITED)
          await edit(tx)
          ItemTypeRegistry.invalidateLifecycleCache()
          expect(await nameRead()).toBe(EDITED)
          throw changedMyMind
        }),
      ).rejects.toBe(changedMyMind)
    })
  })

  it('is its own extension switch, and nobody else gets it', async () => {
    const extension = { id: `test.switch-${randomUUID().slice(0, 8)}` }
    resetExtensionEnablementCache()

    await expect(
      db.transaction(async (tx) => {
        await tx
          .insert(settings)
          .values({
            key: EXTENSIONS_DISABLED_SETTING_KEY,
            jsonValue: [extension.id],
            modifiedBy: user.id,
          })
          .onConflictDoUpdate({
            target: settings.key,
            set: { jsonValue: [extension.id] },
          })
        expect(await isExtensionEnabled(extension)).toBe(false)
        throw changedMyMind
      }),
    ).rejects.toBe(changedMyMind)

    expect(await isExtensionEnabled(extension)).toBe(true)
  })
})
