// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Cascadia PLM LLC

/**
 * A calculation file is checked when it is loaded, and what it answers a
 * model is a number that goes into a design. The invariants: a file whose
 * formula and stated contract disagree is never offered, and a run either
 * returns finite numbers or says in words what was wrong with the inputs.
 */

import { describe, expect, it } from 'vitest'
import { parseCalculation, runCalculation } from './calculation'
import type { SkillCalculation } from './types'

const file = (options: {
  name?: string
  inputs?: string
  outputs?: string
  examples?: string
  calc?: string
}): string =>
  [
    '---',
    `name: ${options.name ?? 'stress'}`,
    'description: Stress from force and area',
    'inputs:',
    options.inputs ??
      '  force: { unit: N, min: 0 }\n  area: { unit: mm², min: 0.001, max: 100000 }\n  factor: { default: 2 }',
    'outputs:',
    options.outputs ?? '  stress: { unit: MPa }\n  allowable: { unit: N }',
    ...(options.examples ? ['examples:', options.examples] : []),
    '---',
    '',
    'Prose about the formula.',
    '',
    '```calc',
    options.calc ??
      '# a comment\nstress = force / area\nallowable = force / factor',
    '```',
    '',
  ].join('\n')

function load(text: string, name = 'stress'): SkillCalculation {
  const parsed = parseCalculation(text, `calculations/${name}.md`, name)
  if (!parsed.ok) throw new Error(parsed.problems.join('; '))
  return parsed.calculation
}

const problemsOf = (text: string, name = 'stress'): Array<string> => {
  const parsed = parseCalculation(text, `calculations/${name}.md`, name)
  return parsed.ok ? [] : parsed.problems
}

describe('loading a calculation', () => {
  it('accepts a file whose formulas assign every output', () => {
    const calculation = load(file({}))
    expect(calculation.name).toBe('stress')
    expect(Object.keys(calculation.inputs)).toEqual(['force', 'area', 'factor'])
    expect(calculation.steps.map((step) => step.target)).toEqual([
      'stress',
      'allowable',
    ])
  })

  it('refuses a file with no frontmatter or no formula', () => {
    expect(problemsOf('# Just prose\n')).not.toHaveLength(0)
    expect(problemsOf(file({ calc: '# nothing here' }))).not.toHaveLength(0)
  })

  it('refuses a name that differs from the file name', () => {
    expect(problemsOf(file({ name: 'other' }))).not.toHaveLength(0)
  })

  it('refuses a formula that uses a name nothing defines', () => {
    expect(
      problemsOf(file({ calc: 'stress = force / aera\nallowable = force' })),
    ).not.toHaveLength(0)
  })

  it('refuses a formula that uses a result before it is assigned', () => {
    expect(
      problemsOf(
        file({ calc: 'allowable = stress * 2\nstress = force / area' }),
      ),
    ).not.toHaveLength(0)
  })

  it('refuses an output that no formula assigns', () => {
    expect(
      problemsOf(file({ calc: 'stress = force / area' })),
    ).not.toHaveLength(0)
  })

  it('refuses assigning to an input or to a constant', () => {
    expect(
      problemsOf(
        file({ calc: 'force = 2\nstress = force / area\nallowable = force' }),
      ),
    ).not.toHaveLength(0)
    expect(
      problemsOf(
        file({ calc: 'pi = 3\nstress = force / area\nallowable = force' }),
      ),
    ).not.toHaveLength(0)
  })

  it('refuses a line that is not an assignment', () => {
    expect(
      problemsOf(
        file({
          calc: 'force / area\nstress = force / area\nallowable = force',
        }),
      ),
    ).not.toHaveLength(0)
  })

  it('accepts a file whose worked example matches its formula', () => {
    const calculation = load(
      file({
        examples:
          '  - inputs: { force: 1000, area: 50 }\n    expect: { stress: 20, allowable: 500 }',
      }),
    )
    expect(calculation.examples).toHaveLength(1)
  })

  // The reason examples exist: a formula edited without its documented
  // answer, or an answer typed wrong, must not reach a design.
  it('refuses a file whose worked example no longer matches', () => {
    expect(
      problemsOf(
        file({
          examples:
            '  - inputs: { force: 1000, area: 50 }\n    expect: { stress: 25 }',
        }),
      ),
    ).not.toHaveLength(0)
  })

  it('holds an example to its own tolerance when it states one', () => {
    const example = (tolerance: string) =>
      file({
        examples: `  - inputs: { force: 1000, area: 50 }\n    expect: { stress: 20.5 }\n    tolerance: ${tolerance}`,
      })
    expect(problemsOf(example('0.05'))).toHaveLength(0)
    expect(problemsOf(example('0.001'))).not.toHaveLength(0)
  })
})

describe('running a calculation', () => {
  const calculation = load(file({}))

  it('returns each output with its unit, and fills defaults', () => {
    const run = runCalculation(calculation, { force: 1000, area: 50 })
    expect(run.ok).toBe(true)
    if (!run.ok) return
    expect(run.outputs.stress).toMatchObject({ value: 20, unit: 'MPa' })
    expect(run.outputs.allowable).toMatchObject({ value: 500, unit: 'N' })
    expect(run.inputs).toEqual({ force: 1000, area: 50, factor: 2 })
  })

  it('reports values other formulas produced on the way', () => {
    const withStep = load(
      file({
        calc: 'ratio = force / area\nstress = ratio\nallowable = force / factor',
      }),
    )
    const run = runCalculation(withStep, { force: 10, area: 4 })
    expect(run.ok && run.intermediates).toEqual({ ratio: 2.5 })
  })

  it.each([
    ['a missing required input', { force: 1000 }],
    ['an input it does not take', { force: 1, area: 1, colour: 3 }],
    ['an input that is not a number', { force: '1000', area: 50 }],
    ['an input that is not finite', { force: Infinity, area: 50 }],
    ['an input below its minimum', { force: -1, area: 50 }],
    ['an input above its maximum', { force: 1, area: 1e9 }],
  ])('refuses %s, in words', (_label, inputs) => {
    const run = runCalculation(calculation, inputs)
    expect(run.ok).toBe(false)
    if (run.ok) return
    expect(run.error.length).toBeGreaterThan(10)
  })

  it('refuses rather than returns a result that is not a finite number', () => {
    const risky = load(
      file({
        inputs: '  force: {}\n  area: {}\n  factor: { default: 2 }',
        calc: 'stress = force / area\nallowable = sqrt(force)',
      }),
    )
    expect(runCalculation(risky, { force: 1, area: 0 }).ok).toBe(false)
    expect(runCalculation(risky, { force: -4, area: 1 }).ok).toBe(false)
    expect(runCalculation(risky, { force: 4, area: 1 }).ok).toBe(true)
  })
})
