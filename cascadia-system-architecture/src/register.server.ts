// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Cascadia PLM LLC

import designArchitecture from '@/server/routes/design-architecture'
import interfaces from '@/server/routes/interfaces'
import sysml from '@/server/routes/sysml'
import systemElements from '@/server/routes/system-elements'
import { registerRoutes } from '@/api/route-registry'
import { registerItemUpdateSchema } from '@/api/schemas'
import { registerDefaultLifecycle } from '@/items/default-lifecycles'
import { isModuleEnabled } from '@/modules/enablement'
import { registerAllocationHop } from '@/services/allocation-hops'
import {
  interfaceUpdateSchema,
  systemElementUpdateSchema,
} from '@/system-architecture/api-schemas'
import {
  SYSTEM_ARCHITECTURE_MODULE,
  defineSystemArchitecture,
} from '@/system-architecture/definitions'
import { SYSTEM_ARCHITECTURE_LIFECYCLES } from '@/system-architecture/lifecycles'
import { REALIZED_BY_RELATIONSHIP } from '@/system-architecture/relationships'
// Side effects: each registers its type handler — the table an item of the
// type keeps its own columns in.
import '@/items/type-handlers/interface'
import '@/items/type-handlers/system-element'

let dataDone = false

/**
 * The module's data layer: what it takes to hold, copy and release an item
 * of its types. Registered on every deployment, including one that has the
 * module switched off — data created while it was on is still there, and a
 * change order that carries a system element has to release it.
 */
export function registerSystemArchitectureData(): void {
  if (dataDone) return
  dataDone = true

  defineSystemArchitecture()
  registerItemUpdateSchema('SystemElement', systemElementUpdateSchema)
  registerItemUpdateSchema('Interface', interfaceUpdateSchema)
  for (const { lifecycle, link } of SYSTEM_ARCHITECTURE_LIFECYCLES) {
    registerDefaultLifecycle(lifecycle, link)
  }
  // An allocation to a system element leads on to the items that realize it:
  // the requirements matrix reads requirement → element → part.
  registerAllocationHop({
    itemType: 'SystemElement',
    relationshipType: REALIZED_BY_RELATIONSHIP,
  })
}

let done = false

/**
 * Attach the module to core. Idempotent; call before the app is imported.
 *
 * The data layer always; the API only where the deployment runs the module.
 * Switched off, its routes are never mounted, so there is nothing to refuse.
 */
export function registerSystemArchitecture(): void {
  if (done) return
  done = true

  registerSystemArchitectureData()
  if (!isModuleEnabled(SYSTEM_ARCHITECTURE_MODULE)) return

  registerRoutes('api-root', '/api/v1/system-elements', systemElements)
  registerRoutes('api-root', '/api/v1/interfaces', interfaces)
  registerRoutes('api-root', '/api/v1/sysml', sysml)
  // Each declares its full sub-path, `:designId` included.
  registerRoutes('designs', '/', designArchitecture)
}

/** Reset the once-guards. Tests only. */
export function resetSystemArchitectureRegistration(): void {
  done = false
  dataDone = false
}
