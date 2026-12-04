// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Cascadia PLM LLC

/**
 * Register Node.js job handlers.
 *
 * This file registers handler implementations that run in the Node.js
 * job worker. Import this file only in the worker entry point — the main
 * app does not need handler implementations.
 *
 * Job type definitions (configs) must be registered first via
 * '@cascadia/api/jobs/definitions/register'.
 */

import { JobTypeRegistry } from '@cascadia/api/jobs/registry'
import {
  cadConversionRunsInNode,
  cadConverterModeFromEnv,
} from '@cascadia/api/jobs/definitions/conversion/mode'
import { cadPythonFallbackReturnHandler } from './handlers/conversion-fallback-return'

import { workflowTransitionHandler } from './handlers/notification'
import { cloneDesignHandler } from './handlers/design-clone'
import { cacheCleanupHandler } from './handlers/cache-cleanup'
import { eventsPruneHandler } from './handlers/events-prune'
import { sessionCleanupHandler } from './handlers/session-cleanup'
import { wiPartChangedHandler } from './handlers/workinstruction'
import { watermarkPdfHandler } from './handlers/watermark'
import { cadConversionHandler } from './handlers/conversion'
import {
  batchCreateHandler,
  importDocumentsHandler,
  importIssuesHandler,
  importPartsHandler,
  importRequirementsHandler,
} from './handlers/bulk-create'

JobTypeRegistry.registerHandler(workflowTransitionHandler)
JobTypeRegistry.registerHandler(cloneDesignHandler)
JobTypeRegistry.registerHandler(cacheCleanupHandler)
JobTypeRegistry.registerHandler(eventsPruneHandler)
JobTypeRegistry.registerHandler(sessionCleanupHandler)
JobTypeRegistry.registerHandler(wiPartChangedHandler)
JobTypeRegistry.registerHandler(watermarkPdfHandler)
// CAD conversion: the OCCT WebAssembly converter lives here, but only when
// this deployment's CAD_CONVERTER setting actually asks for it. `python`
// leaves the job to the Python worker, and `off` leaves it to nobody (the API
// refuses new conversion requests). Without this gate the worker's queue would
// bind the conversion routing key in every mode and the two converters would
// race for the same job.
const cadConverterMode = cadConverterModeFromEnv()
if (cadConversionRunsInNode(cadConverterMode)) {
  JobTypeRegistry.registerHandler(cadConversionHandler)
}
// A job handed to the Python converter keeps its fallback type. In `multi`
// and `python` the Python worker consumes it; in `node` nobody would, so this
// worker takes it back and runs it as an ordinary conversion.
if (cadConverterMode === 'node') {
  JobTypeRegistry.registerHandler(cadPythonFallbackReturnHandler)
}
JobTypeRegistry.registerHandler(importPartsHandler)
JobTypeRegistry.registerHandler(importDocumentsHandler)
JobTypeRegistry.registerHandler(importRequirementsHandler)
JobTypeRegistry.registerHandler(importIssuesHandler)
JobTypeRegistry.registerHandler(batchCreateHandler)
