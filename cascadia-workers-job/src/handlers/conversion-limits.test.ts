// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Cascadia PLM LLC

/**
 * CAD conversion limits: which refusals are final and which are not
 *
 * Complex-algorithm gate, with a data-integrity edge. The handler turns each
 * refusal into a job outcome — a policy refusal fails the job for good, a
 * memory refusal parks it for a retry — so what these tests pin is the split
 * itself: a property of the file must never be reported as a property of the
 * moment (it would be retried three times for nothing), and the reverse would
 * fail a file permanently because the host was briefly busy.
 *
 * The deadline tests pin the ordering the handler relies on: the converter's
 * deadline has to fire before the job type's own timeout, whatever an operator
 * configures, or a runaway conversion is reported as a generic timeout and
 * retried.
 *
 * Run: npx vitest run cascadia-workers-job/src/handlers/conversion-limits.test.ts
 */

import { afterEach, describe, expect, it } from 'vitest'
import {
  cadConversionLimitsFromEnv,
  checkCadConversionMemory,
  checkCadConversionPolicy,
  conversionDeadlineMs,
  projectCadConversion,
} from './conversion-limits'

const MB = 1024 * 1024
const JOB_TIMEOUT_MS = 600_000

const LIMIT_ENV_VARS = [
  'CAD_CONVERT_MAX_STEP_MB',
  'CAD_CONVERT_MAX_IGES_MB',
  'CAD_CONVERT_MIN_AVAILABLE_MB',
  'OCCT_MAX_RSS_MB',
  'OCCT_CONVERT_TIMEOUT_MS',
]

afterEach(() => {
  for (const name of LIMIT_ENV_VARS) delete process.env[name]
})

describe('cadConversionLimitsFromEnv', () => {
  it('reads each limit from the environment', () => {
    process.env.CAD_CONVERT_MAX_STEP_MB = '12'
    process.env.CAD_CONVERT_MAX_IGES_MB = '34'
    process.env.CAD_CONVERT_MIN_AVAILABLE_MB = '256'
    process.env.OCCT_MAX_RSS_MB = '2048'

    const limits = cadConversionLimitsFromEnv()
    expect(limits.maxStepBytes).toBe(12 * MB)
    expect(limits.maxIgesBytes).toBe(34 * MB)
    expect(limits.minAvailableBytes).toBe(256 * MB)
    expect(limits.maxRssBytes).toBe(2048 * MB)
  })

  it('ignores a malformed value rather than refusing every conversion', () => {
    const fallback = cadConversionLimitsFromEnv().maxStepBytes
    process.env.CAD_CONVERT_MAX_STEP_MB = 'lots'
    expect(cadConversionLimitsFromEnv().maxStepBytes).toBe(fallback)
  })

  it('admits, by default, every conversion the limits were measured on', () => {
    // The three files in the table at the top of conversion-limits.ts, with
    // the time and peak memory each was measured at. Defaults that refuse one
    // of them, kill it mid-run, or ask for less memory than it really used
    // are wrong defaults.
    const limits = cadConversionLimitsFromEnv()
    const deadlineMs = conversionDeadlineMs(JOB_TIMEOUT_MS)
    const measured = [
      { format: 'step', mb: 17.5, seconds: 39.1, peakMb: 1116 },
      { format: 'step', mb: 53.3, seconds: 99.3, peakMb: 2519 },
      { format: 'iges', mb: 91.6, seconds: 197.4, peakMb: 2887 },
    ] as const

    for (const file of measured) {
      const projection = projectCadConversion(file.format, file.mb * MB, limits)
      expect(checkCadConversionPolicy(projection, deadlineMs)).toBeNull()
      expect(projection.requiredBytes).toBeGreaterThan(file.peakMb * MB)
      // And the two things the child is killed for sit above what it needed.
      expect(deadlineMs).toBeGreaterThan(file.seconds * 1000)
      expect(limits.maxRssBytes).toBeGreaterThan(file.peakMb * MB)
    }
  })
})

describe('projectCadConversion', () => {
  it('projects more memory and time for finer mesh quality', () => {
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

  it('never requires less than the configured floor, however small the file', () => {
    const limits = cadConversionLimitsFromEnv()
    const tiny = projectCadConversion('step', 4 * 1024, limits)
    expect(tiny.requiredBytes).toBe(limits.minAvailableBytes)
  })
})

describe('checkCadConversionPolicy — refusals that retrying cannot change', () => {
  const limits = cadConversionLimitsFromEnv()
  const deadlineMs = conversionDeadlineMs(JOB_TIMEOUT_MS)

  it('admits a file at the size limit and refuses one over it', () => {
    const atLimit = projectCadConversion('step', limits.maxStepBytes, limits)
    const over = projectCadConversion('step', limits.maxStepBytes + 1, limits)

    expect(checkCadConversionPolicy(atLimit, deadlineMs)).toBeNull()
    expect(checkCadConversionPolicy(over, deadlineMs)?.reason).toBe('size')
  })

  it('applies each format its own size limit', () => {
    // Between the two ceilings: too large as STEP, acceptable as IGES.
    const bytes = (limits.maxStepBytes + limits.maxIgesBytes) / 2
    expect(
      checkCadConversionPolicy(
        projectCadConversion('step', bytes, limits),
        deadlineMs,
      )?.reason,
    ).toBe('size')
    expect(
      checkCadConversionPolicy(
        projectCadConversion('iges', bytes, limits),
        deadlineMs,
      ),
    ).toBeNull()
  })

  it('refuses a file projected to outlast the deadline, even under the size limit', () => {
    const projection = projectCadConversion('step', 40 * MB, limits)
    expect(checkCadConversionPolicy(projection, deadlineMs)).toBeNull()
    expect(checkCadConversionPolicy(projection, 30_000)?.reason).toBe(
      'duration',
    )
  })

  it('does not depend on how much memory is free', () => {
    // The signature is the invariant: the policy gate is never given the
    // host's memory, so a busy host cannot turn into a permanent refusal.
    expect(checkCadConversionPolicy).toHaveLength(2)
  })
})

describe('checkCadConversionMemory — the refusal worth retrying', () => {
  const limits = cadConversionLimitsFromEnv()

  it('admits a conversion when exactly what it needs is free', () => {
    const projection = projectCadConversion('step', 30 * MB, limits)
    expect(
      checkCadConversionMemory(projection, projection.requiredBytes, limits),
    ).toBeNull()
  })

  it('refuses, as a memory refusal, when less than that is free', () => {
    const projection = projectCadConversion('step', 30 * MB, limits)
    const refusal = checkCadConversionMemory(
      projection,
      projection.requiredBytes - 1,
      limits,
    )
    expect(refusal?.reason).toBe('memory')
  })

  it('holds a small file to the floor, not to its own tiny projection', () => {
    const projection = projectCadConversion('step', 1 * MB, limits)
    expect(
      checkCadConversionMemory(projection, limits.minAvailableBytes - 1, limits)
        ?.reason,
    ).toBe('memory')
  })

  it('lets the conversion start when the platform cannot report free memory', () => {
    // Not Linux: the child's memory ceiling is then the guard. Refusing here
    // would make conversion impossible on a development machine.
    const projection = projectCadConversion('iges', 90 * MB, limits)
    expect(checkCadConversionMemory(projection, null, limits)).toBeNull()
  })
})

describe('conversionDeadlineMs — the converter gives up before the job does', () => {
  it('fires before the job timeout by default', () => {
    expect(conversionDeadlineMs(JOB_TIMEOUT_MS)).toBeLessThan(JOB_TIMEOUT_MS)
  })

  it('caps a configured deadline that would outlast the job timeout', () => {
    process.env.OCCT_CONVERT_TIMEOUT_MS = String(JOB_TIMEOUT_MS * 3)
    expect(conversionDeadlineMs(JOB_TIMEOUT_MS)).toBeLessThan(JOB_TIMEOUT_MS)
  })

  it('honours a shorter configured deadline', () => {
    process.env.OCCT_CONVERT_TIMEOUT_MS = '45000'
    expect(conversionDeadlineMs(JOB_TIMEOUT_MS)).toBe(45_000)
  })

  it('stays positive under a job timeout shorter than the handler margin', () => {
    expect(conversionDeadlineMs(30_000)).toBeGreaterThan(0)
    expect(conversionDeadlineMs(30_000)).toBeLessThan(30_000)
  })
})
