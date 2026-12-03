// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Cascadia PLM LLC

import { queryOptions } from '@tanstack/react-query'
import type { DesignArchitecture } from '@/services/types/architecture'
import type { DesignStructureContext } from '@/query'
import { apiFetch } from '@/api/client'
import { qk } from '@/query/keys'

/**
 * The design's system architecture at a context — the DECOMPOSES forest of
 * its system elements, each with its realizations and allocations. Keyed
 * beside the RTM so a write anywhere on the architecture restages it through
 * the same resource dependents.
 */
export function designArchitectureQuery(
  designId: string,
  context: DesignStructureContext = {},
) {
  const { branchId, tagId, commitId } = context
  return queryOptions({
    queryKey: qk.sub('designs', designId, 'architecture', {
      branchId,
      tagId,
      commitId,
    }),
    queryFn: async (): Promise<DesignArchitecture> => {
      const qs = new URLSearchParams()
      if (branchId) qs.set('branch', branchId)
      if (tagId) qs.set('tag', tagId)
      if (commitId) qs.set('commit', commitId)
      const suffix = qs.size > 0 ? `?${qs}` : ''
      const result = await apiFetch<{ data: DesignArchitecture }>(
        `/api/v1/designs/${designId}/architecture${suffix}`,
      )
      return result.data
    },
    enabled: Boolean(designId),
  })
}
