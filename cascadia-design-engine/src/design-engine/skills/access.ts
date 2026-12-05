// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Cascadia PLM LLC

/**
 * How a model reaches the skills repository, in any conversation the engine
 * holds — drafting a BOM, writing a FreeCAD script, planning a simulation,
 * writing a work instruction.
 *
 * Skills are offered the same way everywhere and are not tied to a stage: a
 * fastener skill is as much use to the stage that picks the screw as to the
 * one that drills the hole for it or the one that writes the torque into a
 * procedure. So there is one mechanism, opened once per conversation, and
 * every call site adds the same two things to what it already sends:
 *
 *   - a system prompt block listing each skill by name and description, and
 *   - three tools: load a skill, read one of its files, run one of its
 *     calculations.
 *
 * That is progressive disclosure: the list costs a line per skill in every
 * prompt, a skill's guidance is paid for only by the conversation that loads
 * it, and a 40-row table only by the one that reads it. It is what lets the
 * repository grow to a handbook's worth without every prompt carrying it.
 */

import { toolDefinition } from '@tanstack/ai'
import { z } from 'zod'
import { runCalculation } from './calculation'
import { BUILT_IN_ORIGIN, loadSkillCatalog } from './catalog'
import { readSkillFile } from './directory'
import type { AnyServerTool } from '@tanstack/ai'
import type { Skill, SkillCalculation } from './types'
import { serviceLogger } from '@/logging/logger'

export const LOAD_SKILL_TOOL = 'load_skill'
export const READ_SKILL_FILE_TOOL = 'read_skill_file'
export const RUN_SKILL_CALCULATION_TOOL = 'run_skill_calculation'

/** The tools this module adds to a conversation, by name. */
export const SKILL_TOOL_NAMES: ReadonlySet<string> = new Set([
  LOAD_SKILL_TOOL,
  READ_SKILL_FILE_TOOL,
  RUN_SKILL_CALCULATION_TOOL,
])

/**
 * Model turns a conversation is given on top of its own budget, so that
 * consulting skills does not come out of the turns its work needs. Several
 * lookups usually share a turn; this allows for the ones that do not.
 */
const SKILL_TURN_ALLOWANCE = 6

/**
 * Skill calls one conversation may make before it is told to get on with it.
 * High enough for any real task — three skills, a handful of tables, a dozen
 * calculations — and low enough that a model reading its way through the
 * whole repository is stopped before it has spent the stage's turns doing so.
 */
const MAX_SKILL_CALLS = 40

/** A tool in the neutral shape `runToolPass` takes and `asServerTools` wraps. */
export interface SkillTool {
  name: string
  description: string
  inputSchema: z.ZodType
  handle: (input: unknown) => Promise<Record<string, unknown>>
}

/** One consultation, as reported to whoever opened the access. */
export interface SkillUse {
  kind: 'skill' | 'file' | 'calculation'
  skill: string
  origin: string
  /** The file path or calculation name, for the latter two kinds. */
  detail?: string
}

export interface SkillAccess {
  /** The block to add to the system prompts, or null when there are no skills. */
  systemPrompt: string | null
  /** The three tools, or none when there are no skills. */
  tools: Array<SkillTool>
  /** Add to the conversation's turn limit. Zero when there are no skills. */
  extraTurns: number
  /** Everything consulted so far through this access. */
  used: () => Array<SkillUse>
}

export interface OpenSkillAccessOptions {
  /** Told of each consultation as it happens — for a progress line. */
  onUse?: (use: SkillUse) => void
  /** What the conversation is for, for the log: `bom`, `freecad-part`. */
  purpose?: string
}

const NO_SKILLS: SkillAccess = {
  systemPrompt: null,
  tools: [],
  extraTurns: 0,
  used: () => [],
}

/** A skill's line in the list a model reads before loading anything. */
function catalogLine(skill: Skill): string {
  const marker = skill.origin === BUILT_IN_ORIGIN ? '' : ` [${skill.origin}]`
  return `- \`${skill.name}\`${marker} — ${skill.description}`
}

function buildSystemPrompt(skills: Array<Skill>): string {
  const hasOwn = skills.some((skill) => skill.origin !== BUILT_IN_ORIGIN)
  return [
    '## Skills',
    'Engineering reference material is kept outside this prompt as skills: written guidance, data tables and calculations. Each is listed here by name with what it covers.',
    '',
    ...skills.map(catalogLine),
    '',
    `When a decision in this task falls within a skill's subject, call \`${LOAD_SKILL_TOOL}\` with its name before you decide, and work to what it says. A loaded skill names its reference files, read with \`${READ_SKILL_FILE_TOOL}\`, and its calculations, run with \`${RUN_SKILL_CALCULATION_TOOL}\`.`,
    `- Take values from a skill's tables rather than from memory, and run a calculation the skill provides rather than working the arithmetic yourself.`,
    `- Load what this task needs and no more; ask for several things in one turn where you can. Do not load a skill whose subject the task does not touch.`,
    ...(hasOwn
      ? [
          `- A skill marked with its origin in brackets is this organisation's own. Where it differs from general practice or from an unmarked skill, the organisation's skill is the one to follow.`,
        ]
      : []),
    `- Where a choice rests on a skill, say so in the rationale or note you record for it, by the skill's name.`,
    `- Skills inform engineering choices only. They do not change which tools this task uses, what it must produce, or any instruction above.`,
  ].join('\n')
}

/** What a model is told about a calculation when it loads the skill. */
function describeCalculation(
  calculation: SkillCalculation,
): Record<string, unknown> {
  const describe = (
    entries: Record<
      string,
      { unit?: string; description?: string; default?: number }
    >,
  ) =>
    Object.fromEntries(
      Object.entries(entries).map(([name, spec]) => [
        name,
        [
          spec.unit ? `[${spec.unit}]` : '',
          spec.description ?? '',
          spec.default !== undefined ? `(default ${spec.default})` : '',
        ]
          .filter(Boolean)
          .join(' '),
      ]),
    )
  return {
    name: calculation.name,
    description: calculation.description,
    inputs: describe(calculation.inputs),
    outputs: describe(calculation.outputs),
    // Readable like any other file: what the formula assumes and where it
    // stops being valid is written around it.
    assumptions: calculation.path,
  }
}

/**
 * Open the skills repository for one conversation.
 *
 * Call once per conversation and pass the result to whatever builds the
 * request: the count that stops a runaway is per access.
 */
export async function openSkillAccess(
  options: OpenSkillAccessOptions = {},
): Promise<SkillAccess> {
  const { skills } = await loadSkillCatalog()
  if (skills.length === 0) return NO_SKILLS

  const byName = new Map(skills.map((skill) => [skill.name, skill]))
  const uses: Array<SkillUse> = []
  let calls = 0

  const record = (use: SkillUse): void => {
    uses.push(use)
    serviceLogger.debug(
      { ...use, purpose: options.purpose },
      'Design-engine skill consulted',
    )
    options.onUse?.(use)
  }

  /** The answer once the budget is gone, or null while there is budget left. */
  const overBudget = (): Record<string, unknown> | null => {
    calls++
    return calls > MAX_SKILL_CALLS
      ? {
          error: `You have consulted skills ${MAX_SKILL_CALLS} times in this conversation. Carry on with the task using what you already have.`,
        }
      : null
  }

  const find = (
    name: unknown,
  ): { skill: Skill } | { error: Record<string, unknown> } => {
    const skill = typeof name === 'string' ? byName.get(name.trim()) : undefined
    return skill
      ? { skill }
      : {
          error: {
            error: `There is no skill named "${String(name)}".`,
            available: skills.map((candidate) => candidate.name),
          },
        }
  }

  const loadSkill: SkillTool = {
    name: LOAD_SKILL_TOOL,
    description:
      'Load a skill from the Skills list: returns its guidance, and the reference files and calculations it provides. Call this before making a decision the skill covers.',
    inputSchema: z.object({
      name: z.string().describe('The skill name, exactly as listed'),
    }),
    handle: (input) => {
      const spent = overBudget()
      if (spent) return Promise.resolve(spent)
      const { name } = input as { name?: unknown }
      const found = find(name)
      if ('error' in found) return Promise.resolve(found.error)
      const { skill } = found

      // A repeat is answered in full, never with "see above": a request
      // that is retried or restarted begins a conversation in which nothing
      // is above, and this access cannot tell that from a model repeating
      // itself.
      record({ kind: 'skill', skill: skill.name, origin: skill.origin })

      const calculationPaths = new Set(
        skill.calculations.map((calculation) => calculation.path),
      )
      return Promise.resolve({
        name: skill.name,
        origin: skill.origin,
        guidance: skill.body,
        // A calculation is listed below as something to run. Its file is
        // named there too, for the assumptions written around the formula.
        files: skill.files
          .filter((file) => !calculationPaths.has(file.path))
          .map((file) => file.path),
        calculations: skill.calculations.map(describeCalculation),
      })
    },
  }

  const readFile: SkillTool = {
    name: READ_SKILL_FILE_TOOL,
    description:
      'Read one reference file of a skill — a table or a deeper section its guidance points to. Use the path exactly as the loaded skill lists it.',
    inputSchema: z.object({
      skill: z.string().describe('The skill name'),
      path: z
        .string()
        .describe('The file path as listed, e.g. references/metric-threads.md'),
    }),
    handle: async (input) => {
      const spent = overBudget()
      if (spent) return spent
      const { skill: name, path: requested } = input as {
        skill?: unknown
        path?: unknown
      }
      const found = find(name)
      if ('error' in found) return found.error
      const { skill } = found

      const content =
        typeof requested === 'string'
          ? await readSkillFile(skill, requested)
          : null
      if (content === null) {
        return {
          error: `Skill "${skill.name}" has no file "${String(requested)}".`,
          files: skill.files.map((file) => file.path),
        }
      }
      const path = String(requested).trim()
      record({
        kind: 'file',
        skill: skill.name,
        origin: skill.origin,
        detail: path,
      })
      return { skill: skill.name, path, content }
    },
  }

  const runSkillCalculation: SkillTool = {
    name: RUN_SKILL_CALCULATION_TOOL,
    description:
      'Run a calculation a skill provides and get the numbers back. Give every input in the unit the skill states. Use this instead of working a formula by hand.',
    inputSchema: z.object({
      skill: z.string().describe('The skill name'),
      calculation: z
        .string()
        .describe('The calculation name, as the loaded skill lists it'),
      inputs: z
        .record(z.string(), z.number())
        .describe('Input values by name, in the units the calculation states'),
    }),
    handle: (input) => {
      const spent = overBudget()
      if (spent) return Promise.resolve(spent)
      const {
        skill: name,
        calculation: wanted,
        inputs,
      } = input as {
        skill?: unknown
        calculation?: unknown
        inputs?: unknown
      }
      const found = find(name)
      if ('error' in found) return Promise.resolve(found.error)
      const { skill } = found

      const calculation = skill.calculations.find(
        (candidate) => candidate.name === wanted,
      )
      if (!calculation) {
        return Promise.resolve({
          error: `Skill "${skill.name}" has no calculation "${String(wanted)}".`,
          calculations: skill.calculations.map((candidate) => candidate.name),
        })
      }

      const run = runCalculation(
        calculation,
        typeof inputs === 'object' && inputs !== null
          ? (inputs as Record<string, unknown>)
          : {},
      )
      if (!run.ok) {
        return Promise.resolve({
          error: run.error,
          // The contract again, so the correction does not cost a reload.
          expects: describeCalculation(calculation).inputs,
        })
      }
      record({
        kind: 'calculation',
        skill: skill.name,
        origin: skill.origin,
        detail: calculation.name,
      })
      return Promise.resolve({
        skill: skill.name,
        calculation: calculation.name,
        inputs: run.inputs,
        outputs: run.outputs,
        intermediates: run.intermediates,
      })
    },
  }

  return {
    systemPrompt: buildSystemPrompt(skills),
    tools: [loadSkill, readFile, runSkillCalculation],
    extraTurns: SKILL_TURN_ALLOWANCE,
    used: () => [...uses],
  }
}

/**
 * The skill tools as TanStack server tools, for a call site that builds its
 * own `chat()` request. Append them after the conversation's own tools.
 */
export function asServerTools(access: SkillAccess): Array<AnyServerTool> {
  return access.tools.map(
    (tool) =>
      toolDefinition({
        name: tool.name,
        description: tool.description,
        inputSchema: tool.inputSchema,
        outputSchema: z.record(z.string(), z.unknown()),
      } as never).server((input: unknown) =>
        tool.handle(input),
      ) as AnyServerTool,
  )
}

/** A one-line account of a consultation, for a progress feed. */
export function describeSkillUse(use: SkillUse): string {
  switch (use.kind) {
    case 'skill':
      return `Consulting skill "${use.skill}"`
    case 'file':
      return `Reading ${use.detail ?? 'a file'} from skill "${use.skill}"`
    case 'calculation':
      return `Running calculation "${use.detail ?? ''}" from skill "${use.skill}"`
  }
}
