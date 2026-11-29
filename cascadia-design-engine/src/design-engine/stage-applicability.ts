// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Cascadia PLM LLC

/**
 * Which sessions visit the electronics, firmware and simulation stages.
 *
 * Pure, and registered from both entry points: the server uses it to decide
 * where a session goes next, the workspace to draw the same path.
 */

import { findBoardNodes, findSoftwareNodes } from './electronics/board-brief'
import { registerStageApplicability } from './stage-flow'

export function registerMultidomainStages(): void {
  registerStageApplicability(
    'electronics_drafting',
    (artifacts) =>
      !!artifacts.bom && findBoardNodes(artifacts.bom.rootAssembly).length > 0,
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
}
