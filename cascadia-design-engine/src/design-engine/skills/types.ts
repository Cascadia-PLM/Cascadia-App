// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Cascadia PLM LLC

/**
 * What a skill is, once read off disk.
 *
 * On disk a skill is a folder in the open Agent Skills layout — a `SKILL.md`
 * with YAML frontmatter, and beside it whatever the skill refers to:
 *
 *   fastener-selection/
 *     SKILL.md                     name, description, the guidance itself
 *     references/metric-threads.md deeper text and tables, read on demand
 *     calculations/bolt-preload.md a formula this engine can run
 *
 * The same folder works in any harness that reads that layout; the one thing
 * this engine adds is that it can *run* a file under `calculations/`, which
 * elsewhere is read as the formula it documents.
 */

/** Where a skill came from, shown beside it: `built-in`, `site`, or a module's own label. */
export type SkillOrigin = string

/** A file a skill carries, other than `SKILL.md`. */
export interface SkillFile {
  /** Relative to the skill's folder, forward slashes: `references/x.md`. */
  path: string
  bytes: number
}

export interface CalculationInput {
  unit?: string
  description?: string
  /** Used when the caller leaves the input out. */
  default?: number
  /** Refuse a value outside this range — usually a unit slip (m for mm). */
  min?: number
  max?: number
}

export interface CalculationOutput {
  unit?: string
  description?: string
}

/** A worked case, checked every time the skill is loaded. */
export interface CalculationExample {
  inputs: Record<string, number>
  expect: Record<string, number>
  /** Relative; 0.005 unless the example says otherwise. */
  tolerance?: number
}

export interface CalculationStep {
  /** The name this line assigns. */
  target: string
  /** As written, for error messages. */
  source: string
}

/** One runnable calculation: `calculations/<name>.md`. */
export interface SkillCalculation {
  name: string
  description: string
  /** Relative to the skill's folder. */
  path: string
  inputs: Record<string, CalculationInput>
  outputs: Record<string, CalculationOutput>
  examples: Array<CalculationExample>
  /** The assignments, in the order they run. */
  steps: Array<CalculationStep>
}

export interface Skill {
  /** Lowercase, hyphenated, and the name of its folder. */
  name: string
  /** What it covers and when to reach for it — all a model sees until it loads the skill. */
  description: string
  origin: SkillOrigin
  /** The origin of the skill this one replaced, when a later directory redefined the name. */
  replaces?: SkillOrigin
  /** Absolute path of the skill's folder. */
  directory: string
  license?: string
  metadata: Record<string, string>
  /** `SKILL.md` below its frontmatter. */
  body: string
  files: Array<SkillFile>
  calculations: Array<SkillCalculation>
}

/** Something wrong with a skill, or a skills directory, found while loading. */
export interface SkillProblem {
  origin: SkillOrigin
  /** The directory being read. */
  directory: string
  /** The skill's folder name, when the problem is inside one. */
  skill?: string
  /** The file, relative to the skill's folder. */
  path?: string
  message: string
}

export interface SkillCatalog {
  skills: Array<Skill>
  /**
   * Everything that kept a skill, a file or a directory out of `skills`. A
   * skill with a problem in its `SKILL.md` is left out whole; a calculation
   * with one is left out and the rest of its skill kept.
   */
  problems: Array<SkillProblem>
}
