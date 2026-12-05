// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Cascadia PLM LLC

/**
 * Query resources belonging to this package, registered into core's
 * invalidation graph — core cannot name a module's resources, so the module
 * adds its own edges, in both directions.
 */

import { registerResourceDependents } from '@/query/invalidation'

declare module '@/query/keys' {
  interface ModuleResources {
    mbom: true
    'physical-parts': true
    tools: true
    'work-instructions': true
    'work-orders': true
  }
}

/** Wire this package's resources into the invalidation graph. */
export function registerManufacturingResources(): void {
  registerResourceDependents({
    // Each of the four item types is also a row in `items`.
    tools: ['items'],
    'work-instructions': ['items'],
    // A work order produces and consumes physical parts, and a physical
    // part's page shows the orders that did.
    'work-orders': ['items', 'physical-parts'],
    'physical-parts': ['items', 'work-orders'],
    // An MBOM is parts and relationships in a Manufacturing design …
    mbom: ['items', 'parts'],
    // … so core's own writes to either restage what is derived from them.
    parts: ['mbom'],
    relationships: ['mbom'],
    // The setup wizard's Tools step creates tools.
    setup: ['tools'],
  })
}
