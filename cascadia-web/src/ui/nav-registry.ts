// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Cascadia PLM LLC

import type { LucideIcon } from 'lucide-react'
import type { FeatureModuleId } from '@cascadia/commons/modules/feature-modules'
import type {} from '@/i18n/bundle'

type I18nNamespace = keyof I18nResources & string
type I18nKey<TNamespace extends I18nNamespace> =
  keyof I18nResources[TNamespace] & string

/** A navigation label resolved from an i18next namespace at render time. */
export type NavLabel = {
  [TNamespace in I18nNamespace]: {
    /** i18next namespace registered by a bundle. */
    ns: TNamespace
    key: I18nKey<TNamespace>
  }
}[I18nNamespace]

/** Build a NavLabel; both namespace and key are checked against I18nResources. */
export function navLabel<TNamespace extends I18nNamespace>(
  ns: TNamespace,
  key: I18nKey<TNamespace>,
): NavLabel {
  return { ns, key } as NavLabel
}

/**
 * The sidebar's item groups — PLM, and each module package's — as data.
 *
 * The sidebar used to be one flat list of sixteen hand-written links under a
 * single "Items" heading. It is a registry now for the same reason the slots
 * are: whoever owns a route has to be the one to contribute the way in, since
 * core cannot link to a route it does not have. Core registers its own groups
 * in `components/layout/core-nav.ts`; a module package registers a group, or
 * adds an item to an existing one, from its client composition root.
 *
 * A group tied to a feature module (`module`) is left out entirely when the
 * deployment has that module switched off.
 */
export interface NavItemDef {
  /** Route path. A plain string: a module's routes are not in core's tree. */
  to: string
  label: NavLabel
  icon: LucideIcon
  testId?: string
}

export interface NavGroupDef {
  /** Stable id: the key collapse state is remembered under. */
  id: string
  label: NavLabel
  /** Groups render in ascending order; ties keep registration order. */
  order: number
  /** The feature module this group belongs to, if it is not core's. */
  module?: FeatureModuleId
  items: Array<NavItemDef>
}

const groups = new Map<string, NavGroupDef>()
/** Items contributed to a group, possibly before the group itself exists. */
const extraItems = new Map<string, Array<NavItemDef>>()

/**
 * Declare a group. Throws on a duplicate id: two declarations of one group
 * would silently drop one set of links, and unlike a slot there is no reading
 * under which that is what anyone meant. Add to an existing group with
 * `registerNavItem`.
 */
export function registerNavGroup(group: NavGroupDef): void {
  if (groups.has(group.id)) {
    throw new Error(`Navigation group "${group.id}" is already registered`)
  }
  groups.set(group.id, group)
}

/**
 * Add an item to a group, after the group's own. Order of registration does
 * not matter: an item registered before its group waits for it.
 */
export function registerNavItem(groupId: string, item: NavItemDef): void {
  const existing = extraItems.get(groupId)
  if (existing) existing.push(item)
  else extraItems.set(groupId, [item])
}

/** Every registered group with its contributed items merged in, ordered. */
export function getNavGroups(): Array<NavGroupDef> {
  return [...groups.values()]
    .map((group) => ({
      ...group,
      items: [...group.items, ...(extraItems.get(group.id) ?? [])],
    }))
    .sort((a, b) => a.order - b.order)
}

/** Drop everything. Tests only. */
export function clearNavGroups(): void {
  groups.clear()
  extraItems.clear()
}
