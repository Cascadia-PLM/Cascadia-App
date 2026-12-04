// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Cascadia PLM LLC

/**
 * Which CAD conversion path a deployment runs.
 *
 * One setting, read by both halves of the system:
 * - `node`   — the jobs worker's OCCT WebAssembly converter (default),
 * - `python` — the legacy `cascadia-workers-cad` pythonocc worker only,
 * - `multi`  — the Node converter first, the Python worker as the fallback
 *              (the Node handler hands over a job that is beyond it),
 * - `off`    — no converter; conversion requests are refused with a 503.
 *
 * The setting lives here, beside the job type it governs, so the API (which
 * refuses conversion requests when `off`) and the jobs worker (which decides
 * whether to register the handler) read one definition rather than parsing
 * the environment independently. Every process of a deployment must be given
 * the same value: the API, the jobs worker and the Python converter each act
 * on their own copy.
 */

import { AppError, ErrorCode } from '@/errors'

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
 * The job type a conversion carries once the Node converter has handed it to
 * the Python worker in `multi` mode (`cadConversionPythonFallbackConfig`). It
 * deliberately differs from the ordinary conversion type: in `multi` the Node
 * worker has no handler for it, so the job cannot come back to the converter
 * that gave it up — not on a retry, and not through a sweep. Only a deployment
 * that has stopped running the Python converter (`node`) takes such a job
 * back, by giving it its ordinary type again.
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

/**
 * Refuse to queue a conversion on a deployment that runs no converter.
 *
 * With `CAD_CONVERTER=off` nothing consumes the conversion routing key, so a
 * submitted job would sit 'queued' until the stale-queued sweep gave up on it
 * and the user would never learn why. Every route that submits one calls this
 * first. It is a 503 with `FEATURE_DISABLED`, the same answer the AI routes
 * give when AI is not configured: the request is well-formed, the deployment
 * has the feature turned off.
 */
export function assertCadConversionEnabled(
  mode: CadConverterMode = cadConverterModeFromEnv(),
): void {
  if (mode !== 'off') return
  throw new AppError(
    ErrorCode.FEATURE_DISABLED,
    `CAD conversion is turned off on this deployment (${CAD_CONVERTER_ENV_VAR}=off).`,
  )
}
