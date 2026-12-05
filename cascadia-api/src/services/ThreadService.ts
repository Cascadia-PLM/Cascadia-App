// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Cascadia PLM LLC

/* eslint-disable @typescript-eslint/no-unnecessary-condition --
 * This file contains many `const [x] = await db.select()...limit(1); if (!x)` patterns
 * and record-index lookups. Under the current tsconfig (no `noUncheckedIndexedAccess`),
 * TypeScript narrows destructured array elements and record indices to non-undefined,
 * so the runtime guards look "unnecessary" to the rule. They are not — empty result
 * sets and unknown keys still produce undefined at runtime. Remove this directive
 * when the project enables `noUncheckedIndexedAccess`.
 */
import { and, eq, inArray } from 'drizzle-orm'
import { z } from 'zod'
import { db } from '../db'
import { notDeleted } from '../db/filters'
import { designs, itemRelationships, items } from '../db/schema'
import { NotFoundError } from '../errors'
import { ItemRelationshipService } from '../items/services/ItemRelationshipService'
import { ThreadCacheService } from './ThreadCacheService'
import {
  threadCoverage,
  threadDerivationTypes,
  threadDesignTypeLane,
  threadItemType,
  threadLaneContributors,
} from './thread-lanes'
import { VersionResolver } from './VersionResolver'
import type { VersionContext } from './VersionResolver'
import type { ThreadItemRow, ThreadLaneWalk, ThreadLanes } from './thread-lanes'
import type {
  ThreadDomain,
  ThreadEdge,
  ThreadNode,
  ThreadResponse,
} from '@cascadia/commons/thread/types'
import { serviceLogger } from '@/logging/logger'

// Wire types live in commons so the web can name them; re-exported here so
// server callers keep importing them from the service.
export type {
  ThreadDomain,
  ThreadEdge,
  ThreadNode,
  ThreadResponse,
} from '@cascadia/commons/thread/types'

/**
 * Request parameters for getting a thread
 */
export const threadRequestSchema = z.object({
  itemId: z.string().uuid(),
  domains: z
    .array(
      z.enum([
        'requirements',
        'engineering',
        'manufacturing',
        'validation',
        'physical',
      ]),
    )
    .optional()
    .default([
      'requirements',
      'engineering',
      'manufacturing',
      'validation',
      'physical',
    ]),
  upstreamDepth: z.number().int().min(0).max(10).optional().default(5),
  downstreamDepth: z.number().int().min(0).max(10).optional().default(5),
  bomDepth: z.number().int().min(0).max(10).optional().default(3),
  requirementsDepth: z.number().int().min(0).max(10).optional().default(3),
  validationDepth: z.number().int().min(0).max(10).optional().default(3),
  /** Hops through the physical lane beyond the focal item's first ring */
  physicalDepth: z.number().int().min(0).max(10).optional().default(4),
})

export type ThreadRequest = z.input<typeof threadRequestSchema>

/** Full item row as stored — what traversals fetch and resolvers return. */
type ItemRow = ThreadItemRow

/**
 * Strategy for resolving a fetched item row to the version that should
 * appear in the thread. The live thread shows rows as-is (identity); the
 * at-context thread maps each row's lineage to its version at a
 * VersionContext via VersionResolver, or null when the item does not exist
 * there. The shared traversals are parameterized by this strategy — it is
 * the only intended difference between the live and at-context walks.
 */
interface ItemResolutionStrategy {
  /**
   * True when resolve() always returns the row it was given (live thread).
   * Traversals use this to skip already-visited raw ids before fetching the
   * row — an optimization that is only sound when raw and resolved ids
   * coincide.
   */
  readonly preservesIdentity: boolean
  /** Resolve a row, or null when the item does not exist at the context. */
  resolve: (item: ItemRow) => Promise<ItemRow | null>
}

/** Live-thread strategy: every fetched row is already the version to show. */
const CURRENT_ITEMS: ItemResolutionStrategy = {
  preservesIdentity: true,
  resolve: (item) => Promise.resolve(item),
}

/**
 * At-context strategy. Design-less rows pass through unchanged — they are
 * non-versioned.
 */
function itemsAtContext(context: VersionContext): ItemResolutionStrategy {
  return {
    preservesIdentity: false,
    resolve: (item) =>
      item.designId
        ? VersionResolver.getItemAtContext(
            item.masterId,
            item.designId,
            context,
          )
        : Promise.resolve(item),
  }
}

/**
 * Service for traversing and visualizing the Digital Thread
 */
export class ThreadService {
  /**
   * Get the digital thread for an item.
   * Returns nodes organized by domain and relationships between them.
   * Uses caching to avoid N+1 query patterns on repeated requests.
   */
  static async getThread(request: ThreadRequest): Promise<ThreadResponse> {
    // Check cache first
    const cached = await ThreadCacheService.getCachedThread(request)
    if (cached) {
      return cached
    }

    // Cache miss - compute the thread
    const startTime = Date.now()
    const result = await this.computeThread(request)
    const computationTimeMs = Date.now() - startTime

    // Cache the result (fire and forget)
    ThreadCacheService.cacheThread(request, result, computationTimeMs).catch(
      (err) => {
        serviceLogger.warn({ err }, 'Failed to cache thread result')
      },
    )

    return result
  }

  /**
   * Internal method to compute the thread (without caching).
   * Separated from getThread to enable caching wrapper.
   */
  private static async computeThread(
    request: ThreadRequest,
  ): Promise<ThreadResponse> {
    const validated = threadRequestSchema.parse(request)

    // Get the focal item
    const [focalItemData] = await db
      .select()
      .from(items)
      .where(and(eq(items.id, validated.itemId), notDeleted()))
      .limit(1)

    if (!focalItemData) {
      throw new NotFoundError('Item', validated.itemId, {
        operation: 'getThread',
      })
    }

    return this.buildThread(validated, focalItemData, CURRENT_ITEMS, {
      live: true,
    })
  }

  /**
   * Get the digital thread for an item at a specific version context.
   * Uses VersionResolver to resolve items at the given context (tag, branch, commit, or released).
   * Uses caching to avoid N+1 query patterns on repeated requests.
   */
  static async getThreadAtContext(
    request: ThreadRequest,
    context: VersionContext,
  ): Promise<ThreadResponse> {
    // Check cache first
    const cached = await ThreadCacheService.getCachedThread(request, context)
    if (cached) {
      return cached
    }

    // Cache miss - compute the thread
    const startTime = Date.now()
    const result = await this.computeThreadAtContext(request, context)
    const computationTimeMs = Date.now() - startTime

    // Cache the result (fire and forget)
    ThreadCacheService.cacheThread(
      request,
      result,
      computationTimeMs,
      context,
    ).catch((err) => {
      serviceLogger.warn({ err }, 'Failed to cache thread result')
    })

    return result
  }

  /**
   * Internal method to compute the thread at a version context (without caching).
   * Separated from getThreadAtContext to enable caching wrapper.
   */
  private static async computeThreadAtContext(
    request: ThreadRequest,
    context: VersionContext,
  ): Promise<ThreadResponse> {
    const validated = threadRequestSchema.parse(request)

    // Get the focal item
    const [focalItemData] = await db
      .select()
      .from(items)
      .where(and(eq(items.id, validated.itemId), notDeleted()))
      .limit(1)

    if (!focalItemData) {
      throw new NotFoundError('Item', validated.itemId, {
        operation: 'getThreadAtContext',
      })
    }

    const designId = focalItemData.designId
    if (!designId) {
      throw new NotFoundError('Design', 'null', {
        operation: 'getThreadAtContext',
        detail: 'Item has no associated design',
      })
    }

    // Resolve the focal item at the specified context
    const resolvedFocalItem = await VersionResolver.getItemAtContext(
      focalItemData.masterId,
      designId,
      context,
    )

    // If item doesn't exist at this context, throw error
    if (!resolvedFocalItem) {
      throw new NotFoundError('Item', validated.itemId, {
        operation: 'getThreadAtContext',
        detail: 'Item does not exist at the specified version context',
      })
    }

    // What is not versioned does not time-travel, so a context thread skips
    // the walks registered `liveOnly`. The live thread (computeThread)
    // carries them.
    return this.buildThread(
      validated,
      resolvedFocalItem,
      itemsAtContext(context),
      { live: false },
    )
  }

  /**
   * Shared thread computation behind computeThread/computeThreadAtContext.
   * The focal item row is already resolved by the caller; every further
   * item reached by a traversal is resolved through the injected strategy.
   */
  private static async buildThread(
    validated: z.output<typeof threadRequestSchema>,
    focalItemData: ItemRow,
    resolver: ItemResolutionStrategy,
    options: { live: boolean },
  ): Promise<ThreadResponse> {
    // Get the design for the focal item
    const focalDesign = await this.getDesign(focalItemData.designId)

    // The focal item's lane: the one its type is registered in, when a
    // module package placed it, else the one its design gives it.
    const focalType = threadItemType(focalItemData.itemType)
    const focalDomain =
      focalType?.domain ??
      this.inferDomain(
        focalDesign?.designType ?? 'Engineering',
        focalItemData.itemType,
      )

    const focalNode: ThreadNode = {
      id: focalItemData.id,
      masterId: focalItemData.masterId,
      itemNumber: focalItemData.itemNumber,
      name: focalItemData.name,
      itemType: focalItemData.itemType,
      revision: focalItemData.revision,
      state: focalItemData.state,
      domain: focalDomain,
      designId: focalDesign?.id ?? null,
      designCode: focalDesign?.code ?? null,
      designName: focalDesign?.name ?? null,
      isFocalItem: true,
    }

    const requirementsNodes: Array<ThreadNode> = []
    const engineeringNodes: Array<ThreadNode> = []
    const manufacturingNodes: Array<ThreadNode> = []
    const validationNodes: Array<ThreadNode> = []
    const physicalNodes: Array<ThreadNode> = []
    const allRelationships: Array<ThreadEdge> = []
    const visitedIds = new Set<string>([focalItemData.id])

    // Add focal item to appropriate domain
    if (focalDomain === 'requirements') {
      requirementsNodes.push(focalNode)
    } else if (focalDomain === 'engineering') {
      engineeringNodes.push(focalNode)
    } else if (focalDomain === 'validation') {
      validationNodes.push(focalNode)
    } else if (focalDomain === 'physical') {
      physicalNodes.push(focalNode)
    } else {
      manufacturingNodes.push(focalNode)
    }

    // Traverse upstream (toward the source a derivation edge names)
    if (
      validated.upstreamDepth > 0 &&
      validated.domains.includes('engineering')
    ) {
      await this.traverseUpstream(
        focalItemData.id,
        validated.upstreamDepth,
        engineeringNodes,
        manufacturingNodes,
        allRelationships,
        visitedIds,
        resolver,
      )
    }

    // Traverse downstream (toward derived)
    if (
      validated.downstreamDepth > 0 &&
      validated.domains.includes('manufacturing')
    ) {
      await this.traverseDownstream(
        focalItemData.id,
        validated.downstreamDepth,
        engineeringNodes,
        manufacturingNodes,
        allRelationships,
        visitedIds,
        resolver,
      )
    }

    // Traverse BOM within the focal item's domain
    if (validated.bomDepth > 0 && focalType?.walksStructure !== false) {
      await this.traverseBom(
        focalItemData.id,
        validated.bomDepth,
        engineeringNodes,
        manufacturingNodes,
        allRelationships,
        visitedIds,
        resolver,
      )
    }

    // The lanes module packages fill, each from the focal item, in
    // registration order — the versioned lanes first, then the walks over
    // what is not versioned, on the live thread only.
    const lanes: ThreadLanes = {
      requirements: requirementsNodes,
      engineering: engineeringNodes,
      manufacturing: manufacturingNodes,
      validation: validationNodes,
      physical: physicalNodes,
    }
    const pushEdgeUnique = (edge: ThreadEdge) =>
      this.pushEdgeUnique(allRelationships, edge)
    const laneDepths: Record<ThreadDomain, number> = {
      requirements: validated.requirementsDepth,
      engineering: validated.upstreamDepth,
      manufacturing: validated.downstreamDepth,
      validation: validated.validationDepth,
      physical: validated.physicalDepth,
    }
    const focal = {
      id: focalItemData.id,
      masterId: focalItemData.masterId,
      itemType: focalItemData.itemType,
    }
    const contributors = threadLaneContributors()
    const passes = [
      contributors.filter((contributor) => !contributor.liveOnly),
      options.live
        ? contributors.filter((contributor) => contributor.liveOnly)
        : [],
    ]
    for (const contributor of passes.flat()) {
      const depth = laneDepths[contributor.domain]
      if (depth <= 0 || !validated.domains.includes(contributor.domain)) {
        continue
      }
      await contributor.walk({
        itemId: focalItemData.id,
        focal,
        depth,
        requestedDomains: validated.domains,
        lanes,
        relationships: allRelationships,
        visitedIds,
        preservesIdentity: resolver.preservesIdentity,
        fetchResolved: (itemId, itemType) =>
          this.fetchResolved(itemId, resolver, itemType),
        toNode: (item, domain) => this.toNode(item, domain),
        incomingLinks: (itemId, relationshipType) =>
          this.incomingLinks(itemId, relationshipType),
        pushEdgeUnique,
      })
    }

    // Calculate coverage metrics
    const mbomCoverage = threadCoverage('mbomCoverage', lanes, allRelationships)
    const requirementsCoverage = threadCoverage(
      'requirementsCoverage',
      lanes,
      allRelationships,
    )
    const testCoverage = threadCoverage('testCoverage', lanes, allRelationships)

    return {
      focalItem: focalNode,
      domains: {
        requirements: requirementsNodes,
        engineering: engineeringNodes,
        manufacturing: manufacturingNodes,
        validation: validationNodes,
        physical: physicalNodes,
      },
      relationships: allRelationships,
      stats: {
        totalNodes:
          requirementsNodes.length +
          engineeringNodes.length +
          manufacturingNodes.length +
          validationNodes.length +
          physicalNodes.length,
        totalRelationships: allRelationships.length,
        mbomCoverage,
        requirementsCoverage,
        testCoverage,
      },
    }
  }

  /** Fetch a design row by id (null id → null). */
  private static async getDesign(
    designId: string | null,
  ): Promise<typeof designs.$inferSelect | null> {
    if (!designId) return null

    const [design] = await db
      .select()
      .from(designs)
      .where(eq(designs.id, designId))
      .limit(1)

    return design ?? null
  }

  /**
   * Fetch a related item row (optionally constrained to an item type) and
   * resolve it through the strategy. Null when the row is missing, deleted,
   * or absent at the strategy's context.
   */
  private static async fetchResolved(
    itemId: string,
    resolver: ItemResolutionStrategy,
    itemType?: string,
  ): Promise<ItemRow | null> {
    const conditions = [eq(items.id, itemId), notDeleted()]
    if (itemType) {
      conditions.push(eq(items.itemType, itemType))
    }

    const [row] = await db
      .select()
      .from(items)
      .where(and(...conditions))
      .limit(1)

    if (!row) return null

    return resolver.resolve(row)
  }

  /**
   * Build a non-focal ThreadNode for an item; the domain is inferred from
   * the item's design unless fixed by the caller.
   */
  private static async toNode(
    item: ItemRow,
    fixedDomain?: ThreadDomain,
  ): Promise<ThreadNode> {
    const design = await this.getDesign(item.designId)
    const domain =
      fixedDomain ??
      this.inferDomain(design?.designType ?? 'Engineering', item.itemType)

    return {
      id: item.id,
      masterId: item.masterId,
      itemNumber: item.itemNumber,
      name: item.name,
      itemType: item.itemType,
      revision: item.revision,
      state: item.state,
      domain,
      designId: design?.id ?? null,
      designCode: design?.code ?? null,
      designName: design?.name ?? null,
      isFocalItem: false,
    }
  }

  /** Route a node into the engineering or manufacturing lane by domain. */
  private static pushDesignDomainNode(
    node: ThreadNode,
    engineeringNodes: Array<ThreadNode>,
    manufacturingNodes: Array<ThreadNode>,
  ): void {
    if (node.domain === 'engineering') {
      engineeringNodes.push(node)
    } else if (node.domain === 'manufacturing') {
      manufacturingNodes.push(node)
    }
  }

  /** Push an edge unless one with the same id is already recorded. */
  private static pushEdgeUnique(
    relationships: Array<ThreadEdge>,
    edge: ThreadEdge,
  ): void {
    if (!relationships.some((r) => r.id === edge.id)) {
      relationships.push(edge)
    }
  }

  /**
   * Infer the domain from design type and item type
   */
  static inferDomain(
    designType: string | null,
    itemType?: string,
  ): ThreadDomain {
    // A type a module package placed in a lane of its own
    const registered = threadItemType(itemType)
    if (registered && !registered.focalOnly) {
      return registered.domain
    }
    // The lane a module package gave the design type, else engineering
    return threadDesignTypeLane(designType) ?? 'engineering'
  }

  /**
   * Traverse upstream: toward the source of each derivation edge a module
   * package registered (`registerThreadDerivation`).
   */
  private static async traverseUpstream(
    itemId: string,
    depth: number,
    engineeringNodes: Array<ThreadNode>,
    manufacturingNodes: Array<ThreadNode>,
    relationships: Array<ThreadEdge>,
    visitedIds: Set<string>,
    resolver: ItemResolutionStrategy,
  ): Promise<void> {
    const derivations = threadDerivationTypes()
    if (depth <= 0 || derivations.length === 0) return

    // Derivation edges where this item is the target (the derived item)
    const upstreamRels = await db
      .select()
      .from(itemRelationships)
      .where(
        and(
          eq(itemRelationships.targetId, itemId),
          inArray(itemRelationships.relationshipType, [...derivations]),
        ),
      )

    for (const rel of upstreamRels) {
      if (resolver.preservesIdentity && visitedIds.has(rel.sourceId)) continue

      // Get the source item at the resolver's context
      const resolvedItem = await this.fetchResolved(rel.sourceId, resolver)
      if (!resolvedItem || visitedIds.has(resolvedItem.id)) continue

      visitedIds.add(resolvedItem.id)

      const node = await this.toNode(resolvedItem)
      this.pushDesignDomainNode(node, engineeringNodes, manufacturingNodes)

      relationships.push({
        id: rel.id,
        sourceId: resolvedItem.id,
        targetId: itemId,
        relationshipType: rel.relationshipType,
        domain: 'cross',
        quantity: rel.quantity,
        option: rel.option ?? null,
        derivationMethod: rel.derivationMethod,
      })

      // Continue traversing upstream
      await this.traverseUpstream(
        resolvedItem.id,
        depth - 1,
        engineeringNodes,
        manufacturingNodes,
        relationships,
        visitedIds,
        resolver,
      )
    }
  }

  /**
   * Traverse downstream: toward what was derived over each registered
   * derivation edge.
   */
  private static async traverseDownstream(
    itemId: string,
    depth: number,
    engineeringNodes: Array<ThreadNode>,
    manufacturingNodes: Array<ThreadNode>,
    relationships: Array<ThreadEdge>,
    visitedIds: Set<string>,
    resolver: ItemResolutionStrategy,
  ): Promise<void> {
    const derivations = threadDerivationTypes()
    if (depth <= 0 || derivations.length === 0) return

    // Derivation edges where this item is the source (the original)
    const downstreamRels = await db
      .select()
      .from(itemRelationships)
      .where(
        and(
          eq(itemRelationships.sourceId, itemId),
          inArray(itemRelationships.relationshipType, [...derivations]),
        ),
      )

    for (const rel of downstreamRels) {
      if (resolver.preservesIdentity && visitedIds.has(rel.targetId)) continue

      // Get the derived item at the resolver's context
      const resolvedItem = await this.fetchResolved(rel.targetId, resolver)
      if (!resolvedItem || visitedIds.has(resolvedItem.id)) continue

      visitedIds.add(resolvedItem.id)

      const node = await this.toNode(resolvedItem)
      this.pushDesignDomainNode(node, engineeringNodes, manufacturingNodes)

      relationships.push({
        id: rel.id,
        sourceId: itemId,
        targetId: resolvedItem.id,
        relationshipType: rel.relationshipType,
        domain: 'cross',
        quantity: rel.quantity,
        option: rel.option ?? null,
        derivationMethod: rel.derivationMethod,
      })

      // Continue traversing downstream
      await this.traverseDownstream(
        resolvedItem.id,
        depth - 1,
        engineeringNodes,
        manufacturingNodes,
        relationships,
        visitedIds,
        resolver,
      )
    }
  }

  /**
   * Traverse BOM relationships within the same domain
   */
  private static async traverseBom(
    itemId: string,
    depth: number,
    engineeringNodes: Array<ThreadNode>,
    manufacturingNodes: Array<ThreadNode>,
    relationships: Array<ThreadEdge>,
    visitedIds: Set<string>,
    resolver: ItemResolutionStrategy,
  ): Promise<void> {
    if (depth <= 0) return

    // Find BOM relationships where this item is the parent
    const bomRels = await db
      .select()
      .from(itemRelationships)
      .where(
        and(
          eq(itemRelationships.sourceId, itemId),
          eq(itemRelationships.relationshipType, 'BOM'),
        ),
      )

    for (const rel of bomRels) {
      if (resolver.preservesIdentity && visitedIds.has(rel.targetId)) continue

      // Get the child item at the resolver's context
      const resolvedItem = await this.fetchResolved(rel.targetId, resolver)
      if (!resolvedItem || visitedIds.has(resolvedItem.id)) continue

      visitedIds.add(resolvedItem.id)

      const node = await this.toNode(resolvedItem)
      this.pushDesignDomainNode(node, engineeringNodes, manufacturingNodes)

      relationships.push({
        id: rel.id,
        sourceId: itemId,
        targetId: resolvedItem.id,
        relationshipType: rel.relationshipType,
        domain: 'same',
        quantity: rel.quantity,
        option: rel.option ?? null,
        targetMakeCode: rel.targetMakeCode ?? null,
        referenceDesignator: rel.referenceDesignator ?? null,
        derivationMethod: null,
      })

      // Continue traversing BOM
      await this.traverseBom(
        resolvedItem.id,
        depth - 1,
        engineeringNodes,
        manufacturingNodes,
        relationships,
        visitedIds,
        resolver,
      )

      // Also traverse cross-domain for BOM children
      await this.traverseDownstream(
        resolvedItem.id,
        1, // Only one level for BOM children
        engineeringNodes,
        manufacturingNodes,
        relationships,
        visitedIds,
        resolver,
      )
    }
  }

  /**
   * Edges of one type pointing at `itemId`, read version-aware.
   *
   * Thin wrapper over `ItemRelationshipService.findIncomingLinks` so the walk
   * and the summary counts cannot disagree. Every edge found this way is
   * recorded against `itemId`, so a predecessor revision never becomes a
   * second node in the graph.
   */
  private static async incomingLinks(
    itemId: string,
    relationshipType: string,
  ): Promise<Array<typeof itemRelationships.$inferSelect>> {
    return (
      (
        await ItemRelationshipService.findIncomingLinks(
          [itemId],
          relationshipType,
        )
      ).get(itemId) ?? []
    )
  }

  /**
   * Get a simplified thread summary for an item
   */
  static async getThreadSummary(itemId: string): Promise<{
    hasUpstream: boolean
    hasDownstream: boolean
    hasRequirements: boolean
    hasValidation: boolean
    hasPhysical: boolean
    upstreamCount: number
    downstreamCount: number
    requirementsCount: number
    validationCount: number
    physicalCount: number
    domains: Array<ThreadDomain>
  }> {
    // Derivation edges naming this item, as the derived end and as the
    // original — none, and no query, when no module registered a derivation.
    const derivations = [...threadDerivationTypes()]
    const derivationCount = (end: 'sourceId' | 'targetId'): Promise<number> =>
      derivations.length === 0
        ? Promise.resolve(0)
        : db
            .select()
            .from(itemRelationships)
            .where(
              and(
                eq(itemRelationships[end], itemId),
                inArray(itemRelationships.relationshipType, derivations),
              ),
            )
            .then((r) => r.length)
    const upstreamCount = await derivationCount('targetId')
    const downstreamCount = await derivationCount('sourceId')

    // The lanes module packages fill, counted the way their walks read them
    const incomingLinks: ThreadLaneWalk['incomingLinks'] = (id, type) =>
      this.incomingLinks(id, type)
    const laneCounts: Partial<Record<ThreadDomain, number>> = {}
    for (const contributor of threadLaneContributors()) {
      if (!contributor.countLinks) continue
      laneCounts[contributor.domain] =
        (laneCounts[contributor.domain] ?? 0) +
        (await contributor.countLinks(itemId, incomingLinks))
    }
    const requirementsCount = laneCounts.requirements ?? 0
    const validationCount = laneCounts.validation ?? 0

    // Determine domains
    const domains: Array<ThreadDomain> = []
    if (requirementsCount > 0) {
      domains.push('requirements')
    }
    if (upstreamCount > 0) {
      domains.push('engineering')
    }
    if (downstreamCount > 0) {
      domains.push('manufacturing')
    }
    if (validationCount > 0) {
      domains.push('validation')
    }

    // Get item's own domain if not already included
    const [item] = await db
      .select({
        designId: items.designId,
        itemType: items.itemType,
        masterId: items.masterId,
      })
      .from(items)
      .where(and(eq(items.id, itemId), notDeleted()))
      .limit(1)

    const physicalCount = laneCounts.physical ?? 0
    if (physicalCount > 0) {
      domains.push('physical')
    }

    // A type a module package placed in a lane is in that lane
    const ownLane = threadItemType(item?.itemType)?.domain
    if (ownLane) {
      if (!domains.includes(ownLane)) {
        domains.push(ownLane)
      }
    } else if (item?.designId) {
      const [design] = await db
        .select({ designType: designs.designType })
        .from(designs)
        .where(eq(designs.id, item.designId))
        .limit(1)

      const itemDomain = this.inferDomain(
        design?.designType ?? 'Engineering',
        item?.itemType,
      )
      if (!domains.includes(itemDomain)) {
        domains.push(itemDomain)
      }
    }

    return {
      hasUpstream: upstreamCount > 0,
      hasDownstream: downstreamCount > 0,
      hasRequirements: requirementsCount > 0,
      hasValidation: validationCount > 0,
      hasPhysical: physicalCount > 0,
      upstreamCount,
      downstreamCount,
      requirementsCount,
      validationCount,
      physicalCount,
      domains,
    }
  }
}
