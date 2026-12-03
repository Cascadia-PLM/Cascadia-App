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
 * Not to be confused with a *module package* (`cascadia-design-engine`), which
 * is a build-time composition concern — see the root CLAUDE.md, "The extension
 * boundary". A feature module today is core code behind a switch.
 */

export const FEATURE_MODULE_IDS = [
  'mes',
  'requirements',
  'system-architecture',
] as const

export type FeatureModuleId = (typeof FEATURE_MODULE_IDS)[number]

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

export const FEATURE_MODULES: Record<FeatureModuleId, FeatureModuleDef> = {
  mes: {
    id: 'mes',
    label: 'MES',
    description:
      'Manufacturing execution: work instructions, work orders, physical parts, tools and manufacturing BOMs.',
    itemTypes: ['WorkInstruction', 'WorkOrder', 'PhysicalPart', 'Tool'],
    apiPrefixes: [
      '/work-instructions',
      '/work-orders',
      '/physical-parts',
      '/tools',
      '/mbom',
    ],
    apiPatterns: [/^\/parts\/[^/]+\/work-instructions(\/|$)/],
    webPrefixes: [
      '/work-instructions',
      '/work-orders',
      '/physical-parts',
      '/tools',
    ],
    eventTypePrefixes: ['work_order.'],
    threadDomains: ['manufacturing', 'physical'],
    requires: [],
  },
  requirements: {
    id: 'requirements',
    label: 'Requirements',
    description:
      'Requirements and their verification: requirements, test plans, test cases, the traceability matrix and gap analysis.',
    itemTypes: ['Requirement', 'TestPlan', 'TestCase'],
    apiPrefixes: ['/requirements', '/test-plans', '/test-cases'],
    apiPatterns: [
      /^\/designs\/[^/]+\/(gap-analysis|requirements-coverage|rtm|requirements-export|test-coverage|verification-gaps)(\/|$)/,
      /^\/programs\/[^/]+\/requirements-rollup(\/|$)/,
      /^\/items\/[^/]+\/satisfied-requirements(\/|$)/,
      /^\/parts\/[^/]+\/(validate|validating-tests)(\/|$)/,
      // Requirement evidence on a physical part: an MES resource by prefix,
      // and useless without requirements — it needs both modules.
      /^\/physical-parts\/[^/]+\/evidence(\/|$)/,
    ],
    webPrefixes: ['/requirements', '/test-plans', '/test-cases'],
    eventTypePrefixes: ['requirement.', 'test.'],
    threadDomains: ['requirements', 'validation'],
    requires: [],
  },
  'system-architecture': {
    id: 'system-architecture',
    label: 'System Architecture',
    description:
      'Systems engineering: system elements, interfaces, the architecture diagram and SysML exchange.',
    itemTypes: ['SystemElement', 'Interface'],
    apiPrefixes: ['/system-elements', '/interfaces', '/sysml'],
    apiPatterns: [/^\/designs\/[^/]+\/architecture(\/|$)/],
    webPrefixes: ['/system-elements', '/interfaces'],
    eventTypePrefixes: [],
    threadDomains: [],
    requires: ['requirements'],
  },
}

const MODULE_LIST = FEATURE_MODULE_IDS.map((id) => FEATURE_MODULES[id])

export function isFeatureModuleId(value: string): value is FeatureModuleId {
  return (FEATURE_MODULE_IDS as ReadonlyArray<string>).includes(value)
}

function underPrefix(path: string, prefix: string): boolean {
  return path === prefix || path.startsWith(`${prefix}/`)
}

/** The module that owns an item type, or null for a core type. */
export function moduleOfItemType(itemType: string): FeatureModuleId | null {
  return MODULE_LIST.find((m) => m.itemTypes.includes(itemType))?.id ?? null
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
  if (!underPrefix(pathname, API_ROOT)) return []
  const path = pathname.slice(API_ROOT.length)
  return MODULE_LIST.filter(
    (mod) =>
      mod.apiPrefixes.some((prefix) => underPrefix(path, prefix)) ||
      mod.apiPatterns.some((pattern) => pattern.test(path)),
  ).map((mod) => mod.id)
}

/**
 * The module that owns an API path, or null when core does. Where a path needs
 * two modules this is the first; a gate must ask `modulesOfApiPath`.
 */
export function moduleOfApiPath(pathname: string): FeatureModuleId | null {
  return modulesOfApiPath(pathname)[0] ?? null
}

/** The module a digital-thread lane belongs to, or null for core's. */
export function moduleOfThreadDomain(domain: string): FeatureModuleId | null {
  return MODULE_LIST.find((m) => m.threadDomains.includes(domain))?.id ?? null
}

/** The module that emits a domain event type, or null when core does. */
export function moduleOfEventType(eventType: string): FeatureModuleId | null {
  return (
    MODULE_LIST.find((m) =>
      m.eventTypePrefixes.some((prefix) => eventType.startsWith(prefix)),
    )?.id ?? null
  )
}

/** The module that owns a client route, or null when core does. */
export function moduleOfWebPath(pathname: string): FeatureModuleId | null {
  return (
    MODULE_LIST.find((m) =>
      m.webPrefixes.some((prefix) => underPrefix(pathname, prefix)),
    )?.id ?? null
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
  for (const mod of MODULE_LIST) {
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
  return FEATURE_MODULE_IDS.filter((id) => !disabled.includes(id))
}
