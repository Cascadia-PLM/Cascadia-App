// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Cascadia PLM LLC

/**
 * What kind of thing a BOM node is, geometrically.
 *
 * The CAD and assembly stages each used to answer this with
 * `node.children.length === 0` — a leaf is a part, anything with children is
 * an assembly. That is wrong for the structure the BOM prompt itself asks
 * for when a part is cut from stock:
 *
 *     Enclosure Side Rail (Manufacture)       ← the finished part
 *       └── 2020 Extrusion, 500 mm (Purchase) ← the material it is cut from
 *
 * The rail has a child, so it was never given CAD ("not a leaf"), was queued
 * as an assembly instead, found to have no child geometry, and marked
 * `complete` with no STEP — after which its parent composed without it. Every
 * part made from bar, sheet, tube or extrusion vanished from the model this
 * way, silently.
 *
 * One definition, used by every stage, so they cannot disagree again.
 */

import type { BomNodeDraft } from './types'

/**
 * A Manufacture part whose only children are purchased inputs — stock it is
 * cut from, or bought-in pieces it is fabricated out of. Its children are what
 * it is made of, not components placed inside it, so it is one body of
 * geometry and gets its own CAD.
 */
export function isFabricatedPart(node: BomNodeDraft): boolean {
  return (
    !isEcadBoard(node) &&
    node.partType === 'Manufacture' &&
    node.children.length > 0 &&
    node.children.every(
      (child) => child.partType === 'Purchase' && child.children.length === 0,
    )
  )
}

/**
 * A circuit board the Electronics stage designed. Its children are the parts
 * soldered to it, and its geometry — the populated board, as one STEP — came
 * out of KiCad. To every later stage it is a single finished body: nothing
 * beneath it is modelled, it is never composed from its children, and the
 * CAD stage never authors it.
 */
export function isEcadBoard(node: BomNodeDraft): boolean {
  return node.cadGeneration?.generationMethod === 'ecad'
}

/** A node that is a single body: a true leaf, a fabricated part, or a board. */
export function isGeometryLeaf(node: BomNodeDraft): boolean {
  return (
    node.children.length === 0 || isFabricatedPart(node) || isEcadBoard(node)
  )
}

/** A node whose children are components to be placed relative to each other. */
export function isAssemblyNode(node: BomNodeDraft): boolean {
  return (
    node.children.length > 0 && !isFabricatedPart(node) && !isEcadBoard(node)
  )
}

/**
 * A purchased component the BOM gave an envelope description for: a servo, a
 * motor, a bearing, a board. Nobody manufactures it from this model, but an
 * assembly without it is a set of brackets holding nothing, so it gets
 * reference geometry — a simplified, dimensionally faithful stand-in.
 *
 * Opt-in by the hint: fasteners, adhesives and cable are left without
 * geometry by simply not describing one.
 */
export function isReferenceGeometryPart(node: BomNodeDraft): boolean {
  return (
    node.isNew === true &&
    node.partType === 'Purchase' &&
    node.children.length === 0 &&
    !!node.cadGenerationHint?.trim()
  )
}

/** A new part the shop makes, which the engine must model. */
export function isManufacturedCadPart(node: BomNodeDraft): boolean {
  return (
    node.isNew === true &&
    node.partType === 'Manufacture' &&
    isGeometryLeaf(node)
  )
}

/** A new part the engine must generate geometry for. */
export function needsGeneratedCad(node: BomNodeDraft): boolean {
  if (isEcadBoard(node)) return false
  return isManufacturedCadPart(node) || isReferenceGeometryPart(node)
}

/** The STEP that represents a node in its parent's assembly, if it has one. */
export function nodeStepFileKey(node: BomNodeDraft): string | undefined {
  return (
    node.cadGeneration?.stepFileKey ??
    node.assemblyComposition?.assemblyStepFileKey
  )
}

/** The node's bounds, from whichever stage produced its geometry. */
export function nodeBoundingBox(node: BomNodeDraft) {
  return (
    node.cadGeneration?.boundingBox ?? node.assemblyComposition?.boundingBox
  )
}
