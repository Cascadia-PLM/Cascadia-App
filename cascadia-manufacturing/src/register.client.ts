// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Cascadia PLM LLC

import { ClipboardCheck, Hammer, PackageCheck, Wrench } from 'lucide-react'
import { manufacturingNav_i18n_namespace } from '@/manufacturing/nav.i18n'
import '@/manufacturing/item-types.i18n'
import {
  CreateMbomFromConfigurationAction,
  ReleaseToManufacturingAction,
  UpstreamChangesSection,
} from '@/components/mbom/slot-contributions'
import {
  TOOLS_SETUP_STEP,
  ToolsSetupStep,
} from '@/components/tools/ToolsSetupStep'
import { WorkInstructionsForPartPanel } from '@/components/work-instructions/WorkInstructionsForPartPanel'
import {
  MANUFACTURING_MODULE,
  defineManufacturing,
} from '@/manufacturing/definitions'
import { registerManufacturingResources } from '@/query/manufacturing-resources'
import { navLabel, registerNavGroup } from '@/ui/nav-registry'
import { registerPartTab } from '@/ui/part-tabs'
import { registerSetupStep } from '@/ui/setup-steps'
import { registerSlot } from '@/ui/slot-registry'
import '@/ui/manufacturing-slots'

let done = false

/**
 * Attach this module's UI to core: its sidebar group, its tab on the part
 * page, its step in the setup wizard, its cache resources, and what it adds
 * to the design page and the part configurator. Its own pages — work
 * orders, work instructions, physical parts, tools — are whole routes,
 * composed by the app's Vite config.
 *
 * Everything here is registered whether or not the deployment runs the
 * module — the browser learns which modules are on from the session, after
 * this has run. The nav group, the tab and the setup step are tagged with
 * the module's id, so core's registries leave them out when it is off; a
 * slot carries no tag, so each slot contribution checks for itself.
 */
export function registerManufacturingClient(): void {
  if (done) return
  done = true

  defineManufacturing()
  registerManufacturingResources()
  registerNavGroup({
    id: MANUFACTURING_MODULE,
    label: navLabel(manufacturingNav_i18n_namespace, 'group'),
    // After System Architecture (25).
    order: 30,
    module: MANUFACTURING_MODULE,
    items: [
      {
        to: '/work-orders',
        label: navLabel(manufacturingNav_i18n_namespace, 'workOrders'),
        icon: Wrench,
        testId: 'nav-work-orders',
      },
      {
        to: '/work-instructions',
        label: navLabel(manufacturingNav_i18n_namespace, 'workInstructions'),
        icon: ClipboardCheck,
        testId: 'nav-work-instructions',
      },
      {
        to: '/physical-parts',
        label: navLabel(manufacturingNav_i18n_namespace, 'physicalParts'),
        icon: PackageCheck,
        testId: 'nav-physical-parts',
      },
      {
        to: '/tools',
        label: navLabel(manufacturingNav_i18n_namespace, 'tools'),
        icon: Hammer,
        testId: 'nav-tools',
      },
    ],
  })
  registerPartTab({
    value: 'work-instructions',
    label: 'Work Instructions',
    order: 10,
    module: MANUFACTURING_MODULE,
    component: WorkInstructionsForPartPanel,
  })
  registerSetupStep({
    id: 'tools',
    label: TOOLS_SETUP_STEP.label,
    order: 10,
    module: MANUFACTURING_MODULE,
    component: ToolsSetupStep,
  })
  registerSlot('design-header-actions', ReleaseToManufacturingAction)
  registerSlot('design-page-banners', UpstreamChangesSection)
  registerSlot('part-configuration-actions', CreateMbomFromConfigurationAction)
}

/** Reset the once-guard. Tests only. */
export function resetManufacturingClientRegistration(): void {
  done = false
}
