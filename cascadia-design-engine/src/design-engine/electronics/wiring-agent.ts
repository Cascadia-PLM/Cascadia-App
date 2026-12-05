// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Cascadia PLM LLC

/**
 * The wiring agent: one tool-calling conversation that decides how a bought
 * controller board is wired to the bought modules around it.
 *
 * The model is given the pinouts the component catalog holds and submits a
 * plan — the modules, the nets joining their terminals, and which controller
 * pin carries which signal. `checkWiring` reads the plan against those
 * pinouts and reports what cannot work; the model revises until the report is
 * clean or its budget is spent. The same shape as the board agent, without
 * KiCad: there is no board to render, and the pinout check needs no worker.
 *
 * A module the catalog has no pinout for is wired from the model's own
 * knowledge of the part and recorded as such, so the review says which
 * terminals nobody has checked.
 */

import { chat, maxIterations, toolDefinition } from '@tanstack/ai'
import { z } from 'zod'
import { asServerTools, describeSkillUse, openSkillAccess } from '../skills'
import { checkWiring, findPin } from './wiring'
import type {
  PinAssignment,
  WiringDesign,
  WiringModule,
  WiringPin,
} from '../multidomain-types'
import type { SkillAccess } from '../skills'
import type { UsageAccumulator } from '@/ai/usage'
import { getAdapter, loadProviderConfig } from '@/ai/adapters'
import { maxOutputTokens } from '@/ai/chat-options'

/**
 * A whole plan is one tool call, and the model reasons before it writes: a
 * cart's wiring is fifteen modules and thirty nets after thinking through
 * every pin. At 16k the turn was cut off before the call was made, and a
 * cut-off turn loses the call with it.
 */
const MAX_TOKENS = 64_000
export const DEFAULT_WIRING_ATTEMPTS = 4
/** Conversations started afresh when one ends without a single submission. */
const MAX_RESTARTS = 2

/** What the catalog knows of one BOM node's terminals. */
export interface KnownPinout {
  name: string
  pins: Array<WiringPin>
  platformBoard?: string
  logicVoltage?: number
  anyPinPeripherals?: boolean
}

export interface WiringAgentOptions {
  userId: string
  programId?: string | null
  /** The BOM node that is the controller board. */
  controllerTempId: string
  controllerName: string
  /**
   * The name of every BOM line, by tempId. A wired part is named from its line,
   * not by the planner: the planner's own naming drifted from the BOM (a
   * battery the BOM lists at 35 Ah was wired as "55 Ah").
   */
  bomNames?: Map<string, string>
  /** Catalog pinouts, by BOM tempId, for every node that has one. */
  known: Map<string, KnownPinout>
  /** Everything the model is told: see `buildWiringBrief`. */
  brief: string
  previous?: Pick<WiringDesign, 'modules' | 'nets' | 'pinMap'>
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

export type WiringAgentResult =
  | { success: true; design: WiringDesign; summary?: string }
  | { success: false; errorMessage: string; design?: WiringDesign }

const pinKind = z.enum([
  'io',
  'input',
  'output',
  'power_in',
  'power_out',
  'ground',
  'passive',
])

const wiringInputSchema = z.object({
  modules: z
    .array(
      z.object({
        ref: z
          .string()
          .describe('Short unique name the nets use: U1, DRV_L, JOY, BUCK'),
        name: z
          .string()
          .describe(
            'What this one does in the wiring, in a few words: "front-left motor", "joystick X divider, top". The part itself is named from its BOM line.',
          ),
        bomTempId: z
          .string()
          .optional()
          .describe(
            'tempId of the BOM line this part is. Two of the same line are two entries with the same bomTempId.',
          ),
        pins: z
          .array(
            z.object({
              label: z.string(),
              kind: pinKind,
              frameworkPin: z
                .string()
                .optional()
                .describe(
                  'Controller IO pins only: the number firmware uses for it',
                ),
              voltage: z.number().optional(),
            }),
          )
          .optional()
          .describe(
            'Only for a module whose pinout the brief does NOT give: its terminals as you know them. Ignored when the brief gives the pinout.',
          ),
      }),
    )
    .min(2),
  nets: z
    .array(
      z.object({
        name: z.string(),
        connections: z
          .array(z.object({ ref: z.string(), pin: z.string() }))
          .min(2),
        wireAwg: z
          .number()
          .optional()
          .describe('For nets carrying more than signal current'),
        note: z.string().optional(),
      }),
    )
    .min(1),
  pinMap: z
    .array(
      z.object({
        signal: z
          .string()
          .describe('Name the firmware uses: JOY_X, DRV_L_PWM, BRAKE_RELEASE'),
        net: z.string(),
        pin: z.string().describe('The controller pin, by its label'),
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
    )
    .min(1),
})

type WiringInput = z.infer<typeof wiringInputSchema>

export const WIRING_SYSTEM_PROMPT = `You are a senior electronics engineer planning how a bought controller board is wired to the bought modules around it. There is no custom circuit board: everything is a purchased module joined by wires, and your plan is the wiring list someone will build from and the pin map the firmware is written against.

## Your job
Submit the complete wiring with submit_wiring: every module that has a wire on it, every net, and one pinMap entry for every controller IO pin you use. The report says what cannot work; fix it and submit the whole plan again. When the report is ok and the plan does what the brief asks, stop calling tools and reply with two or three sentences on the choices that matter and anything to check on the bench.

## Modules
- Include the controller, and every part of the BOM that is electrically connected to it or shares its supply: drivers, sensors, switches, relays, regulators, the battery or supply, fuses, connectors that are a real break in the wiring. Leave out mechanical parts and loose wire.
- Give each its bomTempId from the brief. Where the BOM has several of one line, list each as its own module.
- A module is the part its BOM line names, with that line's ratings: its name here says only what this one does in the wiring ("front-left motor"), never a different part or rating. If the wiring needs a part the BOM does not have, say so in your reply instead of inventing one.
- Where the brief gives a module's pinout, use exactly those terminal labels and do not send pins for it. Where it does not, send the pins as you know them from the part's datasheet — that pinout is recorded as assumed.

## Nets
- A net is one electrical node: every terminal on it is joined. One ground net for everything that shares a return; one net per supply voltage.
- Power the controller in the product, not from USB: from a regulator module of the right voltage to its supply pin.
- Give wireAwg on nets that carry motor or battery current.
- A terminal belongs to at most one net.

## Controller pins
- Use only pins the pinout marks as able to do the job: analog inputs on ADC pins, PWM on PWM pins. Never an input-only pin for an output, never a pin marked reserved or strapping.
- Mind the logic level. An output above the controller's logic voltage must not reach a controller pin: power ratiometric sensors (potentiometers, joysticks) from the controller's own logic rail, and put a divider or level shifter where a module really is 5 V.
- Prefer leaving the serial upload pins free.
- pinMap signals are the names the firmware will use; make them say what the signal is.

## Safety
Where the brief asks for a stop, a deadman or a brake, wire it so that a broken wire or an unpowered controller leaves the product stopped: pulled to the safe state, not floating.`

function toDesign(
  options: WiringAgentOptions,
  input: WiringInput,
  attempt: number,
): { design: WiringDesign; issues: Array<string> } {
  const issues: Array<string> = []
  const unverified: Array<string> = []
  const modules: Array<WiringModule> = input.modules.map((m) => {
    const known = m.bomTempId ? options.known.get(m.bomTempId) : undefined
    const bomName = m.bomTempId ? options.bomNames?.get(m.bomTempId) : undefined
    if (m.bomTempId && options.bomNames && !bomName) {
      issues.push(
        `${m.ref} (${m.name}): bomTempId ${m.bomTempId} is not a line of the BOM. Use the bomTempId the brief gives for the part.`,
      )
    }
    const name = bomName ?? m.name
    const role = bomName && m.name !== bomName ? m.name : undefined
    if (known) {
      return {
        ref: m.ref,
        name,
        role,
        bomTempId: m.bomTempId,
        pins: known.pins,
        pinoutSource: 'catalog',
      }
    }
    if (!m.pins || m.pins.length === 0) {
      issues.push(
        `${m.ref} (${m.name}) has no pinout in the brief, so its pins must be sent.`,
      )
    }
    unverified.push(name)
    return {
      ref: m.ref,
      name,
      role,
      bomTempId: m.bomTempId,
      pins: m.pins ?? [],
      pinoutSource: 'assumed',
    }
  })

  const controller = modules.find(
    (m) => m.bomTempId === options.controllerTempId,
  )
  if (!controller) {
    issues.push(
      `No module has the controller's bomTempId (${options.controllerTempId}).`,
    )
  }
  const controllerKnown = options.known.get(options.controllerTempId)

  const pinMap: Array<PinAssignment> = input.pinMap.map((entry) => {
    const pin = controller ? findPin(controller, entry.pin) : undefined
    if (pin && !pin.frameworkPin && pin.kind === 'io') {
      issues.push(
        `pinMap "${entry.signal}": controller pin ${pin.label} has no frameworkPin; send it with the controller's pins.`,
      )
    }
    return {
      signal: entry.signal,
      net: entry.net,
      mcuRef: controller?.ref ?? '',
      mcuPin: pin?.label ?? entry.pin,
      frameworkPin: pin?.frameworkPin ?? entry.pin,
      function: entry.function,
      activeLow: entry.activeLow,
      description: entry.description,
    }
  })

  if (controller) {
    issues.push(
      ...checkWiring({
        controllerRef: controller.ref,
        logicVoltage: controllerKnown?.logicVoltage,
        anyPinPeripherals: controllerKnown?.anyPinPeripherals,
        modules,
        nets: input.nets,
        pinMap,
      }),
    )
  }

  return {
    issues,
    design: {
      controllerTempId: options.controllerTempId,
      name: options.controllerName,
      controllerRef: controller?.ref ?? '',
      platformBoard: controllerKnown?.platformBoard,
      logicVoltage: controllerKnown?.logicVoltage,
      anyPinPeripherals: controllerKnown?.anyPinPeripherals,
      modules,
      nets: input.nets,
      pinMap,
      status: 'drafting',
      issues: issues.length > 0 ? issues : undefined,
      unverified: unverified.length > 0 ? [...new Set(unverified)] : undefined,
      iterations: attempt,
    },
  }
}

/** Run the wiring agent for one controller. Never throws for a plan that failed. */
export async function planWiring(
  options: WiringAgentOptions,
): Promise<WiringAgentResult> {
  const maxAttempts = options.maxAttempts ?? DEFAULT_WIRING_ATTEMPTS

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
          purpose: 'wiring',
          onUse: (use) => options.onProgress?.(describeSkillUse(use)),
        })
      : options.skills

  const run: {
    attempts: number
    lastOk: WiringDesign | null
    last: WiringDesign | null
  } = { attempts: 0, lastOk: null, last: null }

  const submitTool = toolDefinition({
    name: 'submit_wiring',
    description:
      'Submit the complete wiring plan. It is checked against the pinouts: terminals that do not exist, pins that cannot carry their signal, logic-level mismatches, missing grounds. Send the whole plan every time, not a diff.',
    inputSchema: wiringInputSchema,
    outputSchema: z.record(z.string(), z.unknown()),
  }).server((input): Record<string, unknown> => {
    if (run.attempts >= maxAttempts) {
      return {
        ok: false,
        guidance: `The submission budget (${maxAttempts}) is spent. Do not call this tool again; reply with a short summary of the last state.`,
      }
    }
    run.attempts++
    const { design, issues } = toDesign(options, input, run.attempts)
    run.last = design
    const ok = issues.length === 0
    if (ok) run.lastOk = design
    const remaining = maxAttempts - run.attempts
    options.onProgress?.(
      `${options.controllerName}: wiring attempt ${run.attempts} — ${ok ? 'consistent with the pinouts' : `${issues.length} problem${issues.length === 1 ? '' : 's'}`}`,
    )
    return {
      ok,
      issues: issues.slice(0, 40),
      guidance: ok
        ? 'The plan is consistent with the pinouts. If it also does everything the brief asks, stop calling tools and reply with your summary; otherwise revise and submit again.'
        : remaining > 0
          ? `Fix every item listed, then submit the whole plan again (${remaining} submission${remaining === 1 ? '' : 's'} left).`
          : 'No submissions remain. Do not call this tool again; reply with a short note on what is unresolved.',
    }
  })

  const task = [
    `## Wiring\n${options.brief.trim()}`,
    options.previous
      ? `## Current plan\nRevise this plan rather than starting over.\n\`\`\`json\n${JSON.stringify(
          {
            modules: options.previous.modules.map((m) => ({
              ref: m.ref,
              name: m.role ?? m.name,
              bomTempId: m.bomTempId,
            })),
            nets: options.previous.nets,
            pinMap: options.previous.pinMap.map((p) => ({
              signal: p.signal,
              net: p.net,
              pin: p.mcuPin,
              function: p.function,
              activeLow: p.activeLow,
            })),
          },
          null,
          1,
        )}\n\`\`\``
      : '',
    options.feedback ? `## What to change\n${options.feedback.trim()}` : '',
    `## Task\nPlan this wiring and submit it with submit_wiring. You have ${maxAttempts} submissions.`,
  ]
    .filter(Boolean)
    .join('\n\n')

  let finalText = ''
  let truncated = false
  const abortController = new AbortController()
  const chainAbort = () => abortController.abort()
  if (options.signal?.aborted) abortController.abort()
  else options.signal?.addEventListener('abort', chainAbort, { once: true })

  try {
    // A conversation that ends with nothing submitted — its turn cut off at
    // the output cap, or spent on prose — is started again, told why.
    for (let restart = 0; restart <= MAX_RESTARTS; restart++) {
      if (run.attempts > 0 || options.signal?.aborted) break
      if (restart > 0) {
        options.onProgress?.(
          `${options.controllerName}: no wiring was submitted${truncated ? ' (the reply was cut off at the output limit)' : ''}; asking again`,
        )
      }
      finalText = ''
      const stream = chat({
        adapter,
        systemPrompts: [
          WIRING_SYSTEM_PROMPT,
          ...(skills?.systemPrompt ? [skills.systemPrompt] : []),
        ],
        messages: [
          {
            role: 'user',
            content:
              restart > 0
                ? `${task}\n\nYour previous reply ended without calling submit_wiring${truncated ? ' because it ran past the output limit' : ''}. Keep your reasoning short and call submit_wiring now; its report will tell you what to fix.`
                : task,
          },
        ],
        tools: [submitTool, ...(skills ? asServerTools(skills) : [])],
        threadId: `wiring-${options.controllerTempId}-${crypto.randomUUID()}`,
        modelOptions: maxOutputTokens(adapter, MAX_TOKENS),
        agentLoopStrategy: maxIterations(
          maxAttempts + 2 + (skills?.extraTurns ?? 0),
        ),
        toolExecution: 'sequential',
        abortController,
      } as never) as AsyncIterable<Record<string, unknown>>

      for await (const chunk of stream) {
        if (options.signal?.aborted) {
          abortController.abort()
          break
        }
        options.usage?.observe(chunk as { type: string; usage?: unknown })
        if (chunk.type === 'RUN_ERROR') {
          const message =
            typeof chunk.message === 'string' ? chunk.message : 'provider error'
          // A truncated turn is survivable; anything else ends the run.
          if (chunk.code !== 'max_tokens') throw new Error(message)
          truncated = true
        }
        if (chunk.type === 'TOOL_CALL_START') finalText = ''
        else if (
          chunk.type === 'TEXT_MESSAGE_CONTENT' &&
          typeof chunk.delta === 'string'
        ) {
          finalText += chunk.delta
        }
      }
    }
  } catch (error) {
    // A provider failure after a clean plan costs the summary, not the plan.
    if (!run.lastOk) {
      return {
        success: false,
        errorMessage: error instanceof Error ? error.message : String(error),
        design: run.last ?? undefined,
      }
    }
  } finally {
    options.signal?.removeEventListener('abort', chainAbort)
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
      errorMessage:
        run.attempts === 0
          ? `the model did not submit a wiring plan${truncated ? ' (its replies were cut off at the output limit)' : finalText ? `; it said: ${finalText.trim().slice(0, 300)}` : ''}`
          : `no plan passed after ${run.attempts} submission${run.attempts === 1 ? '' : 's'}: ${run.last?.issues?.[0] ?? 'problems remain'}`,
      design: run.last ?? undefined,
    }
  }

  const design: WiringDesign = { ...run.lastOk, status: 'wired' }
  return { success: true, design, summary: finalText.trim() || undefined }
}
