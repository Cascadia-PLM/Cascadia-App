// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Cascadia PLM LLC

import { ClipboardList, FlaskConical, ListChecks } from 'lucide-react'
import { RequirementsTab } from '@/components/designs/RequirementsTab'
import { GapAnalysisAction } from '@/components/gaps/GapAnalysisAction'
import {
  PartRequirementPanels,
  PhysicalPartEvidenceSection,
  ProgramRequirementsSection,
  WorkOrderRequirementsSection,
} from '@/components/requirements/slot-contributions'
import { registerRequirementsResources } from '@/query/requirements-resources'
import {
  REQUIREMENTS_MODULE,
  defineRequirements,
} from '@/requirements/definitions'
import { registerDesignTab } from '@/ui/design-tabs'
import { registerNavGroup } from '@/ui/nav-registry'
import { registerSlot } from '@/ui/slot-registry'

let done = false

/**
 * Attach this module's UI to core: its sidebar group, its tab on the design
 * page, its cache resources, and the cards it adds to the design, part,
 * program, physical-part and work-order pages. Its own pages are whole
 * routes, composed by the app's Vite config.
 *
 * Everything here is registered whether or not the deployment runs the
 * module — the browser learns which modules are on from the session, after
 * this has run. The nav group and the tab are tagged with the module's id, so
 * core's registries leave them out when it is off; a slot carries no tag, so
 * each slot contribution checks for itself.
 */
export function registerRequirementsClient(): void {
  if (done) return
  done = true

  defineRequirements()
  registerRequirementsResources()
  registerNavGroup({
    id: REQUIREMENTS_MODULE,
    label: 'Requirements',
    // Between core's Engineering group and System Architecture (25).
    order: 20,
    module: REQUIREMENTS_MODULE,
    items: [
      { to: '/requirements', label: 'Requirements', icon: ListChecks },
      {
        to: '/test-plans',
        label: 'Test Plans',
        icon: ClipboardList,
        testId: 'nav-test-plans',
      },
      {
        to: '/test-cases',
        label: 'Test Cases',
        icon: FlaskConical,
        testId: 'nav-test-cases',
      },
    ],
  })
  registerDesignTab({
    value: 'requirements',
    label: 'Requirements',
    // Directly after Structure, ahead of Architecture (10).
    order: 5,
    module: REQUIREMENTS_MODULE,
    component: RequirementsTab,
  })
  registerSlot('design-header-actions', GapAnalysisAction)
  registerSlot('part-relationship-panels', PartRequirementPanels)
  registerSlot('program-overview-sections', ProgramRequirementsSection)
  registerSlot('physical-part-sections', PhysicalPartEvidenceSection)
  registerSlot(
    'work-order-qualification-sections',
    WorkOrderRequirementsSection,
  )
}

/** Reset the once-guard. Tests only. */
export function resetRequirementsClientRegistration(): void {
  done = false
}
