// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Cascadia PLM LLC

/**
 * What a module package adds to the digital thread and to impact analysis.
 *
 * Core owns the thread's five lanes and walks two of them itself — the
 * engineering and manufacturing structure — plus the physical lane. What
 * populates the `requirements` and `validation` lanes is a module's: the item
 * types that sit in them, the edges that reach them, the coverage figures
 * computed over them. A deployment without such a module serves the same
 * response shape with those lanes empty and those figures at zero.
 *
 * Four registries, all filled from a composition root:
 *
 * - `registerThreadItemType` — which lane an item type sits in;
 * - `registerThreadLane` — a walk that fills a lane from a focal item, and
 *   the count behind the thread summary's badge;
 * - `registerThreadCoverage` — one of the response's coverage figures;
 * - `registerPhysicalReach` — what else to pull in once the physical walk has
 *   reached its instances (where manufacturing execution meets a module that
 *   keeps evidence on them);
 * - `registerImpactRule` — an edge type impact analysis follows across
 *   lanes, and how it describes what it found.
 */

import type { itemRelationships, items } from '@/db/schema'
import type {
  ThreadDomain,
  ThreadEdge,
  ThreadNode,
} from '@cascadia/commons/thread/types'

/** Full item row as stored — what traversals fetch and resolvers return. */
export type ThreadItemRow = typeof items.$inferSelect
export type ThreadEdgeRow = typeof itemRelationships.$inferSelect

/** The thread's nodes, by lane. */
export type ThreadLanes = Record<ThreadDomain, Array<ThreadNode>>

// ---------------------------------------------------------------------------
// Item types
// ---------------------------------------------------------------------------

export interface ThreadItemTypeEntry {
  /** The lane an item of the type sits in. */
  domain: ThreadDomain
  /**
   * True when the lane applies only to the item the thread is drawn around:
   * reached from elsewhere, it takes the lane its design gives it.
   */
  focalOnly?: boolean
  /** False when a thread drawn around the type has no structure to walk. */
  walksStructure?: boolean
}

const itemTypes = new Map<string, ThreadItemTypeEntry>()

/** Say which lane of the thread an item type a module brings sits in. */
export function registerThreadItemType(
  itemType: string,
  entry: ThreadItemTypeEntry,
): void {
  itemTypes.set(itemType, entry)
}

/** The lane registered for an item type, when one is. */
export function threadItemType(
  itemType: string | undefined,
): ThreadItemTypeEntry | undefined {
  return itemType === undefined ? undefined : itemTypes.get(itemType)
}

// ---------------------------------------------------------------------------
// Lane walks
// ---------------------------------------------------------------------------

/** One lane walk: the thread so far, and the tools to add to it. */
export interface ThreadLaneWalk {
  /** The item the thread is drawn around. */
  itemId: string
  /** How far the request lets this lane go. Always above zero. */
  depth: number
  lanes: ThreadLanes
  relationships: Array<ThreadEdge>
  visitedIds: Set<string>
  /**
   * True when every fetched row is the version to show (the live thread), so
   * an already-visited raw id can be skipped before it is fetched.
   */
  preservesIdentity: boolean
  /**
   * Fetch a row (optionally of one item type) at the walk's version context.
   * Null when it is missing, deleted or absent there.
   */
  fetchResolved: (
    itemId: string,
    itemType?: string,
  ) => Promise<ThreadItemRow | null>
  /** Build a non-focal node; the lane is inferred unless given. */
  toNode: (item: ThreadItemRow, domain?: ThreadDomain) => Promise<ThreadNode>
  /** The edges of a type that name the item, read through its lineage. */
  incomingLinks: (
    itemId: string,
    relationshipType: string,
  ) => Promise<Array<ThreadEdgeRow>>
  /** Record an edge unless one with its id is already there. */
  pushEdgeUnique: (edge: ThreadEdge) => void
}

export interface ThreadLaneContributor {
  /** The lane whose request switch and depth govern this walk. */
  domain: ThreadDomain
  walk: (walk: ThreadLaneWalk) => Promise<void>
  /** How many links the thread summary counts for the lane. */
  countLinks?: (
    itemId: string,
    incomingLinks: ThreadLaneWalk['incomingLinks'],
  ) => Promise<number>
}

const laneContributors: Array<ThreadLaneContributor> = []

/** Add a walk that fills a lane. Walks run in registration order. */
export function registerThreadLane(contributor: ThreadLaneContributor): void {
  laneContributors.push(contributor)
}

export function threadLaneContributors(): ReadonlyArray<ThreadLaneContributor> {
  return laneContributors
}

// ---------------------------------------------------------------------------
// Coverage figures
// ---------------------------------------------------------------------------

/** The coverage figures of the response a module computes. */
export type ThreadCoverageKey = 'requirementsCoverage' | 'testCoverage'

export type ThreadCoverage = (
  lanes: ThreadLanes,
  relationships: Array<ThreadEdge>,
) => number

const coverage = new Map<ThreadCoverageKey, ThreadCoverage>()

export function registerThreadCoverage(
  key: ThreadCoverageKey,
  compute: ThreadCoverage,
): void {
  coverage.set(key, compute)
}

/** The figure, or zero when no module computes it. */
export function threadCoverage(
  key: ThreadCoverageKey,
  lanes: ThreadLanes,
  relationships: Array<ThreadEdge>,
): number {
  return coverage.get(key)?.(lanes, relationships) ?? 0
}

// ---------------------------------------------------------------------------
// The physical walk's reach
// ---------------------------------------------------------------------------

/** What the physical walk reached, handed on once it is done. */
export interface ThreadPhysicalReach {
  /** The serialized units and lots the walk reached. */
  physicalPartIds: ReadonlySet<string>
  /** The lanes the request asked for. */
  requestedDomains: ReadonlyArray<ThreadDomain>
  lanes: ThreadLanes
  visitedIds: Set<string>
  toNode: ThreadLaneWalk['toNode']
  pushEdgeUnique: ThreadLaneWalk['pushEdgeUnique']
}

export type ThreadPhysicalReachHandler = (
  reach: ThreadPhysicalReach,
) => Promise<void>

const physicalReachHandlers: Array<ThreadPhysicalReachHandler> = []

/**
 * Follow on from the instances the physical walk reached — the evidence a
 * unit or lot carries, say. Runs only when the walk reached at least one.
 */
export function registerPhysicalReach(
  handler: ThreadPhysicalReachHandler,
): void {
  physicalReachHandlers.push(handler)
}

export function physicalReachHandlersOf(): ReadonlyArray<ThreadPhysicalReachHandler> {
  return physicalReachHandlers
}

// ---------------------------------------------------------------------------
// Impact analysis
// ---------------------------------------------------------------------------

export interface ImpactRule {
  /** Why an item reached over this edge is affected. */
  reason: string
  /** What to do about it, by the kind of change being analysed. */
  requiredAction?: Partial<Record<string, string>>
}

const impactRules = new Map<string, ImpactRule>()

/** Have impact analysis follow an edge type across lanes. */
export function registerImpactRule(
  relationshipType: string,
  rule: ImpactRule,
): void {
  impactRules.set(relationshipType, rule)
}

export function impactRule(relationshipType: string): ImpactRule | undefined {
  return impactRules.get(relationshipType)
}

/** The edge types modules registered, in registration order. */
export function impactRelationshipTypes(): Array<string> {
  return [...impactRules.keys()]
}

/** Drop every registration. Tests only. */
export function clearThreadContributions(): void {
  itemTypes.clear()
  laneContributors.length = 0
  coverage.clear()
  physicalReachHandlers.length = 0
  impactRules.clear()
}
