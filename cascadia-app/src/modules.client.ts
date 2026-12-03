// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Cascadia PLM LLC

/**
 * Composition root for the browser bundle.
 *
 * Split from `modules.server.ts` because everything that one registers reaches
 * the database. Nothing imported here may touch a service, a schema, or
 * `@/db`.
 */

import './modules.definitions'
import {
  registerCadGenerationClient,
  registerDesignEngineClient,
} from '@cascadia/design-engine/register.client'
import { registerResourceDependents } from '@cascadia/web/query/invalidation'
import { registerRequirementsClient } from '@cascadia/requirements/register.client'
import { registerSystemArchitectureClient } from '@cascadia/system-architecture/register.client'

/** Attach every module's UI to core. Idempotent; each guards itself. */
export function registerClientModules(): void {
  registerRequirementsClient()
  registerSystemArchitectureClient()
  registerCadGenerationClient()
  registerDesignEngineClient()
  // Where the design engine meets Requirements: materializing a session
  // writes requirements, so it restages their lists. Joined here because
  // neither package may name the other's cache resource.
  registerResourceDependents({ 'design-engine': ['requirements'] })
}
