// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Cascadia PLM LLC

/**
 * Lifecycle fixtures for this module's suites — the counterparts of core's
 * `seedStandardPartLifecycle` and `seedRequirementLifecycle`, for the two
 * item types the module owns. Both are beforeAll-safe, like core's.
 */

import { eq } from 'drizzle-orm'
import type { PostgresJsDatabase } from 'drizzle-orm/postgres-js'
import type * as schema from '@/db/schema'
import { SYSTEM_USER_ID, seedSystemUser } from '@/__tests__/fixtures/lifecycles'
import { itemTypeConfigs, lifecycleDefinitions } from '@/db/schema'
import { ItemTypeRegistry } from '@/items/registry'
import { SYSTEM_ARCHITECTURE_LIFECYCLE_IDS } from '@/system-architecture/definitions'
import {
  INTERFACE_LIFECYCLE_DEFINITION,
  SYSTEM_ELEMENT_LIFECYCLE_DEFINITION,
} from '@/system-architecture/lifecycles'

type TestDbInstance = PostgresJsDatabase<typeof schema>

/**
 * Seed the SystemElement lifecycle + item-type link. beforeAll-safe like the
 * Requirement helper. The definition is the Part one scoped to the type, so
 * an element releases from Draft and revises on a branch as a part does.
 */
export async function seedSystemElementLifecycle(
  db: TestDbInstance,
  systemUserId: string = SYSTEM_USER_ID,
): Promise<void> {
  await seedSystemUser(db)
  await db
    .insert(lifecycleDefinitions)
    .values({
      id: SYSTEM_ARCHITECTURE_LIFECYCLE_IDS.systemElement,
      name: 'System Element - Test Lifecycle',
      version: 1,
      workflowType: 'strict',
      definition: SYSTEM_ELEMENT_LIFECYCLE_DEFINITION,
      isActive: true,
      lifecycleType: 'Driven',
    })
    .onConflictDoNothing()

  await db
    .update(lifecycleDefinitions)
    .set({ drivers: [] })
    .where(
      eq(
        lifecycleDefinitions.id,
        SYSTEM_ARCHITECTURE_LIFECYCLE_IDS.systemElement,
      ),
    )

  const config = {
    lifecycleDefinitionId: SYSTEM_ARCHITECTURE_LIFECYCLE_IDS.systemElement,
  }
  await db
    .insert(itemTypeConfigs)
    .values({
      itemType: 'SystemElement',
      config,
      modifiedBy: systemUserId,
    })
    .onConflictDoUpdate({
      target: itemTypeConfigs.itemType,
      set: { config, modifiedBy: systemUserId },
    })
  ItemTypeRegistry.invalidateLifecycleCache()
}

/**
 * Seed the Interface lifecycle + item-type link. beforeAll-safe like the
 * SystemElement helper, whose definition this is, scoped to the type.
 */
export async function seedInterfaceLifecycle(
  db: TestDbInstance,
  systemUserId: string = SYSTEM_USER_ID,
): Promise<void> {
  await seedSystemUser(db)
  await db
    .insert(lifecycleDefinitions)
    .values({
      id: SYSTEM_ARCHITECTURE_LIFECYCLE_IDS.interface,
      name: 'Interface - Test Lifecycle',
      version: 1,
      workflowType: 'strict',
      definition: INTERFACE_LIFECYCLE_DEFINITION,
      isActive: true,
      lifecycleType: 'Driven',
    })
    .onConflictDoNothing()

  await db
    .update(lifecycleDefinitions)
    .set({ drivers: [] })
    .where(
      eq(lifecycleDefinitions.id, SYSTEM_ARCHITECTURE_LIFECYCLE_IDS.interface),
    )

  const config = {
    lifecycleDefinitionId: SYSTEM_ARCHITECTURE_LIFECYCLE_IDS.interface,
  }
  await db
    .insert(itemTypeConfigs)
    .values({
      itemType: 'Interface',
      config,
      modifiedBy: systemUserId,
    })
    .onConflictDoUpdate({
      target: itemTypeConfigs.itemType,
      set: { config, modifiedBy: systemUserId },
    })
  ItemTypeRegistry.invalidateLifecycleCache()
}
