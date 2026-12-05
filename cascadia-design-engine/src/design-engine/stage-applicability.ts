// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Cascadia PLM LLC

/**
 * Which sessions visit the electronics, firmware and simulation stages.
 *
 * Pure, and registered from both entry points: the server uses it to decide
 * where a session goes next, the workspace to draw the same path.
 */

import { findBoardNodes, findSoftwareNodes } from './electronics/board-brief'
import { findWiredControllers } from './electronics/wiring'
import { registerStageApplicability } from './stage-flow'
import { instructionTargets } from './work-instructions/sequence'

export interface MultidomainStageOptions {
  /**
   * Whether this deployment can hold work instructions: the type belongs to
   * another module, which may be switched off or not part of the app at all.
   * A function because the two entry points learn it differently — the server
   * from its configuration, the browser from the session — and the browser
   * does not know it yet when it registers. Absent means yes.
   */
  workInstructionsAvailable?: () => boolean
}

export function registerMultidomainStages(
  options: MultidomainStageOptions = {},
): void {
  const workInstructionsAvailable =
    options.workInstructionsAvailable ?? (() => true)
  registerStageApplicability(
    'electronics_drafting',
    (artifacts) =>
      !!artifacts.bom &&
      (findBoardNodes(artifacts.bom.rootAssembly).length > 0 ||
        findWiredControllers(artifacts.bom.rootAssembly).length > 0),
  )
  registerStageApplicability(
    'firmware_drafting',
    (artifacts) =>
      !!artifacts.bom &&
      findSoftwareNodes(artifacts.bom.rootAssembly).length > 0,
  )
  // Every design is offered simulation: the checks are chosen per design and
  // each can be unticked, so the stage is where that choice is made.
  registerStageApplicability('simulation', (artifacts) => !!artifacts.bom)
  // Something composed to put together, or firmware that builds to load —
  // on a deployment that has somewhere to put the result.
  registerStageApplicability(
    'work_instructions_drafting',
    (artifacts) =>
      workInstructionsAvailable() && instructionTargets(artifacts).length > 0,
  )
}
