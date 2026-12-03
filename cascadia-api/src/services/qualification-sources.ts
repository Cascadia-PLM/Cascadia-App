// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Cascadia PLM LLC

/**
 * Manufacturing execution's meeting point with whatever a work order's
 * output is qualified against.
 *
 * The qualification rollup (`QualificationService.rollupForWorkOrder`) knows
 * the parts a work order brings into scope and the instances it consumed.
 * It does not know what a requirement is. A module package that does
 * registers a source here: given that scope, it answers with the rows to
 * report and the instances that carry evidence. Neither side imports the
 * other, and either runs alone.
 */

import type { QualificationRow } from './QualificationService'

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

export type QualificationSource = (
  scope: QualificationScope,
) => Promise<QualificationContribution>

const sources: Array<QualificationSource> = []

export function registerQualificationSource(source: QualificationSource): void {
  sources.push(source)
}

export function qualificationSources(): ReadonlyArray<QualificationSource> {
  return sources
}

/** Drop every source. Tests only. */
export function clearQualificationSources(): void {
  sources.length = 0
}
