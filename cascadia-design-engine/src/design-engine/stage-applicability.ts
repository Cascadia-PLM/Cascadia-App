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

export function registerMultidomainStages(): void {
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
  // Something composed to put together, or firmware that builds to load.
  registerStageApplicability(
    'work_instructions_drafting',
    (artifacts) => instructionTargets(artifacts).length > 0,
  )
}
