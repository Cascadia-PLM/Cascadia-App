// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Cascadia PLM LLC

/**
 * Derivative provenance: which file is a source, which is derived, and which
 * one a file list should call primary.
 *
 * A vault row may name the file it was generated from (`derivativeSourceFileId`,
 * with the source's version at generation time). A converter writes that link,
 * and an upload or a check-in may carry it too — a connector exporting STEP
 * from the native file records the native file as its source, so the chain is
 * complete without a converter in the middle.
 *
 * **A link names one version, and a list holds them all.** Checking in a new
 * version of the source makes a new row, and the link still names the old one.
 * Whoever follows a link to find the file, rather than the exact bytes, has to
 * go on to that file's current version: `currentVersionOf`.
 */

/** The facts these helpers need. Both a vault row and a listed file satisfy it. */
export interface FileProvenanceRow {
  id: string
  itemId: string
  fileName: string
  originalFileName: string
  fileVersion: number
  isLatestVersion: boolean
  uploadedAt: Date | string
  applicability?: unknown
  isPrimaryModel?: boolean | null
  derivativeSourceFileId?: string | null
}

const uploadedTime = (file: FileProvenanceRow): number =>
  new Date(file.uploadedAt).getTime()

const applicabilityKey = (file: FileProvenanceRow): string =>
  JSON.stringify(file.applicability ?? null)

/**
 * The current version of the file a row is a version of, or null when the list
 * has none (it was deleted, or renamed at a check-in).
 *
 * Versions are told by item and file name, as `FileService.listFileVersions`
 * tells them: no column ties them together. An item may hold two current files
 * of one name, so the choice prefers the same executions, then a later version
 * than the row itself, then the newest upload.
 */
export function currentVersionOf<T extends FileProvenanceRow>(
  files: ReadonlyArray<T>,
  file: T,
): T | null {
  if (file.isLatestVersion) return file

  const name = file.fileName.toLowerCase()
  const closeness = (candidate: T): Array<number> => [
    Number(applicabilityKey(candidate) === applicabilityKey(file)),
    Number(candidate.fileVersion > file.fileVersion),
    uploadedTime(candidate),
  ]
  let best: T | null = null
  for (const candidate of files) {
    if (
      !candidate.isLatestVersion ||
      candidate.itemId !== file.itemId ||
      candidate.fileName.toLowerCase() !== name
    ) {
      continue
    }
    if (!best || isGreater(closeness(candidate), closeness(best))) {
      best = candidate
    }
  }
  return best
}

/** Compares two equally long keys, the first difference deciding. */
function isGreater(a: Array<number>, b: Array<number>): boolean {
  const at = a.findIndex((value, index) => value !== b[index])
  return at !== -1 && a[at]! > b[at]!
}

/**
 * How far each file in the list sits from the root of its derivative chain:
 * `0` for a file with no source, `1` for a direct derivative, `2` for a
 * derivative of a derivative, and so on.
 *
 * A source that is not in the list still counts: the file was derived from
 * something, and losing sight of it does not make the file an original. A
 * cycle (which the database does not forbid) stops at the first repeated id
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
    while (sourceId && !seen.has(sourceId)) {
      seen.add(sourceId)
      depth += 1
      sourceId = byId.get(sourceId)?.derivativeSourceFileId
    }
    depths.set(file.id, depth)
  }

  return depths
}

/**
 * The files a list should mark `Primary`.
 *
 * `isPrimaryModel` is what somebody or something chose, so it decides. But the
 * converter puts it on the GLB, because the viewer opens the flagged file, and
 * the file people mean by "the model" is the one that GLB came from. So: start
 * at each flagged file and follow its links to the source, taking the current
 * version at every step. A native file, a STEP exported from it and the GLB
 * made from that all answer the native file, whatever CAD system wrote it.
 *
 * Several, because an item has one flagged file per set of executions.
 *
 * Only when nothing is flagged does a file type count: a drawing is never
 * flagged automatically, so an item whose model is a DWG would have no primary
 * at all. Its current DWG is taken, or failing that its DXF.
 *
 * The answer is always a current version.
 */
export function primaryFileIds(
  files: ReadonlyArray<FileProvenanceRow>,
): Set<string> {
  const byId = new Map(files.map((file) => [file.id, file]))

  const sourceOf = (start: FileProvenanceRow): string => {
    let file = start
    const seen = new Set<string>([file.id])
    for (;;) {
      const linked = file.derivativeSourceFileId
        ? byId.get(file.derivativeSourceFileId)
        : undefined
      const source = linked ? currentVersionOf(files, linked) : null
      if (!source || seen.has(source.id)) return file.id
      seen.add(source.id)
      file = source
    }
  }

  const flagged = files
    .filter((file) => file.isPrimaryModel)
    .map((file) => currentVersionOf(files, file))
    .filter((file) => file !== null)
  if (flagged.length > 0) return new Set(flagged.map(sourceOf))

  const drawing = newestDrawing(files)
  return new Set(drawing ? [sourceOf(drawing)] : [])
}

/** The most recently uploaded current DWG, or failing that DXF. */
function newestDrawing(
  files: ReadonlyArray<FileProvenanceRow>,
): FileProvenanceRow | null {
  for (const extension of ['.dwg', '.dxf']) {
    const newest = files
      .filter(
        (file) =>
          file.isLatestVersion &&
          file.originalFileName.toLowerCase().endsWith(extension),
      )
      .sort((a, b) => uploadedTime(b) - uploadedTime(a))
      .at(0)
    if (newest) return newest
  }
  return null
}
