// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Cascadia PLM LLC

import { Cable, Network } from 'lucide-react'
import { systemArchitectureNav_i18n_namespace } from '@/system-architecture/nav.i18n'
import '@/system-architecture/item-types.i18n'
import { ArchitectureTab } from '@/components/designs/ArchitectureTab'
import { registerSystemArchitectureResources } from '@/query/system-architecture-resources'
import {
  SYSTEM_ARCHITECTURE_MODULE,
  defineSystemArchitecture,
} from '@/system-architecture/definitions'
import { registerDesignTab } from '@/ui/design-tabs'
import { navLabel, registerNavGroup } from '@/ui/nav-registry'

let done = false

/**
 * Attach this module's UI to core: its sidebar group, its tab on the design
 * page and its cache resources. Its pages are whole routes, composed by the
 * app's Vite config.
 *
 * Everything here is registered whether or not the deployment runs the
 * module — the browser learns which modules are on from the session, after
 * this has run — and is tagged with the module's id, so core's registries
 * leave it out when the module is off.
 */
export function registerSystemArchitectureClient(): void {
  if (done) return
  done = true

  defineSystemArchitecture()
  registerSystemArchitectureResources()
  registerNavGroup({
    id: SYSTEM_ARCHITECTURE_MODULE,
    label: navLabel(systemArchitectureNav_i18n_namespace, 'group'),
    // Between Requirements (20) and MES (30).
    order: 25,
    module: SYSTEM_ARCHITECTURE_MODULE,
    items: [
      {
        to: '/system-elements',
        label: navLabel(systemArchitectureNav_i18n_namespace, 'systemElements'),
        icon: Network,
      },
      {
        to: '/interfaces',
        label: navLabel(systemArchitectureNav_i18n_namespace, 'interfaces'),
        icon: Cable,
      },
    ],
  })
  registerDesignTab({
    value: 'architecture',
    label: 'Architecture',
    order: 10,
    module: SYSTEM_ARCHITECTURE_MODULE,
    component: ArchitectureTab,
  })
}

/** Reset the once-guard. Tests only. */
export function resetSystemArchitectureClientRegistration(): void {
  done = false
}
