// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Cascadia PLM LLC

/**
 * The skills repository: every skill the design engine can consult, from
 * every directory it is told about.
 *
 * Directories are read in order and a later one wins a name, so the order is
 * also the precedence:
 *
 *   1. the skills that ship with Cascadia (`cascadia-design-engine/skills/`)
 *   2. directories a module registered with `registerSkillDirectory()`
 *   3. the directories in `DESIGN_ENGINE_SKILLS_PATH` — an organisation's own
 *
 * An organisation that keeps a `fastener-selection` of its own therefore
 * replaces the built-in one rather than sitting beside it: a model is never
 * shown two skills with one name and left to pick.
 *
 * The catalog is re-read every few seconds rather than once at start-up. A
 * skill is refined by editing a markdown file and trying the design again,
 * and that loop should not have a restart in it.
 */

import { existsSync, readFileSync } from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { readSkillDirectory } from './directory'
import type { Skill, SkillCatalog, SkillOrigin, SkillProblem } from './types'
import { serviceLogger } from '@/logging/logger'

/** The origin of skills that ship in this repository. */
export const BUILT_IN_ORIGIN: SkillOrigin = 'built-in'
/** The origin of skills from `DESIGN_ENGINE_SKILLS_PATH`. */
export const SITE_ORIGIN: SkillOrigin = 'site'

/** How long a read of the directories is reused. */
const CATALOG_TTL_MS = 10_000

/** Where the built-in skills sit, relative to the workspace root. */
const BUILT_IN_RELATIVE = path.join('cascadia-design-engine', 'skills')

/**
 * The workspace root above `from`: the nearest directory whose `package.json`
 * declares `workspaces`. Identified by what it is rather than by how many
 * `..` this file is from it, so it holds in a checkout (where this file is
 * four levels down) and in an image (where it is inside a bundle under
 * `.output/`, and the manifests are copied to `/app`).
 */
function workspaceRootAbove(from: string): string | null {
  let dir = from
  for (;;) {
    try {
      const manifest: unknown = JSON.parse(
        readFileSync(path.join(dir, 'package.json'), 'utf8'),
      )
      if (
        typeof manifest === 'object' &&
        manifest !== null &&
        'workspaces' in manifest
      ) {
        return dir
      }
    } catch {
      // No readable manifest at this level — keep walking up.
    }
    const parent = path.dirname(dir)
    if (parent === dir) return null
    dir = parent
  }
}

/**
 * The directory of built-in skills, or null when this process cannot see one.
 * Looked for from this module's own location first and the working directory
 * second. Null is not an error: the engine runs without skills, and the
 * catalog reports that it found none.
 */
export function findBuiltInSkillsDirectory(): string | null {
  const starts: Array<string> = []
  try {
    starts.push(path.dirname(fileURLToPath(import.meta.url)))
  } catch {
    // Not a file: URL — fall through to the working directory.
  }
  starts.push(process.cwd())
  for (const start of starts) {
    const root = workspaceRootAbove(start)
    if (!root) continue
    const candidate = path.join(root, BUILT_IN_RELATIVE)
    if (existsSync(candidate)) return candidate
  }
  return null
}

interface RegisteredDirectory {
  directory: string
  origin: SkillOrigin
}

const registered: Array<RegisteredDirectory> = []

/**
 * Add a directory of skills. For a module that ships skills of its own, or a
 * deployment's module that keeps them in code review beside its other
 * customisation. Call it from the module's `register.server.ts`; `origin` is
 * the label its skills carry. Idempotent per directory.
 */
export function registerSkillDirectory(
  directory: string,
  origin: SkillOrigin,
): void {
  const resolved = path.resolve(directory)
  if (registered.some((entry) => entry.directory === resolved)) return
  registered.push({ directory: resolved, origin })
  resetSkillCatalog()
}

/** `DESIGN_ENGINE_SKILLS=off` runs the engine as it ran before skills existed. */
export function skillsEnabled(): boolean {
  const value = (process.env.DESIGN_ENGINE_SKILLS ?? '').trim().toLowerCase()
  return !['off', 'false', '0', 'no', 'disabled'].includes(value)
}

/** The directories named in `DESIGN_ENGINE_SKILLS_PATH`, in order. */
function siteDirectories(): Array<string> {
  return (process.env.DESIGN_ENGINE_SKILLS_PATH ?? '')
    .split(path.delimiter)
    .map((entry) => entry.trim())
    .filter(Boolean)
    .map((entry) => path.resolve(entry))
}

/** Every directory the catalog reads, lowest precedence first. */
export function skillDirectories(): Array<RegisteredDirectory> {
  const builtIn = findBuiltInSkillsDirectory()
  return [
    ...(builtIn ? [{ directory: builtIn, origin: BUILT_IN_ORIGIN }] : []),
    ...registered,
    ...siteDirectories().map((directory) => ({
      directory,
      origin: SITE_ORIGIN,
    })),
  ]
}

let cached: { at: number; key: string; catalog: Promise<SkillCatalog> } | null =
  null
/** What was last logged, so an unchanged problem is logged once, not every read. */
let lastLogged = ''

async function readAll(
  directories: Array<RegisteredDirectory>,
): Promise<SkillCatalog> {
  const byName = new Map<string, Skill>()
  const problems: Array<SkillProblem> = []

  for (const { directory, origin } of directories) {
    const read = await readSkillDirectory(directory, origin)
    problems.push(...read.problems)
    for (const skill of read.skills) {
      const earlier = byName.get(skill.name)
      // Re-inserted, so a replacement takes the later directory's position.
      byName.delete(skill.name)
      byName.set(
        skill.name,
        earlier ? { ...skill, replaces: earlier.origin } : skill,
      )
    }
  }

  const skills = [...byName.values()].sort((a, b) =>
    a.name.localeCompare(b.name),
  )

  const summary = JSON.stringify({
    skills: skills.map((skill) => [skill.name, skill.origin]),
    problems,
  })
  if (summary !== lastLogged) {
    lastLogged = summary
    serviceLogger.info(
      { skills: skills.length, directories: directories.length },
      'Design-engine skills loaded',
    )
    for (const problem of problems) {
      serviceLogger.warn({ ...problem }, 'Design-engine skill problem')
    }
  }
  return { skills, problems }
}

/** The skills available right now. Empty, never an error, when there are none. */
export function loadSkillCatalog(): Promise<SkillCatalog> {
  if (!skillsEnabled()) return Promise.resolve({ skills: [], problems: [] })

  const directories = skillDirectories()
  const key = directories
    .map(({ directory, origin }) => `${origin}:${directory}`)
    .join('|')
  const now = Date.now()
  if (cached && cached.key === key && now - cached.at < CATALOG_TTL_MS) {
    return cached.catalog
  }
  const catalog = readAll(directories).catch((error: unknown) => {
    // A catalog that cannot be read must not take a design stage down with it.
    serviceLogger.error({ err: error }, 'Design-engine skills failed to load')
    return { skills: [], problems: [] }
  })
  cached = { at: now, key, catalog }
  return catalog
}

/** Forget the cached read. After an edit that should show at once, and in tests. */
export function resetSkillCatalog(): void {
  cached = null
}

/** Forget registered directories as well. Tests only. */
export function resetSkillRegistry(): void {
  registered.length = 0
  cached = null
  lastLogged = ''
}
