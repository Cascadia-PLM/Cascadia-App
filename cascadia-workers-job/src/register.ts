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
// CAD conversion runs on the OCCT WebAssembly converter here, not in the
// Python `cad-converter` worker: the job type and payload are the Python
// worker's, so the API and viewer are unchanged. A deployment still running
// the Python converter must not also run this handler — both would consume
// the same conversion jobs (see docs/deployment/cad-converter.md).
JobTypeRegistry.registerHandler(cadConversionHandler)
JobTypeRegistry.registerHandler(importPartsHandler)
JobTypeRegistry.registerHandler(importDocumentsHandler)
JobTypeRegistry.registerHandler(importRequirementsHandler)
JobTypeRegistry.registerHandler(importIssuesHandler)
JobTypeRegistry.registerHandler(batchCreateHandler)
