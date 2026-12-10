// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Cascadia PLM LLC

/**
 * Select the DWG conversion backend independently of the STEP/IGES backend.
 *
 * `CAD_CONVERTER` chooses who converts STEP/IGES (`node` = the OCCT WASM
 * converter in the jobs worker, `python` = the legacy worker, `multi` = both,
 * `off` = none). That choice has no DWG answer: the OCCT WASM converter
 * cannot read DWG. This variable decides whether the jobs worker's native
 * acadrust converter is enabled.
 *
 * - `off` (default) — DWG conversion requests are refused.
 * - `acadrust` — DWG requests run through the native converter in the jobs
 *   worker; STEP/IGES continue to follow `CAD_CONVERTER`.
 *
 * Set it on **both** the app and the jobs worker: the app validates the
 * request before queueing it, and the worker is the one that runs it.
 */
export const CAD_DWG_CONVERTER_ENV_VAR = 'CAD_DWG_CONVERTER'

export const CAD_DWG_CONVERTER_MODES = ['off', 'acadrust'] as const

export type CadDwgConverterMode = (typeof CAD_DWG_CONVERTER_MODES)[number]

export const DEFAULT_CAD_DWG_CONVERTER_MODE: CadDwgConverterMode = 'off'

/**
 * Read `CAD_DWG_CONVERTER`.
 *
 * Unset or blank means the default. Anything else must name one of the
 * supported values, so a typo (`acadrust-wasm`) stops the request with a
 * configuration error instead of silently disabling DWG conversion.
 */
export function cadDwgConverterModeFromEnv(
  env: NodeJS.ProcessEnv = process.env,
): CadDwgConverterMode {
  const raw = (env[CAD_DWG_CONVERTER_ENV_VAR] ?? '').trim().toLowerCase()
  if (raw === '') return DEFAULT_CAD_DWG_CONVERTER_MODE
  if ((CAD_DWG_CONVERTER_MODES as ReadonlyArray<string>).includes(raw)) {
    return raw as CadDwgConverterMode
  }
  throw new Error(
    `Invalid ${CAD_DWG_CONVERTER_ENV_VAR} value "${env[CAD_DWG_CONVERTER_ENV_VAR]}". ` +
      `Expected one of: ${CAD_DWG_CONVERTER_MODES.join(', ')}.`,
  )
}

/** Whether DWG conversion is enabled on this deployment. */
export function cadDwgConversionEnabled(
  mode: CadDwgConverterMode = cadDwgConverterModeFromEnv(),
): boolean {
  return mode === 'acadrust'
}
