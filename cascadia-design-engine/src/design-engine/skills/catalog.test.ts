// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Cascadia PLM LLC

/**
 * The catalog decides which text a model is told to follow when two
 * directories carry a skill of the same name, and the access object decides
 * what a model's tool call may return. Both are tested through the real
 * files of temporary directories.
 */

import { promises as fs } from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import {
  LOAD_SKILL_TOOL,
  READ_SKILL_FILE_TOOL,
  RUN_SKILL_CALCULATION_TOOL,
  openSkillAccess,
} from './access'
import {
  BUILT_IN_ORIGIN,
  SITE_ORIGIN,
  findBuiltInSkillsDirectory,
  loadSkillCatalog,
  registerSkillDirectory,
  resetSkillCatalog,
  resetSkillRegistry,
  skillDirectories,
} from './catalog'
import type { SkillUse } from './access'

let base: string

const skillMd = (name: string, body: string) =>
  `---\nname: ${name}\ndescription: About ${name}.\n---\n\n${body}\n`

const AREA_CALC =
  '---\nname: area\ndescription: Area of a rectangle\ninputs:\n  w: { unit: mm, min: 0 }\n  h: { unit: mm, min: 0 }\noutputs:\n  a: { unit: mm² }\n---\n```calc\na = w * h\n```\n'

async function write(relative: string, content: string): Promise<void> {
  const target = path.join(base, relative)
  await fs.mkdir(path.dirname(target), { recursive: true })
  await fs.writeFile(target, content)
}

beforeEach(async () => {
  base = await fs.mkdtemp(path.join(os.tmpdir(), 'skills-catalog-'))
  resetSkillRegistry()
  vi.stubEnv('DESIGN_ENGINE_SKILLS', '')
  vi.stubEnv('DESIGN_ENGINE_SKILLS_PATH', '')
})

afterEach(async () => {
  vi.unstubAllEnvs()
  resetSkillRegistry()
  await fs.rm(base, { recursive: true, force: true })
})

describe('where skills come from', () => {
  it('finds the built-in directory of this checkout', () => {
    const builtIn = findBuiltInSkillsDirectory()
    expect(builtIn).not.toBeNull()
    expect(builtIn!.split(path.sep).slice(-2)).toEqual([
      'cascadia-design-engine',
      'skills',
    ])
  })

  it('reads built-in, then registered, then the site path, in that order', async () => {
    await write('module/a/SKILL.md', skillMd('a', 'module'))
    await write('site-one/b/SKILL.md', skillMd('b', 'one'))
    await write('site-two/c/SKILL.md', skillMd('c', 'two'))
    registerSkillDirectory(path.join(base, 'module'), 'acme-module')
    vi.stubEnv(
      'DESIGN_ENGINE_SKILLS_PATH',
      [path.join(base, 'site-one'), path.join(base, 'site-two')].join(
        path.delimiter,
      ),
    )

    expect(skillDirectories().map((entry) => entry.origin)).toEqual([
      BUILT_IN_ORIGIN,
      'acme-module',
      SITE_ORIGIN,
      SITE_ORIGIN,
    ])
    const { skills } = await loadSkillCatalog()
    const origins = Object.fromEntries(
      skills.map((skill) => [skill.name, skill.origin]),
    )
    expect(origins).toMatchObject({ a: 'acme-module', b: 'site', c: 'site' })
  })

  // The promise made to a customer: your own skill of the same name is the
  // one the engine follows, without editing anything that ships.
  it('lets a site skill replace a built-in one of the same name', async () => {
    const before = await loadSkillCatalog()
    const builtIn = before.skills.find(
      (skill) => skill.name === 'fastener-selection',
    )
    expect(builtIn?.origin).toBe(BUILT_IN_ORIGIN)

    await write(
      'site/fastener-selection/SKILL.md',
      skillMd('fastener-selection', 'Use only Acme-approved fasteners.'),
    )
    vi.stubEnv('DESIGN_ENGINE_SKILLS_PATH', path.join(base, 'site'))
    const after = await loadSkillCatalog()

    const matches = after.skills.filter(
      (skill) => skill.name === 'fastener-selection',
    )
    expect(matches).toHaveLength(1)
    expect(matches[0]).toMatchObject({
      origin: SITE_ORIGIN,
      replaces: BUILT_IN_ORIGIN,
    })
    expect(matches[0]!.body).toContain('Acme-approved')
    // Everything it did not name is still there.
    expect(after.skills.length).toBe(before.skills.length)
  })

  it('lets the later of two site directories win', async () => {
    await write('one/shop-rules/SKILL.md', skillMd('shop-rules', 'first'))
    await write('two/shop-rules/SKILL.md', skillMd('shop-rules', 'second'))
    vi.stubEnv(
      'DESIGN_ENGINE_SKILLS_PATH',
      [path.join(base, 'one'), path.join(base, 'two')].join(path.delimiter),
    )

    const { skills } = await loadSkillCatalog()

    expect(
      skills.filter((skill) => skill.name === 'shop-rules').map((s) => s.body),
    ).toEqual(['second'])
  })

  it('reports a site directory that is missing and still loads the rest', async () => {
    vi.stubEnv('DESIGN_ENGINE_SKILLS_PATH', path.join(base, 'not-there'))

    const { skills, problems } = await loadSkillCatalog()

    expect(skills.length).toBeGreaterThan(0)
    expect(problems.some((problem) => problem.origin === SITE_ORIGIN)).toBe(
      true,
    )
  })

  it('shows an edit after the cache is reset', async () => {
    await write('site/shop-rules/SKILL.md', skillMd('shop-rules', 'old'))
    vi.stubEnv('DESIGN_ENGINE_SKILLS_PATH', path.join(base, 'site'))
    const body = async () =>
      (await loadSkillCatalog()).skills.find((s) => s.name === 'shop-rules')
        ?.body

    expect(await body()).toBe('old')
    await write('site/shop-rules/SKILL.md', skillMd('shop-rules', 'new'))
    // Within the cache's lifetime the earlier read is reused.
    expect(await body()).toBe('old')
    resetSkillCatalog()
    expect(await body()).toBe('new')
  })

  it.each(['off', 'OFF', 'false', '0', 'disabled'])(
    'has no skills at all when DESIGN_ENGINE_SKILLS is %s',
    async (setting) => {
      vi.stubEnv('DESIGN_ENGINE_SKILLS', setting)

      expect(await loadSkillCatalog()).toEqual({ skills: [], problems: [] })
      const access = await openSkillAccess()
      expect(access).toMatchObject({
        systemPrompt: null,
        tools: [],
        extraTurns: 0,
      })
    },
  )
})

describe('what a model can do with skills', () => {
  async function open(onUse?: (use: SkillUse) => void) {
    await write(
      'site/acme-press-brake/SKILL.md',
      skillMd('acme-press-brake', 'Bed length is 2500 mm.'),
    )
    await write('site/acme-press-brake/references/dies.md', '# Dies on hand\n')
    await write('site/acme-press-brake/calculations/area.md', AREA_CALC)
    await write('secret.md', 'not a skill file')
    vi.stubEnv('DESIGN_ENGINE_SKILLS_PATH', path.join(base, 'site'))
    const access = await openSkillAccess({ onUse })
    const call = (name: string, input: unknown) =>
      access.tools.find((tool) => tool.name === name)!.handle(input)
    return { access, call }
  }

  it('lists every skill in the system prompt and marks the organisation’s own', async () => {
    const { access } = await open()
    const prompt = access.systemPrompt ?? ''

    expect(prompt).toContain('`acme-press-brake` [site]')
    // Built-in skills carry no marker.
    expect(prompt).toMatch(/`fastener-selection` — /)
    expect(access.tools.map((tool) => tool.name)).toEqual([
      LOAD_SKILL_TOOL,
      READ_SKILL_FILE_TOOL,
      RUN_SKILL_CALCULATION_TOOL,
    ])
    expect(access.extraTurns).toBeGreaterThan(0)
  })

  it('loads a skill: guidance, reference files and calculation contracts', async () => {
    const { call } = await open()

    const loaded = await call(LOAD_SKILL_TOOL, { name: 'acme-press-brake' })

    expect(loaded).toMatchObject({
      name: 'acme-press-brake',
      origin: 'site',
      guidance: 'Bed length is 2500 mm.',
      files: ['references/dies.md'],
    })
    expect(loaded.calculations).toEqual([
      expect.objectContaining({
        name: 'area',
        assumptions: 'calculations/area.md',
      }),
    ])
  })

  it('answers an unknown skill with the names that exist', async () => {
    const { call } = await open()

    const answer = await call(LOAD_SKILL_TOOL, { name: 'no-such-skill' })

    expect(answer.error).toBeDefined()
    expect(answer.available).toContain('acme-press-brake')
  })

  it('reads a listed file and refuses anything else', async () => {
    const { call } = await open()

    expect(
      await call(READ_SKILL_FILE_TOOL, {
        skill: 'acme-press-brake',
        path: 'references/dies.md',
      }),
    ).toMatchObject({ content: '# Dies on hand\n' })

    for (const attempt of ['../../secret.md', '/etc/passwd', 'SKILL.md', 42]) {
      const answer = await call(READ_SKILL_FILE_TOOL, {
        skill: 'acme-press-brake',
        path: attempt,
      })
      expect(answer.content).toBeUndefined()
      expect(answer.error).toBeDefined()
    }
  })

  it('runs a calculation, and explains a refusal with what it expects', async () => {
    const { call } = await open()

    const ran = await call(RUN_SKILL_CALCULATION_TOOL, {
      skill: 'acme-press-brake',
      calculation: 'area',
      inputs: { w: 3, h: 4 },
    })
    expect(ran.outputs).toEqual({ a: { value: 12, unit: 'mm²' } })

    const refused = await call(RUN_SKILL_CALCULATION_TOOL, {
      skill: 'acme-press-brake',
      calculation: 'area',
      inputs: { w: 3 },
    })
    expect(refused.outputs).toBeUndefined()
    expect(refused.expects).toHaveProperty('h')

    const missing = await call(RUN_SKILL_CALCULATION_TOOL, {
      skill: 'acme-press-brake',
      calculation: 'volume',
      inputs: {},
    })
    expect(missing.calculations).toEqual(['area'])
  })

  it('records what was consulted, and only what succeeded', async () => {
    const seen: Array<SkillUse> = []
    const { access, call } = await open((use) => seen.push(use))

    await call(LOAD_SKILL_TOOL, { name: 'acme-press-brake' })
    await call(LOAD_SKILL_TOOL, { name: 'nope' })
    await call(READ_SKILL_FILE_TOOL, {
      skill: 'acme-press-brake',
      path: 'references/dies.md',
    })
    await call(READ_SKILL_FILE_TOOL, {
      skill: 'acme-press-brake',
      path: '../x',
    })
    await call(RUN_SKILL_CALCULATION_TOOL, {
      skill: 'acme-press-brake',
      calculation: 'area',
      inputs: { w: 1, h: 1 },
    })

    expect(access.used().map((use) => [use.kind, use.detail])).toEqual([
      ['skill', undefined],
      ['file', 'references/dies.md'],
      ['calculation', 'area'],
    ])
    expect(seen).toEqual(access.used())
  })

  // A model that loops on lookups must run out of them, not out of the
  // stage's time: past the allowance every skill tool answers with an error.
  it('stops answering after a bounded number of lookups', async () => {
    const { call } = await open()
    let answer: Record<string, unknown> = {}
    for (let index = 0; index < 60; index++) {
      answer = await call(LOAD_SKILL_TOOL, { name: 'acme-press-brake' })
    }
    expect(answer.guidance).toBeUndefined()
    expect(answer.error).toBeDefined()
  })
})
