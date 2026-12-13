// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Cascadia PLM LLC

/**
 * Derivative provenance ordering: which file is a source, which is derived.
 *
 * A vault row may name the file it was generated from (`derivativeSourceFileId`,
 * with the source's version at generation time). A converter writes that link,
 * and now an upload may carry it too — a connector exporting STEP from the
 * native DWG records the DWG as its source, so the chain is complete without a
 * converter in the middle.
 *
 * These helpers are pure and CAD-neutral: they compare ids and follow links,
 * and never look at a file extension. A DWG is first because it is the root of
 * the chain, not because it is a DWG — the same list works for SolidWorks,
 * Fusion or a vendor the instance has never heard of.
 */

/** The provenance facts ordering needs. `FileRecord` satisfies this. */
export interface FileProvenanceRow {
  id: string
  derivativeSourceFileId?: string | null
  fileVersion?: number
  isLatestVersion?: boolean
}

/**
 * How far each file in the list sits from the root of its derivative chain:
 * `0` for a source (or a file whose source is not in this list), `1` for a
 * direct derivative, `2` for a derivative of a derivative, and so on.
 *
 * Only links to rows in the same list are followed, so a GLB whose source was
 * deleted simply sits at `0` rather than inheriting a depth it cannot show.
 * A cycle (which the database does not forbid) stops at the first repeated id
 * and answers the number of links walked before it, instead of recursing.
 */
export function provenanceDepthByFileId(
  files: ReadonlyArray<FileProvenanceRow>,
): Map<string, number> {
  const byId = new Map(files.map((file) => [file.id, file]))
  const depths = new Map<string, number>()

  for (const file of files) {
    let depth = 0
    const seen = new Set<string>([file.id])
    let sourceId = file.derivativeSourceFileId
    while (sourceId && byId.has(sourceId) && !seen.has(sourceId)) {
      seen.add(sourceId)
      depth += 1
      sourceId = byId.get(sourceId)?.derivativeSourceFileId
    }
    depths.set(file.id, depth)
  }

  return depths
}

/**
 * The file the list should mark `Primary`, when provenance can say.
 *
 * That is the root of a derivative chain present in the list — a file another
 * row names as its source, and that is not itself derived within the list. For
 * a native DWG exported to STEP and converted to GLB, this is the DWG even
 * though the GLB carries `isPrimaryModel`; for a STEP-side conversion it is the
 * STEP. Returns `null` when no file in the list is a source, so a caller keeps
 * its own fallback for a list with no provenance (legacy rows, no converter).
 *
 * Among several roots (two independent chains on one item) the newest version
 * wins, preferring a current version, so the answer is deterministic.
 */
export function primarySourceFileId(
  files: ReadonlyArray<FileProvenanceRow>,
): string | null {
  const byId = new Map(files.map((file) => [file.id, file]))
  const sourceIds = new Set(
    files
      .map((file) => file.derivativeSourceFileId)
      .filter((id): id is string => !!id && byId.has(id)),
  )
  if (sourceIds.size === 0) return null

  const roots = files.filter(
    (file) =>
      sourceIds.has(file.id) &&
      !(file.derivativeSourceFileId && byId.has(file.derivativeSourceFileId)),
  )
  if (roots.length === 0) return null

  const latest = roots.filter((file) => file.isLatestVersion !== false)
  const pool = latest.length > 0 ? latest : roots
  return pool.reduce((best, file) =>
    (file.fileVersion ?? 0) > (best.fileVersion ?? 0) ? file : best,
  ).id
}
