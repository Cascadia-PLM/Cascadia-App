// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Cascadia PLM LLC

import { ITEM_TYPE_DEFINITIONS } from '@cascadia/commons/items/item-type-definitions'
import {
  featureModuleIds,
  moduleOfItemType,
} from '@cascadia/commons/modules/feature-modules'
import { CadGenerationSection } from '@/components/admin/CadGenerationSection'
import { DesignSessionsNavItem } from '@/components/design-engine/DesignSessionsNavItem'
import { whenDesignEngineEnabled } from '@/components/design-engine/when-design-engine-enabled'
import { defineDesignEngine } from '@/design-engine/definitions'
import { registerMultidomainStages } from '@/design-engine/stage-applicability'
import { PartCadActions } from '@/components/parts/PartCadActions'
import { registerDesignEngineResources } from '@/query/design-engine-resources'
import { isModuleOn } from '@/hooks/useFeatureModules'
import { authSessionQuery } from '@/query'
import { queryClient } from '@/query/client'
import { registerSlot } from '@/ui/slot-registry'

let done = false

/**
 * Attach design-engine's client-side contributions to core.
 *
 * This module's own UI is whole routes, composed by the app's Vite config
 * rather than injected into core's screens — so the only slot it fills is the
 * sidebar entry that reaches them, which has to come from the side that owns
 * the route. The rest is cache resources, registered before anything can
 * invalidate them.
 */
export function registerDesignEngineClient(): void {
  if (done) return
  done = true

  defineDesignEngine()
  registerDesignEngineResources()
  // Read from the session the root route caches. Until that has loaded the
  // answer is "on", which is what a deployment that says nothing means too.
  registerMultidomainStages({
    // Asked by item type, not by module id: this package does not know which
    // module owns work instructions, only that it writes them.
    workInstructionsAvailable: () => {
      if (!('WorkInstruction' in ITEM_TYPE_DEFINITIONS)) return false
      const modules = queryClient.getQueryData(
        authSessionQuery().queryKey,
      )?.modules
      return isModuleOn(
        new Set(modules ?? featureModuleIds()),
        moduleOfItemType('WorkInstruction'),
      )
    },
  })
  registerSlot(
    'designs-nav-items',
    whenDesignEngineEnabled(DesignSessionsNavItem),
  )
}

let cadDone = false

/** Attach the CAD-generation UI to core. Idempotent; call before first render. */
export function registerCadGenerationClient(): void {
  if (cadDone) return
  cadDone = true

  defineDesignEngine()
  registerSlot(
    'admin-ai-settings-sections',
    whenDesignEngineEnabled(CadGenerationSection),
  )
  registerSlot('part-detail-actions', whenDesignEngineEnabled(PartCadActions))
}

/** Reset the once-guard. Tests only. */
export function resetDesignEngineClientRegistration(): void {
  done = false
}

/** Reset the CAD once-guard. Tests only. */
export function resetCadGenerationClientRegistration(): void {
  cadDone = false
}
