// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Cascadia PLM LLC

/**
 * Manufacturing execution's meeting point with whatever a work order's
 * output is qualified against.
 *
 * The qualification rollup (`QualificationService.rollupForWorkOrder`) knows
 * the parts a work order brings into scope and the instances it consumed.
 * It does not know what a requirement is. A module package that does
 * answers a source registered here: given that scope, the rows to report
 * and the instances that carry evidence. Neither side imports the other —
 * the composition root (`cascadia-app/src/modules.server.ts`) hands this
 * registry the other package's source — and either runs alone.
 */

import type {
  QualificationContribution,
  QualificationScope,
} from '@cascadia/commons/services/types/qualification'

export type {
  QualificationContribution,
  QualificationScope,
} from '@cascadia/commons/services/types/qualification'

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
