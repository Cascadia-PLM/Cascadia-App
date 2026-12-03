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
import { registerToolLibrary } from '@cascadia/design-engine/design-engine/tools/tool-library'
import { registerInstructionContentWriter } from '@cascadia/design-engine/design-engine/work-instructions/content-writer'
import { isModuleEnabled } from '@cascadia/api/modules/enablement'
import { registerRoutes } from '@cascadia/api/api/route-registry'
import { MANUFACTURING_MODULE } from '@cascadia/manufacturing/manufacturing/definitions'
import {
  registerManufacturing,
  registerManufacturingData,
  registerManufacturingWorker,
} from '@cascadia/manufacturing/register.server'
import { PHYSICAL_PARTS_MOUNT } from '@cascadia/manufacturing/server/mount-points'
import { MbomService } from '@cascadia/manufacturing/services/MbomService'
import { ToolLibraryService } from '@cascadia/manufacturing/services/ToolLibraryService'
import { WorkInstructionContentService } from '@cascadia/manufacturing/services/WorkInstructionContentService'
import { registerQualificationSource } from '@cascadia/manufacturing/services/qualification-sources'
import { REQUIREMENTS_MODULE } from '@cascadia/requirements/requirements/definitions'
import {
  registerRequirements,
  registerRequirementsData,
  registerRequirementsWorker,
} from '@cascadia/requirements/register.server'
import { createPhysicalPartEvidenceRoutes } from '@cascadia/requirements/server/routes/physical-part-evidence'
import { EvidenceService } from '@cascadia/requirements/services/EvidenceService'
import { registerMbomMapping } from '@cascadia/requirements/services/mbom-mapping'
import {
  registerSystemArchitecture,
  registerSystemArchitectureData,
} from '@cascadia/system-architecture/register.server'

let joined = false

/**
 * Where Manufacturing and Requirements meet. Neither imports the other; each
 * owns a small registry at the meeting point and this file — the one place
 * that knows both — fills it. Part of the data layer: the joins are reads
 * over rows that exist whether or not either module is switched on, and each
 * side already answers with nothing when its own module is off.
 */
function joinManufacturingAndRequirements(): void {
  if (joined) return
  joined = true
  // Gap analysis asks for a design's EBOM→MBOM mapping.
  registerMbomMapping((designId, partIds) =>
    MbomService.mappingFor(designId, partIds),
  )
  // A work order's qualification rollup asks what its output is judged
  // against: the requirements in scope and the evidence asserted for them.
  registerQualificationSource((scope) =>
    EvidenceService.qualificationFor(scope),
  )
}

/** Attach every module to core. Idempotent; each guards itself. */
export function registerModules(): void {
  registerManufacturing()
  registerRequirements()
  joinManufacturingAndRequirements()
  // Requirement evidence on a physical part: Requirements' routes, beneath
  // Manufacturing's resource and charged its permissions. Only where both
  // run — a surface, unlike the joins above.
  if (
    isModuleEnabled(MANUFACTURING_MODULE) &&
    isModuleEnabled(REQUIREMENTS_MODULE)
  ) {
    registerRoutes(
      PHYSICAL_PARTS_MOUNT,
      '/',
      createPhysicalPartEvidenceRoutes({
        read: ['physical_parts', 'read'],
        update: ['physical_parts', 'update'],
      }),
    )
  }
  registerSystemArchitecture()
  registerCadGeneration()
  registerDesignEngine()
  // The design engine plans around the shop's equipment, which is
  // Manufacturing's Tool library, and writes the procedures it drafts into
  // Manufacturing's work instructions. Switched off, the engine is told
  // there is no library and asks the user instead, and writes no procedure.
  if (isModuleEnabled(MANUFACTURING_MODULE)) {
    registerToolLibrary(ToolLibraryService)
    registerInstructionContentWriter((id, content, userId) =>
      WorkInstructionContentService.writeAuthored(id, content, userId),
    )
  }
}

/**
 * Attach only the modules' data layers: item types, default lifecycles, type
 * handlers. For the scripts that seed or audit a database without serving it
 * (`scripts/with-modules.ts`).
 */
export function registerModuleData(): void {
  registerManufacturingData()
  registerRequirementsData()
  joinManufacturingAndRequirements()
  registerSystemArchitectureData()
}

/** Attach module job handlers. **Worker entry points only.** */
export function registerWorkerModules(): void {
  registerCadGenerationWorker()
  registerManufacturingWorker()
  registerRequirementsWorker()
}
