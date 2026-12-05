// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Cascadia PLM LLC

/**
 * The design engine's skills repository. See `docs/features/design-engine-skills.md`.
 */

export {
  BUILT_IN_ORIGIN,
  SITE_ORIGIN,
  findBuiltInSkillsDirectory,
  loadSkillCatalog,
  registerSkillDirectory,
  resetSkillCatalog,
  resetSkillRegistry,
  skillDirectories,
  skillsEnabled,
} from './catalog'
export {
  LOAD_SKILL_TOOL,
  READ_SKILL_FILE_TOOL,
  RUN_SKILL_CALCULATION_TOOL,
  SKILL_TOOL_NAMES,
  asServerTools,
  describeSkillUse,
  openSkillAccess,
} from './access'
export { readSkillDirectory, readSkillFile } from './directory'
export { runCalculation } from './calculation'
export type { SkillAccess, SkillTool, SkillUse } from './access'
export type {
  Skill,
  SkillCalculation,
  SkillCatalog,
  SkillFile,
  SkillProblem,
} from './types'
