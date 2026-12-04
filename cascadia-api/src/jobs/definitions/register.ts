// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Cascadia PLM LLC

/**
 * Register all job type definitions (configs + schemas).
 *
 * This file registers job type configurations used by the dispatch side
 * (main app for submission and validation). It does NOT register handler
 * implementations — those are registered by each worker independently.
 *
 * Import this file anywhere job type metadata is needed (e.g., JobService).
 */

import { JobTypeRegistry } from '../registry'

// Notification jobs
import { workflowTransitionNotificationConfig } from './notification/config'

// Design jobs
import { cloneDesignConfig } from './design/config'

// Maintenance jobs
import { cacheCleanupConfig } from './cache-cleanup/config'
import { eventsPruneConfig } from './events-prune/config'
import { sessionCleanupConfig } from './session-cleanup/config'

// Work instruction jobs
import { wiPartChangedConfig } from './workinstruction/config'

// CAD conversion jobs (Node.js worker's wasm converter and/or the Python
// worker, by CAD_CONVERTER — see ./conversion/mode)
import {
  cadConversionConfig,
  cadConversionPythonFallbackConfig,
} from './conversion/config'

// PDF watermarking jobs (Node.js worker)
import { watermarkPdfConfig } from './watermark/config'

// Bulk creation jobs: sheet imports and item batch-create (Node.js worker)
import {
  batchCreateConfig,
  importDocumentsConfig,
  importIssuesConfig,
  importPartsConfig,
  importRequirementsConfig,
} from './import/config'
import { jobLogger } from '@/logging/logger'

// Register all job type definitions
JobTypeRegistry.register(workflowTransitionNotificationConfig)
JobTypeRegistry.register(cloneDesignConfig)
JobTypeRegistry.register(cacheCleanupConfig)
JobTypeRegistry.register(eventsPruneConfig)
JobTypeRegistry.register(sessionCleanupConfig)
JobTypeRegistry.register(wiPartChangedConfig)
JobTypeRegistry.register(cadConversionConfig)
JobTypeRegistry.register(cadConversionPythonFallbackConfig)
JobTypeRegistry.register(watermarkPdfConfig)
JobTypeRegistry.register(importPartsConfig)
JobTypeRegistry.register(importDocumentsConfig)
JobTypeRegistry.register(importRequirementsConfig)
JobTypeRegistry.register(importIssuesConfig)
JobTypeRegistry.register(batchCreateConfig)

// Mark registry definitions as loaded
JobTypeRegistry.markInitialized()

jobLogger.info(
  JobTypeRegistry.getStats(),
  'Registered all job type definitions',
)
