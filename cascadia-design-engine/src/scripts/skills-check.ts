// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Cascadia PLM LLC

/**
 * Check design-engine skills without starting the app.
 *
 *   npm run skills:check                        # the built-in skills
 *   npm run skills:check -- /path/to/our-skills # and a directory of your own
 *
 * Reads each directory exactly as the engine does and prints what it found:
 * every skill with its files and calculations, and everything that kept a
 * skill, a file or a calculation out. A calculation's worked examples are run
 * as part of reading it, so a formula that no longer gives its stated answer
 * shows here. Exits 1 when anything was reported, which makes it a usable CI
 * step for a repository of skills.
 *
 * See docs/features/design-engine-skills.md.
 */

import path from 'node:path'
import {
  BUILT_IN_ORIGIN,
  SITE_ORIGIN,
  findBuiltInSkillsDirectory,
} from '@/design-engine/skills/catalog'
import { readSkillDirectory } from '@/design-engine/skills/directory'

const builtIn = findBuiltInSkillsDirectory()
const directories = [
  ...(builtIn ? [{ directory: builtIn, origin: BUILT_IN_ORIGIN }] : []),
  ...process.argv.slice(2).map((argument) => ({
    directory: path.resolve(argument),
    origin: SITE_ORIGIN,
  })),
]

/** Where each name was last seen, to say which skill a later one replaces. */
const seen = new Map<string, string>()
let skillCount = 0
let problemCount = 0

for (const { directory, origin } of directories) {
  const { skills, problems } = await readSkillDirectory(directory, origin)
  console.log(`\n${directory}  [${origin}]`)

  for (const skill of skills) {
    const examples = skill.calculations.reduce(
      (sum, calculation) => sum + calculation.examples.length,
      0,
    )
    const references = skill.files.length - skill.calculations.length
    const replaced = seen.get(skill.name)
    console.log(
      [
        `  ✓ ${skill.name.padEnd(30)}`,
        `${references} reference file${references === 1 ? '' : 's'},`,
        `${skill.calculations.length} calculation${skill.calculations.length === 1 ? '' : 's'}`,
        skill.calculations.length > 0
          ? `(${examples} example${examples === 1 ? '' : 's'} checked)`
          : '',
        replaced ? `— replaces the ${replaced} skill of this name` : '',
      ]
        .filter(Boolean)
        .join(' '),
    )
    for (const calculation of skill.calculations) {
      if (calculation.examples.length === 0) {
        console.log(
          `      note: ${calculation.path} has no worked example, so nothing checks its formula`,
        )
      }
    }
    if (replaced === undefined) skillCount++
    seen.set(skill.name, origin)
  }

  for (const problem of problems) {
    const where = [problem.skill, problem.path].filter(Boolean).join('/')
    console.log(`  ✗ ${where ? `${where}: ` : ''}${problem.message}`)
  }
  problemCount += problems.length
}

console.log(
  `\n${skillCount} skill${skillCount === 1 ? '' : 's'}, ${problemCount} problem${problemCount === 1 ? '' : 's'}`,
)
process.exit(problemCount > 0 ? 1 : 0)
