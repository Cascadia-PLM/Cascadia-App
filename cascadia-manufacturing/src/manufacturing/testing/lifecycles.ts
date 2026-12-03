// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Cascadia PLM LLC

/**
 * Lifecycle fixtures for suites that run a work order — this module's own,
 * and the cross-module suites in `cascadia-app`.
 */

import type { PostgresJsDatabase } from 'drizzle-orm/postgres-js'
import type * as schema from '@/db/schema'
import { SYSTEM_USER_ID, seedSystemUser } from '@/__tests__/fixtures/lifecycles'
import { itemTypeConfigs, lifecycleDefinitions } from '@/db/schema'
import { ItemTypeRegistry } from '@/items/registry'
import { MANUFACTURING_LIFECYCLE_IDS } from '@/manufacturing/definitions'
import { WORK_ORDER_LIFECYCLE_DEFINITION } from '@/manufacturing/lifecycles'

type TestDbInstance = PostgresJsDatabase<typeof schema>

/**
 * Seed the Work Order lifecycle + item-type link. beforeAll-safe like the
 * Part helpers (first-writer-wins on the definition, last-writer-wins on
 * the config link).
 */
export async function seedWorkOrderLifecycle(
  db: TestDbInstance,
  systemUserId: string = SYSTEM_USER_ID,
): Promise<void> {
  await seedSystemUser(db)
  await db
    .insert(lifecycleDefinitions)
    .values({
      id: MANUFACTURING_LIFECYCLE_IDS.workOrder,
      name: 'Work Order - Test Lifecycle',
      version: 1,
      workflowType: 'strict',
      definition: WORK_ORDER_LIFECYCLE_DEFINITION,
      isActive: true,
      lifecycleType: 'Free',
    })
    .onConflictDoNothing()
  const config = {
    lifecycleDefinitionId: MANUFACTURING_LIFECYCLE_IDS.workOrder,
  }
  await db
    .insert(itemTypeConfigs)
    .values({
      itemType: 'WorkOrder',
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
