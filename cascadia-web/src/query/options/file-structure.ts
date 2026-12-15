// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Cascadia PLM LLC

import { queryOptions } from '@tanstack/react-query'
import type { CadFileStructure } from '@cascadia/commons/vault/file-structure'
import { apiFetch } from '@/api/client'
import { qk } from '../keys'

export interface FileStructureSnapshot {
  snapshot: CadFileStructure | null
}

/**
 * One file version's CAD structure snapshot, or null when the connector has
 * not sent one.
 *
 * Keyed under `files` so invalidating that resource (upload, check-in,
 * delete, connector sync) refreshes the BOM tab's structure section with the
 * same signal that refreshes the file list.
 */
export function fileStructureQuery(fileId: string, enabled = true) {
  return queryOptions({
    queryKey: qk.sub('files', fileId, 'structure'),
    queryFn: async (): Promise<FileStructureSnapshot> => {
      const result = await apiFetch<{
        data: { fileId: string; snapshot: CadFileStructure | null }
      }>(`/api/v1/files/${fileId}/structure`)
      return { snapshot: result.data.snapshot }
    },
    enabled: enabled && Boolean(fileId),
  })
}
