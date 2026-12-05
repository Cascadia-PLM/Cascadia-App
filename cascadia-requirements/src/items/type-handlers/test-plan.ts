// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Cascadia PLM LLC

import { eq } from 'drizzle-orm'
import { registerTypeHandler } from '@/items/type-handlers/index'
import { db } from '@/db'
import { testPlans } from '@/db/schema/requirements'

registerTypeHandler('TestPlan', {
  table: testPlans,
  filterColumns: {
    scope: testPlans.scope,
    environment: testPlans.environment,
  },
  reportTableNames: ['test_plans', 'testplans'],
  sysml: { definition: 'ActionDefinition', usage: 'ActionUsage' },

  async insert(itemId, data, tx) {
    const run = tx ?? db
    await run.insert(testPlans).values({
      itemId,
      scope: data.scope || null,
      environment: data.environment || null,
      entryCriteria: data.entryCriteria || null,
      exitCriteria: data.exitCriteria || null,
    })
  },

  async get(itemId, tx) {
    const run = tx ?? db
    const [tp] = await run
      .select()
      .from(testPlans)
      .where(eq(testPlans.itemId, itemId))
      .limit(1)
    return tp
  },

  async update(itemId, data, tx) {
    const run = tx ?? db
    const updateData: Record<string, unknown> = {}

    if (data.scope !== undefined) updateData.scope = data.scope || null
    if (data.environment !== undefined)
      updateData.environment = data.environment || null
    if (data.entryCriteria !== undefined)
      updateData.entryCriteria = data.entryCriteria || null
    if (data.exitCriteria !== undefined)
      updateData.exitCriteria = data.exitCriteria || null

    if (Object.keys(updateData).length > 0) {
      await run
        .update(testPlans)
        .set(updateData)
        .where(eq(testPlans.itemId, itemId))
    }
  },
})
