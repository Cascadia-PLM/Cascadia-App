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
    requirements: true
    'test-cases': true
    'test-plans': true
  }
}

/** Wire this package's resources into the invalidation graph. */
export function registerRequirementsResources(): void {
  registerResourceDependents({
    requirements: ['items', 'relationships'],
    // A test case's pass/fail rollup is rendered by its parent plan, so a run
    // recorded here restages the plan's view as well.
    'test-cases': ['items', 'requirements', 'test-plans'],
    'test-plans': ['items'],
  })
}
