// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Cascadia PLM LLC

import { isNativeCadFile } from '@cascadia/commons/vault/native-cad-formats'
import { primaryFileIds } from '@cascadia/commons/vault/file-provenance'
import type { FileProvenanceRow } from '@cascadia/commons/vault/file-provenance'
import type {
  CadFileStructure,
  CadFileStructureRow,
} from '@cascadia/commons/vault/file-structure'

/** The file-list fields the BOM tab needs; `itemFilesQuery` supplies more. */
export interface StructureFileRow extends FileProvenanceRow {
  deletedAt?: Date | string | null
  fileCategory?: string | null
}

function drawingRank(file: StructureFileRow): number {
  const name = file.originalFileName.toLowerCase()
  if (name.endsWith('.dwg')) return 0
  if (name.endsWith('.dxf')) return 1
  return 2
}

function uploadedTime(file: StructureFileRow): number {
  const time = new Date(file.uploadedAt).getTime()
  return Number.isFinite(time) ? time : 0
}

/**
 * Which of an item's files can carry a structure snapshot, in selector order.
 *
 * Only current, undeleted native CAD authoring documents qualify: a STEP/PDF
 * or an old version cannot have a snapshot, so offering it in the drawing
 * selector would only ever produce an empty section. The item's primary file
 * comes first, then the newest drawing (DWG before DXF), then the most
 * recently uploaded native file, then name — deterministic for the same file
 * list.
 */
export function pickStructureCandidates<T extends StructureFileRow>(
  files: ReadonlyArray<T>,
): Array<T> {
  const primaryIds = primaryFileIds(files)
  return files
    .filter(
      (file) =>
        file.isLatestVersion &&
        !file.deletedAt &&
        isNativeCadFile(file.originalFileName),
    )
    .sort(
      (a, b) =>
        Number(primaryIds.has(b.id)) - Number(primaryIds.has(a.id)) ||
        drawingRank(a) - drawingRank(b) ||
        uploadedTime(b) - uploadedTime(a) ||
        a.originalFileName.localeCompare(b.originalFileName),
    )
}

export interface FlattenedStructureRow {
  row: CadFileStructureRow
  depth: number
}

/**
 * The snapshot's rows in display order, each with its nesting depth.
 *
 * The contract stores rows pre-order (parent before child) and expresses
 * nesting only through `parentRowKey`; the table keeps that array order and
 * only adds visual indentation. A parent that is missing, later than its
 * child, or part of a cycle would be rejected on write, so the defensive
 * fallback here is depth 0 rather than a thrown render error.
 */
export function flattenStructureRows(
  snapshot: CadFileStructure,
): Array<FlattenedStructureRow> {
  const indexByKey = new Map<string, number>()
  snapshot.rows.forEach((row, index) => {
    if (!indexByKey.has(row.rowKey)) indexByKey.set(row.rowKey, index)
  })
  const depths = new Map<string, number>()
  const depthOf = (row: CadFileStructureRow, seen: Set<string>): number => {
    const cached = depths.get(row.rowKey)
    if (cached !== undefined) return cached
    const parentKey = row.parentRowKey
    if (parentKey === null || parentKey === undefined) return 0
    const parentIndex = indexByKey.get(parentKey)
    if (
      parentIndex === undefined ||
      parentIndex >= indexByKey.get(row.rowKey)!
    ) {
      return 0
    }
    if (seen.has(parentKey)) return 0
    const parent = snapshot.rows[parentIndex]!
    const parentDepth = depthOf(parent, new Set([...seen, row.rowKey]))
    return parentDepth + 1
  }
  return snapshot.rows.map((row) => {
    const depth = depthOf(row, new Set())
    depths.set(row.rowKey, depth)
    return { row, depth }
  })
}
