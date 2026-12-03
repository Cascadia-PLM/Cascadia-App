// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Cascadia PLM LLC

/**
 * How an item type whose reach is *not* its design is authorized.
 *
 * Most item types hang off a design, and `items.designId` bounds them. A type
 * a module package brings may carry no design at all and name its boundary on
 * its own row instead — a program, or the lineage of the part it is an
 * instance of. Left to the design arm such a row passes vacuously: its
 * `designId` is NULL, so nothing is checked and every authenticated caller
 * reaches it.
 *
 * A rule is the two halves of one boundary, and they must be registered
 * together because they must not drift: `require` is the by-id gate
 * (`requireItemAccess` in `@/auth/access` dispatches to it), `scope` is the
 * same rule as a predicate over `items` (`accessScopeCondition` in
 * `@/db/filters` ORs it in). One surface admitting what the other refuses is
 * the failure this registry exists to prevent.
 *
 * Core's own self-scoped types (ChangeOrder, Issue) are written out where
 * they are used and are not registered here.
 *
 * Imports types only, so neither the gate nor the predicate can form a cycle
 * through it.
 */

import type { SQL } from 'drizzle-orm'
import type { AccessScope } from '@/db/filters'

export interface ItemAccessRule {
  /**
   * Assert the caller may reach one item of the type: throw
   * `PermissionDeniedError` when they may not, `NotFoundError` when the
   * type's own row is missing.
   */
  require: (userId: string, itemId: string) => Promise<void>
  /**
   * The same boundary as a condition over `items`, correlated on `items.id`.
   * Must hold on an empty axis too — `inArray(col, [])` compiles to `false` —
   * because it is ORed in for a caller who reaches no design at all.
   */
  scope: (scope: AccessScope) => SQL<unknown>
}

const rules = new Map<string, ItemAccessRule>()

/**
 * Declare how an item type a module package owns is authorized. Called from
 * the package's data-layer registration, so the rule holds on a deployment
 * that switched the module's surface off — the rows are still there.
 * Registering a type again replaces its rule.
 */
export function registerItemAccessRule(
  itemType: string,
  rule: ItemAccessRule,
): void {
  rules.set(itemType, rule)
}

/** The rule registered for an item type, if any. */
export function itemAccessRuleOf(itemType: string): ItemAccessRule | undefined {
  return rules.get(itemType)
}

/** Every registered rule, by item type, in registration order. */
export function itemAccessRules(): Array<[string, ItemAccessRule]> {
  return [...rules.entries()]
}
