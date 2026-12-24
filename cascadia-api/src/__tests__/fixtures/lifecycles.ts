// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Cascadia PLM LLC

/**
 * Lifecycle & Item-Type Config Fixtures
 *
 * Shared seeding helpers for tests that need the Part lifecycle definition
 * and the Part -> lifecycle link in `item_type_configs`.
 *
 * The seeding helpers are **beforeAll-safe** (idempotent, first-writer-wins on
 * conflict) and MUST NOT be called from `beforeEach` — see the TestDatabase
 * memory note on lock contention inside gate transactions.
 * `overrideItemTypeConfig` is the opposite case, and says why.
 *
 * For ECO / ChangeOrder workflow definitions, keep those inline in the test
 * file — they intentionally vary in state/transition shape per test.
 */

import { eq } from 'drizzle-orm'
import { LIFECYCLE_IDS } from '@cascadia/commons/items/lifecycle-ids'
import type { PostgresJsDatabase } from 'drizzle-orm/postgres-js'
import type * as schema from '@/db/schema'
import { itemTypeConfigs, lifecycleDefinitions, users } from '@/db/schema'
import { PART_LIFECYCLE_DEFINITION } from '@/items/default-lifecycles'
import { ItemTypeRegistry } from '@/items/registry'

type DbSchema = typeof schema
type TestDbInstance = PostgresJsDatabase<DbSchema>

/**
 * Fixed system user ID used for `modifiedBy` foreign key constraints on
 * config rows. Matches the seed script pattern.
 */
export const SYSTEM_USER_ID = '00000000-0000-4000-8000-000000000000'

// The canonical definitions live in `@/items/default-lifecycles` — the
// same data the app seed and the test global-setup use. Re-exported here so
// suites keep their historical import path.
export { PART_LIFECYCLE_DEFINITION }

/**
 * Insert the fixed system user if not already present.
 * Idempotent via `onConflictDoNothing` — safe across parallel test files.
 */
export async function seedSystemUser(db: TestDbInstance): Promise<void> {
  await db
    .insert(users)
    .values({
      id: SYSTEM_USER_ID,
      email: 'system@test.local',
      name: 'System User',
      passwordHash: 'not-used',
      active: true,
    })
    .onConflictDoNothing()
}

/**
 * Seed the Part lifecycle definition under the well-known `LIFECYCLE_IDS.part`
 * UUID. First-writer-wins across parallel test files; subsequent inserts no-op.
 */
export async function seedPartLifecycle(db: TestDbInstance): Promise<void> {
  await db
    .insert(lifecycleDefinitions)
    .values({
      id: LIFECYCLE_IDS.part,
      name: 'Part - Test Lifecycle',
      version: 1,
      workflowType: 'strict',
      definition: PART_LIFECYCLE_DEFINITION,
      isActive: true,
      // Raw inserts must state the truth: without this, a fresh database
      // gets the column's DEFAULT 'Free' lie
      lifecycleType: 'Driven',
    })
    .onConflictDoNothing()

  // Normalize the drivers allow-list to permissive regardless of who wrote
  // the row: `npm run db:seed` sets drivers to the two *seeded* CO workflow
  // IDs, which would block every test-local Driving workflow now that
  // WI-4.4 enforces the list — and only on databases that were seeded,
  // the exact environment split the fresh-DB rule exists to prevent.
  // Suites that test the allow-list itself own their rows (see
  // LifecycleService.test.ts) and never rely on this shared one.
  await db
    .update(lifecycleDefinitions)
    .set({ drivers: [] })
    .where(eq(lifecycleDefinitions.id, LIFECYCLE_IDS.part))
  // Definitions written straight to the table bypass LifecycleDefinitionService, which is
  // where the lifecycle memo is normally dropped
  ItemTypeRegistry.invalidateLifecycleCache()
}

/**
 * Link the Part item type to the Part lifecycle via `item_type_configs`.
 * Uses `onConflictDoUpdate` to override any pre-existing app seed data so
 * tests see the canonical test lifecycle regardless of what the base seed
 * inserted.
 */
export async function seedPartItemTypeConfig(
  db: TestDbInstance,
  systemUserId: string = SYSTEM_USER_ID,
): Promise<void> {
  const config = { lifecycleDefinitionId: LIFECYCLE_IDS.part }
  await db
    .insert(itemTypeConfigs)
    .values({
      itemType: 'Part',
      config,
      modifiedBy: systemUserId,
    })
    .onConflictDoUpdate({
      target: itemTypeConfigs.itemType,
      set: { config, modifiedBy: systemUserId },
    })
}

/**
 * Point an item type at a lifecycle for the duration of a test.
 *
 * `item_type_configs` holds **one row per item type for the whole instance**,
 * so an override is not scoped to the suite that wrote it: written in
 * `beforeAll` it is outside the per-test gate transaction, and it outlives the
 * run. Six suites did exactly that and never wrote the row back, so a test
 * database carried, say, Task-linked-to-Driven from whichever suite last
 * touched it — and the next run's expectations depended on file order.
 *
 * Call it in `beforeEach`, right after `beginTransaction()`. The rollback is
 * the undo then, for an interrupted run too, and two suites overriding the same
 * type take turns on the row. Only the row: `ItemTypeRegistry` keeps what this
 * loaded, so a later block of the same file that wants the default back reloads
 * it.
 *
 * The returned `restore()` puts the original row back, or deletes the row if
 * there was none, and reloads the registry either way. Committing the override
 * and calling that in `afterAll`, *before* `testDb.teardown()`, is for an item
 * type no other suite has: a run that is stopped never gets there.
 */
export async function overrideItemTypeConfig(
  db: TestDbInstance,
  itemType: string,
  config: Record<string, unknown>,
  systemUserId: string = SYSTEM_USER_ID,
): Promise<() => Promise<void>> {
  const [previous] = await db
    .select()
    .from(itemTypeConfigs)
    .where(eq(itemTypeConfigs.itemType, itemType))
    .limit(1)

  await db
    .insert(itemTypeConfigs)
    .values({ itemType, config, modifiedBy: systemUserId })
    .onConflictDoUpdate({
      target: itemTypeConfigs.itemType,
      set: { config, modifiedBy: systemUserId },
    })
  await ItemTypeRegistry.reload()

  return async () => {
    if (previous) {
      await db
        .update(itemTypeConfigs)
        .set({
          config: previous.config,
          modifiedBy: previous.modifiedBy,
        })
        .where(eq(itemTypeConfigs.itemType, itemType))
    } else {
      await db
        .delete(itemTypeConfigs)
        .where(eq(itemTypeConfigs.itemType, itemType))
    }
    await ItemTypeRegistry.reload()
  }
}

/**
 * Convenience: seed system user + Part lifecycle + Part item-type link in one
 * call. Most tests only need this bundle; more complex tests (ECO/ChangeOrder
 * workflow) should keep their workflow-specific seeding inline.
 */
export async function seedStandardPartLifecycle(
  db: TestDbInstance,
): Promise<void> {
  await seedSystemUser(db)
  await seedPartLifecycle(db)
  await seedPartItemTypeConfig(db)
}
