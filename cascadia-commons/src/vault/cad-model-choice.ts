// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Cascadia PLM LLC

/**
 * Which of an item's CAD files a viewer shows when nobody has chosen one.
 *
 * One rule, because two surfaces answer the question: the part page's 3D
 * model card, and the server resolving a part to its model for an assembly
 * step. If they disagreed, the model in a work instruction would not be the
 * one the part's own page shows.
 */

/** Extensions the in-browser viewers can load, lower-case, without the dot. */
export const VIEWABLE_CAD_EXTENSIONS: ReadonlySet<string> = new Set([
  'stl',
  'obj',
  'glb',
  'gltf',
])

/** Lower-case extension of a file name, without the dot; empty if it has none. */
export function cadFileExtension(fileName: string): string {
  const dot = fileName.lastIndexOf('.')
  return dot < 0 ? '' : fileName.slice(dot + 1).toLowerCase()
}

export function isViewableCadFile(fileName: string): boolean {
  return VIEWABLE_CAD_EXTENSIONS.has(cadFileExtension(fileName))
}

/** The facts the choice reads; a file list entry carries more. */
export interface CadFileChoiceFacts {
  fileType: string
  isPrimaryModel: boolean
  hasColors: boolean
  source: 'direct' | 'cad_doc'
}

/**
 * The default among `files`, which the caller has already ordered newest
 * first. Colour-bearing GLB first, because that is the only format that
 * renders per-face colour; then the item's own primary model; then any
 * primary; then whatever there is.
 */
export function pickDefaultCadFile<T extends CadFileChoiceFacts>(
  files: ReadonlyArray<T>,
): T | null {
  return (
    files.find((f) => f.fileType === 'glb' && f.hasColors) ??
    files.find((f) => f.isPrimaryModel && f.source === 'direct') ??
    files.find((f) => f.isPrimaryModel) ??
    files.at(0) ??
    null
  )
}
