// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Cascadia PLM LLC

import {
  firmwareBuildPayloadSchema,
  firmwareBuildResultSchema,
  firmwareEmulatePayloadSchema,
  firmwareEmulateResultSchema,
} from './types'
import type {
  FirmwareBuildPayload,
  FirmwareBuildResult,
  FirmwareEmulatePayload,
  FirmwareEmulateResult,
} from './types'
import type { JobTypeConfig } from '@/jobs/types'

/**
 * Both are executed by the Python firmware worker
 * (`cascadia-workers-firmware/`); there is no Node handler. The timeouts sit
 * above the sum of the worker's own step budgets (build 360 s, tests 240 s,
 * analysis 90 s; emulation 180 s after a build), so the worker's watchdog
 * only ever fires on a wedged process, never on a step the sandbox was about
 * to kill itself.
 *
 * One retry, for the worker dying under the job. Code that does not compile
 * is not a job failure (see types.ts), so this never re-runs a broken build.
 */
export const firmwareBuildConfig: JobTypeConfig<
  FirmwareBuildPayload,
  FirmwareBuildResult
> = {
  type: 'firmware.build',
  label: 'Firmware Build, Test and Analysis',
  routingKey: 'jobs.firmware.build',
  payloadSchema: firmwareBuildPayloadSchema,
  resultSchema: firmwareBuildResultSchema,
  timeout: 900000, // 15 minutes
  maxAttempts: 2,
  retryDelays: [5000],
  priority: 'high',
}

export const firmwareEmulateConfig: JobTypeConfig<
  FirmwareEmulatePayload,
  FirmwareEmulateResult
> = {
  type: 'firmware.emulate',
  label: 'Firmware Emulation',
  routingKey: 'jobs.firmware.emulate',
  payloadSchema: firmwareEmulatePayloadSchema,
  resultSchema: firmwareEmulateResultSchema,
  timeout: 900000, // 15 minutes
  maxAttempts: 2,
  retryDelays: [5000],
  priority: 'high',
}
