// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Cascadia PLM LLC

/**
 * Composition root for the server processes: which modules this app attaches.
 *
 * The module package owns what gets registered; this file only decides that it
 * is registered at all. Core never imports a module — it declares extension
 * points, and this list is the one place that wires modules into them.
 *
 * **Server only.** Everything registered here reaches the database, so this
 * file must never enter the client bundle — importing it from a component
 * would drag `postgres` in behind it.
 */

import './modules.definitions'
import {
  registerCadGeneration,
  registerCadGenerationWorker,
  registerDesignEngine,
} from '@cascadia/design-engine/register.server'
import { MbomService } from '@cascadia/api/services/MbomService'
import {
  registerRequirements,
  registerRequirementsData,
  registerRequirementsWorker,
} from '@cascadia/requirements/register.server'
import { registerMbomMapping } from '@cascadia/requirements/services/mbom-mapping'
import {
  registerSystemArchitecture,
  registerSystemArchitectureData,
} from '@cascadia/system-architecture/register.server'

/** Attach every module to core. Idempotent; each guards itself. */
export function registerModules(): void {
  registerRequirements()
  // Where Requirements meets manufacturing: gap analysis asks for a design's
  // EBOM→MBOM mapping, and MES — still inside core — is what knows it.
  // Joined here because neither may import the other.
  registerMbomMapping((designId, partIds) =>
    MbomService.mappingFor(designId, partIds),
  )
  registerSystemArchitecture()
  registerCadGeneration()
  registerDesignEngine()
}

/**
 * Attach only the modules' data layers: item types, default lifecycles, type
 * handlers. For the scripts that seed or audit a database without serving it
 * (`scripts/with-modules.ts`).
 */
export function registerModuleData(): void {
  registerRequirementsData()
  registerSystemArchitectureData()
}

/** Attach module job handlers. **Worker entry points only.** */
export function registerWorkerModules(): void {
  registerCadGenerationWorker()
  registerRequirementsWorker()
}
