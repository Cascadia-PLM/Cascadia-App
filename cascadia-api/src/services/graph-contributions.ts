// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Cascadia PLM LLC

/**
 * What a module package adds to the item relationship graph
 * (`GraphService.buildItemGraph`).
 *
 * The walk follows stored relationships. Two things it cannot see on its own
 * belong to whoever owns the item types involved:
 *
 *  - **Derived edges** — a link that is a column rather than a relationship
 *    row. A physical instance names the part it is an instance of on its own
 *    row; nothing in `item_relationships` says so. A module registers an edge
 *    source, and the walk asks it once per level.
 *  - **Stored edges whose source is an operational item** and whose target is
 *    one exact *version row* of a versioned item. The graph renders one row
 *    per lineage, often not the pinned one, so such an edge is re-pointed
 *    onto the rendered row. A module declares which relationship types are of
 *    that kind.
 *
 * Core registers neither; with nothing registered the graph is the stored
 * relationships, usages and files.
 */

/** One item of the level being walked, as much of it as a source needs. */
export interface GraphLevelItem {
  id: string
  itemType: string
  masterId: string | null
  /** Every live row of the item's lineage, itself included, in id order. */
  lineageIds: ReadonlyArray<string>
}

export interface GraphLevel {
  items: ReadonlyArray<GraphLevelItem>
  /**
   * Which way the walk is expanding. Edges are emitted in top-down display
   * direction (design item → operational item), so `outgoing` wants the ones
   * a level item is the source of and `incoming` the ones it is the target
   * of; `all` wants both.
   */
  direction: 'all' | 'outgoing' | 'incoming'
  /** False for a relationship type the request filtered out. */
  typeAllowed: (relationshipType: string) => boolean
}

export interface GraphDerivedEdge {
  sourceId: string
  targetId: string
  relationshipType: string
}

export interface GraphEdgeSource {
  /** The derived edge types this source emits, with their display labels. */
  edgeLabels: Record<string, string>
  /**
   * The derived edges of a level, keyed by the level item they are emitted
   * for and in the order they should appear. The far end of each edge is
   * walked next. Batch the reads: this runs once per level, not per item.
   */
  deriveEdges: (
    level: GraphLevel,
  ) => Promise<Map<string, Array<GraphDerivedEdge>>>
}

const edgeSources: Array<GraphEdgeSource> = []
const pinnedSourceEdgeTypes = new Set<string>()

/** Contribute derived edges to the item graph. */
export function registerGraphEdgeSource(source: GraphEdgeSource): void {
  edgeSources.push(source)
}

/** Every registered edge source, in registration order. */
export function graphEdgeSources(): ReadonlyArray<GraphEdgeSource> {
  return edgeSources
}

/** The display label of a registered derived edge type, if any declares it. */
export function graphDerivedEdgeLabel(
  relationshipType: string,
): string | undefined {
  for (const source of edgeSources) {
    const label = source.edgeLabels[relationshipType]
    if (label !== undefined) return label
  }
  return undefined
}

/** Whether a relationship type is one a source derives rather than stores. */
export function isGraphDerivedEdgeType(relationshipType: string): boolean {
  return graphDerivedEdgeLabel(relationshipType) !== undefined
}

/**
 * Declare stored relationship types whose source is always an operational
 * item and whose target pins one version row. When that row is not the one
 * the graph renders for the lineage, the edge is re-pointed onto the rendered
 * row instead of being drawn as an ordinary pinned-incoming relationship.
 */
export function registerGraphPinnedSourceEdgeTypes(
  relationshipTypes: ReadonlyArray<string>,
): void {
  for (const type of relationshipTypes) pinnedSourceEdgeTypes.add(type)
}

/** Whether a stored relationship type was declared as pinned-source. */
export function isGraphPinnedSourceEdgeType(relationshipType: string): boolean {
  return pinnedSourceEdgeTypes.has(relationshipType)
}
