// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Cascadia PLM LLC

import {
  CAD_PYTHON_FALLBACK_JOB_TYPE,
  CAD_PYTHON_FALLBACK_ROUTING_KEY,
} from './mode'
import { cadConversionPayloadSchema, cadConversionResultSchema } from './types'
import type { CadConversionPayload, CadConversionResult } from './types'
import type { JobTypeConfig } from '../../types'

export const cadConversionConfig: JobTypeConfig<
  CadConversionPayload,
  CadConversionResult
> = {
  type: 'conversion.cad.step-to-stl',
  label: 'CAD to STL Conversion',
  routingKey: 'jobs.conversion.cad',
  payloadSchema: cadConversionPayloadSchema,
  resultSchema: cadConversionResultSchema,
  timeout: 600000, // 10 minutes for large assemblies
  maxAttempts: 2,
  retryDelays: [60000, 120000],
  priority: 'normal',
}

/**
 * The same conversion, addressed to the Python converter.
 *
 * Nothing submits this type. In `CAD_CONVERTER=multi` the Node converter
 * re-types a job that is beyond it to this one (`JobService.releaseClaimedJob`),
 * and the row keeps the type while the deployment stays in that mode: its
 * routing key is the one the Python worker binds there, so a retry the Python
 * worker parks, and the stale-queued sweep, both re-publish to the Python
 * worker rather than back to the converter that gave the job up.
 *
 * It is registered in every mode, not only `multi`, because the sweeps skip
 * rows whose type they do not know: a deployment switched away from `multi`
 * with such a row still in flight would otherwise strand it silently. In
 * `python` the Python worker goes on consuming this key; in `node` the jobs
 * worker does, and gives the job its ordinary type back
 * (`conversion-fallback-return.ts`).
 */
export const cadConversionPythonFallbackConfig: JobTypeConfig<
  CadConversionPayload,
  CadConversionResult
> = {
  ...cadConversionConfig,
  type: CAD_PYTHON_FALLBACK_JOB_TYPE,
  label: 'CAD to STL Conversion (Python fallback)',
  routingKey: CAD_PYTHON_FALLBACK_ROUTING_KEY,
}
