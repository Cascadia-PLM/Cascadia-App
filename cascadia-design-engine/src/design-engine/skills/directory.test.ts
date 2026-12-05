// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Cascadia PLM LLC

/**
 * A skills directory is written by people outside the code review this
 * repository gets, and its contents are handed to a model on request. The
 * invariants: the reader never throws for what it finds, never follows a
 * path out of the directory it was given, and never serves a file the skill
 * did not list — whatever string the model asks for.
 */

import { promises as fs } from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { MAX_FILE_BYTES, readSkillDirectory, readSkillFile } from './directory'

let base: string
let root: string

const skillMd = (name: string, description = 'What it covers and when.') =>
  `---\nname: ${name}\ndescription: ${description}\n---\n\n# ${name}\n\nGuidance.\n`

async function write(relative: string, content: string): Promise<void> {
  const target = path.join(root, relative)
  await fs.mkdir(path.dirname(target), { recursive: true })
  await fs.writeFile(target, content)
}

beforeEach(async () => {
  base = await fs.mkdtemp(path.join(os.tmpdir(), 'skills-test-'))
  root = path.join(base, 'skills')
  await fs.mkdir(root)
  // Something a skill has no business reaching, beside the skills directory.
  await fs.writeFile(path.join(base, 'secret.md'), 'DATABASE_URL=postgres://')
})

afterEach(async () => {
  await fs.rm(base, { recursive: true, force: true })
})

describe('readSkillDirectory', () => {
  it('reads a skill with its files and calculations', async () => {
    await write('press-brake/SKILL.md', skillMd('press-brake'))
    await write('press-brake/references/dies.md', '# Dies\n')
    await write('press-brake/references/limits.csv', 'a,b\n1,2\n')
    await write(
      'press-brake/calculations/area.md',
      '---\nname: area\ndescription: Area\ninputs:\n  w: {}\n  h: {}\noutputs:\n  a: {}\n---\n```calc\na = w * h\n```\n',
    )

    const { skills, problems } = await readSkillDirectory(root, 'site')

    expect(problems).toEqual([])
    expect(skills).toHaveLength(1)
    const skill = skills[0]!
    expect(skill).toMatchObject({ name: 'press-brake', origin: 'site' })
    expect(skill.body).toContain('Guidance.')
    expect(skill.files.map((file) => file.path)).toEqual([
      'calculations/area.md',
      'references/dies.md',
      'references/limits.csv',
    ])
    expect(skill.calculations.map((c) => c.name)).toEqual(['area'])
  })

  it('reports a directory that does not exist instead of throwing', async () => {
    const result = await readSkillDirectory(path.join(base, 'nowhere'), 'site')
    expect(result.skills).toEqual([])
    expect(result.problems).toHaveLength(1)
  })

  it('skips folders that start with a dot or an underscore, and loose files', async () => {
    await write('.git/SKILL.md', skillMd('git'))
    await write('_template/SKILL.md', skillMd('template'))
    await write('README.md', '# Not a skill\n')
    await write('real/SKILL.md', skillMd('real'))

    const { skills, problems } = await readSkillDirectory(root, 'site')

    expect(skills.map((skill) => skill.name)).toEqual(['real'])
    expect(problems).toEqual([])
  })

  it.each([
    ['no SKILL.md', async () => write('broken/notes.md', 'x')],
    ['no frontmatter', async () => write('broken/SKILL.md', '# Title\n')],
    [
      'frontmatter that is not YAML',
      async () => write('broken/SKILL.md', '---\nname: [unclosed\n---\nBody\n'),
    ],
    [
      'no description',
      async () => write('broken/SKILL.md', '---\nname: broken\n---\nBody\n'),
    ],
    [
      'a name that differs from its folder',
      async () => write('broken/SKILL.md', skillMd('something-else')),
    ],
    [
      'nothing below the frontmatter',
      async () =>
        write('broken/SKILL.md', '---\nname: broken\ndescription: d\n---\n'),
    ],
  ])('leaves out a folder with %s, and says so', async (_label, arrange) => {
    await arrange()
    await write('good/SKILL.md', skillMd('good'))

    const { skills, problems } = await readSkillDirectory(root, 'site')

    // One bad folder never costs the good ones.
    expect(skills.map((skill) => skill.name)).toEqual(['good'])
    expect(problems.length).toBeGreaterThan(0)
    expect(problems.every((problem) => problem.skill === 'broken')).toBe(true)
  })

  it('keeps a skill but drops a calculation that fails its own example', async () => {
    await write('gauge/SKILL.md', skillMd('gauge'))
    await write(
      'gauge/calculations/double.md',
      '---\nname: double\ndescription: Twice\ninputs:\n  x: {}\noutputs:\n  y: {}\nexamples:\n  - inputs: { x: 2 }\n    expect: { y: 5 }\n---\n```calc\ny = 2 * x\n```\n',
    )

    const { skills, problems } = await readSkillDirectory(root, 'site')

    expect(skills[0]?.calculations).toEqual([])
    expect(problems).toHaveLength(1)
    expect(problems[0]).toMatchObject({
      skill: 'gauge',
      path: 'calculations/double.md',
    })
  })

  it('does not list a file too large to hand to a model, or one that is not text', async () => {
    await write('big/SKILL.md', skillMd('big'))
    await write('big/references/huge.md', 'x'.repeat(MAX_FILE_BYTES + 1))
    await write('big/references/drawing.pdf', '%PDF')
    await write('big/references/ok.md', 'fine')

    const { skills, problems } = await readSkillDirectory(root, 'site')

    expect(skills[0]?.files.map((file) => file.path)).toEqual([
      'references/ok.md',
    ])
    expect(problems.map((problem) => problem.path)).toEqual([
      'references/huge.md',
    ])
  })

  it('does not follow a link that leaves the skills directory', async () => {
    await write('leaky/SKILL.md', skillMd('leaky'))
    await fs.mkdir(path.join(root, 'leaky', 'references'))
    await fs.symlink(
      path.join(base, 'secret.md'),
      path.join(root, 'leaky', 'references', 'secret.md'),
    )
    // A whole skill folder that is a link out, and a SKILL.md that is one.
    await fs.symlink(base, path.join(root, 'outside'))
    await fs.mkdir(path.join(root, 'linked-md'))
    await fs.symlink(
      path.join(base, 'secret.md'),
      path.join(root, 'linked-md', 'SKILL.md'),
    )

    const { skills, problems } = await readSkillDirectory(root, 'site')

    expect(skills.map((skill) => skill.name)).toEqual(['leaky'])
    expect(skills[0]?.files).toEqual([])
    expect(problems.map((problem) => problem.skill).sort()).toEqual([
      'leaky',
      'linked-md',
      'outside',
    ])
  })

  // How a Kubernetes ConfigMap or a `current -> releases/42` deployment lays
  // files out: links, but ones that stay inside the directory.
  it('follows a link that stays inside the skills directory', async () => {
    await write('..data/shared.md', '# Shared table\n')
    await write('mounted/SKILL.md', skillMd('mounted'))
    await fs.mkdir(path.join(root, 'mounted', 'references'))
    await fs.symlink(
      path.join(root, '..data', 'shared.md'),
      path.join(root, 'mounted', 'references', 'shared.md'),
    )

    const { skills, problems } = await readSkillDirectory(root, 'site')

    expect(problems).toEqual([])
    expect(skills[0]?.files.map((file) => file.path)).toEqual([
      'references/shared.md',
    ])
    expect(await readSkillFile(skills[0]!, 'references/shared.md')).toBe(
      '# Shared table\n',
    )
  })
})

describe('readSkillFile', () => {
  async function oneSkill() {
    await write('press-brake/SKILL.md', skillMd('press-brake'))
    await write('press-brake/references/dies.md', '# Dies\n')
    await write('other/SKILL.md', skillMd('other'))
    await write('other/references/private.md', 'other skill')
    const { skills } = await readSkillDirectory(root, 'site')
    return skills.find((skill) => skill.name === 'press-brake')!
  }

  it('returns a listed file, however the path is punctuated', async () => {
    const skill = await oneSkill()
    expect(await readSkillFile(skill, 'references/dies.md')).toBe('# Dies\n')
    expect(await readSkillFile(skill, './references/dies.md')).toBe('# Dies\n')
    expect(await readSkillFile(skill, ' references\\dies.md ')).toBe('# Dies\n')
  })

  it.each([
    '../secret.md',
    '../../secret.md',
    'references/../../secret.md',
    'references/../../../secret.md',
    '/etc/passwd',
    '../other/references/private.md',
    'SKILL.md',
    'references',
    'references/',
    'references/dies.md/..',
    'references/DIES.md',
    'references/dies.md\u0000.txt',
    '',
    '.',
  ])(
    'answers null for %j, which the skill does not list',
    async (requested) => {
      const skill = await oneSkill()
      expect(await readSkillFile(skill, requested)).toBeNull()
    },
  )

  it('answers null when a listed file has since become a link out', async () => {
    const skill = await oneSkill()
    const listed = path.join(root, 'press-brake', 'references', 'dies.md')
    await fs.rm(listed)
    await fs.symlink(path.join(base, 'secret.md'), listed)

    expect(await readSkillFile(skill, 'references/dies.md')).toBeNull()
  })

  it('answers null when a listed file has since been deleted', async () => {
    const skill = await oneSkill()
    await fs.rm(path.join(root, 'press-brake', 'references', 'dies.md'))

    expect(await readSkillFile(skill, 'references/dies.md')).toBeNull()
  })
})
