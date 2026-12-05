// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Cascadia PLM LLC

/**
 * Lifecycle fixtures for suites that put Requirement items through a release
 * — this module's own, and those of any package that builds on it.
 */

import { eq } from 'drizzle-orm'
import type { PostgresJsDatabase } from 'drizzle-orm/postgres-js'
import type * as schema from '@/db/schema'
import { SYSTEM_USER_ID, seedSystemUser } from '@/__tests__/fixtures/lifecycles'
import { itemTypeConfigs, lifecycleDefinitions } from '@/db/schema'
import { ItemTypeRegistry } from '@/items/registry'
import { REQUIREMENTS_LIFECYCLE_IDS } from '@/requirements/definitions'
import { REQUIREMENT_LIFECYCLE_DEFINITION } from '@/requirements/lifecycles'

type TestDbInstance = PostgresJsDatabase<typeof schema>

/**
 * Seed the Requirement lifecycle + item-type link.
 *
 * The Part lifecycle releases from its initial state, so it cannot show what
 * happens to a type whose release starts later: Requirement runs
 * Draft → Proposed → Approved and maps `release` from **Approved**. Suites
 * that care about the difference between "the state an item is created in"
 * and "the state an action maps from" want this one.
 *
 * beforeAll-safe, and normalizes `drivers` for the same reason
 * `seedPartLifecycle` does — a seeded database restricts it to the seeded
 * change-order workflows, which would reject every test-local ECO workflow.
 */
export async function seedRequirementLifecycle(
  db: TestDbInstance,
  systemUserId: string = SYSTEM_USER_ID,
): Promise<void> {
  await seedSystemUser(db)
  await db
    .insert(lifecycleDefinitions)
    .values({
      id: REQUIREMENTS_LIFECYCLE_IDS.requirement,
      name: 'Requirement - Test Lifecycle',
      version: 2,
      workflowType: 'strict',
      definition: REQUIREMENT_LIFECYCLE_DEFINITION,
      isActive: true,
      lifecycleType: 'Driven',
    })
    .onConflictDoNothing()

  await db
    .update(lifecycleDefinitions)
    .set({ drivers: [] })
    .where(eq(lifecycleDefinitions.id, REQUIREMENTS_LIFECYCLE_IDS.requirement))

  const config = {
    lifecycleDefinitionId: REQUIREMENTS_LIFECYCLE_IDS.requirement,
  }
  await db
    .insert(itemTypeConfigs)
    .values({
      itemType: 'Requirement',
      config,
      modifiedBy: systemUserId,
    })
    .onConflictDoUpdate({
      target: itemTypeConfigs.itemType,
      set: { config, modifiedBy: systemUserId },
    })
  // Definitions written straight to the table bypass LifecycleDefinitionService, which is
  // where the lifecycle memo is normally dropped
  ItemTypeRegistry.invalidateLifecycleCache()
}
