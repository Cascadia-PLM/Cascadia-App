// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Cascadia PLM LLC

/**
 * Every id an item body can carry, walked
 *
 * Security gate. An id a client may write on an item is an id the server later
 * answers from, so each one is either asked about (`registerItemBodyGate`) or
 * stands below with the reason it needs no question. This walks the create and
 * the update schema of every type, with every module registered: a field added
 * tomorrow fails here until somebody has decided which of the two it is.
 *
 * It asks one thing more of the gated ones. The gate passes over a value that
 * is no id, so the schema has to refuse it.
 *
 * Run: npx vitest run cascadia-app/src/integration/item-body-gates.test.ts
 */

import { describe, expect, it } from 'vitest'
import { z } from 'zod'
import { itemUpdateSchemaFor } from '@/api/schemas'
import { itemBodyGatesOf } from '@/auth/item-body-gates'
import { ItemTypeRegistry } from '@/items/registry'

// Import to register item types
import '@/items/registerItemTypes.server'

/** Ids that are not a claim to reach something, and why. */
const ASKED_ELSEWHERE: Record<string, string> = {
  // The routes ask before they write: the design of a new item, and on an
  // update no schema takes one
  designId: 'requireDesignAccess, on every path that creates',
  // Minted or stamped by the server whatever a body says
  id: 'server-assigned',
  masterId: 'server-assigned',
  createdBy: 'server-assigned',
  modifiedBy: 'server-assigned',
  lockedBy: 'server-assigned',
  assignee: 'a person',
  reportedBy: 'a person',
  assignedTo: 'a person',
  approvedBy: 'a person',
  lastExecutedBy: 'a person',
  // Inside no program
  manufacturerPartId: 'the approved manufacturer list, which all may read',
  // The element’s own, numbered inside it
  ports: 'ids it gives out, not ids it names',
}

/** Refused outright when a client sends one (see each type's `check`). */
const REFUSED: Record<string, Array<string>> = {
  Software: ['manifestId', 'draftManifestId'],
}

interface Field {
  name: string
  /** Every string this field can hold is a uuid by its schema. */
  onlyIds: boolean
}

/** The top-level fields of a schema that hold ids: by format, or by name. */
function idFields(schema: z.ZodType): Array<Field> {
  const { properties = {} } = z.toJSONSchema(schema, {
    io: 'input',
    unrepresentable: 'any',
  }) as { properties?: Record<string, unknown> }

  const strings = (node: unknown): Array<{ format?: string }> => {
    if (typeof node !== 'object' || node === null) return []
    const own = (node as { type?: unknown }).type === 'string' ? [node] : []
    return [...own, ...Object.values(node).flatMap(strings)]
  }

  return Object.entries(properties).flatMap(([name, node]) => {
    const held = strings(node)
    const byFormat = held.some(({ format }) => format === 'uuid')
    if (!byFormat && !/(Id|Ids|usageOf)$/.test(name)) return []
    return [{ name, onlyIds: held.every(({ format }) => format === 'uuid') }]
  })
}

const TYPES = ItemTypeRegistry.getAllTypes().map((config) => ({
  itemType: config.name,
  fields: [
    ...idFields(config.schema as z.ZodType),
    ...idFields(itemUpdateSchemaFor(config.name)),
  ],
}))

const gatedFields = (itemType: string) =>
  itemBodyGatesOf(itemType).flatMap(({ names = {} }) => Object.keys(names))

describe('the ids an item body can carry', () => {
  it('walks the types of core and of every module', () => {
    const walked = TYPES.map(({ itemType }) => itemType)
    expect(walked).toEqual(
      expect.arrayContaining([
        'Issue',
        'WorkOrder',
        'Requirement',
        'SystemElement',
      ]),
    )
    expect(walked).toHaveLength(15)
  })

  it.each(TYPES)('$itemType: each has an answer', ({ itemType, fields }) => {
    const answered = new Set([
      ...gatedFields(itemType),
      ...(REFUSED[itemType] ?? []),
      ...Object.keys(ASKED_ELSEWHERE),
      'usageOf',
    ])
    const open = fields.map(({ name }) => name)

    expect(open.filter((name) => !answered.has(name))).toEqual([])
  })

  it.each(TYPES)(
    '$itemType: a gated one holds an id or nothing',
    ({ itemType, fields }) => {
      const gated = new Set([...gatedFields(itemType), 'usageOf'])
      const loose = fields.filter(
        ({ name, onlyIds }) => gated.has(name) && !onlyIds,
      )

      expect(loose).toEqual([])
    },
  )

  it('no gate asks about a field its type does not have', () => {
    const unknown = TYPES.flatMap(({ itemType, fields }) => {
      const has = new Set(fields.map(({ name }) => name))
      return gatedFields(itemType)
        .filter((name) => !has.has(name))
        .map((name) => `${itemType}.${name}`)
    })

    expect(unknown).toEqual([])
  })
})
