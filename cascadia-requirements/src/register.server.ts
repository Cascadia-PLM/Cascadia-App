// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Cascadia PLM LLC

import designRequirements from '@/server/routes/design-requirements'
import importRequirements from '@/server/routes/import-requirements'
import itemRequirements from '@/server/routes/item-requirements'
import partValidation from '@/server/routes/part-validation'
import programRequirements from '@/server/routes/program-requirements'
import requirements from '@/server/routes/requirements'
import testCases from '@/server/routes/test-cases'
import testPlans from '@/server/routes/test-plans'
import { registerRoutes } from '@/api/route-registry'
import { registerItemUpdateSchema } from '@/api/schemas'
import { requireItemsAccess } from '@/auth/access'
import { registerItemBodyGate } from '@/auth/item-body-gates'
import { registerDefaultLifecycle } from '@/items/default-lifecycles'
import { JobTypeRegistry } from '@/jobs/registry'
import { importRequirementsConfig } from '@/jobs/definitions/import-requirements'
import { importRequirementsHandler } from '@/jobs/node-handlers/import-requirements'
import { isModuleEnabled } from '@/modules/enablement'
import {
  requirementUpdateSchema,
  testCaseUpdateSchema,
  testPlanUpdateSchema,
} from '@/requirements/api-schemas'
import {
  REQUIREMENTS_MODULE,
  defineRequirements,
} from '@/requirements/definitions'
import { REQUIREMENTS_LIFECYCLES } from '@/requirements/lifecycles'
import { VERIFIED_BY_RELATIONSHIP } from '@/requirements/relationships'
import { registerRelationshipEffect } from '@/items/relationship-effects'
import { registerDraftFollower } from '@/services/first-release'
import { followRequirementDrafts } from '@/services/requirements-first-release'
import { registerRequirementsThread } from '@/services/thread-contributions'
import { registerGraphPinnedSourceEdgeTypes } from '@/services/graph-contributions'
import { rollupVerificationForMasters } from '@/services/verification-rollup'
// Side effects: each registers its type handler — the table an item of the
// type keeps its own columns in — and the module's domain events.
import '@/items/type-handlers/requirement'
import '@/items/type-handlers/test-plan'
import '@/items/type-handlers/test-case'
import '@/events/definitions/verification'

let dataDone = false

/**
 * The module's data layer: what it takes to hold, copy and release an item
 * of its types. Registered on every deployment, including one that has the
 * module switched off — data created while it was on is still there, and a
 * change order that carries a requirement has to release it.
 */
export function registerRequirementsData(): void {
  if (dataDone) return
  dataDone = true

  defineRequirements()
  registerItemUpdateSchema('Requirement', requirementUpdateSchema)
  registerItemUpdateSchema('TestPlan', testPlanUpdateSchema)
  registerItemUpdateSchema('TestCase', testCaseUpdateSchema)
  // What these items name: a requirement its parent, a test case its plan.
  registerItemBodyGate('Requirement', {
    names: { parentRequirementId: requireItemsAccess },
  })
  registerItemBodyGate('TestCase', {
    names: { testPlanId: requireItemsAccess },
  })
  for (const { lifecycle, link } of REQUIREMENTS_LIFECYCLES) {
    registerDefaultLifecycle(lifecycle, link)
  }
  JobTypeRegistry.register(importRequirementsConfig)

  // An evidence edge is written against the instance it was observed on and
  // pins the requirement version it claims; the graph re-points it onto the
  // row it is drawing, as it does a work order's own edges.
  registerGraphPinnedSourceEdgeTypes(['Evidences'])

  // A verification link changes what a requirement's derived status is
  // computed from, whichever path wrote or removed the edge.
  registerRelationshipEffect(VERIFIED_BY_RELATIONSHIP, async (tx, change) => {
    await rollupVerificationForMasters(tx, change.targetMasterIds, {
      actorId: change.actorId,
      cause: change.cause,
      ...(change.sourceId ? { testCaseId: change.sourceId } : {}),
    })
  })
  // A parent and a test run name an item by its row, which the item's first
  // release can replace.
  registerDraftFollower(followRequirementDrafts)
  // The thread lanes and impact rules: reads over data that is still there
  // when the module is off, where core's own visibility filter hides them.
  registerRequirementsThread()
}

let workerDone = false

/**
 * The module's job handlers. Called only where jobs run: the jobs worker's
 * composition root.
 */
export function registerRequirementsWorker(): void {
  if (workerDone) return
  workerDone = true
  JobTypeRegistry.registerHandler(importRequirementsHandler)
}

let done = false

/**
 * Attach the module to core. Idempotent; call before the app is imported.
 *
 * The data layer always; the API only where the deployment runs the module.
 * Switched off, its routes are never mounted, so there is nothing to refuse.
 */
export function registerRequirements(): void {
  if (done) return
  done = true

  registerRequirementsData()
  if (!isModuleEnabled(REQUIREMENTS_MODULE)) return

  registerRoutes('api-root', '/api/v1/requirements', requirements)
  registerRoutes('api-root', '/api/v1/test-plans', testPlans)
  registerRoutes('api-root', '/api/v1/test-cases', testCases)
  registerRoutes('designs', '/', designRequirements)
  registerRoutes('programs', '/', programRequirements)
  registerRoutes('parts', '/', partValidation)
  registerRoutes('items', '/', itemRequirements)
  registerRoutes('import', '/', importRequirements)
}

/** Reset the once-guards. Tests only. */
export function resetRequirementsRegistration(): void {
  done = false
  dataDone = false
  workerDone = false
}
