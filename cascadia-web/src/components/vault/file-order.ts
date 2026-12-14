// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Cascadia PLM LLC

import {
  FILE_CATEGORY_VALUES,
  isFileCategory,
} from '@cascadia/commons/vault/file-categories'
import {
  primaryFileIds,
  provenanceDepthByFileId,
} from '@cascadia/commons/vault/file-provenance'
import type { FileProvenanceRow } from '@cascadia/commons/vault/file-provenance'

interface OrderedFile extends FileProvenanceRow {
  fileCategory?: string | null
}

/**
 * Category order comes from the shared vocabulary, not from file extensions.
 * A deployment that wants DWG before STEP changes the category definition or
 * the stored category, not this comparator.
 */
const categoryOrderRank = (file: OrderedFile): number => {
  if (!isFileCategory(file.fileCategory)) return FILE_CATEGORY_VALUES.length
  return FILE_CATEGORY_VALUES.indexOf(file.fileCategory)
}

/**
 * An item's files in the order the list shows them, and which of them it marks
 * `Primary`.
 *
 * The primary file leads: it is the one the user cares about, whatever the CAD
 * system. Then sources before what was derived from them, then by category.
 */
export function orderFilesForDisplay<T extends OrderedFile>(
  files: ReadonlyArray<T>,
): { files: Array<T>; primaryIds: Set<string> } {
  const primaryIds = primaryFileIds(files)
  const depths = provenanceDepthByFileId(files)

  const compare = (a: T, b: T): number => {
    const primary = Number(primaryIds.has(b.id)) - Number(primaryIds.has(a.id))
    if (primary !== 0) return primary

    const depth = (depths.get(a.id) ?? 0) - (depths.get(b.id) ?? 0)
    if (depth !== 0) return depth

    const rank = categoryOrderRank(a) - categoryOrderRank(b)
    if (rank !== 0) return rank

    const version = b.fileVersion - a.fileVersion
    if (version !== 0) return version
    const uploaded = String(b.uploadedAt).localeCompare(String(a.uploadedAt))
    if (uploaded !== 0) return uploaded
    return a.originalFileName.localeCompare(b.originalFileName)
  }

  return { files: files.slice().sort(compare), primaryIds }
}
