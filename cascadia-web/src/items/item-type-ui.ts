// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Cascadia PLM LLC

/**
 * Client-side UI metadata for item types: detail-route paths, icons, and
 * filter options — complete for all 15 registered types.
 *
 * Before this module, every consumer hand-rolled its own partial map
 * (EnterpriseSearchBar, BOM helpers, thread nodes each covered ~5 of 13
 * types and silently misrouted or fell back for the rest). Import from here
 * instead of duplicating.
 */

import {
  AlertTriangle,
  Cable,
  CheckSquare,
  ClipboardCheck,
  ClipboardList,
  Cpu,
  Factory,
  FileText,
  GitBranch,
  ListChecks,
  Network,
  Package,
  Search,
  TestTube2,
  Wrench,
} from 'lucide-react'
import { ITEM_TYPE_DEFINITIONS } from '@cascadia/commons/items/item-type-definitions'
import type { ItemTypeTextRef } from '@cascadia/commons/items/types/base'
import type {} from '@/i18n/bundle'
import './core-item-types.i18n'
import type { LucideIcon } from 'lucide-react'
import { i18n } from '@/i18n'

/**
 * Detail-page base path per item type. Every registered type has a `$id`
 * route, and the path is declared on the definition so a new type cannot be
 * added without one — a type missing from this map was simply unlinkable,
 * and nothing said so.
 */
const ITEM_DETAIL_BASE_PATHS: Record<string, string> = Object.fromEntries(
  Object.values(ITEM_TYPE_DEFINITIONS).map((def) => [def.name, def.detailPath]),
)

/** Detail-page path for an item, or null for an unregistered type. */
export function getItemDetailPath(
  itemType: string,
  itemId: string,
): string | null {
  const base = ITEM_DETAIL_BASE_PATHS[itemType]
  return base ? `${base}/${itemId}` : null
}

/**
 * Detail-route *pattern* (`/parts/$id`) for a type, or null if unregistered.
 * For `<Link to={pattern} params={{ id }}>`; use `getItemDetailPath` when you
 * want the interpolated href instead.
 */
export function getItemDetailRoutePattern(itemType: string): string | null {
  const base = ITEM_DETAIL_BASE_PATHS[itemType]
  return base ? `${base}/$id` : null
}

/** Icon components keyed by the icon *name* the item type definitions carry. */
const ICONS_BY_NAME: Record<string, LucideIcon> = {
  Package,
  FileText,
  ListChecks,
  CheckSquare,
  GitBranch,
  ClipboardList,
  TestTube2,
  AlertTriangle,
  ClipboardCheck,
  Cpu,
  Wrench,
  Factory,
  Network,
  Cable,
}

/** Resolve an icon name from an item type definition to its component. */
export function getItemTypeIconByName(iconName: string): LucideIcon {
  return ICONS_BY_NAME[iconName] ?? Search
}

/** Icon component for an item type. */
export function getItemTypeIcon(itemType: string): LucideIcon {
  const def = ITEM_TYPE_DEFINITIONS[itemType]
  return def ? getItemTypeIconByName(def.icon) : Search
}

function translateItemTypeText(ref: ItemTypeTextRef, plural = false): string {
  const ns = ref.ns as never
  const key = plural ? `${ref.key}_plural` : ref.key
  const translate = i18n.getFixedT(null, ns)
  if (plural && i18n.exists(key as never, { ns })) {
    return String(translate(key as never))
  }
  return String(translate(ref.key as never))
}

/** Singular display label for an item type. */
export function getItemTypeLabel(itemType: string): string {
  const definition = ITEM_TYPE_DEFINITIONS[itemType]
  if (!definition) return itemType
  return translateItemTypeText(definition.label)
}

/** Plural display label for an item type. */
export function getItemTypePluralLabel(itemType: string): string {
  const definition = ITEM_TYPE_DEFINITIONS[itemType]
  if (!definition) return itemType
  return translateItemTypeText(definition.label, true)
}

/** Short display description for an item type. */
export function getItemTypeDescription(itemType: string): string {
  const definition = ITEM_TYPE_DEFINITIONS[itemType]
  if (!definition) return ''
  return translateItemTypeText(definition.description)
}

/**
 * Filter-dropdown options covering every registered item type.
 *
 * Built with the current language at call time: item type definitions are
 * code-owned and read-only (`registerItemTypeDefinition` is how a module
 * package adds one at startup), while their display label is UI metadata.
 */
export function getItemTypeOptions(): Array<{ label: string; value: string }> {
  return Object.values(ITEM_TYPE_DEFINITIONS).map((def) => ({
    label: getItemTypeLabel(def.name),
    value: def.name,
  }))
}

// Lifecycle-state filter options are not built here. They come from the
// lifecycle definitions (`useItemStateOptions` in `@/hooks`), not from
// the code-defined state lists on the item types, which are configuration's
// stale shadow: they offered states no item could hold and missed the ones
// it could.
