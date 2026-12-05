// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Cascadia PLM LLC

/**
 * The board agent: one tool-calling conversation that designs one circuit
 * board, checked by KiCad at every step.
 *
 * The model authors a *circuit* — components with real KiCad symbols and
 * footprints, and the nets that join their pins — plus what the rest of the
 * design needs to know about the board: its outline and holes, where the
 * parts that poke through an enclosure sit, its supply rails, and which MCU
 * pin carries which signal. It never writes a KiCad file. The KiCad worker
 * renders the schematic, runs the electrical rules check, builds the board
 * and reports back; the model revises until the report is clean or its
 * attempt budget is spent. Same shape as the FreeCAD agent, for the same
 * reason: a language model is good at deciding what a design should be and
 * unreliable at a file format, and a deterministic tool that reports
 * precisely is what makes its output checkable.
 */

import { chat, maxIterations, toolDefinition } from '@tanstack/ai'
import { z } from 'zod'
import { runWorkerJob } from '../worker-job'
import { asServerTools, describeSkillUse, openSkillAccess } from '../skills'
import type { BoardDesign } from '../multidomain-types'
import type { SkillAccess } from '../skills'
import type { UsageAccumulator } from '@/ai/usage'
import type {
  EcadBoardBuildResult,
  EcadCircuitRenderResult,
} from '@/jobs/definitions/ecad/types'
import { getAdapter, loadProviderConfig } from '@/ai/adapters'
import { maxOutputTokens } from '@/ai/chat-options'
import {
  ecadBoardBuildResultSchema,
  ecadCircuitRenderResultSchema,
  ecadLibrarySearchResultSchema,
} from '@/jobs/definitions/ecad/types'

const KICAD_SERVICE = 'KiCad worker'
const MAX_TOKENS = 64_000
/** Design submissions per board. Library searches are not counted. */
export const DEFAULT_BOARD_ATTEMPTS = 8
const MAX_LIBRARY_SEARCHES = 40

export interface BoardAgentOptions {
  sessionId: string
  userId: string
  programId?: string | null
  /** The BOM node that is this board assembly. */
  boardTempId: string
  boardName: string
  /** Everything the model is told about the board: see `buildBoardBrief`. */
  brief: string
  /** On revision: the design to change, and why. */
  previous?: Pick<BoardDesign, 'circuit' | 'board' | 'rails' | 'pinMap'>
  feedback?: string
  maxAttempts?: number
  signal?: AbortSignal
  usage?: UsageAccumulator
  onProviderResolved?: (resolved: {
    provider: string | null
    model: string | null
  }) => void
  onProgress?: (text: string) => void
  /**
   * The skills this conversation can consult. Left out, the agent opens the
   * repository itself; `null` runs it with none.
   */
  skills?: SkillAccess | null
}

export type BoardAgentResult =
  | { success: true; design: BoardDesign; summary?: string }
  | {
      success: false
      errorMessage: string
      /** The last design tried, kept so the user can see how far it got. */
      design?: BoardDesign
    }

const pinRef = z.object({ ref: z.string(), pin: z.string() })

const designInputSchema = z.object({
  circuit: z.object({
    name: z.string(),
    components: z.array(
      z.object({
        ref: z.string().describe('Reference designator: R1, C3, U2, J1'),
        value: z
          .string()
          .describe('Value or part number: 10k, 100nF, AMS1117-3.3'),
        symbol: z
          .string()
          .describe('KiCad symbol id from search_kicad_library, e.g. Device:R'),
        footprint: z
          .string()
          .describe(
            'KiCad footprint id from search_kicad_library, e.g. Resistor_SMD:R_0805_2012Metric',
          ),
        description: z.string().optional(),
        bomTempId: z
          .string()
          .optional()
          .describe(
            'tempId of the BOM line this component is, when listed in the brief',
          ),
      }),
    ),
    nets: z.array(
      z.object({
        name: z.string(),
        connections: z.array(pinRef).min(1),
      }),
    ),
    noConnects: z.array(pinRef).optional(),
    powerFlags: z
      .array(z.string())
      .optional()
      .describe('Nets powered from off the board (connector supply pins, GND)'),
  }),
  board: z.object({
    widthMm: z.number().positive(),
    heightMm: z.number().positive(),
    thicknessMm: z.number().positive().optional(),
    cornerRadiusMm: z.number().min(0).optional(),
    mountingHoles: z.array(
      z.object({
        x: z.number(),
        y: z.number(),
        diameterMm: z.number().positive(),
      }),
    ),
    placements: z
      .array(
        z.object({
          ref: z.string(),
          x: z.number(),
          y: z.number(),
          rotationDeg: z.number(),
          side: z.enum(['top', 'bottom']),
        }),
      )
      .optional()
      .describe(
        'Positions (mm from the lower-left corner, +Y up) for parts whose location matters: connectors, LEDs, buttons, sensors, the MCU module. The rest are placed automatically.',
      ),
  }),
  rails: z.array(
    z.object({
      net: z.string(),
      voltage: z.number(),
      sourceRef: z.string(),
      maxCurrentMa: z.number().positive(),
      loads: z.array(
        z.object({
          ref: z.string(),
          typicalMa: z.number(),
          peakMa: z.number(),
        }),
      ),
    }),
  ),
  pinMap: z.array(
    z.object({
      signal: z
        .string()
        .describe('Name the firmware will use: LED_STATUS, I2C_SDA'),
      net: z.string(),
      mcuRef: z.string(),
      mcuPin: z.string().describe('The pin as the MCU symbol names it'),
      frameworkPin: z
        .string()
        .describe(
          'What firmware calls it: Arduino pin number/alias or GPIO number',
        ),
      function: z.enum([
        'gpio_out',
        'gpio_in',
        'pwm',
        'adc',
        'i2c_sda',
        'i2c_scl',
        'spi',
        'uart_tx',
        'uart_rx',
        'other',
      ]),
      activeLow: z.boolean().optional(),
      description: z.string().optional(),
    }),
  ),
  notes: z
    .string()
    .optional()
    .describe('One line on what changed since the last submission'),
})

type DesignInput = z.infer<typeof designInputSchema>

export const BOARD_SYSTEM_PROMPT = `You are a senior electronics engineer designing one printed circuit board for a product. You describe the circuit; KiCad draws and checks it. You never write KiCad files.

## Your job
Design a complete, working circuit for the board in the brief, and submit it with the submit_board_design tool. Read the report, fix what it flags, and submit again until it reports ok. Then stop calling tools and reply with two or three sentences: what the board does, its supply rails, and anything a reviewer should look at.

## What you submit
- **circuit.components**: every part on the board with a reference designator, a value, a KiCad **symbol** id and a KiCad **footprint** id. Both ids must exist in KiCad's libraries: find them with search_kicad_library before you use them, and read the symbol's pin list — pins are connected by the numbers and names that list gives, not by what you remember of the datasheet.
- **circuit.nets**: each net by name, with every (ref, pin) on it. A pin may be given by number or by name. Every pin of every component must be on a net, listed in noConnects, or be a pin the report says may float. Name power nets conventionally (GND, +5V, +3V3, +12V) and list in powerFlags the nets driven from off the board.
- **board**: outline size, mounting holes, and placements for the parts whose position matters to the product around the board — connectors at the edge they are reached from, indicators and buttons where the enclosure exposes them, a temperature sensor away from heat. Coordinates are millimetres from the lower-left corner with +Y up. Everything else is placed for you.
- **rails**: every supply net with its voltage, the part that supplies it, what that part can deliver, and the typical and peak current of each load on it.
- **pinMap**: every MCU pin the firmware touches — the signal name the firmware will use, the net, the MCU pin as its symbol names it, and the number or alias the firmware framework uses for that pin. This table is what the firmware is written from and checked against: it must be exactly what the circuit does.

## Design it properly
- A working board, not a block diagram: decoupling capacitors at every supply pin group, bulk capacitance at regulators per their datasheets, pull-ups on I2C and on open-drain or strapping pins, current-limiting resistors on LEDs, gate resistor and pull-down on a MOSFET, a flyback diode across an inductive load, the CC resistors a USB-C sink needs, the enable/reset/boot circuitry a module needs to start.
- Respect the MCU: use pins for functions they support (ADC-capable pins for analog, hardware I2C/UART pins where the framework expects them), avoid strapping pins for things that would hold them at the wrong level at reset, and keep within pin current limits.
- Check the arithmetic: LED current, divider ratios against the ADC reference, regulator dropout and dissipation (input minus output, times load current, against the package), total rail load against the source.
- Use parts the brief names, and footprints a person can assemble with the tools the brief describes. When the brief lists BOM lines for the board, every one of them must appear as components, and you may add parts a working circuit needs that the BOM missed — say so in your final message.
- Unused pins of an IC go in noConnects unless the datasheet wants them tied.
- **A module that plugs into sockets is one footprint, not two.** For a dev board or breakout carried on socket headers (a Pico, a stepper driver module, a display), put on the board the part that is soldered to it and nothing else in the same place: either the module's own footprint, or the socket headers with the module's signals on their pins — never both stacked. Say in your final message which modules are socketed.
- No two parts may share board area. Give placements only where position matters, leave room around them for the footprint's real size (a 2×20 header is 51 mm long, a module is as large as its outline), and let the rest be placed for you.

## Reading the report
ok means the schematic rendered, the electrical rules check has no errors, and every part was placed on the board. \`issues\` are things to fix: an unknown symbol comes with the closest library matches, an unknown pin with the symbol's real pin list. ERC errors name the pins involved; an "input power pin not driven" error usually means a power net needs to be in powerFlags, and "pin not connected" means a pin is on no net. \`unplaced\` parts did not fit: enlarge the board or use smaller footprints. A placement conflict names two parts whose pads or outlines overlap: move one of them (the report's \`placements\` say where everything ended up), enlarge the board, or — if one plugs into the other — remove the one that is not soldered to the board. Your submission budget is limited and stated in the task, so fix everything a report lists before submitting again.`

/**
 * Parts placed on top of one another, from the design-rule check of the
 * unrouted board. Before routing, a pad-to-pad short or clearance violation
 * can only come from placement, so each is reported once per pair of parts.
 */
export function placementConflicts(
  drcErrors: Array<{ type: string; message: string }>,
  buildIssues: Array<string> = [],
): Array<string> {
  const pairs = new Map<
    string,
    { refs: [string, string]; short: boolean; count: number }
  >()
  for (const error of drcErrors) {
    const short = error.type === 'shorting_items'
    if (
      !short &&
      error.type !== 'clearance' &&
      error.type !== 'courtyards_overlap'
    ) {
      continue
    }
    const refs = [
      ...error.message.matchAll(/\bof ([A-Za-z]+\d+[A-Za-z]?)\b/g),
    ].map((m) => m[1] as string)
    const [a, b] = [...new Set(refs)].sort()
    if (!a || !b) continue
    const key = `${a}|${b}`
    const seen = pairs.get(key)
    if (seen) {
      seen.count++
      seen.short ||= short
    } else pairs.set(key, { refs: [a, b], short, count: 1 })
  }
  const conflicts = [...pairs.values()].map(
    ({ refs, short, count }) =>
      `Placement conflict: ${refs[0]} and ${refs[1]} overlap on the board (${count} pad pair${count === 1 ? '' : 's'} ${short ? 'shorting different nets' : 'closer than the clearance'}).`,
  )
  // The worker's own note about a placement it was given and could not honour.
  for (const issue of buildIssues) {
    if (/overlaps .* courtyard/.test(issue)) {
      conflicts.push(`Placement conflict: ${issue}.`)
    }
  }
  return conflicts.slice(0, 25)
}

/** Run the board agent for one board. Never throws for a design that failed. */
export async function designBoard(
  options: BoardAgentOptions,
): Promise<BoardAgentResult> {
  const maxAttempts = options.maxAttempts ?? DEFAULT_BOARD_ATTEMPTS
  const progress = (text: string) => options.onProgress?.(text)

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
      ? await openSkillAccess({
          purpose: 'board',
          onUse: (use) => progress(describeSkillUse(use)),
        })
      : options.skills

  const run: {
    attempts: number
    searches: number
    lastOk: BoardDesign | null
    /** Whether `lastOk` also places every part clear of the others. */
    lastOkPlacesCleanly: boolean
    last: BoardDesign | null
    infrastructureError: Error | null
    controller: AbortController | null
  } = {
    attempts: 0,
    searches: 0,
    lastOk: null,
    lastOkPlacesCleanly: false,
    last: null,
    infrastructureError: null,
    controller: null,
  }

  const jobBase = {
    sessionId: options.sessionId,
    nodeTempId: options.boardTempId,
    userId: options.userId,
  }

  const searchTool = toolDefinition({
    name: 'search_kicad_library',
    description:
      "Search KiCad's symbol or footprint libraries. Returns library ids to use in a design; symbol results include the pin list (number, name, electrical type) when few results are requested. Search before using any id.",
    inputSchema: z.object({
      query: z
        .string()
        .describe('Words to match: a part number, a function, a package'),
      kind: z.enum(['symbol', 'footprint']),
      limit: z.number().int().min(1).max(15).optional(),
    }),
    outputSchema: z.object({
      results: z.array(z.record(z.string(), z.unknown())),
      note: z.string().optional(),
    }),
  }).server(async (input) => {
    if (run.searches >= MAX_LIBRARY_SEARCHES) {
      return {
        results: [],
        note: 'Search budget spent. Design with the ids you have found.',
      }
    }
    run.searches++
    try {
      const found = await runWorkerJob({
        type: 'ecad.library.search',
        payload: {
          query: input.query,
          kind: input.kind,
          limit: input.limit ?? 5,
        },
        userId: options.userId,
        resultSchema: ecadLibrarySearchResultSchema,
        service: KICAD_SERVICE,
        maxWaitMs: 60_000,
        signal: options.signal,
      })
      return {
        results: found.results,
        note:
          found.results.length === 0
            ? 'No match. Try fewer or different words (a generic symbol such as Device:R, a package name for a footprint).'
            : undefined,
      }
    } catch (error) {
      run.infrastructureError =
        error instanceof Error ? error : new Error(String(error))
      run.controller?.abort()
      return { results: [], note: 'The KiCad worker is unavailable.' }
    }
  })

  const submitTool = toolDefinition({
    name: 'submit_board_design',
    description:
      'Submit the complete board design. KiCad renders the schematic, runs the electrical rules check and places the parts on the board; the report says what to fix. Send the whole design every time, not a diff.',
    inputSchema: designInputSchema,
    outputSchema: z.record(z.string(), z.unknown()),
  }).server(async (input): Promise<Record<string, unknown>> => {
    if (run.attempts >= maxAttempts) {
      return {
        ok: false,
        accepted: false,
        guidance: `The submission budget (${maxAttempts}) is spent. Do not call this tool again; reply with a short summary of the last state.`,
      }
    }
    run.attempts++
    const attempt = run.attempts
    progress(
      `${options.boardName}: design ${attempt}/${maxAttempts} — ${input.circuit.components.length} components, ${input.circuit.nets.length} nets${input.notes ? ` (${input.notes})` : ''}`,
    )

    let rendered: EcadCircuitRenderResult
    let built: EcadBoardBuildResult | null = null
    try {
      rendered = await runWorkerJob({
        type: 'ecad.circuit.render',
        payload: { ...jobBase, persist: false, circuit: input.circuit },
        userId: options.userId,
        resultSchema: ecadCircuitRenderResultSchema,
        service: KICAD_SERVICE,
        maxWaitMs: 180_000,
        signal: options.signal,
      })
      if (rendered.ok) {
        built = await runWorkerJob({
          type: 'ecad.board.build',
          payload: {
            ...jobBase,
            persist: false,
            circuit: input.circuit,
            board: { ...input.board, route: false },
          },
          userId: options.userId,
          resultSchema: ecadBoardBuildResultSchema,
          service: KICAD_SERVICE,
          maxWaitMs: 240_000,
          signal: options.signal,
        })
      }
    } catch (error) {
      if (!options.signal?.aborted) {
        run.infrastructureError =
          error instanceof Error ? error : new Error(String(error))
      }
      run.controller?.abort()
      return {
        ok: false,
        accepted: false,
        guidance:
          'The KiCad worker could not check the design. Do not call this tool again; reply with a one-line note.',
      }
    }

    const railIssues = checkRails(input)
    const pinIssues = checkPinMap(input)
    const issues = [
      ...rendered.issues,
      ...(built?.issues ?? []),
      ...railIssues,
      ...pinIssues,
    ]
    const electricallyOk =
      rendered.ok &&
      !!built?.ok &&
      railIssues.length === 0 &&
      pinIssues.length === 0
    // Parts placed on top of one another: a board that cannot be built
    // however clean its schematic is. Reported to be fixed, but a design
    // that is electrically right is still kept if nothing better follows.
    const placementIssues =
      electricallyOk && built
        ? placementConflicts(built.drc.errors, built.issues)
        : []
    issues.push(...placementIssues)
    const ok = electricallyOk && placementIssues.length === 0

    const design = toBoardDesign(options, input, rendered, built, attempt)
    design.status = electricallyOk
      ? 'board_ok'
      : rendered.ok
        ? 'schematic_ok'
        : 'failed'
    design.issues = issues.length > 0 ? issues : undefined
    run.last = design
    if (ok || (electricallyOk && !run.lastOkPlacesCleanly)) {
      run.lastOk = design
      run.lastOkPlacesCleanly = ok
    }

    progress(
      ok
        ? `${options.boardName}: design ${attempt} is clean — ERC passed, ${built?.placements.length ?? 0} parts placed`
        : `${options.boardName}: design ${attempt} needs work — ${issues.length} issue(s), ${rendered.erc.errors.length} ERC error(s)${placementIssues.length > 0 ? `, ${placementIssues.length} placement conflict(s)` : ''}`,
    )

    const remaining = maxAttempts - attempt
    return {
      ok,
      accepted: true,
      attempt,
      attemptsRemaining: remaining,
      issues: issues.slice(0, 40),
      erc: {
        errors: rendered.erc.errors.slice(0, 30),
        warnings: rendered.erc.warnings.slice(0, 15),
      },
      unplaced: built?.unplaced ?? [],
      placements: built?.placements.slice(0, 80),
      guidance: ok
        ? 'The design is clean. If it also does everything the brief asks, stop calling tools and reply with your summary; otherwise revise and submit again.'
        : remaining > 0
          ? `Fix every item listed, then submit the whole design again (${remaining} submission${remaining === 1 ? '' : 's'} left).`
          : 'No submissions remain. Do not call this tool again; reply with a short note on what is unresolved.',
    }
  })

  const task = [
    `## Board\n${options.brief.trim()}`,
    options.previous
      ? `## Current design\nRevise this design rather than starting over.\n\`\`\`json\n${JSON.stringify(options.previous, null, 1)}\n\`\`\``
      : '',
    options.feedback ? `## What to change\n${options.feedback.trim()}` : '',
    `## Task\nDesign this board and submit it with submit_board_design. You have ${maxAttempts} submissions. When the report is ok and the design does what the brief asks, stop calling tools and reply with a short summary.`,
  ]
    .filter(Boolean)
    .join('\n\n')

  let finalText = ''
  const abortController = new AbortController()
  run.controller = abortController
  const chainAbort = () => abortController.abort()
  if (options.signal?.aborted) abortController.abort()
  else options.signal?.addEventListener('abort', chainAbort, { once: true })

  try {
    const stream = chat({
      adapter,
      systemPrompts: [
        BOARD_SYSTEM_PROMPT,
        ...(skills?.systemPrompt ? [skills.systemPrompt] : []),
      ],
      messages: [{ role: 'user', content: task }],
      tools: [searchTool, submitTool, ...(skills ? asServerTools(skills) : [])],
      threadId: `board-${options.boardTempId}-${crypto.randomUUID()}`,
      modelOptions: maxOutputTokens(adapter, MAX_TOKENS),
      // Searches and submissions both take a model turn, and so does
      // consulting a skill.
      agentLoopStrategy: maxIterations(
        maxAttempts + MAX_LIBRARY_SEARCHES + 2 + (skills?.extraTurns ?? 0),
      ),
      toolExecution: 'sequential',
      abortController,
    } as never) as AsyncIterable<Record<string, unknown>>

    for await (const chunk of stream) {
      if (run.infrastructureError || options.signal?.aborted) {
        abortController.abort()
        break
      }
      options.usage?.observe(chunk as { type: string; usage?: unknown })
      if (chunk.type === 'RUN_ERROR') {
        const message =
          typeof chunk.message === 'string' ? chunk.message : 'provider error'
        // A truncated turn is survivable; anything else ends the run.
        if (chunk.code !== 'max_tokens') throw new Error(message)
      }
      if (chunk.type === 'TOOL_CALL_START') finalText = ''
      else if (
        chunk.type === 'TEXT_MESSAGE_CONTENT' &&
        typeof chunk.delta === 'string'
      ) {
        finalText += chunk.delta
      }
    }
  } catch (error) {
    // A provider failure after a clean design costs the summary, not the board.
    if (!run.lastOk) {
      return {
        success: false,
        errorMessage: error instanceof Error ? error.message : String(error),
        design: run.last ?? undefined,
      }
    }
  } finally {
    options.signal?.removeEventListener('abort', chainAbort)
    run.controller = null
  }

  if (options.signal?.aborted) {
    return {
      success: false,
      errorMessage: 'Cancelled',
      design: run.last ?? undefined,
    }
  }
  if (!run.lastOk) {
    return {
      success: false,
      errorMessage: run.infrastructureError
        ? run.infrastructureError.message
        : run.attempts === 0
          ? 'the model did not submit a board design'
          : `no design passed after ${run.attempts} submission${run.attempts === 1 ? '' : 's'}: ${run.last?.issues?.[0] ?? 'ERC errors remain'}`,
      design: run.last ?? undefined,
    }
  }

  // The accepted design, rendered once more to keep: schematic, netlist and
  // plots, then the board with an autoroute attempt, its STEP and a render.
  progress(`${options.boardName}: writing the schematic, board and STEP…`)
  const design = run.lastOk
  try {
    const rendered = await runWorkerJob({
      type: 'ecad.circuit.render',
      payload: { ...jobBase, persist: true, circuit: design.circuit },
      userId: options.userId,
      resultSchema: ecadCircuitRenderResultSchema,
      service: KICAD_SERVICE,
      maxWaitMs: 180_000,
      signal: options.signal,
    })
    const built = await runWorkerJob({
      type: 'ecad.board.build',
      payload: {
        ...jobBase,
        persist: true,
        circuit: design.circuit,
        board: { ...design.board, route: true },
      },
      userId: options.userId,
      resultSchema: ecadBoardBuildResultSchema,
      service: KICAD_SERVICE,
      maxWaitMs: 420_000,
      signal: options.signal,
    })
    design.erc = rendered.erc
    design.drc = built.drc
    design.routing = built.routing
    design.boundingBox = built.boundingBox
    design.files = {
      schematic: rendered.files?.schematic,
      netlist: rendered.files?.netlist,
      schematicPlot: rendered.files?.svg ?? rendered.files?.pdf,
      pcb: built.files?.pcb,
      step: built.files?.step,
      render: built.files?.render,
    }
    // Where the worker actually put things, for the enclosure around it.
    design.board = {
      ...design.board,
      placements: built.placements.map((p) => ({
        ref: p.ref,
        x: p.x,
        y: p.y,
        rotationDeg: p.rotationDeg,
        side: p.side,
      })),
    }
  } catch (error) {
    return {
      success: false,
      errorMessage: `The accepted design could not be written: ${error instanceof Error ? error.message : String(error)}`,
      design,
    }
  }

  return { success: true, design, summary: finalText.trim() || undefined }
}

function toBoardDesign(
  options: BoardAgentOptions,
  input: DesignInput,
  rendered: EcadCircuitRenderResult,
  built: EcadBoardBuildResult | null,
  attempt: number,
): BoardDesign {
  return {
    boardTempId: options.boardTempId,
    name: options.boardName,
    circuit: input.circuit,
    board: input.board,
    rails: input.rails,
    pinMap: input.pinMap,
    status: 'drafting',
    erc: rendered.erc,
    drc: built?.drc,
    boundingBox: built?.boundingBox,
    iterations: attempt,
  }
}

/**
 * Supply arithmetic the ERC does not do: every rail's source exists, and its
 * loads do not exceed what the source can deliver.
 */
export function checkRails(
  design: Pick<DesignInput, 'circuit' | 'rails'>,
): Array<string> {
  const issues: Array<string> = []
  const refs = new Set(design.circuit.components.map((c) => c.ref))
  const nets = new Set(design.circuit.nets.map((n) => n.name))
  for (const rail of design.rails) {
    if (!nets.has(rail.net)) {
      issues.push(`Rail "${rail.net}" is not a net in the circuit.`)
    }
    if (!refs.has(rail.sourceRef)) {
      issues.push(
        `Rail "${rail.net}" names source ${rail.sourceRef}, which is not a component.`,
      )
    }
    const peak = rail.loads.reduce((sum, load) => sum + load.peakMa, 0)
    if (peak > rail.maxCurrentMa) {
      issues.push(
        `Rail "${rail.net}": peak load ${Math.round(peak)} mA exceeds what ${rail.sourceRef} can supply (${rail.maxCurrentMa} mA). Use a larger source or reduce the load.`,
      )
    }
    for (const load of rail.loads) {
      if (!refs.has(load.ref)) {
        issues.push(
          `Rail "${rail.net}" lists load ${load.ref}, which is not a component.`,
        )
      }
    }
  }
  return issues
}

/**
 * The pin map must describe the circuit as drawn: each signal's net exists
 * and really is connected to the MCU pin the map names. Firmware is written
 * from this table, so a map that disagrees with the schematic is a board
 * that compiles and does nothing.
 */
export function checkPinMap(
  design: Pick<DesignInput, 'circuit' | 'pinMap'>,
): Array<string> {
  const issues: Array<string> = []
  const netByName = new Map(design.circuit.nets.map((n) => [n.name, n]))
  const seenPins = new Map<string, string>()
  for (const entry of design.pinMap) {
    const net = netByName.get(entry.net)
    if (!net) {
      issues.push(
        `pinMap "${entry.signal}": net "${entry.net}" is not in the circuit.`,
      )
      continue
    }
    const onNet = net.connections.some(
      (c) =>
        c.ref === entry.mcuRef &&
        c.pin.toLowerCase() === entry.mcuPin.toLowerCase(),
    )
    if (!onNet) {
      issues.push(
        `pinMap "${entry.signal}": ${entry.mcuRef} pin ${entry.mcuPin} is not connected to net "${entry.net}" in the circuit (use the same pin name or number the net's connection uses).`,
      )
    }
    const key = `${entry.mcuRef}:${entry.mcuPin.toLowerCase()}`
    const other = seenPins.get(key)
    if (other && other !== entry.signal) {
      issues.push(
        `pinMap: ${entry.mcuRef} pin ${entry.mcuPin} is assigned to both "${other}" and "${entry.signal}".`,
      )
    }
    seenPins.set(key, entry.signal)
  }
  return issues
}
