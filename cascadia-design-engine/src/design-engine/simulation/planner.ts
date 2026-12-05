// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Cascadia PLM LLC

/**
 * The simulation planner: which checks this design gets.
 *
 * Two kinds of check, planned two ways. Some follow from what the design
 * contains and need no judgement — a board gets an electrical rules check, a
 * firmware unit gets built — so code creates those, the same every time.
 * Others need an engineer's reading of the requirements: which part carries
 * the load and how much, which joint sweeps through what range, what the
 * firmware should be seen doing. Those the model proposes, in one
 * tool-calling pass, through typed tools whose specs are validated against
 * the design before a check exists.
 *
 * The model never computes a coordinate here and never runs anything. It
 * names parts and interfaces; `check-specs.ts` resolves them when the check
 * runs.
 */

import { chat, maxIterations, toolDefinition } from '@tanstack/ai'
import { z } from 'zod'
import {
  streamChunkError,
  streamChunkErrorToError,
} from '../stages/stream-error'
import { boardFor } from '../stages/firmware'
import { findSoftwareNodes } from '../electronics/board-brief'
import { describeWiring, wiringFor } from '../electronics/wiring'
import { activeRequirements } from '../types'
import { asServerTools, openSkillAccess } from '../skills'
import { isAssemblyNode, nodeStepFileKey } from '../bom-structure'
import {
  CHECK_DISCIPLINE,
  CHECK_ESTIMATED_SECONDS,
  EMULATED_BOARDS,
  engineeringCalculationSpecSchema,
  firmwareEmulationSpecSchema,
  massPropertiesSpecSchema,
  motionInterferenceSpecSchema,
  spiceSpecSchema,
  structuralFeaSpecSchema,
  validateCheckSpec,
} from './check-specs'
import {
  flattenWorldPlacements,
  nodeMaterial,
  worldInterfaceFrame,
} from './world-placements'
import type { WorldPlacement } from './world-placements'
import type {
  SimulationCheck,
  SimulationCheckKind,
  SimulationDiscipline,
} from '../multidomain-types'
import type { BomNodeDraft, DesignArtifacts } from '../types'
import type { SkillAccess } from '../skills'
import type { UsageAccumulator } from '@/ai/usage'
import { getAdapter, loadProviderConfig } from '@/ai/adapters'
import { maxOutputTokens } from '@/ai/chat-options'

// ============================================================================
// One tool-calling pass
// ============================================================================

/** A tool the model may call during a pass. `handle` validates its own input. */
export interface ToolPassTool {
  name: string
  description: string
  inputSchema: z.ZodType
  handle: (
    input: unknown,
  ) => Record<string, unknown> | Promise<Record<string, unknown>>
}

export interface ToolPassOptions {
  systemPrompt: string
  task: string
  tools: Array<ToolPassTool>
  /** Names the thread, for provider-side tracing. */
  purpose: string
  programId?: string | null
  /** Model turns allowed: the first, plus room to correct rejected calls. */
  maxTurns: number
  maxTokens?: number
  signal?: AbortSignal
  usage?: UsageAccumulator
  onProviderResolved?: (resolved: {
    provider: string | null
    model: string | null
  }) => void
  /** Told of every tool call and what it answered, as it happens. */
  onToolResult?: (
    name: string,
    input: unknown,
    result: Record<string, unknown>,
  ) => void
  /**
   * What has been recorded so far, in words, for a pass that has to start
   * again after a turn was cut off at the output limit.
   */
  describeProgress?: () => string
  /**
   * The skills this pass can consult. Left out, the pass opens the
   * repository itself; `null` runs it with none.
   */
  skills?: SkillAccess | null
}

/** A pass restarts this many times after a cut-off turn before giving up. */
const MAX_TRUNCATION_RESTARTS = 2

/**
 * One conversation in which the model calls tools and then stops. The
 * planner and the change proposer both take this as a parameter, defaulting
 * to `runToolPass`, so their tests drive the tools directly and no test
 * reaches a provider.
 */
export type ToolPass = (options: ToolPassOptions) => Promise<{ text: string }>

export const runToolPass: ToolPass = async (options) => {
  const providerConfig = await loadProviderConfig(
    options.programId ?? undefined,
  )
  options.onProviderResolved?.({
    provider: providerConfig.provider,
    model: providerConfig.model,
  })
  const adapter = getAdapter(providerConfig)

  const skills =
    options.skills === undefined
      ? await openSkillAccess({ purpose: options.purpose })
      : options.skills

  const tools = [
    ...options.tools.map((tool) =>
      toolDefinition({
        name: tool.name,
        description: tool.description,
        inputSchema: tool.inputSchema,
        outputSchema: z.record(z.string(), z.unknown()),
      } as never).server(async (input: unknown) => {
        const result = await tool.handle(input)
        options.onToolResult?.(tool.name, input, result)
        return result
      }),
    ),
    // Not reported through `onToolResult`: that callback is the caller's
    // view of its own tools, and a skill lookup is none of them.
    ...(skills ? asServerTools(skills) : []),
  ]
  const systemPrompts = [
    options.systemPrompt,
    ...(skills?.systemPrompt ? [skills.systemPrompt] : []),
  ]
  const turnLimit = options.maxTurns + (skills?.extraTurns ?? 0)

  const abortController = new AbortController()
  const chainAbort = () => abortController.abort()
  if (options.signal?.aborted) abortController.abort()
  else options.signal?.addEventListener('abort', chainAbort, { once: true })

  let text = ''
  let note = ''
  try {
    for (let attempt = 0; attempt <= MAX_TRUNCATION_RESTARTS; attempt++) {
      let truncated = false
      text = ''
      const stream = chat({
        adapter,
        systemPrompts,
        messages: [{ role: 'user', content: options.task + note }],
        tools,
        threadId: `${options.purpose}-${crypto.randomUUID()}`,
        modelOptions: maxOutputTokens(adapter, options.maxTokens ?? 64_000),
        agentLoopStrategy: maxIterations(turnLimit),
        toolExecution: 'sequential',
        abortController,
      } as never) as AsyncIterable<Record<string, unknown>>

      for await (const chunk of stream) {
        if (options.signal?.aborted) break
        options.usage?.observe(chunk as { type: string; usage?: unknown })
        const chunkError = streamChunkError(chunk)
        if (chunkError?.fatal) throw streamChunkErrorToError(chunkError)
        // Not fatal means cut off at the output limit. The provider discards
        // the tool calls of an unfinished turn, so that turn did nothing.
        if (chunkError) truncated = true
        if (chunk.type === 'TOOL_CALL_START') text = ''
        else if (
          chunk.type === 'TEXT_MESSAGE_CONTENT' &&
          typeof chunk.delta === 'string'
        ) {
          text += chunk.delta
        }
      }
      if (!truncated || options.signal?.aborted) break
      if (attempt === MAX_TRUNCATION_RESTARTS) {
        throw new Error(
          'The model kept running past its output limit before its tool calls could be recorded.',
        )
      }
      // Start again rather than continue: the cut-off turn is not in the
      // conversation, and what earlier turns recorded is described instead.
      note = `\n\n## Important\nYour previous attempt was cut off at the output limit, and every tool call in the unfinished turn was lost. ${options.describeProgress?.() ?? ''} Make at most TWO tool calls per turn, keep each one compact, and do not write long reasoning before calling a tool.`
    }
  } finally {
    options.signal?.removeEventListener('abort', chainAbort)
  }
  return { text: text.trim() }
}

// ============================================================================
// Deterministic checks
// ============================================================================

function newCheck(
  id: string,
  kind: SimulationCheckKind,
  fields: Pick<SimulationCheck, 'title' | 'description' | 'spec'> & {
    requirementTempIds?: Array<string>
    nodeTempIds: Array<string>
  },
): SimulationCheck {
  return {
    id,
    discipline: CHECK_DISCIPLINE[kind],
    kind,
    title: fields.title,
    description: fields.description,
    requirementTempIds: fields.requirementTempIds ?? [],
    nodeTempIds: fields.nodeTempIds,
    // Every check is ticked until the user unticks it.
    selected: true,
    estimatedSeconds: CHECK_ESTIMATED_SECONDS[kind],
    spec: fields.spec,
    status: 'planned',
  }
}

/** Margin held on every supply rail unless a requirement asks for another. */
const DEFAULT_POWER_MARGIN_PERCENT = 20

/**
 * The checks that follow from what the design contains. They are tied to no
 * requirement by default: a board that passes ERC is a sound board, not
 * evidence that the product measures temperature to half a degree, and a
 * requirement whose only tied check is a clean build would read `verified`.
 * The model may tie one to a requirement it genuinely is evidence for.
 */
export function deterministicChecks(
  artifacts: DesignArtifacts,
): Array<SimulationCheck> {
  const checks: Array<SimulationCheck> = []
  const root = artifacts.bom?.rootAssembly

  for (const board of artifacts.electronics?.boards ?? []) {
    const id = board.boardTempId
    checks.push(
      newCheck(`erc:${id}`, 'erc', {
        title: `Electrical rules check — ${board.name}`,
        description:
          'Re-renders the schematic in KiCad and runs its electrical rules check: unconnected pins, undriven power inputs, conflicting outputs. Passes with no ERC errors.',
        nodeTempIds: [id],
        spec: { boardTempId: id },
      }),
    )
    if (board.rails.length > 0) {
      checks.push(
        newCheck(`power_budget:${id}`, 'power_budget', {
          title: `Power budget — ${board.name}`,
          description: `Adds up the peak current of every load on each supply rail and checks the source can deliver it with ${DEFAULT_POWER_MARGIN_PERCENT}% to spare. Uses the currents the board design declares; it does not measure them.`,
          nodeTempIds: [id],
          spec: {
            boardTempId: id,
            marginPercent: DEFAULT_POWER_MARGIN_PERCENT,
          },
        }),
      )
    }
  }

  for (const unit of artifacts.firmware?.units ?? []) {
    const id = unit.softwareTempId
    const spec = { softwareTempId: id }
    checks.push(
      newCheck(`firmware_build:${id}`, 'firmware_build', {
        title: `Firmware build — ${unit.name}`,
        description: `Compiles the firmware for ${unit.platformBoard} and checks it fits the target's flash and RAM.`,
        nodeTempIds: [id],
        spec,
      }),
      newCheck(`firmware_unit_tests:${id}`, 'firmware_unit_tests', {
        title: `Firmware unit tests — ${unit.name}`,
        description:
          'Runs the firmware’s own unit tests on the host. They exercise its hardware-free logic — control laws, state machines, timing — not the pins.',
        nodeTempIds: [id],
        spec,
      }),
      newCheck(`firmware_static_analysis:${id}`, 'firmware_static_analysis', {
        title: `Firmware static analysis — ${unit.name}`,
        description:
          'Runs cppcheck over the source. Passes with no findings of severity error; warnings and style findings are reported but do not fail it.',
        nodeTempIds: [id],
        spec,
      }),
    )

    const software = root
      ? findSoftwareNodes(root).find((n) => n.tempId === id)
      : undefined
    const board =
      (unit.boardTempId
        ? artifacts.electronics?.boards.find(
            (b) => b.boardTempId === unit.boardTempId,
          )
        : undefined) ?? (software ? boardFor(artifacts, software) : undefined)
    const wiring = board ? undefined : wiringFor(artifacts, id)
    if (wiring && wiring.pinMap.length > 0) {
      checks.push(
        newCheck(
          `pin_compatibility:${wiring.controllerTempId}:${id}`,
          'pin_compatibility',
          {
            title: `Pin compatibility — ${unit.name} on ${wiring.name}`,
            description:
              'Holds the firmware to the wiring’s pin map: every signal is used, no pin is addressed by a literal number, and the firmware was built against the current pin map. Holds the wiring to the pinouts it was planned against: every wire lands on a terminal that exists, analog and PWM signals sit on pins that have those functions, no output is on an input-only, reserved or strapping pin, and no module output above the controller’s logic voltage reaches it. A module whose pinout was assumed is checked only against that assumption.',
            nodeTempIds: [wiring.controllerTempId, id],
            spec: {
              boardTempId: wiring.controllerTempId,
              softwareTempId: id,
            },
          },
        ),
      )
    }
    if (board && board.pinMap.length > 0) {
      checks.push(
        newCheck(
          `pin_compatibility:${board.boardTempId}:${id}`,
          'pin_compatibility',
          {
            title: `Pin compatibility — ${unit.name} on ${board.name}`,
            description:
              'Holds the firmware to the board’s pin map: every signal is used, no pin is addressed by a literal number, the firmware was built against the current pin map, and (on ATmega328P targets) ADC and PWM signals sit on pins that have those functions. It does not check that a pin is used in its declared mode, or pin capabilities on other MCUs.',
            nodeTempIds: [board.boardTempId, id],
            spec: { boardTempId: board.boardTempId, softwareTempId: id },
          },
        ),
      )
    }
  }

  return checks
}

// ============================================================================
// The brief
// ============================================================================

const fmt = (n: number) => String(Math.round(n * 100) / 100)
const fmtVec = (v: { x: number; y: number; z: number }) =>
  `(${fmt(v.x)}, ${fmt(v.y)}, ${fmt(v.z)})`

function bomOutline(root: BomNodeDraft): string {
  const lines: Array<string> = []
  // Where each part sits in the assembled product, first instance of each.
  const placed = new Map<string, WorldPlacement>()
  for (const placement of flattenWorldPlacements(root).placements) {
    if (!placed.has(placement.tempId)) placed.set(placement.tempId, placement)
  }
  const walk = (node: BomNodeDraft, depth: number) => {
    const indent = '  '.repeat(depth)
    const cad = node.cadGeneration
    const kind = cad?.stepFileKey
      ? 'part with geometry'
      : isAssemblyNode(node)
        ? 'assembly'
        : 'no geometry'
    const material = nodeMaterial(node)
    lines.push(
      `${indent}- ${node.name} [tempId ${node.tempId}] ${node.partType ?? '?'}${node.quantity > 1 ? ` ×${node.quantity}` : ''} — ${kind}${material ? `, material ${material}` : ''}`,
    )
    if (cad?.stepFileKey) {
      const box = cad.boundingBox
      if (box) {
        lines.push(
          `${indent}    bounds (part coordinates, mm): x ${fmt(box.minX)}..${fmt(box.maxX)}, y ${fmt(box.minY)}..${fmt(box.maxY)}, z ${fmt(box.minZ)}..${fmt(box.maxZ)}`,
        )
      }
      for (const frame of cad.interfaceFrames ?? []) {
        const intent = node.interfaces?.find((i) => i.id === frame.id)
        const placement = placed.get(node.tempId)
        const world = placement
          ? worldInterfaceFrame(root, placement, frame.id)
          : null
        lines.push(
          `${indent}    interface "${frame.id}": at ${fmtVec(frame.origin)} facing ${fmtVec(frame.axis)}${world ? `; in the assembled product at ${fmtVec(world.origin)} facing ${fmtVec(world.axis)}` : ''}${intent ? ` — ${intent.description}` : ''}`,
        )
      }
      // The children of a part with geometry are what it is made of.
      return
    }
    node.children.forEach((child) => walk(child, depth + 1))
  }
  walk(root, 0)
  return lines.join('\n')
}

function placementSummary(placements: Array<WorldPlacement>): string {
  return placements
    .slice(0, 80)
    .map(
      (p) =>
        `- ${p.instancePath} [tempId ${p.tempId}]: at ${fmtVec(p.transform.translation)} mm, rotated ${fmtVec(p.transform.rotation)}°`,
    )
    .join('\n')
}

const MAIN_SOURCE_CHARS = 8000

/** Everything the planner is told about the design. */
export function buildPlannerBrief(
  artifacts: DesignArtifacts,
  existing: Array<SimulationCheck>,
): string {
  const sections: Array<string> = []
  sections.push(`## Product\n${artifacts.description}`)

  const requirements = activeRequirements(artifacts.requirements)
  sections.push(
    '## Requirements\n' +
      (requirements.length > 0
        ? requirements
            .map(
              (r) =>
                `- [${r.tempId}] ${r.name} (${r.requirementType}, verified by ${r.verificationMethod}): ${r.description}`,
            )
            .join('\n')
        : '(none)'),
  )

  const root = artifacts.bom?.rootAssembly
  if (root) {
    sections.push(`## Bill of materials\n${bomOutline(root)}`)
    const { placements, issues } = flattenWorldPlacements(root)
    if (placements.length > 0) {
      sections.push(
        `## Where each part is (assembly coordinates, Z up)\n${placementSummary(placements)}`,
      )
    }
    if (issues.length > 0) {
      sections.push(
        `## Placement problems\nChecks that depend on positions will report these instead of a result:\n${issues.map((i) => `- ${i}`).join('\n')}`,
      )
    }
  }

  for (const wiring of artifacts.electronics?.wirings ?? []) {
    sections.push(
      [
        `## Wired controller: ${wiring.name} [tempId ${wiring.controllerTempId}]`,
        'There is no circuit board: bought modules joined by wires. No ERC, power-budget or SPICE check applies to it.',
        'Pin map:',
        ...wiring.pinMap.map(
          (p) =>
            `- ${p.signal}: ${p.function}${p.activeLow ? ', active low' : ''} on framework pin ${p.frameworkPin} (net ${p.net})`,
        ),
        describeWiring(wiring),
      ].join('\n'),
    )
  }

  for (const board of artifacts.electronics?.boards ?? []) {
    sections.push(
      [
        `## Board: ${board.name} [tempId ${board.boardTempId}]`,
        'Rails:',
        ...board.rails.map(
          (r) =>
            `- ${r.net}: ${r.voltage} V from ${r.sourceRef} (up to ${r.maxCurrentMa} mA); loads ${r.loads.map((l) => `${l.ref} ${l.typicalMa}/${l.peakMa} mA`).join(', ') || 'none'}`,
        ),
        'Pin map:',
        ...board.pinMap.map(
          (p) =>
            `- ${p.signal}: ${p.function}${p.activeLow ? ', active low' : ''} on framework pin ${p.frameworkPin} (net ${p.net})`,
        ),
        'Components:',
        ...board.circuit.components.map(
          (c) =>
            `- ${c.ref}: ${c.value}${c.description ? ` — ${c.description}` : ''}`,
        ),
        'Nets:',
        ...board.circuit.nets
          .slice(0, 80)
          .map(
            (n) =>
              `- ${n.name}: ${n.connections.map((c) => `${c.ref}.${c.pin}`).join(' ')}`,
          ),
      ].join('\n'),
    )
  }

  for (const unit of artifacts.firmware?.units ?? []) {
    const main = unit.files.find((f) => f.path === 'src/main.cpp')
    sections.push(
      [
        `## Firmware: ${unit.name} [tempId ${unit.softwareTempId}]`,
        `Target: ${unit.platformBoard} — ${EMULATED_BOARDS.has(unit.platformBoard) ? 'can be emulated' : 'CANNOT be emulated (no emulator for this MCU)'}.`,
        `Files: ${unit.files.map((f) => `${f.path} (${f.content.length} chars)`).join(', ')}`,
        main
          ? `src/main.cpp:\n\`\`\`cpp\n${main.content.slice(0, MAIN_SOURCE_CHARS)}${main.content.length > MAIN_SOURCE_CHARS ? '\n// … truncated' : ''}\n\`\`\``
          : '',
      ]
        .filter(Boolean)
        .join('\n'),
    )
  }

  if (existing.length > 0) {
    sections.push(
      '## Checks already planned\nThese run whatever you add. Do not duplicate them; tie one to a requirement with link_check_to_requirements only when it is real evidence for that requirement.\n' +
        existing.map((c) => `- [${c.id}] ${c.title}`).join('\n'),
    )
  }

  return sections.join('\n\n')
}

export const PLANNER_SYSTEM_PROMPT = `You are a senior verification engineer planning the simulations that will show whether a product design meets its requirements. You plan checks; you do not run them and you do not compute coordinates. Work in small turns: at most two tool calls per turn, each compact, with no long reasoning before them — a turn that runs past the output limit loses every tool call in it. Each check you add is executed later by a real solver against the real geometry, circuit and firmware.

## Your job
Read the requirements and the design, then add the checks that need engineering judgement, one tool call each. When you have added every check worth running, stop calling tools and reply with two or three sentences on what the plan covers and which requirements nothing can simulate.

Every check needs a title, a description a non-specialist can read (what it establishes, how, and what it does not), and requirementTempIds: the requirements it is direct evidence for. A requirement is reported verified only when every check tied to it passes, so tie a check to a requirement only if passing it really shows the requirement is met. Leave requirementTempIds empty for a check that is good practice but evidence for no stated requirement.

Take every load, limit, range and threshold from the requirements' own numbers. Where a requirement gives none, use a defensible engineering value and say in the description that you chose it.

## What each tool establishes — and what it cannot
- **add_mass_check**: total mass, centre of mass and tip-over stability of the whole assembly at rest, from the real solids. Give a mass for every purchased part (motors, boards, bearings: from the datasheet you know) and a density for any material other than PLA, PETG, ABS, aluminium and steel. It says nothing about dynamic loads.
- **add_motion_check**: sweeps one revolute or prismatic joint through its range and reports where solids collide. Add one for EVERY articulated joint in the design. Locate the joint by a part's interface frame (tempId + interfaceId) so it follows the part; list in ignorePairs the pairs that overlap by design (a shaft in its bore). The joint's axis is the interface's facing direction in the assembled product (given in the design below), and a positive value moves the parts ALONG that direction — so check which way the interface faces before choosing the range: to slide a lid off when its interface faces into the box, the travel is negative (min -25, max 0). For a part that is removed or opened, 0 is the assembled position and must itself be clear. List as moving only the parts that travel with the joint; everything else, however near, stays fixed. One joint per check; it does not simulate forces or several joints moving together.
- **add_fea_check**: linear static stress and deflection of ONE part, fixed at some faces and loaded at others. Tie each check to the requirement whose stated number it tests, even when that requirement also has clauses only a bench test can settle — say what remains untested in the description. Add one only for a part that carries real load — a bracket, an arm, a mount, a hook — not for covers, spacers or decorative parts. Locate fixtures and loads by the part's interface ids. Forces are in the part's own coordinates, in newtons, as the total over the face. Give real material properties; for printed plastic use conservative values (PLA: E 3500 MPa, ν 0.36, yield 50 MPa, and remember layer adhesion is weaker). It cannot model contact, fatigue, buckling, impact or anisotropy.
- **add_calculation_check**: a short Python script (math, statistics, numpy only) that assigns a dict \`results\`, with assertions on its values. For what closed-form engineering answers: torque and speed margins, gear ratios, battery life, thermal rise, bolt and bearing loads, tolerance stacks. State your inputs as named variables with units in comments.
- **add_spice_check**: an ngspice deck with measures and assertions. Use it only for an analog sub-circuit you can write a complete, self-contained deck for from the board's nets — a divider into an ADC, an LED or transistor drive stage, an RC filter, a regulator's load step with a simple model. Do not attempt a whole board, an MCU, or any part that needs a vendor model. Every line is netlist (start comments with *), at most one each of .op/.dc/.ac/.tran, no .control, .include or .lib. Keep every measurement strictly inside the swept or simulated interval: FIND ... AT= the last point of a sweep fails on rounding, so sweep a little past it (0 to 5.1 to measure at 5). Measure currents through a named voltage source.
- **add_emulation_check**: runs the built firmware in an emulator with scripted inputs and checks what it does on its pins and serial port. ONLY AVR targets can be emulated (uno, nanoatmega328, nanoatmega328new); ESP32 and RP2040 firmware cannot, so do not add one for them. The emulator sees a pin the firmware writes through its port (digitalWrite), not one driven by a timer's compare output (analogWrite, or OCnx hardware PWM): check PWM and duty behaviour through what the firmware prints, never through the level of the PWM pin. Base stimuli and expectations on what the firmware source actually does; pins are Arduino pin numbers or names, time is simulated milliseconds, at most 60 seconds.
- **link_check_to_requirements**: ties an already-planned check to requirements it is evidence for.

A tool call that names a part, interface, board or firmware unit that does not exist is rejected with the valid ids. Correct it and call again. Do not add two checks that establish the same thing.`

// ============================================================================
// The plan
// ============================================================================

const sharedFields = {
  title: z.string().min(1).max(160),
  description: z
    .string()
    .min(1)
    .max(1200)
    .describe(
      'What this establishes, how, and what it does not — for the person choosing whether to run it',
    ),
  requirementTempIds: z
    .array(z.string())
    .describe('Requirements this check is direct evidence for; may be empty'),
}

const nodeTempIdsField = z
  .array(z.string())
  .optional()
  .describe('BOM nodes this check is about: a change to any of them re-runs it')

const MAX_PROPOSED_CHECKS = 24

function slug(text: string): string {
  return (
    text
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-+|-+$/g, '')
      .slice(0, 48) || 'check'
  )
}

export interface PlanSimulationOptions {
  artifacts: DesignArtifacts
  programId?: string | null
  signal?: AbortSignal
  usage?: UsageAccumulator
  onProviderResolved?: ToolPassOptions['onProviderResolved']
  /** Defaults to the real model call; tests pass a fake. */
  toolPass?: ToolPass
  onToolResult?: ToolPassOptions['onToolResult']
  /**
   * Re-specify these checks instead of planning afresh: checks that could
   * not run as written (a load on a fixed face, a measurement outside the
   * sweep). The rest of `existing` is kept exactly as it is, results and all.
   */
  repair?: {
    existing: Array<SimulationCheck>
    broken: Array<SimulationCheck>
    /**
     * By check id: how the design changed under a check whose inputs are
     * written into it (a calculation). Such a check ran; it is rewritten
     * because it now describes a part that no longer exists.
     */
    revised?: Record<string, string>
  }
}

export interface SimulationPlan {
  checks: Array<SimulationCheck>
  /** The model's closing note on what the plan covers. */
  summary?: string
  /** Set when the judgement pass could not run; the deterministic checks stand. */
  modelError?: string
}

/** Whether the design holds anything the judgement pass could plan a check for. */
function hasSomethingToJudge(artifacts: DesignArtifacts): boolean {
  const root = artifacts.bom?.rootAssembly
  // Any part with geometry, not only a composed top assembly: a design whose
  // root failed to compose still has parts to weigh and load, sub-assemblies
  // to sweep, and requirements a calculation can answer. Requiring the root
  // meant one failed assembly silently left a whole design unchecked.
  const hasGeometry = (node: BomNodeDraft): boolean =>
    nodeStepFileKey(node) !== undefined || node.children.some(hasGeometry)
  return (
    (!!root && hasGeometry(root)) ||
    (artifacts.electronics?.boards.length ?? 0) > 0 ||
    (artifacts.electronics?.wirings?.length ?? 0) > 0 ||
    (artifacts.firmware?.units.length ?? 0) > 0
  )
}

/**
 * Build the check plan for a design: the deterministic checks, then whatever
 * the model proposes on top. Never throws for a model that failed — the
 * deterministic checks are still a plan, and `modelError` says what is
 * missing from it.
 */
export async function planSimulation(
  options: PlanSimulationOptions,
): Promise<SimulationPlan> {
  const { artifacts, repair } = options
  const broken = new Set(repair?.broken.map((c) => c.id))
  const checks = repair
    ? repair.existing.filter((c) => !broken.has(c.id))
    : deterministicChecks(artifacts)
  if (!repair && !hasSomethingToJudge(artifacts)) return { checks }

  const validRequirements = new Set(
    activeRequirements(artifacts.requirements).map((r) => r.tempId),
  )
  const ids = new Set(checks.map((c) => c.id))
  let proposed = 0

  const reject = (error: string) => ({ ok: false, error })

  const badRequirements = (requirementTempIds: Array<string>) => {
    const unknown = requirementTempIds.filter(
      (id) => !validRequirements.has(id),
    )
    return unknown.length > 0
      ? `Unknown requirement id${unknown.length === 1 ? '' : 's'}: ${unknown.join(', ')}. Valid ids: ${[...validRequirements].join(', ') || '(none)'}.`
      : null
  }

  /** Ids are built from what a check is about, so a re-plan reproduces them. */
  const uniqueId = (kind: SimulationCheckKind, key: string) => {
    const base = `${kind}:${key}`
    let id = base
    for (let n = 2; ids.has(id); n++) id = `${base}:${n}`
    ids.add(id)
    return id
  }

  const add = (
    kind: SimulationCheckKind,
    inputSchema: z.ZodType,
    idKey: (spec: Record<string, unknown>, title: string) => string,
  ) => {
    return (raw: unknown): Record<string, unknown> => {
      if (proposed >= MAX_PROPOSED_CHECKS) {
        return reject(
          `The plan already has ${MAX_PROPOSED_CHECKS} proposed checks. Stop adding checks and reply with your summary.`,
        )
      }
      const parsed = inputSchema.safeParse(raw)
      if (!parsed.success) {
        return reject(
          parsed.error.issues
            .slice(0, 6)
            .map((issue) => `${issue.path.join('.')}: ${issue.message}`)
            .join('; '),
        )
      }
      const input = parsed.data as {
        title: string
        description: string
        requirementTempIds: Array<string>
        nodeTempIds?: Array<string>
        discipline?: SimulationDiscipline
        spec: unknown
      }
      const unknown = badRequirements(input.requirementTempIds)
      if (unknown) return reject(unknown)

      const valid = validateCheckSpec(
        kind,
        input.spec,
        artifacts,
        input.nodeTempIds ?? [],
      )
      if (!valid.ok) return reject(valid.error)

      const check = newCheck(
        uniqueId(kind, idKey(valid.spec, input.title)),
        kind,
        {
          title: input.title,
          description: input.description,
          requirementTempIds: [...new Set(input.requirementTempIds)],
          nodeTempIds: valid.nodeTempIds,
          spec: valid.spec,
        },
      )
      // A calculation is about whatever it calculates: a rail's headroom is
      // an electrical check, a flexure's stress a mechanical one.
      if (input.discipline) check.discipline = input.discipline
      checks.push(check)
      proposed++
      return { ok: true, checkId: check.id }
    }
  }

  const tool = (
    name: string,
    description: string,
    kind: SimulationCheckKind,
    specSchema: z.ZodType,
    idKey: (spec: Record<string, unknown>, title: string) => string,
    withNodes = false,
    withDiscipline = false,
  ): ToolPassTool => {
    const inputSchema = z.object({
      ...sharedFields,
      ...(withNodes ? { nodeTempIds: nodeTempIdsField } : {}),
      ...(withDiscipline
        ? {
            discipline: z
              .enum(['mechanical', 'electrical', 'software'])
              .describe(
                'Which part of the design the calculation is about: electrical for currents, voltages, power and signal timing; software for firmware timing and memory; mechanical for everything physical.',
              ),
          }
        : {}),
      spec: specSchema,
    })
    return {
      name,
      description,
      inputSchema,
      handle: add(kind, inputSchema, idKey),
    }
  }

  const str = (value: unknown) => (typeof value === 'string' ? value : '')
  const tools: Array<ToolPassTool> = [
    tool(
      'add_mass_check',
      'Mass, centre of mass and tip-over stability of the whole assembly.',
      'mass_properties',
      massPropertiesSpecSchema,
      () => 'assembly',
    ),
    tool(
      'add_motion_check',
      'Sweep one joint through its range and report collisions.',
      'motion_interference',
      motionInterferenceSpecSchema,
      (spec) => {
        const joint = spec.joint as { at: Record<string, unknown> }
        const moving = spec.movingTempIds as Array<string>
        return str(joint.at.tempId) && str(joint.at.interfaceId)
          ? `${str(joint.at.tempId)}:${str(joint.at.interfaceId)}`
          : [...moving].sort().join('+')
      },
    ),
    tool(
      'add_fea_check',
      'Static stress and deflection of one load-bearing part.',
      'structural_fea',
      structuralFeaSpecSchema,
      (spec) => str(spec.partTempId),
    ),
    tool(
      'add_calculation_check',
      'A closed-form engineering calculation with assertions on its results.',
      'engineering_calculation',
      engineeringCalculationSpecSchema,
      (_spec, title) => slug(title),
      true,
      true,
    ),
    tool(
      'add_spice_check',
      'An ngspice simulation of one self-contained analog sub-circuit.',
      'spice',
      spiceSpecSchema,
      (_spec, title) => slug(title),
      true,
    ),
  ]

  // Offered only when there is something it could run on: a tool the worker
  // would answer `supported: false` to is a check that can only ever error.
  const emulable = (artifacts.firmware?.units ?? []).some((u) =>
    EMULATED_BOARDS.has(u.platformBoard),
  )
  if (emulable) {
    tools.push(
      tool(
        'add_emulation_check',
        'Run AVR firmware in an emulator with scripted inputs and check its pins and serial output.',
        'firmware_emulation',
        firmwareEmulationSpecSchema,
        (spec) => str(spec.softwareTempId),
      ),
    )
  }

  const linkSchema = z.object({
    checkId: z.string(),
    requirementTempIds: z.array(z.string()).min(1),
    replace: z
      .boolean()
      .optional()
      .describe(
        'Replace the requirements the check is tied to with this list, instead of adding to them. Use it to correct a wrong link.',
      ),
  })
  tools.push({
    name: 'link_check_to_requirements',
    description:
      'Tie an already-planned check to requirements it is direct evidence for, or (with replace) correct the requirements it is tied to.',
    inputSchema: linkSchema,
    handle: (raw) => {
      const parsed = linkSchema.safeParse(raw)
      if (!parsed.success)
        return reject('checkId and requirementTempIds are required')
      const check = checks.find((c) => c.id === parsed.data.checkId)
      if (!check) {
        return reject(
          `No check "${parsed.data.checkId}". Planned checks: ${checks.map((c) => c.id).join(', ')}.`,
        )
      }
      const unknown = badRequirements(parsed.data.requirementTempIds)
      if (unknown) return reject(unknown)
      check.requirementTempIds = [
        ...new Set([
          ...(parsed.data.replace ? [] : check.requirementTempIds),
          ...parsed.data.requirementTempIds,
        ]),
      ]
      return { ok: true, checkId: check.id }
    },
  })

  try {
    const pass = await (options.toolPass ?? runToolPass)({
      systemPrompt: PLANNER_SYSTEM_PROMPT,
      task: repair
        ? `${buildPlannerBrief(artifacts, checks.slice())}\n\n## Checks to set up again\nThese checks either could not run as specified, or describe a part or firmware that has since been changed. Nothing about the design as it is now is known from them.\n${repair.broken
            .map(
              (c) =>
                `### ${c.title} (${c.kind})\nDescription: ${c.description}\nRequirements: ${c.requirementTempIds.join(', ') || '(none)'}\n${
                  repair.revised?.[c.id]
                    ? `The design changed under it: ${repair.revised[c.id]}`
                    : `Why it could not run: ${c.summary ?? ''} ${c.detail ?? ''}`
                }\nSpec as planned:\n\`\`\`json\n${JSON.stringify(c.spec, null, 1).slice(0, 6000)}\n\`\`\``,
            )
            .join(
              '\n\n',
            )}\n\n## Task\nAdd each of these checks again with a spec that fixes what stopped it, keeping its title and requirements. Fix the set-up, not the question: the same part, load and limits, applied in a way the tool can run (a load on a face no fixture holds, a measurement inside the simulated interval). For a check the design changed under, write it again with its inputs taken from the changes listed (the latest value of each dimension wins; a dimension no change mentions keeps its value), and keep the method, every assertion and every limit exactly as they are — the question is whether the changed design now meets the same limit. Leave a check out only when the tool cannot do what it asks, and say so. Add no other checks.`
        : `${buildPlannerBrief(artifacts, checks.slice())}\n\n## Task\nAdd the checks this design needs, then stop and summarise.`,
      tools,
      purpose: 'simulation-plan',
      programId: options.programId,
      // Every tool call is a turn, and a rejected spec earns a correction.
      maxTurns: MAX_PROPOSED_CHECKS * 2 + 4,
      signal: options.signal,
      usage: options.usage,
      onProviderResolved: options.onProviderResolved,
      onToolResult: options.onToolResult,
      describeProgress: () =>
        proposed > 0
          ? `These checks were recorded before that and must not be added again: ${checks
              .slice(-proposed)
              .map((c) => `${c.id} ("${c.title}")`)
              .join('; ')}.`
          : 'Nothing was recorded.',
    })
    return { checks, summary: pass.text || undefined }
  } catch (error) {
    // Whatever the model managed to add before failing was validated; keep it.
    return {
      checks,
      modelError: error instanceof Error ? error.message : String(error),
    }
  }
}

/**
 * Carry the user's choices across a re-plan. A check whose id survives keeps
 * its tick; everything else about it is the new plan's, and its result is
 * dropped — a re-plan happens because the design changed.
 */
export function mergePlan(
  previous: Array<SimulationCheck> | undefined,
  planned: Array<SimulationCheck>,
): Array<SimulationCheck> {
  const before = new Map((previous ?? []).map((check) => [check.id, check]))
  return planned.map((check) => {
    const earlier = before.get(check.id)
    return earlier ? { ...check, selected: earlier.selected } : check
  })
}
