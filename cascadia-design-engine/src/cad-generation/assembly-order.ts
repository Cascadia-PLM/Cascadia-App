// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Cascadia PLM LLC

/**
 * Assembly Order
 *
 * Computes bottom-up traversal order for multi-level assembly composition.
 * Leaf parts first, then sub-assemblies, then root assembly.
 */

import type { BomNodeDraft } from '@/design-engine/types'
import {
  isAssemblyNode,
  isGeometryLeaf,
  needsGeneratedCad,
  nodeStepFileKey,
} from '@/design-engine/bom-structure'

/**
 * Compute assembly processing order via post-order traversal.
 * Returns only assembly nodes (nodes with children), leaves first.
 */
export function computeAssemblyOrder(
  rootNode: BomNodeDraft,
): Array<BomNodeDraft> {
  const order: Array<BomNodeDraft> = []

  function postOrder(node: BomNodeDraft): void {
    // Process children first (bottom-up)
    for (const child of node.children) {
      postOrder(child)
    }

    // Only nodes whose children are placed components. A part fabricated
    // from purchased stock has children too, and is one body, not an assembly.
    if (isAssemblyNode(node)) {
      order.push(node)
    }
  }

  postOrder(rootNode)
  return order
}

/**
 * Check if an assembly is ready for composition
 * (all child parts/sub-assemblies that need geometry have it).
 */
export function isAssemblyReady(node: BomNodeDraft): boolean {
  for (const child of node.children) {
    // Single-body parts need CAD generation complete
    if (isGeometryLeaf(child)) {
      if (
        needsGeneratedCad(child) &&
        child.cadGeneration?.status !== 'complete'
      ) {
        return false
      }
    } else {
      // A loose group is composed *by* this assembly, once its own parts
      // are placed — it is not something to wait for.
      if (child.assemblyComposition?.deferred) continue
      // Sub-assemblies need assembly composition complete
      if (child.assemblyComposition?.status !== 'complete') {
        return false
      }
    }
  }
  return true
}

/**
 * Get the names of children that are blocking assembly readiness.
 */
export function getUnreadyChildren(node: BomNodeDraft): Array<string> {
  const unready: Array<string> = []
  for (const child of node.children) {
    if (isGeometryLeaf(child)) {
      if (
        needsGeneratedCad(child) &&
        child.cadGeneration?.status !== 'complete'
      ) {
        const status = child.cadGeneration?.status ?? 'no CAD generated'
        unready.push(`${child.name} (${status})`)
      }
    } else {
      if (child.assemblyComposition?.deferred) continue
      if (child.assemblyComposition?.status !== 'complete') {
        const status = child.assemblyComposition?.status ?? 'not composed'
        unready.push(`${child.name} (${status})`)
      }
    }
  }
  return unready
}

/**
 * Check whether an assembly has any children with STEP geometry.
 * Assemblies with zero geometry children (e.g. all Purchase parts)
 * cannot be physically composed.
 */
export function hasComposableGeometry(node: BomNodeDraft): boolean {
  return node.children.some((child) => !!nodeStepFileKey(child))
}
