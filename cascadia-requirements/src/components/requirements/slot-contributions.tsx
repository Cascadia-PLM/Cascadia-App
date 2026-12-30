// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Cascadia PLM LLC

import { RequirementLinkingPanel } from './RequirementLinkingPanel'
import type { SlotProps } from '@/ui/slot-registry'
import type { RequirementQualificationRow } from '@/components/work-orders/RequirementQualificationCard'
import { PartValidationPanel } from '@/components/parts/PartValidationPanel'
import { EvidenceCard } from '@/components/physical-parts/EvidenceCard'
import { ProgramRequirementsCard } from '@/components/programs/ProgramRequirementsCard'
import { RequirementQualificationCard } from '@/components/work-orders/RequirementQualificationCard'
import { useModuleEnabled } from '@/hooks/useFeatureModules'
import { REQUIREMENTS_MODULE } from '@/requirements/definitions'

/**
 * What this module renders into core's slots.
 *
 * A slot is not tagged with a feature module the way a nav group or a design
 * tab is, so each contribution asks for itself whether the deployment runs
 * Requirements — the client registers everything before the session says
 * which modules are on.
 */

/** The part page's Relationships tab: requirement links, then validation. */
export function PartRequirementPanels({
  part,
  branchId,
  isEditing,
}: SlotProps['part-relationship-panels']) {
  const enabled = useModuleEnabled(REQUIREMENTS_MODULE)
  if (!enabled || !part.id) return null
  return (
    <>
      <RequirementLinkingPanel
        itemId={part.id}
        designId={part.designId}
        branchId={branchId}
        readOnly={!isEditing}
      />
      <PartValidationPanel
        partId={part.id}
        designId={part.designId}
        isEditable={isEditing}
      />
    </>
  )
}

/** The program page's requirements rollup card. */
export function ProgramRequirementsSection({
  programId,
}: SlotProps['program-overview-sections']) {
  const enabled = useModuleEnabled(REQUIREMENTS_MODULE)
  return enabled ? <ProgramRequirementsCard programId={programId} /> : null
}

/**
 * The physical part page's requirement-evidence card.
 *
 * This and the next are for pages the manufacturing module owns, so the
 * slots they fill are that module's to declare and this module cannot name
 * them: the props are stated here, and the app's client composition root
 * registers the two (`cascadia-app/src/modules.client.ts`).
 */
export function PhysicalPartEvidenceSection({
  physicalPartId,
}: {
  physicalPartId: string
}) {
  const enabled = useModuleEnabled(REQUIREMENTS_MODULE)
  return enabled ? <EvidenceCard physicalPartId={physicalPartId} /> : null
}

/** A work order's requirement-satisfaction table. */
export function WorkOrderRequirementsSection({
  rows,
}: {
  rows: ReadonlyArray<RequirementQualificationRow>
}) {
  const enabled = useModuleEnabled(REQUIREMENTS_MODULE)
  return enabled ? <RequirementQualificationCard rows={rows} /> : null
}
