// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Cascadia PLM LLC

/**
 * This module's reads beneath core's resources: a design's traceability
 * matrix and gap analysis, a program's rollup, a physical part's evidence.
 * Keyed under the core resource each belongs to, so the writes that restage
 * a design, a program or a physical part restage these with it.
 */

import { queryOptions } from '@tanstack/react-query'
import type {
  RequirementsMatrix,
  RequirementsRollup,
} from '@/services/types/requirements-matrix'
import type { DesignStructureContext } from '@/query/options/designs'
import { qk } from '@/query/keys'
import { apiFetch } from '@/api/client'

/**
 * The requirements traceability matrix at a version context. Keyed the way
 * `designStructureQuery` is, on the three scalar context fields, and under
 * the design so a write anywhere on the trace graph — a link, a test run, a
 * waiver, a release — restages it through the resource dependents.
 */
export function designRtmQuery(
  designId: string,
  context: DesignStructureContext = {},
) {
  const { branchId, tagId, commitId } = context
  return queryOptions({
    queryKey: qk.sub('designs', designId, 'rtm', { branchId, tagId, commitId }),
    queryFn: async (): Promise<RequirementsMatrix> => {
      const qs = new URLSearchParams()
      if (branchId) qs.set('branch', branchId)
      if (tagId) qs.set('tag', tagId)
      if (commitId) qs.set('commit', commitId)
      const suffix = qs.size > 0 ? `?${qs}` : ''
      const result = await apiFetch<{ data: RequirementsMatrix }>(
        `/api/v1/designs/${designId}/rtm${suffix}`,
      )
      return result.data
    },
    enabled: Boolean(designId),
  })
}

/**
 * The requirements-coverage gap analysis for one design.
 *
 * Keyed beneath the design, so releasing or editing items refreshes the
 * widget through the resource graph.
 */
export function designGapAnalysisQuery<T>(designId: string) {
  return queryOptions({
    queryKey: qk.sub('designs', designId, 'gap-analysis'),
    queryFn: async (): Promise<T> => {
      const result = await apiFetch<{ data: T }>(
        `/api/v1/designs/${designId}/gap-analysis`,
      )
      return result.data
    },
  })
}

/** One line per design of the program, at main — see the program page's Requirements card. */
export function programRequirementsRollupQuery(programId: string) {
  return queryOptions({
    queryKey: qk.sub('programs', programId, 'requirements-rollup'),
    queryFn: async (): Promise<RequirementsRollup> => {
      const result = await apiFetch<{ data: RequirementsRollup }>(
        `/api/v1/programs/${programId}/requirements-rollup`,
      )
      return result.data
    },
    enabled: Boolean(programId),
  })
}

export interface PhysicalPartEvidenceLink {
  edgeId: string
  requirementItemId: string
  requirementNumber: string
  requirementName: string | null
  note: string | null
}

/** Requirements this instance's certifications are asserted to satisfy. */
export function physicalPartEvidenceQuery(id: string) {
  return queryOptions({
    // Under this module's own resource: the physical part is the
    // manufacturing module's, and this package cannot name its resource.
    queryKey: qk.sub('requirements', id, 'physical-part-evidence'),
    queryFn: async (): Promise<Array<PhysicalPartEvidenceLink>> => {
      const result = await apiFetch<{
        data: { evidence?: Array<PhysicalPartEvidenceLink> }
      }>(`/api/v1/physical-parts/${id}/evidence`)
      return result.data.evidence ?? []
    },
  })
}
