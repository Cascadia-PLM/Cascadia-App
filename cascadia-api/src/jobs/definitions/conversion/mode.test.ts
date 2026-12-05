// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Cascadia PLM LLC

import { describe, expect, it } from 'vitest'
import {
  CAD_CONVERTER_ENV_VAR,
  CAD_PYTHON_FALLBACK_JOB_TYPE,
  CAD_PYTHON_FALLBACK_ROUTING_KEY,
  assertCadConversionEnabled,
  cadConversionRunsInNode,
  cadConverterModeFromEnv,
} from './mode'
import { AppError, ErrorCode } from '@/errors'

describe('cadConverterModeFromEnv', () => {
  it('defaults to node when unset or blank', () => {
    expect(cadConverterModeFromEnv({})).toBe('node')
    expect(cadConverterModeFromEnv({ [CAD_CONVERTER_ENV_VAR]: '   ' })).toBe(
      'node',
    )
  })

  it('accepts every mode, case-insensitively and trimmed', () => {
    for (const mode of ['node', 'python', 'multi', 'off'] as const) {
      expect(cadConverterModeFromEnv({ [CAD_CONVERTER_ENV_VAR]: mode })).toBe(
        mode,
      )
      expect(
        cadConverterModeFromEnv({
          [CAD_CONVERTER_ENV_VAR]: ` ${mode.toUpperCase()} `,
        }),
      ).toBe(mode)
    }
  })

  it('refuses an unrecognised value instead of guessing', () => {
    expect(() =>
      cadConverterModeFromEnv({ [CAD_CONVERTER_ENV_VAR]: 'none' }),
    ).toThrow(Error)
  })

  it('refuses to queue a conversion only when the converter is off, as a disabled feature', () => {
    for (const mode of ['node', 'python', 'multi'] as const) {
      expect(() => assertCadConversionEnabled(mode)).not.toThrow()
    }

    let thrown: unknown
    try {
      assertCadConversionEnabled('off')
    } catch (error) {
      thrown = error
    }
    // A 503, not a 400: the request is fine, the deployment has no converter.
    expect(thrown).toBeInstanceOf(AppError)
    expect((thrown as AppError).code).toBe(ErrorCode.FEATURE_DISABLED)
    expect((thrown as AppError).httpStatus).toBe(503)
  })

  it('registers the Node handler only for node and multi', () => {
    expect(cadConversionRunsInNode('node')).toBe(true)
    expect(cadConversionRunsInNode('multi')).toBe(true)
    expect(cadConversionRunsInNode('python')).toBe(false)
    expect(cadConversionRunsInNode('off')).toBe(false)
  })

  it('keeps the Python fallback key outside the ordinary conversion binding', () => {
    // The Python worker's ordinary binding is `jobs.conversion.cad.#`. A
    // fallback key that matched it would be delivered twice.
    expect(
      CAD_PYTHON_FALLBACK_ROUTING_KEY.startsWith('jobs.conversion.cad.'),
    ).toBe(false)
    expect(CAD_PYTHON_FALLBACK_JOB_TYPE).not.toBe('conversion.cad.step-to-stl')
  })
})
