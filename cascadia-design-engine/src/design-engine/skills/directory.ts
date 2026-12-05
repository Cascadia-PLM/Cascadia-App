// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Cascadia PLM LLC

/**
 * Reads one skills directory: a folder whose subfolders are skills.
 *
 *   <directory>/
 *     fastener-selection/SKILL.md …
 *     sheet-metal-design/SKILL.md …
 *
 * Everything the catalog knows about a skill's files is decided here, once,
 * by walking the folder. Nothing later turns a string from a model into a
 * path: `readSkillFile` serves only paths this walk listed, so `../../.env`
 * is refused for the plain reason that no skill lists it — there is no path
 * arithmetic on the model's input to get wrong.
 *
 * A symbolic link is followed only while it stays inside the directory being
 * read. That is what a Kubernetes ConfigMap mount is made of (every file is
 * a link into a sibling `..data` folder), so refusing links outright would
 * refuse that deployment; and a link that leaves the directory is how a
 * skill contributed by one engineer would otherwise hand the server's own
 * files to a model.
 */

import { promises as fs } from 'node:fs'
import path from 'node:path'
import { z } from 'zod'
import { parseCalculation } from './calculation'
import { splitFrontmatter } from './frontmatter'
import type {
  Skill,
  SkillCalculation,
  SkillCatalog,
  SkillFile,
  SkillOrigin,
  SkillProblem,
} from './types'

/** The Agent Skills rule for a name: lowercase words joined by single hyphens. */
const SKILL_NAME = /^[a-z0-9]+(?:-[a-z0-9]+)*$/

/** What a skill may carry besides `SKILL.md`: text a model can read. */
const TEXT_EXTENSIONS = new Set([
  '.md',
  '.txt',
  '.csv',
  '.tsv',
  '.json',
  '.yaml',
  '.yml',
])

/**
 * Limits on one skill. They are generous for something written by hand and
 * exist so a directory pointed at the wrong place — a home folder, a vault —
 * is reported rather than read.
 */
const MAX_FILES_PER_SKILL = 300
const MAX_DEPTH = 4
/**
 * The most one `read_skill_file` call returns — about 16,000 tokens. A table
 * larger than that is split by topic or size range, which is also what makes
 * it cheap to consult: the model reads the range it needs, not the book.
 */
export const MAX_FILE_BYTES = 64_000
/** `SKILL.md` is read whole whenever the skill is loaded, so it is held to less. */
const MAX_SKILL_MD_BYTES = 32_000

const CALCULATIONS_DIR = 'calculations'

const frontmatterSchema = z.object({
  name: z.string(),
  description: z.string().trim().min(1, 'description is empty').max(1024),
  license: z.string().optional(),
  // The specification says string to string; a version number written
  // without quotes is still plainly a version number.
  metadata: z
    .record(z.string(), z.union([z.string(), z.number(), z.boolean()]))
    .optional(),
})

async function isDirectory(target: string): Promise<boolean> {
  try {
    return (await fs.stat(target)).isDirectory()
  } catch {
    return false
  }
}

type EntryKind = 'file' | 'directory' | 'outside' | 'other'

/**
 * What a directory entry is, links resolved. `root` is the real path of the
 * skills directory; a link whose target is not under it is `outside`.
 */
async function kindOf(
  entry: {
    isFile: () => boolean
    isDirectory: () => boolean
    isSymbolicLink: () => boolean
  },
  absolute: string,
  root: string,
): Promise<EntryKind> {
  if (entry.isFile()) return 'file'
  if (entry.isDirectory()) return 'directory'
  if (!entry.isSymbolicLink()) return 'other'
  try {
    const real = await fs.realpath(absolute)
    if (real !== root && !real.startsWith(root + path.sep)) return 'outside'
    const stat = await fs.stat(real)
    return stat.isFile() ? 'file' : stat.isDirectory() ? 'directory' : 'other'
  } catch {
    // A link to nothing.
    return 'other'
  }
}

/** Every readable text file under a skill's folder, `SKILL.md` aside. */
async function listFiles(
  skillDirectory: string,
  root: string,
  report: (message: string, filePath?: string) => void,
): Promise<Array<SkillFile>> {
  const files: Array<SkillFile> = []
  let full = false

  const walk = async (relative: string, depth: number): Promise<void> => {
    const entries = await fs.readdir(path.join(skillDirectory, relative), {
      withFileTypes: true,
    })
    // Sorted, so the listing a model sees does not depend on the filesystem.
    entries.sort((a, b) => a.name.localeCompare(b.name))
    for (const entry of entries) {
      if (full) return
      if (entry.name.startsWith('.')) continue
      // Forward slashes on every platform: this is what a model is shown and
      // what it sends back.
      const entryPath = relative ? `${relative}/${entry.name}` : entry.name
      const kind = await kindOf(
        entry,
        path.join(skillDirectory, entryPath),
        root,
      )
      if (kind === 'outside') {
        report(
          'it is a link to somewhere outside the skills directory, and is not followed',
          entryPath,
        )
        continue
      }
      if (kind === 'directory') {
        if (depth < MAX_DEPTH) await walk(entryPath, depth + 1)
        continue
      }
      if (kind !== 'file') continue
      if (!relative && entry.name === 'SKILL.md') continue
      if (!TEXT_EXTENSIONS.has(path.extname(entry.name).toLowerCase())) {
        continue
      }
      const { size } = await fs.stat(path.join(skillDirectory, entryPath))
      if (size > MAX_FILE_BYTES) {
        report(
          `it is ${Math.round(size / 1000)} kB; a file a model reads is held to ${MAX_FILE_BYTES / 1000} kB — split it by topic or size range`,
          entryPath,
        )
        continue
      }
      if (files.length >= MAX_FILES_PER_SKILL) {
        full = true
        report(
          `more than ${MAX_FILES_PER_SKILL} files; the rest are not listed`,
        )
        return
      }
      files.push({ path: entryPath, bytes: size })
    }
  }

  await walk('', 0)
  return files
}

async function readOneSkill(
  directory: string,
  root: string,
  folder: string,
  origin: SkillOrigin,
  problems: Array<SkillProblem>,
): Promise<Skill | null> {
  const skillDirectory = path.join(directory, folder)
  const report = (message: string, filePath?: string): void => {
    problems.push({ origin, directory, skill: folder, path: filePath, message })
  }

  let text: string
  try {
    const skillMd = path.join(skillDirectory, 'SKILL.md')
    const real = await fs.realpath(skillMd)
    if (!real.startsWith(root + path.sep)) {
      report(
        'it is a link to somewhere outside the skills directory, and is not followed',
        'SKILL.md',
      )
      return null
    }
    const { size } = await fs.stat(skillMd)
    if (size > MAX_SKILL_MD_BYTES) {
      report(
        `it is ${Math.round(size / 1000)} kB; SKILL.md is read whole, so it is held to ${MAX_SKILL_MD_BYTES / 1000} kB — move detail into files under references/`,
        'SKILL.md',
      )
      return null
    }
    text = await fs.readFile(skillMd, 'utf8')
  } catch {
    report('it has no SKILL.md, so it is not a skill')
    return null
  }

  const split = splitFrontmatter(text)
  if (!split.ok) {
    report(split.problem, 'SKILL.md')
    return null
  }
  const parsed = frontmatterSchema.safeParse(split.data)
  if (!parsed.success) {
    for (const issue of parsed.error.issues) {
      report(
        `frontmatter ${issue.path.join('.') || 'block'}: ${issue.message}`,
        'SKILL.md',
      )
    }
    return null
  }
  const front = parsed.data
  if (!SKILL_NAME.test(front.name) || front.name.length > 64) {
    report(
      `name "${front.name}" must be lowercase letters and digits joined by single hyphens, 64 characters at most`,
      'SKILL.md',
    )
    return null
  }
  if (front.name !== folder) {
    report(
      `name "${front.name}" does not match its folder "${folder}"`,
      'SKILL.md',
    )
    return null
  }
  if (!split.body) {
    report('it has frontmatter and nothing below it', 'SKILL.md')
    return null
  }

  const files = await listFiles(skillDirectory, root, report)

  const calculations: Array<SkillCalculation> = []
  for (const file of files) {
    const parts = file.path.split('/')
    if (parts.length !== 2 || parts[0] !== CALCULATIONS_DIR) continue
    const fileName = parts[1] ?? ''
    if (!fileName.endsWith('.md')) continue
    const result = parseCalculation(
      await fs.readFile(path.join(skillDirectory, file.path), 'utf8'),
      file.path,
      fileName.slice(0, -'.md'.length),
    )
    if (result.ok) calculations.push(result.calculation)
    else for (const problem of result.problems) report(problem, file.path)
  }

  return {
    name: front.name,
    description: front.description.replace(/\s+/g, ' '),
    origin,
    directory: skillDirectory,
    license: front.license,
    metadata: Object.fromEntries(
      Object.entries(front.metadata ?? {}).map(([key, value]) => [
        key,
        String(value),
      ]),
    ),
    body: split.body,
    files,
    calculations,
  }
}

/** Read every skill in one directory. Never throws: what failed is a problem. */
export async function readSkillDirectory(
  directory: string,
  origin: SkillOrigin,
): Promise<SkillCatalog> {
  const skills: Array<Skill> = []
  const problems: Array<SkillProblem> = []

  if (!(await isDirectory(directory))) {
    problems.push({
      origin,
      directory,
      message: 'the directory does not exist or cannot be read',
    })
    return { skills, problems }
  }

  const root = await fs.realpath(directory)
  const entries = await fs.readdir(directory, { withFileTypes: true })
  entries.sort((a, b) => a.name.localeCompare(b.name))
  for (const entry of entries) {
    // A leading dot or underscore keeps a folder out: `.git`, `_drafts`.
    if (entry.name.startsWith('.') || entry.name.startsWith('_')) continue
    try {
      const kind = await kindOf(entry, path.join(directory, entry.name), root)
      if (kind === 'outside') {
        problems.push({
          origin,
          directory,
          skill: entry.name,
          message:
            'it is a link to somewhere outside the skills directory, and is not followed',
        })
      }
      if (kind !== 'directory') continue
      const skill = await readOneSkill(
        directory,
        root,
        entry.name,
        origin,
        problems,
      )
      if (skill) skills.push(skill)
    } catch (error) {
      problems.push({
        origin,
        directory,
        skill: entry.name,
        message: `could not be read: ${error instanceof Error ? error.message : String(error)}`,
      })
    }
  }
  return { skills, problems }
}

/**
 * The content of one of a skill's files, or null when the skill has no such
 * file. `requested` is matched against the listing made when the skill was
 * read — it is never joined to a directory unless it is one of those entries.
 */
export async function readSkillFile(
  skill: Skill,
  requested: string,
): Promise<string | null> {
  const wanted = requested.trim().replace(/\\/g, '/').replace(/^\.\//, '')
  const file = skill.files.find((candidate) => candidate.path === wanted)
  if (!file) return null
  const target = path.join(skill.directory, ...file.path.split('/'))
  try {
    // The listing was made when the catalog was read. A file could have been
    // swapped for a link since, so where it really is gets checked again
    // before it is opened.
    const root = await fs.realpath(path.dirname(skill.directory))
    const real = await fs.realpath(target)
    if (!real.startsWith(root + path.sep)) return null
    const text = await fs.readFile(real, 'utf8')
    // The file may have grown since it was listed.
    return text.length > MAX_FILE_BYTES ? text.slice(0, MAX_FILE_BYTES) : text
  } catch {
    // Deleted since the catalog was read: the same answer as never listed.
    return null
  }
}
