// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Cascadia PLM LLC

/**
 * Query resources belonging to this package, registered into core's
 * invalidation graph — core cannot name a module's resources, so the module
 * adds its own edges.
 */

import { registerResourceDependents } from '@/query/invalidation'

declare module '@/query/keys' {
  interface ModuleResources {
    'system-elements': true
    interfaces: true
    sysml: true
  }
}

/** Wire this package's resources into the invalidation graph. */
export function registerSystemArchitectureResources(): void {
  registerResourceDependents({
    // An element's tree and realizations are edges, and the design page's
    // architecture reads them through `relationships` → `designs`.
    'system-elements': ['items', 'relationships'],
    // An interface is architecture too: its `CONNECTS` edges are read with
    // the elements they join, on the element pages and in the design's
    // architecture, so it restages everything an element write does.
    interfaces: ['items', 'relationships', 'system-elements'],
    // A SysML export reads across every item.
    items: ['sysml'],
  })
}
