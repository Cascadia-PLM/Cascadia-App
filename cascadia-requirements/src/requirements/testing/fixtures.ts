// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Cascadia PLM LLC

/**
 * Item fixtures for Requirement rows — the counterpart of core's
 * `insertTestPart`, for suites that need a requirement in the database
 * without going through the service.
 */

import type { PostgresJsDatabase } from 'drizzle-orm/postgres-js'
import type * as schema from '@/db/schema'
import type {
  CreateBaseItemInput,
  TestBaseItem,
} from '@/__tests__/fixtures/items'
import { createBaseItem } from '@/__tests__/fixtures/items'
import { items } from '@/db/schema'
import { requirements } from '@/db/schema/requirements'
import { takeFirst } from '@/db/take-first'

type TestDbInstance = PostgresJsDatabase<typeof schema>

export interface TestRequirement {
  itemId: string
  description: string | null
  type: string | null
  priority: string | null
  acceptanceCriteria: string | null
  source: string | null
  category: string | null
}

export interface CreateRequirementInput extends CreateBaseItemInput {
  description?: string
  type?: string
  priority?: 'low' | 'medium' | 'high' | 'critical'
  status?: string
  acceptanceCriteria?: string
  source?: string
  category?: string
}

/**
 * Create test requirement data
 */
export function createTestRequirement(
  designId: string | null,
  userId: string,
  overrides: CreateRequirementInput = {},
): { item: TestBaseItem; requirement: TestRequirement } {
  const item = createBaseItem('Requirement', designId, userId, overrides)

  return {
    item,
    requirement: {
      itemId: item.id,
      description: overrides.description ?? 'Test requirement description',
      type: overrides.type ?? 'Functional',
      priority: overrides.priority ?? 'medium',
      acceptanceCriteria: overrides.acceptanceCriteria ?? null,
      source: overrides.source ?? null,
      category: overrides.category ?? null,
    },
  }
}

/**
 * Insert test requirement into database
 */
export async function insertTestRequirement(
  db: TestDbInstance,
  designId: string | null,
  userId: string,
  overrides: CreateRequirementInput = {},
): Promise<{ item: TestBaseItem; requirement: TestRequirement }> {
  const { item: itemData, requirement: reqData } = createTestRequirement(
    designId,
    userId,
    overrides,
  )

  const insertedItem = takeFirst(
    await db
      .insert(items)
      .values({
        id: itemData.id,
        masterId: itemData.masterId,
        itemNumber: itemData.itemNumber,
        revision: itemData.revision,
        itemType: itemData.itemType,
        name: itemData.name,
        state: itemData.state,
        isCurrent: itemData.isCurrent,
        createdBy: itemData.createdBy,
        modifiedBy: itemData.modifiedBy,
        designId: itemData.designId,
      })
      .returning(),
  )

  const insertedReq = takeFirst(
    await db
      .insert(requirements)
      .values({
        itemId: insertedItem.id,
        description: reqData.description,
        type: reqData.type,
        priority: reqData.priority,
        acceptanceCriteria: reqData.acceptanceCriteria,
        source: reqData.source,
        category: reqData.category,
      })
      .returning(),
  )

  return {
    item: {
      ...insertedItem,
      createdAt: insertedItem.createdAt,
      modifiedAt: insertedItem.modifiedAt,
      lockedAt: insertedItem.lockedAt,
    },
    requirement: insertedReq,
  }
}
