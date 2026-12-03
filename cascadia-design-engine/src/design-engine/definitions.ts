// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Cascadia PLM LLC

/**
 * What this package declares to core before anything else runs.
 *
 * Shared by the server and the browser, so it imports nothing that reaches a
 * database or a component. Called from
 * `cascadia-app/src/modules.definitions.ts`, which every entry point imports
 * first.
 *
 * The design engine adds no item type: what it writes into PLM it writes
 * through the services of whichever types the deployment has. It is a
 * feature module for a different reason — it cannot do anything without its
 * workers (the CAD generator, the FreeCAD runner, KiCad, firmware and
 * simulation) and an AI provider, and a deployment that runs neither should
 * not offer screens whose jobs would queue forever. The switch covers the
 * whole package, generative CAD on the part page included: both halves wait
 * on the same workers.
 */

import { defineFeatureModule } from '@cascadia/commons/modules/feature-modules'

declare module '@cascadia/commons/modules/feature-modules' {
  interface PackageFeatureModules {
    'design-engine': true
  }
}

/** The id `CASCADIA_DISABLED_MODULES` names to switch this package off. */
export const DESIGN_ENGINE_MODULE = 'design-engine'

let done = false

/** Declare the module to core. Idempotent. */
export function defineDesignEngine(): void {
  if (done) return
  done = true

  defineFeatureModule({
    id: DESIGN_ENGINE_MODULE,
    label: 'Design Engine',
    description:
      'Collaborative AI design sessions and generative CAD. Needs the CAD generator, FreeCAD, KiCad, firmware and simulation workers, and an AI provider.',
    itemTypes: [],
    // No API paths: a deployment without the module never mounts its routes,
    // so there is nothing for the server's gate to refuse.
    apiPrefixes: [],
    apiPatterns: [],
    webPrefixes: ['/designs/collaborative'],
    eventTypePrefixes: [],
    threadDomains: [],
    // It writes requirements and work instructions when the deployment has
    // them and goes without when it does not, so it requires neither.
    requires: [],
  })
}
