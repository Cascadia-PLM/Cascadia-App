// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Cascadia PLM LLC

/**
 * The qualification rollup of a work order, as wire types.
 *
 * Shared vocabulary between two optional packages that do not import each
 * other: manufacturing owns the rollup (the scope a work order brings in and
 * the gap list), and whichever package keeps claims about that scope — the
 * requirements a part satisfies, the evidence an instance carries — answers
 * with rows. The browser renders both.
 */

export interface QualificationRow {
  requirementMasterId: string
  requirementItemId: string
  requirementNumber: string
  requirementName: string | null
  /** The part that brought this requirement into scope */
  viaPartNumber: string | null
  viaPartName: string | null
  satisfied: boolean
  evidence: Array<{
    physicalPartItemId: string
    physicalPartNumber: string
    serialNumber: string | null
    lotNumber: string | null
    note: string | null
  }>
}

export interface QualificationGap {
  physicalPartItemId: string
  physicalPartNumber: string | null
  serialNumber: string | null
  lotNumber: string | null
  partItemNumber: string | null
  fileCount: number
}

export interface QualificationScope {
  workOrderItemId: string
  /** The built part version and every version of each consumed lineage. */
  partVersions: Array<{ id: string; itemNumber: string; name: string | null }>
  /** The serialized units and lots the work order consumed. */
  consumed: Array<{
    itemId: string
    physicalPartNumber: string | null
    serialNumber: string | null
    lotNumber: string | null
  }>
}

export interface QualificationContribution {
  rows: Array<QualificationRow>
  /** Consumed instances with evidence: they are not gaps, whatever they hold. */
  evidencedInstanceIds: Array<string>
}
