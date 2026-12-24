// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Cascadia PLM LLC

import { eq, inArray } from 'drizzle-orm'
import type { StepContentBlock } from '@/db/schema/manufacturing'
import { openableItems } from '@/auth/access'
import { db } from '@/db'
import { items, parts } from '@/db/schema'
import { workInstructionSteps } from '@/db/schema/manufacturing'

interface ResolvedValue {
  value: string | null
  available: boolean
}

// Typed columns from the parts table that can be resolved
const PART_TYPED_ATTRIBUTES = [
  'description',
  'partType',
  'material',
  'weight',
  'weightUnit',
  'cost',
  'costCurrency',
  'leadTimeDays',
] as const

// Item-level attributes that can be resolved
const ITEM_ATTRIBUTES = ['name', 'itemNumber', 'revision', 'state'] as const

/**
 * Render one `items.attributes` value as a parametric substitution, or refuse.
 *
 * That column is a JSON document, so a value can be an object or an array —
 * and a parametric block substitutes its value into work-instruction prose,
 * where a nested structure has no sensible rendering. `String(val)` gave those
 * `[object Object]`, and before the column's contract was widened they arrived
 * pre-`JSON.stringify`-ed by their writer, so the picker offered machine
 * metadata like a catalog snapshot as a selectable attribute whose value was a
 * blob of JSON text. Scalars render; structure is not resolvable.
 */
function renderAttributeValue(
  val: unknown,
): { resolvable: true; value: string | null } | { resolvable: false } {
  if (val === null || val === undefined)
    return { resolvable: true, value: null }
  if (
    typeof val === 'string' ||
    typeof val === 'number' ||
    typeof val === 'boolean'
  ) {
    return { resolvable: true, value: String(val) }
  }
  return { resolvable: false }
}

/**
 * A block names a part by its id, and whoever wrote the step is not whoever
 * reads it. A part the reader cannot open is therefore `available: false`,
 * the answer for a part that is not there, wherever the step is stored: a
 * template, a traveler line's snapshot, a copy inherited into an MBOM.
 */
export class ParametricResolutionService {
  /**
   * Resolve a single parametric block value
   */
  static async resolveParametricBlock(
    userId: string,
    partId: string,
    attributePath: string,
  ): Promise<ResolvedValue> {
    const result = await db
      .select({
        item: items,
        part: parts,
      })
      .from(items)
      .leftJoin(parts, eq(parts.itemId, items.id))
      .where(eq(items.id, partId))
      .limit(1)

    if (result.length === 0 || !result[0]) {
      return { value: null, available: false }
    }

    const { item, part } = result[0]
    if (!(await openableItems(userId, [item])).has(item.id)) {
      return { value: null, available: false }
    }

    return this.extractValue(item, part, attributePath)
  }

  /**
   * Resolve all parametric blocks in a work instruction's steps.
   * Batches part queries for efficiency.
   */
  static async resolveAllSteps(
    userId: string,
    wiId: string,
  ): Promise<Record<string, ResolvedValue>> {
    const steps = await db
      .select()
      .from(workInstructionSteps)
      .where(eq(workInstructionSteps.workInstructionId, wiId))

    return this.resolveSteps(userId, steps)
  }

  /**
   * Resolve parametric blocks across any step-shaped content — used for
   * traveler line snapshots as well as live template steps. Values are
   * always resolved against the parts' CURRENT state; the snapshot
   * freezes the procedure, not the engineering data it points at.
   */
  static async resolveSteps(
    userId: string,
    steps: Array<{ content: unknown }>,
  ): Promise<Record<string, ResolvedValue>> {
    // Collect all unique partId + attributePath pairs
    const partIds = new Set<string>()
    const resolutionKeys: Array<{ partId: string; attributePath: string }> = []

    for (const step of steps) {
      const content = step.content as {
        blocks?: Array<StepContentBlock>
      } | null
      if (!content?.blocks) continue

      for (const block of content.blocks) {
        if (
          block.type === 'parametric' &&
          block.partId &&
          block.attributePath
        ) {
          partIds.add(block.partId)
          resolutionKeys.push({
            partId: block.partId,
            attributePath: block.attributePath,
          })
        }
      }
    }

    if (partIds.size === 0) {
      return {}
    }

    // Batch query all needed parts
    const partResults = await db
      .select({
        item: items,
        part: parts,
      })
      .from(items)
      .leftJoin(parts, eq(parts.itemId, items.id))
      .where(inArray(items.id, Array.from(partIds)))

    // Build lookup map
    const partMap = new Map<
      string,
      {
        item: (typeof partResults)[0]['item']
        part: (typeof partResults)[0]['part']
      }
    >()
    const openable = await openableItems(
      userId,
      partResults.map((row) => row.item),
    )
    for (const row of partResults) {
      if (openable.has(row.item.id)) partMap.set(row.item.id, row)
    }

    // Resolve each key
    const resolved: Record<string, ResolvedValue> = {}
    for (const { partId, attributePath } of resolutionKeys) {
      const key = `${partId}.${attributePath}`
      if (resolved[key]) continue // Already resolved

      const data = partMap.get(partId)
      if (!data) {
        resolved[key] = { value: null, available: false }
        continue
      }

      resolved[key] = this.extractValue(data.item, data.part, attributePath)
    }

    return resolved
  }

  /**
   * Get all resolvable attributes for a given part
   */
  static async getResolvableAttributes(
    partId: string,
  ): Promise<Array<{ path: string; label: string; value: string | null }>> {
    const result = await db
      .select({
        item: items,
        part: parts,
      })
      .from(items)
      .leftJoin(parts, eq(parts.itemId, items.id))
      .where(eq(items.id, partId))
      .limit(1)

    if (result.length === 0 || !result[0]) {
      return []
    }

    const { item, part } = result[0]
    const attributes: Array<{
      path: string
      label: string
      value: string | null
    }> = []

    // Item-level attributes
    for (const attr of ITEM_ATTRIBUTES) {
      const val = item[attr]
      attributes.push({
        path: attr,
        label: this.formatLabel(attr),
        value: val != null ? String(val) : null,
      })
    }

    // Part typed columns
    if (part) {
      for (const attr of PART_TYPED_ATTRIBUTES) {
        const val = part[attr]
        attributes.push({
          path: attr,
          label: this.formatLabel(attr),
          value: val != null ? String(val) : null,
        })
      }
    }

    // Dynamic JSONB attributes — scalars only; see renderAttributeValue.
    const jsonAttrs = item.attributes ?? {}
    for (const [key, val] of Object.entries(jsonAttrs)) {
      const rendered = renderAttributeValue(val)
      if (!rendered.resolvable) continue
      attributes.push({
        path: `attributes.${key}`,
        label: this.formatLabel(key),
        value: rendered.value,
      })
    }

    return attributes
  }

  private static extractValue(
    item: Record<string, unknown>,
    part: Record<string, unknown> | null,
    attributePath: string,
  ): ResolvedValue {
    // Check item-level attributes first
    if ((ITEM_ATTRIBUTES as ReadonlyArray<string>).includes(attributePath)) {
      const val = item[attributePath]
      return {
        value: val != null ? String(val) : null,
        available: true,
      }
    }

    // Check part typed columns
    if (
      (PART_TYPED_ATTRIBUTES as ReadonlyArray<string>).includes(attributePath)
    ) {
      if (!part) {
        return { value: null, available: true }
      }
      const val = part[attributePath]
      return {
        value: val != null ? String(val) : null,
        available: true,
      }
    }

    // Check JSONB attributes (path like "attributes.tensileStrength").
    // A structured value reports unavailable rather than null: the block
    // points at something real that simply has no textual rendering, which is
    // the same signal the UI already shows for a path the part does not carry.
    if (attributePath.startsWith('attributes.')) {
      const jsonKey = attributePath.slice('attributes.'.length)
      const attrs = (item.attributes ?? {}) as Record<string, unknown>
      const rendered = renderAttributeValue(attrs[jsonKey])
      return rendered.resolvable
        ? { value: rendered.value, available: true }
        : { value: null, available: false }
    }

    return { value: null, available: false }
  }

  private static formatLabel(key: string): string {
    // Convert camelCase to Title Case
    return key
      .replace(/([A-Z])/g, ' $1')
      .replace(/^./, (s) => s.toUpperCase())
      .trim()
  }
}
