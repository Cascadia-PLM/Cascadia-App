// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Cascadia PLM LLC

/**
 * The firmware agent: one tool-calling conversation that writes one
 * firmware project, compiled and tested at every step.
 *
 * The model writes source files into a workspace, a few per tool call; the
 * firmware worker builds the workspace for the target board with PlatformIO,
 * runs the host-side unit tests and a static analysis, and reports compiler
 * errors by file and line. The model revises until all three pass or its
 * budget is spent — the same loop as the FreeCAD and board agents.
 *
 * The workspace is why a project of any size can be written. A whole
 * project in one tool call runs past the output limit once it has a dozen
 * files, and the provider discards the tool calls of an unfinished turn —
 * so the model wrote everything and submitted nothing. Files written in
 * earlier turns survive a cut-off turn, and the conversation restarts from
 * what the workspace holds.
 *
 * What makes this more than "generate some code" is the pin map. The board
 * was designed first, and its pin map says which MCU pin carries which
 * signal. The firmware is written from that table and then checked against
 * it (`checkPinUsage`): a pin header that disagrees with the schematic is
 * firmware that compiles and drives the wrong pin.
 */

import { chat, maxIterations, toolDefinition } from '@tanstack/ai'
import { z } from 'zod'
import {
  streamChunkError,
  streamChunkErrorToError,
} from '../stages/stream-error'
import { runWorkerJob } from '../worker-job'
import { asServerTools, describeSkillUse, openSkillAccess } from '../skills'
import type { FirmwareUnit, PinAssignment } from '../multidomain-types'
import type { SkillAccess } from '../skills'
import type { UsageAccumulator } from '@/ai/usage'
import type { FirmwareBuildResult } from '@/jobs/definitions/firmware/types'
import { getAdapter, loadProviderConfig } from '@/ai/adapters'
import { maxOutputTokens } from '@/ai/chat-options'
import { firmwareBuildResultSchema } from '@/jobs/definitions/firmware/types'

const FIRMWARE_SERVICE = 'Firmware worker'
const MAX_TOKENS = 64_000
/** Files one write_files call may carry: what keeps a turn inside its limit. */
const MAX_FILES_PER_WRITE = 4
/** Restarts after a turn cut off at the output limit, before giving up. */
const MAX_TRUNCATION_RESTARTS = 3
export const DEFAULT_FIRMWARE_ATTEMPTS = 8
/** The generated header every project carries; see `pinHeader`. */
export const PIN_HEADER_PATH = 'include/board_pins.h'

export const SUPPORTED_BOARDS = [
  'esp32dev',
  'pico',
  'uno',
  'nanoatmega328',
] as const

export interface FirmwareAgentOptions {
  sessionId: string
  userId: string
  programId?: string | null
  softwareTempId: string
  name: string
  /** What the firmware must do and what it runs on: see the Firmware stage. */
  brief: string
  /** The board's pin map; empty when the firmware has no designed board. */
  pinMap: Array<PinAssignment>
  /** The MCU as the board names it, for a unit that never reached a build. */
  mcu?: string
  previous?: Pick<FirmwareUnit, 'files' | 'libDeps' | 'platformBoard'>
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

export type FirmwareAgentResult =
  | { success: true; unit: FirmwareUnit; summary?: string }
  | { success: false; errorMessage: string; unit?: FirmwareUnit }

const writeFilesSchema = z.object({
  files: z
    .array(
      z.object({
        path: z
          .string()
          .describe(
            'Relative path: src/main.cpp, include/x.h, lib/<name>/<name>.h, test/test_<name>/test_main.cpp',
          ),
        content: z.string().describe('The whole file'),
      }),
    )
    .min(1)
    .max(MAX_FILES_PER_WRITE),
})

const deleteFilesSchema = z.object({
  paths: z.array(z.string()).min(1),
})

const buildInputSchema = z.object({
  platformBoard: z
    .enum(SUPPORTED_BOARDS)
    .describe('PlatformIO board id for the target MCU'),
  libDeps: z
    .array(z.string())
    .optional()
    .describe(
      'PlatformIO library specs, e.g. "adafruit/Adafruit BME280 Library@^2.2"',
    ),
  notes: z
    .string()
    .optional()
    .describe('One line on what changed since the last build'),
})

type BuildInput = z.infer<typeof buildInputSchema>
type ProjectInput = BuildInput & {
  files: Array<{ path: string; content: string }>
}

/**
 * Hold the model to one tool call per turn, where the provider can. Asked
 * only in the prompt, a model still answers "write the project" with every
 * write_files call at once — one turn, past the output limit, all of it lost.
 */
function oneToolCallPerTurn(adapter: unknown): Record<string, unknown> {
  const name =
    typeof adapter === 'object' && adapter !== null && 'name' in adapter
      ? adapter.name
      : undefined
  return name === 'anthropic'
    ? { tool_choice: { type: 'auto', disable_parallel_tool_use: true } }
    : {}
}

/** A path the workspace accepts: relative, inside the project. */
export function workspacePathError(path: string): string | null {
  if (path === PIN_HEADER_PATH) {
    return `${PIN_HEADER_PATH} is generated from the board design; do not write it.`
  }
  if (
    path.length === 0 ||
    path.length > 200 ||
    path.startsWith('/') ||
    path.includes('\\') ||
    path.split('/').some((part) => part === '' || part === '.' || part === '..')
  ) {
    return `"${path}" is not a relative path inside the project.`
  }
  if (!/^(src|include|lib|test)\//.test(path)) {
    return `"${path}" is outside src/, include/, lib/ and test/.`
  }
  return null
}

/** The PlatformIO board an MCU's description most likely means. */
export function guessPlatformBoard(
  mcu: string | undefined,
): (typeof SUPPORTED_BOARDS)[number] {
  const text = (mcu ?? '').toLowerCase()
  if (/pico|rp2040/.test(text)) return 'pico'
  if (/esp32/.test(text)) return 'esp32dev'
  if (/nano/.test(text)) return 'nanoatmega328'
  return 'uno'
}

export const FIRMWARE_SYSTEM_PROMPT = `You are a senior embedded engineer writing the firmware for one device of a product, in C++ on the Arduino framework, built with PlatformIO. You write the source; a build service compiles it for the target, runs your unit tests on a PC, and runs a static analysis.

## Your job
Write complete firmware that does what the brief asks. You work in a project workspace: write_files puts files into it (whole files, at most ${MAX_FILES_PER_WRITE} per call), delete_files removes them, and build_firmware builds what the workspace holds. Write the project a few files at a time — ONE write_files call per turn, never the whole project in one turn: a turn that runs past the output limit is lost entirely, with every tool call in it. Keep each file focused and under about 300 lines. When the files are in, build. Read the report, rewrite only the files that need fixing, and build again until it reports ok. Then stop calling tools and reply with two or three sentences: what the firmware does, how it is structured, and anything a reviewer should check on real hardware.

## Structure — this is what makes it testable
- **Logic lives in hardware-free libraries.** Put every decision the device makes — control laws, state machines, debouncing, motion profiles, unit conversions, message formatting, timing — in \`lib/<name>/\` as plain C++ that includes NO Arduino header and touches no pin. It takes values in (a reading, the current time in milliseconds, a button level) and returns values out (a duty cycle, a state, a string).
- **\`src/main.cpp\` is thin.** It owns the hardware: \`setup()\`, \`loop()\`, reading pins, calling the libraries, writing pins. No logic worth testing belongs here.
- **Unit tests** go in \`test/test_<name>/test_main.cpp\` using Unity (\`#include <unity.h>\`, \`RUN_TEST\`, a \`main()\` that calls \`UNITY_BEGIN()\`/\`UNITY_END()\`). They run on a PC, so they may include only your \`lib/\` headers and the C++ standard library — never \`Arduino.h\`. Test the behaviour the requirements state: thresholds and hysteresis at their edges, timing, saturation, the awkward inputs.
- Do not block: no long \`delay()\` in \`loop()\`; schedule with \`millis()\`.

## Pins
The project is given a generated header, \`${PIN_HEADER_PATH}\`, with one constant per signal of the board's pin map (\`PIN_<SIGNAL>\`). Include it from \`src/main.cpp\` and use ONLY those constants for pin numbers — never a literal pin number, and never redefine one. It is regenerated from the board design on every build; do not include it in your files. If the firmware needs a signal the pin map does not have, the board cannot do it: say so in your final message rather than inventing a pin.

## Reading the report
\`build\` errors carry the file, line and compiler message. \`unitTests\` lists each case and why it failed — fix the code when the test is right, and the test only when the test is wrong. \`staticAnalysis\` findings of severity error must be fixed. \`pinIssues\` lists signals of the pin map your code never uses and pin numbers that came from nowhere. Flash and RAM use are reported against the target's limits. Your build budget is limited and stated in the task: fix everything a report lists before building again. Writing and deleting files does not spend it.`

/**
 * The pin header, generated from the board's pin map. The firmware gets its
 * pin numbers from here and nowhere else, which is what lets the schematic
 * and the firmware be checked against one another.
 */
export function pinHeader(pinMap: Array<PinAssignment>): string {
  const lines = [
    '// Generated from the board design. Do not edit: it is rewritten on every build.',
    '#pragma once',
    '',
  ]
  for (const pin of pinMap) {
    const name = `PIN_${pin.signal.toUpperCase().replace(/[^A-Z0-9]+/g, '_')}`
    const value = /^[A-Za-z_][A-Za-z0-9_]*$|^\d+$/.test(pin.frameworkPin)
      ? pin.frameworkPin
      : `/* ${pin.frameworkPin} */ 0`
    lines.push(
      `#define ${name.padEnd(28)} ${value}  // ${pin.function}${pin.activeLow ? ', active low' : ''} — net ${pin.net}, ${pin.mcuRef} ${pin.mcuPin}`,
    )
    if (pin.activeLow) {
      lines.push(`#define ${`${name}_ACTIVE_LOW`.padEnd(28)} 1`)
    }
  }
  return lines.join('\n') + '\n'
}

/** Constant name for a signal, as `pinHeader` writes it. */
export function pinConstant(signal: string): string {
  return `PIN_${signal.toUpperCase().replace(/[^A-Z0-9]+/g, '_')}`
}

/**
 * Hold the source to the pin map: every signal the board provides is used
 * somewhere, and no pin function is called with a bare number.
 */
export function checkPinUsage(
  files: Array<{ path: string; content: string }>,
  pinMap: Array<PinAssignment>,
): Array<string> {
  if (pinMap.length === 0) return []
  const issues: Array<string> = []
  const hardware = files.filter(
    (f) => f.path.startsWith('src/') || f.path.startsWith('include/'),
  )
  const source = hardware.map((f) => f.content).join('\n')

  for (const pin of pinMap) {
    const constant = pinConstant(pin.signal)
    if (!new RegExp(`\\b${constant}\\b`).test(source)) {
      issues.push(
        `The board provides signal "${pin.signal}" (${pin.function}) but the firmware never uses ${constant}.`,
      )
    }
  }

  const literal =
    /\b(pinMode|digitalWrite|digitalRead|analogRead|analogWrite|attachInterrupt|tone|ledcAttachPin)\s*\(\s*(\d+)\b/g
  for (const file of hardware) {
    let match: RegExpExecArray | null
    while ((match = literal.exec(file.content)) !== null) {
      const line = file.content.slice(0, match.index).split('\n').length
      issues.push(
        `${file.path}:${line}: ${match[1]}(${match[2]}, …) uses a literal pin number. Use a PIN_ constant from ${PIN_HEADER_PATH}.`,
      )
    }
  }
  return issues
}

export async function writeFirmware(
  options: FirmwareAgentOptions,
): Promise<FirmwareAgentResult> {
  const maxAttempts = options.maxAttempts ?? DEFAULT_FIRMWARE_ATTEMPTS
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
          purpose: 'firmware',
          onUse: (use) => options.onProgress?.(describeSkillUse(use)),
        })
      : options.skills

  const run: {
    attempts: number
    lastOk: FirmwareUnit | null
    last: FirmwareUnit | null
    infrastructureError: Error | null
    controller: AbortController | null
    /** Files were written or deleted since the last build. */
    dirty: boolean
  } = {
    attempts: 0,
    lastOk: null,
    last: null,
    infrastructureError: null,
    controller: null,
    dirty: false,
  }

  // The project as written so far. It outlives a turn cut off at the output
  // limit, which the conversation does not.
  const workspace = new Map<string, string>()
  for (const file of options.previous?.files ?? []) {
    if (file.path !== PIN_HEADER_PATH) workspace.set(file.path, file.content)
  }
  const workspaceFiles = () =>
    [...workspace.entries()]
      .sort((a, b) => a[0].localeCompare(b[0]))
      .map(([path, content]) => ({ path, content }))
  const workspaceListing = () =>
    workspaceFiles().map((f) => ({
      path: f.path,
      lines: f.content.split('\n').length,
    }))

  const header = pinHeader(options.pinMap)
  const withHeader = (files: Array<{ path: string; content: string }>) => [
    ...files.filter((f) => f.path !== PIN_HEADER_PATH),
    { path: PIN_HEADER_PATH, content: header },
  ]

  const build = (input: ProjectInput, persist: boolean) =>
    runWorkerJob({
      type: 'firmware.build',
      payload: {
        sessionId: options.sessionId,
        nodeTempId: options.softwareTempId,
        userId: options.userId,
        persist,
        project: {
          board: input.platformBoard,
          framework: 'arduino',
          files: withHeader(input.files),
          libDeps: input.libDeps ?? [],
        },
        steps: ['build', 'unit_test', 'static_analysis'],
      },
      userId: options.userId,
      resultSchema: firmwareBuildResultSchema,
      service: FIRMWARE_SERVICE,
      maxWaitMs: 600_000,
      signal: options.signal,
    })

  const toUnit = (
    input: ProjectInput,
    report: FirmwareBuildResult,
    issues: Array<string>,
    ok: boolean,
  ): FirmwareUnit => ({
    softwareTempId: options.softwareTempId,
    name: options.name,
    platformBoard: input.platformBoard,
    files: withHeader(input.files),
    libDeps: input.libDeps,
    status: ok ? 'built' : 'failed',
    issues: issues.length > 0 ? issues : undefined,
    build: report.build
      ? {
          ok: report.build.ok,
          flashBytes: report.build.flashBytes,
          flashPercent: report.build.flashPercent,
          ramBytes: report.build.ramBytes,
          ramPercent: report.build.ramPercent,
          warningCount: report.build.warningCount,
          errors: report.build.errors,
        }
      : undefined,
    unitTests: report.unitTests
      ? {
          ok: report.unitTests.ok,
          passed: report.unitTests.passed,
          failed: report.unitTests.failed,
          cases: report.unitTests.cases,
        }
      : undefined,
    iterations: run.attempts,
  })

  const writeTool = toolDefinition({
    name: 'write_files',
    description: `Write files into the project workspace, replacing any that exist. Whole files, at most ${MAX_FILES_PER_WRITE} per call; one call per turn. The pin header is generated for you.`,
    inputSchema: writeFilesSchema,
    outputSchema: z.record(z.string(), z.unknown()),
  }).server((input): Record<string, unknown> => {
    const rejected: Array<string> = []
    const written: Array<string> = []
    for (const file of input.files) {
      const problem = workspacePathError(file.path)
      if (problem) {
        rejected.push(problem)
        continue
      }
      workspace.set(file.path, file.content)
      written.push(file.path)
    }
    if (written.length > 0) run.dirty = true
    progress(
      `${options.name}: wrote ${written.join(', ') || 'nothing'} (${workspace.size} file${workspace.size === 1 ? '' : 's'} in the project)`,
    )
    return {
      ok: rejected.length === 0,
      written,
      rejected: rejected.length > 0 ? rejected : undefined,
      workspace: workspaceListing(),
    }
  })

  const deleteTool = toolDefinition({
    name: 'delete_files',
    description: 'Remove files from the project workspace.',
    inputSchema: deleteFilesSchema,
    outputSchema: z.record(z.string(), z.unknown()),
  }).server((input): Record<string, unknown> => {
    const deleted = input.paths.filter((path) => workspace.delete(path))
    if (deleted.length > 0) run.dirty = true
    return { ok: true, deleted, workspace: workspaceListing() }
  })

  /** What was written but never built: kept, so a revision starts from it. */
  const draftUnit = (): FirmwareUnit | undefined =>
    workspace.size > 0
      ? {
          softwareTempId: options.softwareTempId,
          name: options.name,
          platformBoard:
            options.previous?.platformBoard ?? guessPlatformBoard(options.mcu),
          files: withHeader(workspaceFiles()),
          libDeps: options.previous?.libDeps,
          status: 'failed',
          issues: ['The project was written but never built.'],
          iterations: run.attempts,
        }
      : undefined

  const buildTool = toolDefinition({
    name: 'build_firmware',
    description:
      'Build the project workspace for the target board, run its unit tests on the host, and run static analysis.',
    inputSchema: buildInputSchema,
    outputSchema: z.record(z.string(), z.unknown()),
  }).server(async (build_input): Promise<Record<string, unknown>> => {
    if (workspace.size === 0) {
      return {
        ok: false,
        accepted: false,
        guidance:
          'The workspace is empty. Write the project with write_files first.',
      }
    }
    const input: ProjectInput = { ...build_input, files: workspaceFiles() }
    if (run.attempts >= maxAttempts) {
      return {
        ok: false,
        accepted: false,
        guidance: `The build budget (${maxAttempts}) is spent. Do not call this tool again; reply with a short summary of the last state.`,
      }
    }
    run.attempts++
    const attempt = run.attempts
    progress(
      `${options.name}: build ${attempt}/${maxAttempts} for ${input.platformBoard} — ${input.files.length} files${input.notes ? ` (${input.notes})` : ''}`,
    )

    let report: FirmwareBuildResult
    try {
      report = await build(input, false)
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
          'The firmware worker could not build the project. Do not call this tool again; reply with a one-line note.',
      }
    }

    const pinIssues = checkPinUsage(input.files, options.pinMap)
    const hasTests = input.files.some((f) => f.path.startsWith('test/'))
    const structureIssues = hasTests
      ? []
      : [
          'The project has no unit tests. Put the decision logic in lib/ and test it under test/test_<name>/.',
        ]
    const issues = [...pinIssues, ...structureIssues]
    const ok = report.ok && issues.length === 0

    const unit = toUnit(input, report, issues, ok)
    run.last = unit
    run.dirty = false
    if (ok) run.lastOk = unit

    progress(
      ok
        ? `${options.name}: build ${attempt} is clean — ${report.unitTests?.passed ?? 0} tests passed, flash ${report.build?.flashPercent ?? '?'}%`
        : `${options.name}: build ${attempt} needs work — ${report.build?.errors.length ?? 0} compile error(s), ${report.unitTests?.failed ?? 0} failing test(s), ${issues.length} other issue(s)`,
    )

    const remaining = maxAttempts - attempt
    return {
      ok,
      accepted: true,
      attempt,
      attemptsRemaining: remaining,
      build: report.build
        ? {
            ok: report.build.ok,
            errors: report.build.errors.slice(0, 30),
            warningCount: report.build.warningCount,
            flashPercent: report.build.flashPercent,
            ramPercent: report.build.ramPercent,
            outputTail: report.build.ok ? undefined : report.build.outputTail,
          }
        : undefined,
      unitTests: report.unitTests
        ? {
            ok: report.unitTests.ok,
            passed: report.unitTests.passed,
            failed: report.unitTests.failed,
            cases: report.unitTests.cases
              .filter((c) => c.status !== 'passed')
              .slice(0, 30),
            outputTail: report.unitTests.ok
              ? undefined
              : report.unitTests.outputTail,
          }
        : undefined,
      staticAnalysis: report.staticAnalysis?.findings
        .filter((f) => f.severity === 'error' || f.severity === 'warning')
        .slice(0, 20),
      pinIssues,
      structureIssues,
      guidance: ok
        ? 'The firmware builds, its tests pass and it uses the board as designed. If it also does everything the brief asks, stop calling tools and reply with your summary; otherwise revise and build again.'
        : remaining > 0
          ? `Fix every item listed by rewriting the files concerned with write_files, then build again (${remaining} build${remaining === 1 ? '' : 's'} left).`
          : 'No builds remain. Do not call this tool again; reply with a short note on what is unresolved.',
    }
  })

  // Rebuilt for every (re)start, from what the workspace holds by then.
  const buildTask = (cutOff: boolean) =>
    [
      `## Firmware\n${options.brief.trim()}`,
      options.pinMap.length > 0
        ? `## ${PIN_HEADER_PATH} (generated — use these constants)\n\`\`\`cpp\n${header}\`\`\``
        : '## Pins\nNo board has been designed for this firmware; define pins in one header of your own and say so in your summary.',
      workspace.size > 0
        ? `## Project workspace\n${options.previous && !cutOff ? `Revise this project rather than starting over. Target: ${options.previous.platformBoard}.` : 'These files are already in the workspace. Do not rewrite a file that is right as it stands.'}\n${workspaceFiles()
            .map((f) => `### ${f.path}\n\`\`\`cpp\n${f.content}\n\`\`\``)
            .join('\n')}`
        : '',
      options.feedback ? `## What to change\n${options.feedback.trim()}` : '',
      cutOff
        ? `## Important\nYour previous turn was cut off at the output limit and everything in it was lost. ${workspace.size > 0 ? 'The workspace above is what had been saved before that.' : 'Nothing had been saved.'}${
            run.last
              ? ` The last build reported: ${
                  (run.last.issues ?? [])
                    .concat(
                      (run.last.build?.errors ?? []).map(
                        (e) => `${e.file}:${e.line}: ${e.message}`,
                      ),
                    )
                    .slice(0, 12)
                    .join('; ') ||
                  (run.last.status === 'built' ? 'ok' : 'failing tests')
                }.`
              : ''
          } Continue from there: ONE write_files call per turn, at most two files in it, each file under 250 lines, and no long reasoning before a tool call.`
        : '',
      `## Task\nWrite this firmware into the workspace and build it with build_firmware. You have ${Math.max(maxAttempts - run.attempts, 0)} builds. When the report is ok and the firmware does what the brief asks, stop calling tools and reply with a short summary.`,
    ]
      .filter(Boolean)
      .join('\n\n')

  let finalText = ''
  const abortController = new AbortController()
  run.controller = abortController
  const chainAbort = () => abortController.abort()
  if (options.signal?.aborted) abortController.abort()
  else options.signal?.addEventListener('abort', chainAbort, { once: true })

  let cutOffFinally = false
  try {
    for (let restart = 0; restart <= MAX_TRUNCATION_RESTARTS; restart++) {
      let truncated = false
      finalText = ''
      const stream = chat({
        adapter,
        systemPrompts: [
          FIRMWARE_SYSTEM_PROMPT,
          ...(skills?.systemPrompt ? [skills.systemPrompt] : []),
        ],
        messages: [{ role: 'user', content: buildTask(restart > 0) }],
        tools: [
          writeTool,
          deleteTool,
          buildTool,
          ...(skills ? asServerTools(skills) : []),
        ],
        threadId: `firmware-${options.softwareTempId}-${crypto.randomUUID()}`,
        modelOptions: {
          ...maxOutputTokens(adapter, MAX_TOKENS),
          ...oneToolCallPerTurn(adapter),
        },
        // Writing is a turn per few files and each build is followed by
        // rewrites, so the turn budget is far above the build budget.
        agentLoopStrategy: maxIterations(
          maxAttempts * 6 + 30 + (skills?.extraTurns ?? 0),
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
        const chunkError = streamChunkError(chunk)
        if (chunkError?.fatal) throw streamChunkErrorToError(chunkError)
        // Not fatal means cut off at the output limit: that turn's tool
        // calls were discarded, so it wrote and built nothing.
        if (chunkError) truncated = true
        if (chunk.type === 'TOOL_CALL_START') finalText = ''
        else if (
          chunk.type === 'TEXT_MESSAGE_CONTENT' &&
          typeof chunk.delta === 'string'
        ) {
          finalText += chunk.delta
        }
      }
      if (!truncated || run.infrastructureError || options.signal?.aborted) {
        break
      }
      // A clean build with nothing written since is a finished project,
      // whatever the cut-off turn was about to say.
      if (run.lastOk && !run.dirty) break
      if (restart === MAX_TRUNCATION_RESTARTS) {
        cutOffFinally = true
        break
      }
      progress(
        `${options.name}: a turn ran past the output limit; continuing from the ${workspace.size} file${workspace.size === 1 ? '' : 's'} saved so far`,
      )
    }
  } catch (error) {
    if (!run.lastOk) {
      return {
        success: false,
        errorMessage: error instanceof Error ? error.message : String(error),
        unit: run.last ?? draftUnit(),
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
      unit: run.last ?? draftUnit(),
    }
  }
  if (!run.lastOk) {
    return {
      success: false,
      errorMessage: run.infrastructureError
        ? run.infrastructureError.message
        : run.attempts === 0
          ? cutOffFinally
            ? `the model kept running past its output limit; ${workspace.size} file${workspace.size === 1 ? ' was' : 's were'} written and none built`
            : workspace.size > 0
              ? `the model wrote ${workspace.size} file${workspace.size === 1 ? '' : 's'} and never built them`
              : 'the model did not write a firmware project'
          : `no build passed after ${run.attempts} attempt${run.attempts === 1 ? '' : 's'}: ${run.last?.issues?.[0] ?? run.last?.build?.errors?.[0]?.message ?? 'tests are failing'}`,
      unit: run.last ?? draftUnit(),
    }
  }

  // Build the accepted project once more to keep its binary and source.
  progress(`${options.name}: storing the firmware binary and source…`)
  const unit = run.lastOk
  try {
    const stored = await build(
      {
        platformBoard: unit.platformBoard as ProjectInput['platformBoard'],
        files: unit.files,
        libDeps: unit.libDeps,
      },
      true,
    )
    unit.artifactFiles = {
      binary: stored.files?.firmwareBinary,
      sourceArchive: stored.files?.sourceArchive,
    }
  } catch (error) {
    return {
      success: false,
      errorMessage: `The accepted firmware could not be stored: ${error instanceof Error ? error.message : String(error)}`,
      unit,
    }
  }

  return { success: true, unit, summary: finalText.trim() || undefined }
}
