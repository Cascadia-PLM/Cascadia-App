// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Cascadia PLM LLC

/**
 * `firmware.build` and `firmware.emulate` — build, unit-test, statically
 * analyse and emulate a PlatformIO project in the firmware worker
 * (`cascadia-workers-firmware/`).
 *
 * Both are units the AI agent iterates on, so, as with
 * `generation.cad.freecad`:
 *
 * - Code that does not compile, a failing unit test and an unmet emulation
 *   expectation are *completed* jobs with `ok: false` and the file and line
 *   to fix. A failed job means the worker's environment broke.
 * - `persist` is false while the agent iterates. Only a passing run with
 *   `persist: true` writes `design_session_files` rows.
 *
 * The worker stores results with `exclude_none`, so optional fields are
 * absent, never null. The Python mirror is
 * `cascadia-workers-firmware/src/firmware_worker/models.py`.
 */

import { z } from 'zod'

/** A PlatformIO project minus `platformio.ini`, which the worker writes. */
export const firmwareProjectSchema = z.object({
  /** PlatformIO board id. The worker has: esp32dev, pico, uno, nanoatmega328, nanoatmega328new. */
  board: z.string().min(1).max(100),
  framework: z.literal('arduino').optional(),
  /**
   * Relative, forward-slash paths under `src/`, `include/`, `lib/<name>/` or
   * `test/test_<name>/`. The worker refuses absolute paths and `..`.
   */
  files: z
    .array(z.object({ path: z.string().min(1).max(200), content: z.string() }))
    .min(1)
    .max(300),
  /** `lib_deps` for the target board (downloaded at job time). */
  libDeps: z.array(z.string().min(1).max(300)).optional(),
  /** `build_flags` for the target; only `-D` defines also reach native tests. */
  buildFlags: z.array(z.string().min(1).max(300)).optional(),
})

export type FirmwareProject = z.infer<typeof firmwareProjectSchema>

/** One compiler, linker or project-validation message. `line` is 0 when unknown. */
export const firmwareDiagnosticSchema = z.object({
  file: z.string(),
  line: z.number().int(),
  column: z.number().int().optional(),
  message: z.string(),
})

export type FirmwareDiagnostic = z.infer<typeof firmwareDiagnosticSchema>

// ---------------------------------------------------------------------------
// firmware.build
// ---------------------------------------------------------------------------

export const firmwareBuildStepSchema = z.enum([
  'build',
  'unit_test',
  'static_analysis',
])

export type FirmwareBuildStep = z.infer<typeof firmwareBuildStepSchema>

export const firmwareBuildPayloadSchema = z.object({
  sessionId: z.string().uuid(),
  nodeTempId: z.string().min(1).max(100),
  userId: z.string().uuid(),
  /** Store the binary and a zip of the project as session files, if `ok`. */
  persist: z.boolean(),
  project: firmwareProjectSchema,
  steps: z.array(firmwareBuildStepSchema).min(1),
})

export type FirmwareBuildPayload = z.infer<typeof firmwareBuildPayloadSchema>

export const firmwareBuildReportSchema = z.object({
  ok: z.boolean(),
  errors: z.array(firmwareDiagnosticSchema),
  warningCount: z.number().int(),
  /** Zero when the build failed or the platform reports no size. */
  flashBytes: z.number().int(),
  flashPercent: z.number(),
  ramBytes: z.number().int(),
  ramPercent: z.number(),
  outputTail: z.string(),
  durationMs: z.number().optional(),
})

export const firmwareUnitTestCaseSchema = z.object({
  name: z.string(),
  status: z.enum(['passed', 'failed', 'ignored']),
  message: z.string().optional(),
  file: z.string().optional(),
  line: z.number().int().optional(),
})

export const firmwareUnitTestReportSchema = z.object({
  ok: z.boolean(),
  passed: z.number().int(),
  failed: z.number().int(),
  cases: z.array(firmwareUnitTestCaseSchema),
  outputTail: z.string(),
  /** Compile or link errors of the test programs themselves. */
  errors: z.array(firmwareDiagnosticSchema).optional(),
  /** Suites that include Arduino headers and cannot run on the host. */
  skippedSuites: z
    .array(z.object({ suite: z.string(), reason: z.string() }))
    .optional(),
  /** Why `ok` is false when no case failed, and other advice. */
  notes: z.array(z.string()).optional(),
  durationMs: z.number().optional(),
})

export const firmwareStaticFindingSchema = z.object({
  file: z.string(),
  line: z.number().int(),
  /** cppcheck's: error | warning | style | performance | portability. */
  severity: z.string(),
  id: z.string(),
  message: z.string(),
})

export const firmwareStaticAnalysisReportSchema = z.object({
  findings: z.array(firmwareStaticFindingSchema),
  durationMs: z.number().optional(),
})

export const firmwareBuildResultSchema = z.object({
  /**
   * Every requested step passed. A static-analysis finding of severity
   * `error` fails it; warnings and style findings do not.
   */
  ok: z.boolean(),
  /** The project itself was unusable (bad path, unknown board); no step ran. */
  projectErrors: z.array(firmwareDiagnosticSchema).optional(),
  build: firmwareBuildReportSchema.optional(),
  unitTests: firmwareUnitTestReportSchema.optional(),
  staticAnalysis: firmwareStaticAnalysisReportSchema.optional(),
  /** `design_session_files` ids. Set only when `persist` was true and `ok`. */
  files: z
    .object({
      firmwareBinary: z.string().optional(),
      sourceArchive: z.string().optional(),
    })
    .optional(),
})

export type FirmwareBuildResult = z.infer<typeof firmwareBuildResultSchema>

// ---------------------------------------------------------------------------
// firmware.emulate
// ---------------------------------------------------------------------------

/** An Arduino pin number, or a name: `13`, `"D13"`, `"A0"`, `"PB5"`, `"LED_BUILTIN"`. */
const pinSchema = z.union([z.number().int().min(0), z.string().min(1).max(20)])
const levelSchema = z.union([z.literal(0), z.literal(1)])

export const firmwareStimulusSchema = z.discriminatedUnion('kind', [
  z.object({
    atMs: z.number().int().min(0),
    kind: z.literal('gpio'),
    pin: pinSchema,
    value: levelSchema,
  }),
  z.object({
    atMs: z.number().int().min(0),
    kind: z.literal('uart_rx'),
    text: z.string().max(2000),
  }),
  z.object({
    atMs: z.number().int().min(0),
    kind: z.literal('adc'),
    channel: z.number().int().min(0).max(7),
    millivolts: z.number().min(0).max(5000),
  }),
])

export type FirmwareStimulus = z.infer<typeof firmwareStimulusSchema>

export const firmwareExpectationSchema = z.discriminatedUnion('kind', [
  z.object({
    kind: z.literal('uart_contains'),
    text: z.string().min(1),
    withinMs: z.number().int().min(0).optional(),
  }),
  z.object({
    kind: z.literal('gpio_level'),
    pin: pinSchema,
    value: levelSchema,
    atMs: z.number().int().min(0),
  }),
  z.object({
    kind: z.literal('gpio_toggles'),
    pin: pinSchema,
    minCount: z.number().int().min(0),
    withinMs: z.number().int().min(0),
  }),
])

export type FirmwareExpectation = z.infer<typeof firmwareExpectationSchema>

export const firmwareEmulatePayloadSchema = z.object({
  sessionId: z.string().uuid(),
  nodeTempId: z.string().min(1).max(100),
  userId: z.string().uuid(),
  project: firmwareProjectSchema,
  /** Simulated time, not wall clock. */
  durationMs: z.number().int().min(1).max(60_000),
  stimuli: z.array(firmwareStimulusSchema).max(1000).optional(),
  expectations: z.array(firmwareExpectationSchema).max(200),
  /** Store the run's log as a `simulation_report` session file. Absent means false. */
  persist: z.boolean().optional(),
})

export type FirmwareEmulatePayload = z.infer<
  typeof firmwareEmulatePayloadSchema
>

export const firmwareEmulateResultSchema = z.object({
  /** Supported, built, and every expectation passed. */
  ok: z.boolean(),
  /** False when the worker has no emulator for the board; see `reason`. */
  supported: z.boolean(),
  reason: z.string().optional(),
  uartLog: z.string(),
  expectations: z.array(
    z.object({
      index: z.number().int(),
      kind: z.string(),
      pass: z.boolean(),
      detail: z.string(),
      /** The emulator could not observe it (hardware PWM): neither met nor unmet. */
      unobservable: z.boolean().optional(),
    }),
  ),
  buildErrors: z.array(firmwareDiagnosticSchema).optional(),
  /** Simulated time actually run. */
  simulatedMs: z.number().optional(),
  emulator: z.string().optional(),
  files: z.object({ simulationReport: z.string().optional() }).optional(),
})

export type FirmwareEmulateResult = z.infer<typeof firmwareEmulateResultSchema>
