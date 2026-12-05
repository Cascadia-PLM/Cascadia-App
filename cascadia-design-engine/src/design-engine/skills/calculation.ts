// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Cascadia PLM LLC

/**
 * A skill's calculation: a markdown file that documents a formula and, in the
 * same breath, is the formula.
 *
 *   ---
 *   name: bolt-preload
 *   description: Preload and tightening torque for a bolt
 *   inputs:
 *     d: { unit: mm, description: Nominal thread diameter, min: 1, max: 100 }
 *     K: { description: Nut factor, default: 0.2 }
 *   outputs:
 *     T: { unit: N·m, description: Tightening torque }
 *   examples:
 *     - inputs: { d: 8, … }
 *       expect: { T: 25.5 }
 *   ---
 *   When it applies, what it assumes, where it comes from.
 *
 *   ```calc
 *   Fi = 0.75 * At * Sp
 *   T  = K * d * Fi / 1000
 *   ```
 *
 * The frontmatter is the contract — what goes in, in what unit, and what
 * comes out; the `calc` blocks are assignments run top to bottom. Every other
 * harness reads the file as the documentation it also is.
 *
 * Checked when the skill is loaded, not when a model first calls it: a
 * formula that names something undefined, an output nothing assigns, or an
 * example whose answer has drifted from the formula keeps the calculation
 * out of the catalog and is reported to whoever maintains the skill.
 */

import { z } from 'zod'
import {
  CONSTANTS,
  ExpressionError,
  checkExpression,
  evaluateExpression,
  parseExpression,
} from './expression'
import { splitFrontmatter } from './frontmatter'
import type { Expression } from './expression'
import type {
  CalculationExample,
  CalculationStep,
  SkillCalculation,
} from './types'

/** Variable names a formula may use: a letter, then letters, digits, `_`. */
const VARIABLE = /^[A-Za-z_][A-Za-z0-9_]*$/
/** What a calculation may be called: the same shape as a skill's name. */
const CALCULATION_NAME = /^[a-z0-9]+(?:-[a-z0-9]+)*$/

const DEFAULT_TOLERANCE = 0.005

const inputSchema = z.object({
  unit: z.coerce.string().optional(),
  description: z.string().optional(),
  default: z.number().optional(),
  min: z.number().optional(),
  max: z.number().optional(),
})

const outputSchema = z.object({
  unit: z.coerce.string().optional(),
  description: z.string().optional(),
})

const frontmatterSchema = z.object({
  name: z.string().regex(CALCULATION_NAME).max(64),
  description: z.string().trim().min(1).max(1024),
  // `null` is how YAML reads a key with nothing under it.
  inputs: z.record(z.string(), inputSchema.nullable()).default({}),
  outputs: z.record(z.string(), outputSchema.nullable()),
  examples: z
    .array(
      z.object({
        inputs: z.record(z.string(), z.number()).default({}),
        expect: z.record(z.string(), z.number()),
        tolerance: z.number().positive().max(0.5).optional(),
      }),
    )
    .default([]),
})

interface CompiledStep extends CalculationStep {
  expression: Expression
}

/**
 * The parsed formulas, kept beside the public description rather than in it:
 * the description is what goes over the wire to the admin page and into a
 * tool result, and an expression tree belongs in neither.
 */
const compiled = new WeakMap<SkillCalculation, Array<CompiledStep>>()

/** A calculation that is ready to run, or the reasons it is not. */
export type ParsedCalculation =
  | { ok: true; calculation: SkillCalculation }
  | { ok: false; problems: Array<string> }

/** Every ```calc fenced block in a markdown body, joined in order. */
function calcBlocks(body: string): string {
  const blocks: Array<string> = []
  const fence = /^```calc[ \t]*\r?\n([\s\S]*?)^```[ \t]*$/gm
  for (const match of body.matchAll(fence)) blocks.push(match[1] ?? '')
  return blocks.join('\n')
}

function zodProblems(error: z.ZodError): Array<string> {
  return error.issues.map((issue) =>
    issue.path.length > 0
      ? `${issue.path.join('.')}: ${issue.message}`
      : issue.message,
  )
}

/**
 * Read one calculation file. `expectedName` is the file's name without its
 * extension: the two must agree, because the file name is what a model is
 * shown and the frontmatter name is what an author reads.
 */
export function parseCalculation(
  text: string,
  path: string,
  expectedName: string,
): ParsedCalculation {
  const split = splitFrontmatter(text)
  if (!split.ok) return { ok: false, problems: [split.problem] }

  const parsed = frontmatterSchema.safeParse(split.data)
  if (!parsed.success) {
    return { ok: false, problems: zodProblems(parsed.error) }
  }
  const front = parsed.data
  const problems: Array<string> = []

  if (front.name !== expectedName) {
    problems.push(
      `name "${front.name}" does not match its file name "${expectedName}"`,
    )
  }
  for (const name of [
    ...Object.keys(front.inputs),
    ...Object.keys(front.outputs),
  ]) {
    if (!VARIABLE.test(name)) {
      problems.push(
        `"${name}" is not a usable variable name (letters, digits and _ only)`,
      )
    }
  }

  // Each line of a calc block is `name = expression`; `#` starts a comment.
  const steps: Array<CompiledStep> = []
  const defined = new Set(Object.keys(front.inputs))
  for (const rawLine of calcBlocks(split.body).split('\n')) {
    const line = (rawLine.split('#')[0] ?? '').trim()
    if (!line) continue
    const assignment = /^([A-Za-z_][A-Za-z0-9_]*)\s*=(?!=)\s*(.+)$/.exec(line)
    const target = assignment?.[1]
    const source = assignment?.[2]
    if (!target || !source) {
      problems.push(`"${line}" is not of the form name = expression`)
      continue
    }
    if (Object.hasOwn(front.inputs, target)) {
      problems.push(`"${target}" is an input and cannot be assigned`)
      continue
    }
    if (Object.hasOwn(CONSTANTS, target)) {
      problems.push(`"${target}" is a built-in constant and cannot be assigned`)
      continue
    }
    try {
      const expression = parseExpression(source)
      for (const problem of checkExpression(expression, defined)) {
        problems.push(`in "${line}": ${problem}`)
      }
      steps.push({ target, source, expression })
      defined.add(target)
    } catch (error) {
      problems.push(
        error instanceof ExpressionError ? error.message : String(error),
      )
    }
  }

  if (steps.length === 0) {
    problems.push('it has no ```calc block with a formula in it')
  }
  if (Object.keys(front.outputs).length === 0) {
    problems.push('it declares no outputs')
  }
  for (const name of Object.keys(front.outputs)) {
    if (!steps.some((step) => step.target === name)) {
      problems.push(`output "${name}" is never assigned`)
    }
  }
  if (problems.length > 0) return { ok: false, problems }

  const calculation: SkillCalculation = {
    name: front.name,
    description: front.description,
    path,
    inputs: Object.fromEntries(
      Object.entries(front.inputs).map(([name, input]) => [name, input ?? {}]),
    ),
    outputs: Object.fromEntries(
      Object.entries(front.outputs).map(([name, output]) => [
        name,
        output ?? {},
      ]),
    ),
    examples: front.examples,
    steps: steps.map(({ target, source }) => ({ target, source })),
  }
  compiled.set(calculation, steps)

  const exampleProblems = checkExamples(calculation)
  if (exampleProblems.length > 0) {
    return { ok: false, problems: exampleProblems }
  }
  return { ok: true, calculation }
}

/** A number as it is reported: six significant figures, no float dust. */
function tidy(value: number): number {
  return Number(value.toPrecision(6))
}

export interface CalculationValue {
  value: number
  unit?: string
  description?: string
}

export type CalculationRun =
  | {
      ok: true
      outputs: Record<string, CalculationValue>
      /** Every other value the formulas assigned on the way. */
      intermediates: Record<string, number>
      /** The inputs as used, defaults filled in. */
      inputs: Record<string, number>
    }
  | { ok: false; error: string }

const withUnit = (value: number, unit?: string): string =>
  unit ? `${value} ${unit}` : String(value)

/**
 * Run a calculation. Never throws for a bad input: the caller is a model, and
 * what it needs is a sentence saying what to send instead.
 */
export function runCalculation(
  calculation: SkillCalculation,
  given: Record<string, unknown>,
): CalculationRun {
  const steps = compiled.get(calculation)
  if (!steps) {
    return { ok: false, error: 'This calculation was not loaded correctly.' }
  }

  const unknown = Object.keys(given).filter(
    (name) => !Object.hasOwn(calculation.inputs, name),
  )
  if (unknown.length > 0) {
    return {
      ok: false,
      error: `Unknown input(s): ${unknown.join(', ')}. This calculation takes: ${Object.keys(calculation.inputs).join(', ')}.`,
    }
  }

  const scope: Record<string, number> = {}
  for (const [name, spec] of Object.entries(calculation.inputs)) {
    const raw = given[name] ?? spec.default
    if (raw === undefined) {
      return {
        ok: false,
        error: `Input "${name}" is required${spec.unit ? ` (${spec.unit})` : ''}${spec.description ? `: ${spec.description}` : ''}.`,
      }
    }
    if (typeof raw !== 'number' || !Number.isFinite(raw)) {
      return { ok: false, error: `Input "${name}" must be a number.` }
    }
    if (spec.min !== undefined && raw < spec.min) {
      return {
        ok: false,
        error: `Input "${name}" = ${withUnit(raw, spec.unit)} is below the smallest value this calculation accepts (${withUnit(spec.min, spec.unit)}). Check the unit.`,
      }
    }
    if (spec.max !== undefined && raw > spec.max) {
      return {
        ok: false,
        error: `Input "${name}" = ${withUnit(raw, spec.unit)} is above the largest value this calculation accepts (${withUnit(spec.max, spec.unit)}). Check the unit.`,
      }
    }
    scope[name] = raw
  }
  const inputs = { ...scope }

  for (const step of steps) {
    let value: number
    try {
      value = evaluateExpression(step.expression, scope)
    } catch (error) {
      return {
        ok: false,
        error: `${step.target} = ${step.source}: ${error instanceof Error ? error.message : String(error)}`,
      }
    }
    if (!Number.isFinite(value)) {
      return {
        ok: false,
        error: `"${step.target} = ${step.source}" has no finite value for these inputs (a division by zero, or a root or logarithm of a negative number).`,
      }
    }
    scope[step.target] = value
  }

  const outputs: Record<string, CalculationValue> = {}
  for (const [name, spec] of Object.entries(calculation.outputs)) {
    outputs[name] = { value: tidy(scope[name] ?? NaN), ...spec }
  }
  const intermediates: Record<string, number> = {}
  for (const step of steps) {
    if (!Object.hasOwn(calculation.outputs, step.target)) {
      intermediates[step.target] = tidy(scope[step.target] ?? NaN)
    }
  }
  return { ok: true, outputs, intermediates, inputs }
}

/** Run every example and say which ones no longer give their stated answer. */
function checkExamples(calculation: SkillCalculation): Array<string> {
  const problems: Array<string> = []
  calculation.examples.forEach((example: CalculationExample, index) => {
    const label = `example ${index + 1}`
    const run = runCalculation(calculation, example.inputs)
    if (!run.ok) {
      problems.push(`${label} does not run: ${run.error}`)
      return
    }
    const tolerance = example.tolerance ?? DEFAULT_TOLERANCE
    for (const [name, expected] of Object.entries(example.expect)) {
      const actual = run.outputs[name]?.value ?? run.intermediates[name]
      if (actual === undefined) {
        problems.push(`${label} expects "${name}", which is never assigned`)
        continue
      }
      // Relative, with a floor so an expected zero can be matched at all.
      const allowed = Math.max(Math.abs(expected) * tolerance, 1e-9)
      if (Math.abs(actual - expected) > allowed) {
        problems.push(
          `${label} expects ${name} = ${expected} but the formula gives ${actual}`,
        )
      }
    }
  })
  return problems
}
