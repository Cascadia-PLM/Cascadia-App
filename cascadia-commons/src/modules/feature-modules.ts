// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Cascadia PLM LLC

/**
 * Feature modules: the parts of the application a deployment may switch off.
 *
 * Core PLM — programs, designs, parts, documents, files, software, change
 * orders, issues, tasks — is always on. A feature module is a group of item
 * types and the surfaces built on them that an install can do without:
 * manufacturing execution, requirements and their verification, and system
 * architecture.
 *
 * **Off means hidden, not removed.** The code ships, the tables exist and are
 * migrated like any other, and data created while a module was on stays where
 * it is. Switching it off takes the module's API away (see the server's gate),
 * its navigation, its routes and its tabs on core screens; switching it back
 * on returns all of it, data included. That is deliberately a smaller promise
 * than a separately installable package, and it is the one that lets the
 * schema stay a single migration history.
 *
 * This file is the one declaration both sides read: the server to decide what
 * to answer, the browser to decide what to offer. It names URL shapes rather
 * than importing routers because commons can import neither side.
 *
 * **Core declares none.** A *module package* (`cascadia-manufacturing`,
 * `cascadia-requirements`, `cascadia-system-architecture`) calls
 * `defineFeatureModule()` from its own definitions file, and core never names
 * it: its id reaches `FeatureModuleId` by declaration merging on
 * `PackageFeatureModules`, which a core package's type-check does not see.
 * The core list below is kept, empty, for a feature that is switchable
 * before it has been carved out.
 */

/** The modules core still declares itself. */
const CORE_FEATURE_MODULE_IDS = [] as const

/**
 * Ids of the feature modules that module packages define. Empty here; a
 * package adds its own:
 *
 *   declare module '@cascadia/commons/modules/feature-modules' {
 *     interface PackageFeatureModules { 'system-architecture': true }
 *   }
 */

export interface PackageFeatureModules {}

export type FeatureModuleId =
  (typeof CORE_FEATURE_MODULE_IDS)[number] | keyof PackageFeatureModules

export interface FeatureModuleDef {
  id: FeatureModuleId
  label: string
  description: string
  /**
   * Item types the module owns, by registered name. Stated here rather than
   * on each item definition so this file stays import-free and is the single
   * place that says what a module is.
   */
  itemTypes: ReadonlyArray<string>
  /**
   * Design types the module owns. An item of a core type that lives in such
   * a design is the module's too — the Parts of a Manufacturing design are
   * Manufacturing's, although each is a Part — and is hidden with it.
   */
  designTypes?: ReadonlyArray<string>
  /**
   * Whole API resources, as path prefixes under `/api/v1`. A prefix matches
   * itself and anything beneath it, on a segment boundary.
   */
  apiPrefixes: ReadonlyArray<string>
  /**
   * Module endpoints that live under a core resource — the requirements
   * matrix under `/designs/:id`, say. Matched against the path below
   * `/api/v1`. These exist because the endpoints have not moved into module
   * route files yet; each one that does becomes a prefix above.
   */
  apiPatterns: ReadonlyArray<RegExp>
  /** Client route prefixes the module owns, matched on a segment boundary. */
  webPrefixes: ReadonlyArray<string>
  /** Prefixes of the domain event types the module emits. */
  eventTypePrefixes: ReadonlyArray<string>
  /** Digital-thread lanes that hold only this module's items. */
  threadDomains: ReadonlyArray<string>
  /**
   * Modules this one cannot run without. System architecture allocates
   * requirements to elements, so it needs the requirements module; a
   * configuration that switches a required module off and leaves the
   * dependent on is refused at start (see `moduleDependencyViolations`).
   */
  requires: ReadonlyArray<FeatureModuleId>
}

const CORE_FEATURE_MODULES: Array<FeatureModuleDef> = []

/** Every declared module, by id, in declaration order. */
const MODULES = new Map<string, FeatureModuleDef>(
  CORE_FEATURE_MODULES.map((mod) => [mod.id, mod]),
)

/**
 * Declare a module package's feature module. Called from the package's
 * definitions file, which every entry point loads before anything else, so
 * the module is known before the disabled-list is read against it.
 * Declaring the same id again replaces the entry.
 */
export function defineFeatureModule(def: FeatureModuleDef): void {
  MODULES.set(def.id, def)
}

/** Every declared module, in declaration order. */
export function featureModules(): Array<FeatureModuleDef> {
  return [...MODULES.values()]
}

/** A declared module's definition. Throws on an id nothing declared. */
export function featureModule(id: FeatureModuleId): FeatureModuleDef {
  const def = MODULES.get(id)
  if (!def) throw new Error(`Feature module "${id}" is not declared.`)
  return def
}

/** The ids of every declared module, in declaration order. */
export function featureModuleIds(): Array<FeatureModuleId> {
  return featureModules().map((mod) => mod.id)
}

export function isFeatureModuleId(value: string): value is FeatureModuleId {
  return MODULES.has(value)
}

function underPrefix(path: string, prefix: string): boolean {
  return path === prefix || path.startsWith(`${prefix}/`)
}

/**
 * A found module's id, or null when nothing was found. One helper rather than
 * `?.id ?? null` at each lookup: in core's own program no module is declared,
 * `FeatureModuleId` is `never` there, and each such fallback would read as
 * dead code.
 */
function idOf(mod: FeatureModuleDef | undefined): FeatureModuleId | null {
  return mod ? mod.id : null
}

/** The module that owns a design type, or null for a core one. */
export function moduleOfDesignType(designType: string): FeatureModuleId | null {
  return idOf(featureModules().find((m) => m.designTypes?.includes(designType)))
}

/** The module that owns an item type, or null for a core type. */
export function moduleOfItemType(itemType: string): FeatureModuleId | null {
  return idOf(featureModules().find((m) => m.itemTypes.includes(itemType)))
}

const API_ROOT = '/api/v1'

/**
 * Every module an API path needs, in declaration order; empty when core owns
 * it (or when the path is outside `/api/v1` altogether).
 *
 * Usually one. An endpoint where two modules meet — requirement evidence on a
 * physical part — names both, and is refused unless both are on.
 */
export function modulesOfApiPath(pathname: string): Array<FeatureModuleId> {
  return ownersOfApiPath(pathname).map((mod) => mod.id)
}

function ownersOfApiPath(pathname: string): Array<FeatureModuleDef> {
  if (!underPrefix(pathname, API_ROOT)) return []
  const path = pathname.slice(API_ROOT.length)
  return featureModules().filter(
    (mod) =>
      mod.apiPrefixes.some((prefix) => underPrefix(path, prefix)) ||
      mod.apiPatterns.some((pattern) => pattern.test(path)),
  )
}

/**
 * The module that owns an API path, or null when core does. Where a path needs
 * two modules this is the first; a gate must ask `modulesOfApiPath`.
 */
export function moduleOfApiPath(pathname: string): FeatureModuleId | null {
  return idOf(ownersOfApiPath(pathname)[0])
}

/** The module a digital-thread lane belongs to, or null for core's. */
export function moduleOfThreadDomain(domain: string): FeatureModuleId | null {
  return idOf(featureModules().find((m) => m.threadDomains.includes(domain)))
}

/** The module that emits a domain event type, or null when core does. */
export function moduleOfEventType(eventType: string): FeatureModuleId | null {
  return idOf(
    featureModules().find((m) =>
      m.eventTypePrefixes.some((prefix) => eventType.startsWith(prefix)),
    ),
  )
}

/** The module that owns a client route, or null when core does. */
export function moduleOfWebPath(pathname: string): FeatureModuleId | null {
  return idOf(
    featureModules().find((m) =>
      m.webPrefixes.some((prefix) => underPrefix(pathname, prefix)),
    ),
  )
}

/**
 * Read a `CASCADIA_DISABLED_MODULES`-style list: comma-separated module ids,
 * whitespace and case forgiven.
 *
 * Unknown names are returned rather than dropped so the caller can refuse to
 * start on them. A typo here must not read as "nothing disabled": the operator
 * asked for a module to be off, and an install that boots with it on has
 * quietly ignored them.
 */
export function parseDisabledModules(raw: string | undefined): {
  disabled: Array<FeatureModuleId>
  unknown: Array<string>
} {
  const disabled = new Set<FeatureModuleId>()
  const unknown: Array<string> = []
  for (const part of (raw ?? '').split(',')) {
    const name = part.trim().toLowerCase()
    if (!name) continue
    if (isFeatureModuleId(name)) disabled.add(name)
    else unknown.push(name)
  }
  return { disabled: [...disabled], unknown }
}

/**
 * Dependencies a disabled-list breaks: each module left on whose required
 * module is off. Empty for a configuration that can run.
 */
export function moduleDependencyViolations(
  disabled: ReadonlyArray<FeatureModuleId>,
): Array<{ module: FeatureModuleId; requires: FeatureModuleId }> {
  const violations: Array<{
    module: FeatureModuleId
    requires: FeatureModuleId
  }> = []
  for (const mod of featureModules()) {
    if (disabled.includes(mod.id)) continue
    for (const required of mod.requires) {
      if (disabled.includes(required)) {
        violations.push({ module: mod.id, requires: required })
      }
    }
  }
  return violations
}

/** Every module not in `disabled`, in declaration order. */
export function enabledModulesFrom(
  disabled: ReadonlyArray<FeatureModuleId>,
): Array<FeatureModuleId> {
  return featureModuleIds().filter((id) => !disabled.includes(id))
}
