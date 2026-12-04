// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Cascadia PLM LLC

import { describe, expect, it } from 'vitest'
import {
  CAD_CONVERTER_ENV_VAR,
  CAD_PYTHON_FALLBACK_JOB_TYPE,
  CAD_PYTHON_FALLBACK_ROUTING_KEY,
  cadConversionRunsInNode,
  cadConverterModeFromEnv,
} from './mode'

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
    ).toThrowError(/Invalid CAD_CONVERTER value "none"/)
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
