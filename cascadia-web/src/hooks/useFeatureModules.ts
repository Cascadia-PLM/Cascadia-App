// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Cascadia PLM LLC

import { useMemo } from 'react'
import { useQuery } from '@tanstack/react-query'
import { ITEM_TYPE_DEFINITIONS } from '@cascadia/commons/items/item-type-definitions'
import {
  FEATURE_MODULE_IDS,
  moduleOfItemType,
  moduleOfThreadDomain,
} from '@cascadia/commons/modules/feature-modules'
import type { FeatureModuleId } from '@cascadia/commons/modules/feature-modules'
import { authSessionQuery } from '@/query'

/**
 * Which feature modules this deployment runs.
 *
 * Read from the session the root route already fetched, so it costs no
 * request. **Presentation only** — it decides which links, routes and tabs to
 * offer; the API refuses a switched-off module's endpoints by itself.
 *
 * A session that says nothing about modules means all of them: that is what a
 * server older than this field answers, and it is the right reading while the
 * session is still loading — on the default install, where everything is on,
 * hiding a section only to show it a moment later is the worse flicker.
 */
export function useFeatureModules(): ReadonlySet<FeatureModuleId> {
  const { data } = useQuery(authSessionQuery())
  // Keyed on the cached array, so the set is stable between renders and safe
  // to name in a dependency list.
  const modules = data?.modules
  return useMemo(() => new Set(modules ?? FEATURE_MODULE_IDS), [modules])
}

/** Whether one feature module is on. See `useFeatureModules`. */
export function useModuleEnabled(id: FeatureModuleId): boolean {
  const { data } = useQuery(authSessionQuery())
  return data?.modules ? data.modules.includes(id) : true
}

/**
 * Narrow a list of item-type options to the types this deployment can open.
 *
 * For pickers and filters: offering a type whose module is switched off leads
 * only to a refusal from the API.
 */
export function useEnabledItemTypeOptions<T extends { value: string }>(
  options: ReadonlyArray<T>,
): Array<T> {
  const enabled = useFeatureModules()
  return useMemo(
    () =>
      options.filter((option) => {
        const owner = moduleOfItemType(option.value)
        return owner === null || enabled.has(owner)
      }),
    [options, enabled],
  )
}

/**
 * The permission resource each feature module's item types are held against.
 * A resource shared with a core type would not belong here; none is today.
 */
const RESOURCE_MODULE = new Map<string, FeatureModuleId>()
for (const def of Object.values(ITEM_TYPE_DEFINITIONS)) {
  const owner = moduleOfItemType(def.name)
  if (owner) RESOURCE_MODULE.set(def.resource, owner)
}

/**
 * A predicate over permission resources: false for one that only gates a
 * switched-off module. For the screens that list resources — role permissions,
 * API-key scopes — where a row for a module the deployment does not run is
 * noise at best and a scope nobody can use at worst. The stored grants are
 * untouched.
 */
export function useResourceEnabled(): (resource: string) => boolean {
  const enabled = useFeatureModules()
  return useMemo(
    () => (resource: string) => {
      const owner = RESOURCE_MODULE.get(resource)
      return owner === undefined || enabled.has(owner)
    },
    [enabled],
  )
}

/**
 * A predicate over item-type names: false for a type a switched-off module
 * owns. For filtering anything keyed by type that is not an option list —
 * the relationship types a dialog offers, say.
 */
export function useItemTypeEnabled(): (itemType: string) => boolean {
  const enabled = useFeatureModules()
  return useMemo(
    () => (itemType: string) => {
      const owner = moduleOfItemType(itemType)
      return owner === null || enabled.has(owner)
    },
    [enabled],
  )
}

/**
 * A predicate over digital-thread lanes: false for a lane that only ever
 * holds a switched-off module's items (manufacturing and physical without
 * MES; requirements and validation without Requirements).
 */
export function useThreadDomainEnabled(): (domain: string) => boolean {
  const enabled = useFeatureModules()
  return useMemo(
    () => (domain: string) => {
      const owner = moduleOfThreadDomain(domain)
      return owner === null || enabled.has(owner)
    },
    [enabled],
  )
}
