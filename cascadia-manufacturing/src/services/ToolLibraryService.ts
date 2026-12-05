// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Cascadia PLM LLC

import { and, eq, ilike, inArray, notInArray, or, sql } from 'drizzle-orm'
import { db } from '@/db'
import { notDeleted } from '@/db/filters'
import { likeContains } from '@/db/like-pattern'
import { items } from '@/db/schema'
import { tools } from '@/db/schema/manufacturing'
import { LifecycleService } from '@/services/LifecycleService'

/**
 * The Tool library as something that plans manufacturing reads it: the
 * tools in service that match a few words, and one tool by id.
 *
 * Shaped for the design engine's Toolset Establishment stage, which declares
 * the interface it asks through; the composition root registers this service
 * as the answer, so neither package imports the other.
 */
export class ToolLibraryService {
  static async search(query: {
    words: Array<string>
    toolType?: string
    toolSubtype?: string
    limit: number
  }) {
    const conditions = [
      eq(items.itemType, 'Tool'),
      eq(items.isCurrent, true),
      notDeleted(),
    ]

    if (query.words.length > 0) {
      conditions.push(
        or(
          ...query.words.flatMap((word) => {
            const pattern = likeContains(word)
            return [
              ilike(items.name, pattern),
              ilike(tools.manufacturer, pattern),
              ilike(tools.model, pattern),
              ilike(tools.toolSubtype, pattern),
              ilike(tools.notes, pattern),
            ]
          }),
        )!,
      )
    }

    if (query.toolType) {
      conditions.push(eq(tools.toolType, query.toolType))
    }
    if (query.toolSubtype) {
      conditions.push(eq(tools.toolSubtype, query.toolSubtype))
    }

    // A design plans around tools that are in service: past their initial
    // state (a Draft tool is not yet real) and short of a final one
    // (retirement removes the capability; a tool in maintenance returns).
    // Excluded in SQL rather than after the row limit — filtering the page
    // instead meant a shop whose most recent tools are retired could be
    // reported as owning almost nothing.
    const [initialStates, finalStates] = await Promise.all([
      LifecycleService.getLifecycleForItemType('Tool').then(
        (lc) => lc?.states.filter((s) => s.isInitial).map((s) => s.id) ?? [],
      ),
      LifecycleService.getFinalStateIds('Tool'),
    ])
    const excluded = [...initialStates, ...finalStates]
    // What the search matched before the in-service filter, kept so a
    // match that is merely not yet in service can be named below.
    const matchConditions = [...conditions]
    if (excluded.length > 0) {
      conditions.push(notInArray(items.state, excluded))
    }

    const [results, countRows] = await Promise.all([
      db
        .select({
          id: items.id,
          itemNumber: items.itemNumber,
          name: items.name,
          state: items.state,
          toolType: tools.toolType,
          toolSubtype: tools.toolSubtype,
          manufacturer: tools.manufacturer,
          model: tools.model,
          capabilities: tools.capabilities,
          location: tools.location,
          notes: tools.notes,
        })
        .from(items)
        .innerJoin(tools, eq(items.id, tools.itemId))
        .where(and(...conditions))
        .limit(query.limit),
      db
        .select({ count: sql<number>`count(*)` })
        .from(items)
        .innerJoin(tools, eq(items.id, tools.itemId))
        .where(and(...conditions)),
    ])

    // `total` counts every match, not the rows returned — the reader needs
    // to know when it is looking at a slice so it can narrow its query
    // rather than conclude the shop owns only what it can see.
    const total = Number(countRows[0]?.count ?? results.length)

    // Nothing in service matched — but a tool entered in the library and
    // never moved out of its initial state would match. Reporting plain
    // "0 results" had the assistant tell a user with a printer in their
    // library that they own none. Name those tools, as not in service, so
    // it can ask about them instead of denying they exist.
    if (total === 0 && initialStates.length > 0) {
      const pending = await db
        .select({
          id: items.id,
          itemNumber: items.itemNumber,
          name: items.name,
          state: items.state,
          toolType: tools.toolType,
          toolSubtype: tools.toolSubtype,
        })
        .from(items)
        .innerJoin(tools, eq(items.id, tools.itemId))
        .where(and(...matchConditions, inArray(items.state, initialStates)))
        .limit(10)
      if (pending.length > 0) {
        return { tools: results, total, notInService: pending }
      }
    }

    return { tools: results, total }
  }

  static async get(toolItemId: string) {
    const [result] = await db
      .select({
        id: items.id,
        itemNumber: items.itemNumber,
        name: items.name,
        toolType: tools.toolType,
        toolSubtype: tools.toolSubtype,
        manufacturer: tools.manufacturer,
        model: tools.model,
        capabilities: tools.capabilities,
      })
      .from(items)
      .innerJoin(tools, eq(items.id, tools.itemId))
      .where(eq(items.id, toolItemId))
      .limit(1)
    return result
  }
}
