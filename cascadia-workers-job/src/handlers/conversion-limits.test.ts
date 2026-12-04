// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Cascadia PLM LLC

import { afterEach, describe, expect, it } from 'vitest'
import {
  cadConversionLimitsFromEnv,
  checkCadConversion,
  projectCadConversion,
} from './conversion-limits'

const MB = 1024 * 1024

function withEnv(values: Record<string, string | undefined>, fn: () => void) {
  const previous: Record<string, string | undefined> = {}
  for (const [key, value] of Object.entries(values)) {
    previous[key] = process.env[key]
    if (value === undefined) delete process.env[key]
    else process.env[key] = value
  }
  try {
    fn()
  } finally {
    for (const [key, value] of Object.entries(previous)) {
      if (value === undefined) delete process.env[key]
      else process.env[key] = value
    }
  }
}

afterEach(() => {
  delete process.env.CAD_CONVERT_MAX_STEP_MB
  delete process.env.CAD_CONVERT_MAX_IGES_MB
  delete process.env.CAD_CONVERT_MIN_AVAILABLE_MB
  delete process.env.OCCT_MAX_RSS_MB
})

describe('cadConversionLimitsFromEnv', () => {
  it('uses the documented defaults, including one RSS ceiling', () => {
    const limits = cadConversionLimitsFromEnv()
    expect(limits.maxStepBytes).toBe(60 * MB)
    expect(limits.maxIgesBytes).toBe(100 * MB)
    expect(limits.maxRssBytes).toBe(4096 * MB)
  })

  it('reads the limits and the RSS ceiling from the environment', () => {
    withEnv(
      {
        CAD_CONVERT_MAX_STEP_MB: '12',
        CAD_CONVERT_MAX_IGES_MB: '34',
        CAD_CONVERT_MIN_AVAILABLE_MB: '256',
        OCCT_MAX_RSS_MB: '2048',
      },
      () => {
        const limits = cadConversionLimitsFromEnv()
        expect(limits.maxStepBytes).toBe(12 * MB)
        expect(limits.maxIgesBytes).toBe(34 * MB)
        expect(limits.minAvailableBytes).toBe(256 * MB)
        expect(limits.maxRssBytes).toBe(2048 * MB)
      },
    )
  })

  it('ignores malformed values rather than refusing every conversion', () => {
    withEnv({ CAD_CONVERT_MAX_STEP_MB: 'lots' }, () => {
      expect(cadConversionLimitsFromEnv().maxStepBytes).toBe(60 * MB)
    })
  })
})

describe('projectCadConversion', () => {
  it('scales the projection with mesh quality', () => {
    const limits = cadConversionLimitsFromEnv()
    const preview = projectCadConversion('step', 10 * MB, limits, 'preview')
    const standard = projectCadConversion('step', 10 * MB, limits, 'standard')
    const high = projectCadConversion('step', 10 * MB, limits, 'high')

    expect(preview.projectedPeakBytes).toBeLessThan(standard.projectedPeakBytes)
    expect(high.projectedPeakBytes).toBeGreaterThan(standard.projectedPeakBytes)
    expect(preview.projectedDurationMs).toBeLessThan(
      standard.projectedDurationMs,
    )
    expect(high.projectedDurationMs).toBeGreaterThan(
      standard.projectedDurationMs,
    )
  })

  it('projects a larger peak for IGES than for the same STEP bytes', () => {
    const limits = cadConversionLimitsFromEnv()
    const step = projectCadConversion('step', 20 * MB, limits)
    const iges = projectCadConversion('iges', 20 * MB, limits)
    expect(iges.projectedPeakBytes).toBeGreaterThan(step.projectedPeakBytes)
  })
})

describe('checkCadConversion', () => {
  const limits = cadConversionLimitsFromEnv()

  it('accepts a file that fits the size and memory budget', () => {
    const projection = projectCadConversion('step', 10 * MB, limits)
    const gate = checkCadConversion(
      projection,
      projection.requiredBytes,
      limits,
      600_000,
    )
    expect(gate.ok).toBe(true)
  })

  it('refuses a file over the format size limit with a user-facing message', () => {
    const projection = projectCadConversion('step', 61 * MB, limits)
    const gate = checkCadConversion(projection, 8_000 * MB, limits, 600_000)
    expect(gate.ok).toBe(false)
    expect(gate.message).toMatch(/60 MB|too large/i)
  })

  it('refuses a file that does not fit the available memory', () => {
    const projection = projectCadConversion('iges', 90 * MB, limits)
    const gate = checkCadConversion(projection, 1_600 * MB, limits, 600_000)
    expect(gate.ok).toBe(false)
    expect(gate.message).toMatch(/memory|RAM/i)
  })

  it('refuses a projection that would exceed the job timeout', () => {
    const projection = projectCadConversion('iges', 100 * MB, limits)
    const gate = checkCadConversion(projection, 100_000 * MB, limits, 60_000)
    expect(gate.ok).toBe(false)
    expect(gate.message).toMatch(/time|timeout/i)
  })

  it('skips the memory check when the platform reports no free memory', () => {
    const projection = projectCadConversion('step', 10 * MB, limits)
    expect(checkCadConversion(projection, null, limits, 600_000).ok).toBe(true)
  })
})
