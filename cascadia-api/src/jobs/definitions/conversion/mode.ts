// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Cascadia PLM LLC

/**
 * Which CAD conversion path a deployment runs.
 *
 * One setting, read by both halves of the system:
 * - `node`   — the jobs worker's OCCT WebAssembly converter (default),
 * - `python` — the legacy `cascadia-workers-cad` pythonocc worker only,
 * - `multi`  — the Node converter first, the Python worker as the fallback
 *              (the Node handler forwards a job it cannot finish),
 * - `off`    — no converter; conversion requests fail with a clear message.
 *
 * The setting lives here, beside the job type it governs, so the API (which
 * refuses conversion requests when `off`) and the jobs worker (which decides
 * whether to register the handler) read one definition rather than parsing
 * the environment independently.
 */

export const CAD_CONVERTER_ENV_VAR = 'CAD_CONVERTER'

export type CadConverterMode = 'node' | 'python' | 'multi' | 'off'

export const CAD_CONVERTER_MODES = [
  'node',
  'python',
  'multi',
  'off',
] as const satisfies ReadonlyArray<CadConverterMode>

export const DEFAULT_CAD_CONVERTER_MODE: CadConverterMode = 'node'

/**
 * The job type the Node converter publishes when it forwards a job in `multi`
 * mode. It deliberately differs from the ordinary conversion type: the Node
 * worker has no handler for it, so a forwarded message that reaches any Node
 * queue is acknowledged rather than claiming the job a second time.
 */
export const CAD_PYTHON_FALLBACK_JOB_TYPE = 'conversion.cad.step-to-stl.python'

/**
 * Routing key for the Python fallback. It sits outside
 * `jobs.conversion.cad.#` on purpose: the Python worker removes its original
 * binding at startup, but a key the old binding also matches would let one
 * mis-ordered restart deliver the forwarded job twice.
 */
export const CAD_PYTHON_FALLBACK_ROUTING_KEY = 'jobs.conversion.cad-python'

/**
 * Read `CAD_CONVERTER`.
 *
 * An unset or empty value is the default (`node`). An unrecognised value is a
 * configuration error and throws: silently falling back to the default would
 * make a typo queue work for the wrong converter.
 */
export function cadConverterModeFromEnv(
  env: NodeJS.ProcessEnv = process.env,
): CadConverterMode {
  const raw = (env[CAD_CONVERTER_ENV_VAR] ?? '').trim().toLowerCase()
  if (raw === '') return DEFAULT_CAD_CONVERTER_MODE
  if ((CAD_CONVERTER_MODES as ReadonlyArray<string>).includes(raw)) {
    return raw as CadConverterMode
  }
  throw new Error(
    `Invalid ${CAD_CONVERTER_ENV_VAR} value "${env[CAD_CONVERTER_ENV_VAR]}". ` +
      `Expected one of: ${CAD_CONVERTER_MODES.join(', ')}.`,
  )
}

/** True when the Node jobs worker should register the wasm conversion handler. */
export function cadConversionRunsInNode(mode: CadConverterMode): boolean {
  return mode === 'node' || mode === 'multi'
}
