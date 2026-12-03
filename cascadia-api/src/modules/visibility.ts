// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Cascadia PLM LLC

import { and, eq, inArray, isNull, not, notInArray, or } from 'drizzle-orm'
import {
  assertItemTypeEnabled,
  assertModuleEnabled,
  disabledItemTypes,
  isModuleEnabled,
} from './enablement'
import type { SQL } from 'drizzle-orm'
import { db } from '@/db'
import { designs, items } from '@/db/schema'

/**
 * What a switched-off feature module hides from listings, as SQL.
 *
 * Two kinds of row belong to a module without being of one of its item types,
 * and both have to be drawn here or every search grows its own copy:
 *
 *  - an item whose *type* the module owns (a Requirement, a Tool);
 *  - an item of a core type that lives in a design the module owns — the
 *    Parts of a Manufacturing design are MES's, although each is a Part.
 *
 * **For presentation only.** Search, lists and graphs push this onto their
 * conditions. Nothing that computes over a design — release, clone, branch
 * protection, conflict detection — may: the rows are still data, and a release
 * that skipped them would corrupt the design they belong to.
 */

/** The design type the MES module owns. */
export const MANUFACTURING_DESIGN_TYPE = 'Manufacturing'

/** Ids of the designs a switched-off module owns, as a subquery. */
function hiddenDesignIds() {
  return db
    .select({ id: designs.id })
    .from(designs)
    .where(eq(designs.designType, MANUFACTURING_DESIGN_TYPE))
}

/**
 * A condition over `items` admitting only rows no switched-off module owns,
 * or `undefined` when every module is on — `and(...)` drops it, so callers can
 * pass it unconditionally.
 */
export function moduleVisibleItemsCondition(): SQL<unknown> | undefined {
  const parts: Array<SQL<unknown> | undefined> = []

  const hiddenTypes = disabledItemTypes()
  if (hiddenTypes.length > 0) {
    parts.push(notInArray(items.itemType, hiddenTypes))
  }

  if (!isModuleEnabled('mes')) {
    parts.push(
      or(isNull(items.designId), notInArray(items.designId, hiddenDesignIds())),
    )
  }

  return parts.length > 0 ? and(...parts) : undefined
}

/**
 * A condition over `designs` admitting only designs no switched-off module
 * owns, or `undefined` when every module is on.
 */
export function moduleVisibleDesignsCondition(): SQL<unknown> | undefined {
  return isModuleEnabled('mes')
    ? undefined
    : notInArray(designs.designType, [MANUFACTURING_DESIGN_TYPE])
}

/**
 * Of the given design ids, those a switched-off module owns. For pruning a
 * graph that was built in memory; empty when every module is on.
 */
export async function moduleHiddenDesignIds(
  designIds: ReadonlyArray<string>,
): Promise<Set<string>> {
  if (isModuleEnabled('mes') || designIds.length === 0) return new Set()
  const rows = await hiddenDesignIds()
  const hidden = new Set(rows.map((row) => row.id))
  return new Set(designIds.filter((id) => hidden.has(id)))
}

/**
 * Of the given item ids, those a switched-off module owns — by type or by the
 * design they live in. For pruning a graph or a relationship list that was
 * built in memory; empty, and no query, when every module is on.
 */
export async function moduleHiddenItemIds(
  itemIds: ReadonlyArray<string>,
): Promise<Set<string>> {
  const visible = moduleVisibleItemsCondition()
  if (!visible || itemIds.length === 0) return new Set()
  const rows = await db
    .select({ id: items.id })
    .from(items)
    .where(and(inArray(items.id, [...new Set(itemIds)]), not(visible)))
  return new Set(rows.map((row) => row.id))
}

/** Whether a design is one a switched-off module owns. */
export async function isModuleHiddenDesign(designId: string): Promise<boolean> {
  return (await moduleHiddenDesignIds([designId])).size > 0
}

/**
 * Refuse, with `FEATURE_DISABLED`, a request that names an item a switched-off
 * module owns. For items a request carries in its body — a change order's
 * affected items, say — which no path gate sees.
 */
export async function assertItemsModuleVisible(
  itemIds: ReadonlyArray<string>,
): Promise<void> {
  const hidden = await moduleHiddenItemIds(itemIds)
  if (hidden.size === 0) return
  const rows = await db
    .select({ itemType: items.itemType })
    .from(items)
    .where(inArray(items.id, [...hidden]))
  // By type first, for the message that names the right module; what is left
  // is a core-typed item in a design MES owns.
  for (const row of rows) assertItemTypeEnabled(row.itemType)
  assertModuleEnabled('mes')
}

/**
 * A map of links without those whose target a switched-off module owns — an
 * allocation to a system element when System Architecture is off, say. For
 * reports that count or list links (the traceability matrix, gap analysis): a
 * link to something the deployment does not show is not one a user can see,
 * follow or act on, so the report leaves it out and the requirement reads as
 * it would to them. The same map back, and no query, when every module is on.
 */
export async function withoutLinksToHiddenItems<T extends { targetId: string }>(
  links: Map<string, Array<T>>,
): Promise<Map<string, Array<T>>> {
  const targetIds = [...links.values()].flatMap((found) =>
    found.map((link) => link.targetId),
  )
  const hidden = await moduleHiddenItemIds(targetIds)
  if (hidden.size === 0) return links
  const kept = new Map<string, Array<T>>()
  for (const [id, found] of links) {
    kept.set(
      id,
      found.filter((link) => !hidden.has(link.targetId)),
    )
  }
  return kept
}
