// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Cascadia PLM LLC

import designEngine from '@/server/routes/design-engine'
import cadSettings from '@/server/routes/cad-settings'
import partsCad from '@/server/routes/parts-cad'
import { initiateCollaborativeDesignTool } from '@/ai/tools/design-engine-tool'
import { registerTool } from '@/ai/tools/registry'
import { registerMultidomainStages } from '@/design-engine/stage-applicability'
import { DESIGN_ENGINE_MODULE } from '@/design-engine/definitions'
import { refuseForeignMarker } from '@/design-engine/materialize'
import { EVERY_ITEM_TYPE, registerItemBodyGate } from '@/auth/item-body-gates'
import { isItemTypeAvailable, isModuleEnabled } from '@/modules/enablement'
import { aiGenerationConfig } from '@/jobs/definitions/ai-generation/config'
import { assemblyComposeConfig } from '@/jobs/definitions/assembly-composition/config'
import {
  ecadBoardBuildConfig,
  ecadCircuitRenderConfig,
  ecadLibrarySearchConfig,
} from '@/jobs/definitions/ecad/config'
import {
  firmwareBuildConfig,
  firmwareEmulateConfig,
} from '@/jobs/definitions/firmware/config'
import { freecadScriptConfig } from '@/jobs/definitions/freecad-script/config'
import { mechanismGenerationConfig } from '@/jobs/definitions/mechanism-generation/config'
import { parametricGenerationConfig } from '@/jobs/definitions/parametric-generation/config'
import {
  simFeaConfig,
  simMassConfig,
  simMotionConfig,
  simScriptConfig,
  simSpiceConfig,
} from '@/jobs/definitions/simulation/config'
import { aiGenerationHandler } from '@/jobs/node-handlers/ai-generation'
import { JobTypeRegistry } from '@/jobs/registry'
import { registerRoutes } from '@/api/route-registry'

let done = false

/**
 * Attach design-engine to core. Idempotent; call before the first request.
 *
 * Two layers, as in every switchable module. What a session already holds is
 * read whatever the switch says; the *surface* — the routes and the AI tool
 * that starts a session — is attached only where the module is enabled, so a
 * deployment that runs none of its workers offers nothing that would queue
 * work for them.
 */
export function registerDesignEngine(): void {
  if (done) return
  done = true

  // Asked by item type: this package writes work instructions without
  // knowing which module owns them, or whether the app includes it.
  registerMultidomainStages({
    workInstructionsAvailable: () => isItemTypeAvailable('WorkInstruction'),
  })
  registerItemBodyGate(EVERY_ITEM_TYPE, { check: refuseForeignMarker })
  if (!isModuleEnabled(DESIGN_ENGINE_MODULE)) return
  registerTool(initiateCollaborativeDesignTool)
  registerRoutes('api-root', '/api/v1/design-engine', designEngine)
}

let cadDone = false

/**
 * Attach the CAD-generation half of this package to core. Idempotent.
 *
 * A separate entry point from `registerDesignEngine` even though the two
 * live in one package: `modules.server.ts` calls both by name, and keeping
 * them apart leaves a clean seam along `cad-generation` should generative CAD
 * ever need to be composed on its own.
 */
export function registerCadGeneration(): void {
  if (cadDone) return
  cadDone = true

  // Job *definitions* only — payload schemas, routing keys, retry policy. Both
  // the app and the worker need these: the app to dispatch and validate, the
  // worker to know what it is consuming. Handlers are separate, below.
  JobTypeRegistry.register(parametricGenerationConfig)
  JobTypeRegistry.register(mechanismGenerationConfig)
  JobTypeRegistry.register(assemblyComposeConfig)
  JobTypeRegistry.register(freecadScriptConfig)
  JobTypeRegistry.register(aiGenerationConfig)

  // Electronics, firmware and simulation: every one executed by a Python
  // worker (cascadia-workers-kicad, -firmware, -sim), none by a Node handler.
  JobTypeRegistry.register(ecadLibrarySearchConfig)
  JobTypeRegistry.register(ecadCircuitRenderConfig)
  JobTypeRegistry.register(ecadBoardBuildConfig)
  JobTypeRegistry.register(firmwareBuildConfig)
  JobTypeRegistry.register(firmwareEmulateConfig)
  JobTypeRegistry.register(simSpiceConfig)
  JobTypeRegistry.register(simFeaConfig)
  JobTypeRegistry.register(simMotionConfig)
  JobTypeRegistry.register(simMassConfig)
  JobTypeRegistry.register(simScriptConfig)

  // The surface, where the module is enabled. Both keep the URLs they
  // already had.
  if (!isModuleEnabled(DESIGN_ENGINE_MODULE)) return
  registerRoutes('admin', '/cad-settings', cadSettings)
  registerRoutes('parts', '/', partsCad)
}

/**
 * Attach this module's job handlers. **Worker entry points only.**
 *
 * Split from the registration above for the same reason core splits
 * `definitions/register` from `node-handlers/register`: a handler is the
 * implementation that actually runs a job, and the app has no business
 * importing one. Four of the five job types here are executed by Python
 * workers — the CadQuery generator and the FreeCAD runner — and have no Node
 * handler at all.
 */
export function registerCadGenerationWorker(): void {
  JobTypeRegistry.registerHandler(aiGenerationHandler)
}

/** Reset the once-guard. Tests only. */
export function resetDesignEngineRegistration(): void {
  done = false
}

/** Reset the CAD once-guard. Tests only. */
export function resetCadGenerationRegistration(): void {
  cadDone = false
}
