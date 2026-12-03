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
import { registerManufacturingClient } from '@cascadia/manufacturing/register.client'
import { registerResourceDependents } from '@cascadia/web/query/invalidation'
import { registerSlot } from '@cascadia/web/ui/slot-registry'
import {
  PhysicalPartEvidenceSection,
  WorkOrderRequirementsSection,
} from '@cascadia/requirements/components/requirements/slot-contributions'
import { registerRequirementsClient } from '@cascadia/requirements/register.client'
import { registerSystemArchitectureClient } from '@cascadia/system-architecture/register.client'

/** Attach every module's UI to core. Idempotent; each guards itself. */
export function registerClientModules(): void {
  registerManufacturingClient()
  registerRequirementsClient()
  registerSystemArchitectureClient()
  registerCadGenerationClient()
  registerDesignEngineClient()
  // Where the design engine meets Requirements: materializing a session
  // writes requirements, so it restages their lists. Joined here because
  // neither package may name the other's cache resource.
  registerResourceDependents({ 'design-engine': ['requirements'] })
  // … and writes work instructions, when Manufacturing is there to hold them.
  registerResourceDependents({ 'design-engine': ['work-instructions'] })

  // Where Requirements meets Manufacturing. The evidence card on a physical
  // part and the requirement table in a work order's qualification section
  // are Requirements' components on Manufacturing's pages: the slots are
  // Manufacturing's to declare, so Requirements cannot name them, and
  // neither package imports the other.
  registerSlot('physical-part-sections', PhysicalPartEvidenceSection)
  registerSlot(
    'work-order-qualification-sections',
    WorkOrderRequirementsSection,
  )
  // Evidence linked to a requirement changes what a work order's
  // qualification rollup reports.
  registerResourceDependents({ requirements: ['work-orders'] })
}
