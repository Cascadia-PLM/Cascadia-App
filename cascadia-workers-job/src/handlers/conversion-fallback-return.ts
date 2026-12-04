// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Cascadia PLM LLC

import { JobService } from '@cascadia/api/jobs/JobService'
import {
  cadConversionConfig,
  cadConversionPythonFallbackConfig,
} from '@cascadia/api/jobs/definitions/conversion/config'
import type { JobHandler, JobReleased } from '@cascadia/api/jobs/types'
import type { CadConversionPayload } from '@cascadia/api/jobs/definitions/conversion/types'

/**
 * Takes back a conversion that was handed to the Python converter by a
 * deployment that has since stopped running one.
 *
 * In `CAD_CONVERTER=multi` the Node converter re-types a job that is beyond it
 * to the Python fallback type, and the row keeps that type. Switch the
 * deployment to `node` with such a row still parked or queued — or have an
 * admin retry one that failed — and it is published on a routing key nothing
 * consumes: the stale-queued sweep would re-publish it every ten minutes for
 * good, and the user would watch a conversion that never starts.
 *
 * Registered only in `node` mode, this is that key's consumer. It gives the
 * job its ordinary type back and re-publishes it, un-attempted, so from here
 * it is a conversion like any other: it takes its place in the line by when it
 * was first requested, and the built-in converter either converts it or
 * refuses it for the reason that sent it away, in its own words — "this file
 * is over the size limit" tells the user what happened; "the Python converter
 * no longer runs" would only tell them about the deployment.
 */
export const cadPythonFallbackReturnHandler: JobHandler<
  CadConversionPayload,
  JobReleased
> = {
  type: cadConversionPythonFallbackConfig.type,

  execute(_payload, context): Promise<JobReleased> {
    return JobService.releaseClaimedJob(context.jobId, {
      delayMs: 0,
      asType: cadConversionConfig.type,
      message: 'Returned to the built-in CAD converter',
    })
  },
}
