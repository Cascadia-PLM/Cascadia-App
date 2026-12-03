// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Cascadia PLM LLC

/**
 * `create_item` advertises only the requirement types the schema accepts
 *
 * A tool enum that disagrees with the schema validating the write is a trap
 * the agent cannot see: the call fails inside ItemService with a bare
 * "Validation failed", so the model retries the same rejected value.
 * `create_item` once offered requirementType Interface/Constraint/Other, all
 * rejected. Core's `mcp.test.ts` pins the fields core's item types take; this
 * pins the one this module contributes through `createToolFields`, and that
 * the contribution reaches the tool at all.
 *
 * Run: npx vitest run cascadia-requirements/src/ai/tools/create-item-fields.requirements.test.ts
 */

import { describe, expect, it } from 'vitest'
import { z } from 'zod'
import { toolRegistry } from '@/ai/tools/registry'
import { requirementTypeSchema } from '@/items/types/requirement'

describe('create_item — fields the Requirements module contributes', () => {
  it('offers requirementType with exactly the values the item schema accepts', () => {
    const createItem = toolRegistry.find((tool) => tool.name === 'create_item')
    expect(createItem).toBeDefined()

    const schema = z.toJSONSchema(createItem!.inputSchema) as {
      properties?: Record<string, { enum?: Array<string> }>
    }

    // The expectation comes from the item type schema, not repeated literals —
    // restating the values here would just relocate the drift.
    expect(schema.properties?.requirementType?.enum).toEqual([
      ...requirementTypeSchema.options,
    ])
    expect(schema.properties?.itemType?.enum).toContain('Requirement')
  })
})
