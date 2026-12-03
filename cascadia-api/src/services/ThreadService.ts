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
import { and, eq, inArray, or } from 'drizzle-orm'
import { z } from 'zod'
import { db } from '../db'
import { notDeleted } from '../db/filters'
import {
  designs,
  itemRelationships,
  items,
  physicalParts,
  workOrders,
} from '../db/schema'
import { NotFoundError } from '../errors'
import { ItemRelationshipService } from '../items/services/ItemRelationshipService'
import { EBOM_SOURCE_RELATIONSHIP } from './MbomService'
import { ThreadCacheService } from './ThreadCacheService'
import {
  physicalReachHandlersOf,
  threadCoverage,
  threadItemType,
  threadLaneContributors,
} from './thread-lanes'
import { VersionResolver } from './VersionResolver'
import {
  RELATIONSHIP_CONSUMES,
  RELATIONSHIP_PRODUCES,
} from './WorkOrderMaterialService'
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
 * Synthetic thread edge types (derived from columns, not stored edges):
 * INSTANCE_OF links a PhysicalPart to the Part lineage it instantiates;
 * BUILDS links a WorkOrder to the exact part version it builds.
 */
export const INSTANCE_OF_RELATIONSHIP = 'INSTANCE_OF'
export const BUILDS_RELATIONSHIP = 'BUILDS'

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
  /** WO↔PhysicalPart hops beyond the focal item's first physical ring */
  physicalDepth: z.number().int().min(0).max(10).optional().default(4),
})

export type ThreadRequest = z.input<typeof threadRequestSchema>

/**
 * Shared state for one physical-domain walk (WO ↔ PhysicalPart web).
 */
interface PhysicalWalkContext {
  focalId: string
  focalMasterId: string
  physicalNodes: Array<ThreadNode>
  engineeringNodes: Array<ThreadNode>
  manufacturingNodes: Array<ThreadNode>
  relationships: Array<ThreadEdge>
  visitedIds: Set<string>
  /** Instances reached in this walk, for evidence collection */
  physicalPartIds: Set<string>
}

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
 * At-context strategy. Design-less rows (WorkOrder, PhysicalPart) pass
 * through unchanged — they are non-versioned.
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
      includePhysical: true,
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

    // Physical reality does not time-travel: WOs and physical parts are
    // non-versioned, so a context thread has no physical lane. The live
    // thread (computeThread) carries it.
    return this.buildThread(
      validated,
      resolvedFocalItem,
      itemsAtContext(context),
      { includePhysical: false },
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
    options: { includePhysical: boolean },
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

    // Traverse upstream (toward source)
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

    // The lanes module packages fill — requirements, validation — each from
    // the focal item, in registration order.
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
    for (const contributor of threadLaneContributors()) {
      const depth = laneDepths[contributor.domain]
      if (depth <= 0 || !validated.domains.includes(contributor.domain)) {
        continue
      }
      await contributor.walk({
        itemId: focalItemData.id,
        depth,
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

    // Traverse the physical domain (Consumes/Produces edges) — live only
    if (
      options.includePhysical &&
      validated.physicalDepth > 0 &&
      validated.domains.includes('physical')
    ) {
      await this.traversePhysical(
        {
          id: focalItemData.id,
          masterId: focalItemData.masterId,
          itemType: focalItemData.itemType,
        },
        validated.physicalDepth,
        validated.domains,
        lanes,
        allRelationships,
        visitedIds,
      )
    }

    // Calculate coverage metrics
    const mbomCoverage = this.calculateMbomCoverage(
      engineeringNodes,
      manufacturingNodes,
      allRelationships,
    )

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
    // Design-less operational items belong to the physical domain
    if (itemType === 'WorkOrder' || itemType === 'PhysicalPart') {
      return 'physical'
    }
    if (designType === 'Manufacturing') {
      return 'manufacturing'
    }
    // Engineering, design, or any other type is considered engineering
    return 'engineering'
  }

  /**
   * Traverse upstream (toward EBOM source from MBOM)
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
    if (depth <= 0) return

    // Find EBOM_SOURCE relationships where this item is the target (MBOM item)
    const upstreamRels = await db
      .select()
      .from(itemRelationships)
      .where(
        and(
          eq(itemRelationships.targetId, itemId),
          eq(itemRelationships.relationshipType, EBOM_SOURCE_RELATIONSHIP),
        ),
      )

    for (const rel of upstreamRels) {
      if (resolver.preservesIdentity && visitedIds.has(rel.sourceId)) continue

      // Get the source item (EBOM item) at the resolver's context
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
   * Traverse downstream (toward MBOM derived from EBOM)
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
    if (depth <= 0) return

    // Find EBOM_SOURCE relationships where this item is the source (EBOM item)
    const downstreamRels = await db
      .select()
      .from(itemRelationships)
      .where(
        and(
          eq(itemRelationships.sourceId, itemId),
          eq(itemRelationships.relationshipType, EBOM_SOURCE_RELATIONSHIP),
        ),
      )

    for (const rel of downstreamRels) {
      if (resolver.preservesIdentity && visitedIds.has(rel.targetId)) continue

      // Get the target item (MBOM item) at the resolver's context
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
   * Calculate the MBOM coverage percentage
   * (% of engineering items that have a corresponding manufacturing item)
   */
  private static calculateMbomCoverage(
    engineeringNodes: Array<ThreadNode>,
    _manufacturingNodes: Array<ThreadNode>,
    relationships: Array<ThreadEdge>,
  ): number {
    if (engineeringNodes.length === 0) return 0

    // Find engineering items that have EBOM_SOURCE relationships
    const engineeringIdsWithMbom = new Set<string>()

    for (const rel of relationships) {
      if (rel.relationshipType === EBOM_SOURCE_RELATIONSHIP) {
        engineeringIdsWithMbom.add(rel.sourceId)
      }
    }

    const coverage =
      (engineeringIdsWithMbom.size / engineeringNodes.length) * 100
    return Math.round(coverage * 10) / 10 // Round to 1 decimal place
  }

  /**
   * Traverse the physical domain (live thread only — physical reality does
   * not time-travel, so context threads skip it).
   *
   * From a Part focal item: Consumes edges targeting any version row of its
   * lineage (bulk consumption, re-pointed to the focal node so the edge
   * lands on the lineage's representative in this graph) and the lineage's
   * PhysicalParts (linked with synthetic INSTANCE_OF edges), then each
   * instance's producing/consuming work orders. From a WorkOrder or
   * PhysicalPart focal item: both directions, plus a bridge node into the
   * design domains (the built part / the instantiated part version).
   * What a module package keeps on the reached instances follows on from
   * here (`registerPhysicalReach`) — the customer's requirement → lot walk.
   *
   * Depth counts WO↔PhysicalPart hops beyond the focal item's first ring.
   */
  private static async traversePhysical(
    focal: { id: string; masterId: string; itemType: string },
    depth: number,
    requestedDomains: ReadonlyArray<ThreadDomain>,
    lanes: ThreadLanes,
    relationships: Array<ThreadEdge>,
    visitedIds: Set<string>,
  ): Promise<void> {
    const ctx: PhysicalWalkContext = {
      focalId: focal.id,
      focalMasterId: focal.masterId,
      physicalNodes: lanes.physical,
      engineeringNodes: lanes.engineering,
      manufacturingNodes: lanes.manufacturing,
      relationships,
      visitedIds,
      physicalPartIds: new Set(),
    }

    if (focal.itemType === 'WorkOrder') {
      await this.addBuiltPartBridge(focal.id, ctx)
      await this.walkWorkOrder(focal.id, depth, ctx)
    } else if (focal.itemType === 'PhysicalPart') {
      ctx.physicalPartIds.add(focal.id)
      await this.addInstancePartBridge(focal.id, ctx)
      await this.walkPhysicalPart(focal.id, depth, ctx)
    } else {
      // Versioned focal item (Part et al.): find its physical footprint.
      const versionRows = await db
        .select({ id: items.id })
        .from(items)
        .where(and(eq(items.masterId, focal.masterId), notDeleted()))
      const versionIds = versionRows.map((v) => v.id)

      // Bulk consumption pins exact part version rows as edge targets.
      if (versionIds.length > 0) {
        const bulkEdges = await db
          .select()
          .from(itemRelationships)
          .where(
            and(
              inArray(itemRelationships.targetId, versionIds),
              eq(itemRelationships.relationshipType, RELATIONSHIP_CONSUMES),
            ),
          )
        for (const rel of bulkEdges) {
          const added = await this.addPhysicalNode(rel.sourceId, ctx)
          this.pushEdge(ctx, {
            id: rel.id,
            sourceId: rel.sourceId,
            targetId: focal.id,
            relationshipType: rel.relationshipType,
            domain: 'cross',
            quantity: rel.quantity,
            option: rel.option ?? null,
            derivationMethod: null,
          })
          if (added) await this.walkWorkOrder(rel.sourceId, depth, ctx)
        }
      }

      // The lineage's physical instances (units and lots)
      const instances = await db
        .select({ itemId: physicalParts.itemId })
        .from(physicalParts)
        .innerJoin(items, eq(items.id, physicalParts.itemId))
        .where(
          and(eq(physicalParts.partMasterId, focal.masterId), notDeleted()),
        )
      for (const instance of instances) {
        const added = await this.addPhysicalNode(instance.itemId, ctx)
        this.pushEdge(ctx, {
          id: `instance-${instance.itemId}-${focal.id}`,
          sourceId: instance.itemId,
          targetId: focal.id,
          relationshipType: INSTANCE_OF_RELATIONSHIP,
          domain: 'cross',
          quantity: null,
          derivationMethod: null,
        })
        if (added) await this.walkPhysicalPart(instance.itemId, depth, ctx)
      }
    }

    // What a module package keeps on the reached instances — qualification
    // evidence, say.
    if (ctx.physicalPartIds.size > 0) {
      for (const handler of physicalReachHandlersOf()) {
        await handler({
          physicalPartIds: ctx.physicalPartIds,
          requestedDomains,
          lanes,
          visitedIds,
          toNode: (item, domain) => this.toNode(item, domain),
          pushEdgeUnique: (edge) => this.pushEdge(ctx, edge),
        })
      }
    }
  }

  /** Everything a work order consumed and produced, recursing outward. */
  private static async walkWorkOrder(
    workOrderId: string,
    depth: number,
    ctx: PhysicalWalkContext,
  ): Promise<void> {
    if (depth <= 0) return

    const materialEdges = await db
      .select()
      .from(itemRelationships)
      .where(
        and(
          eq(itemRelationships.sourceId, workOrderId),
          inArray(itemRelationships.relationshipType, [
            RELATIONSHIP_CONSUMES,
            RELATIONSHIP_PRODUCES,
          ]),
        ),
      )

    for (const rel of materialEdges) {
      if (ctx.relationships.some((r) => r.id === rel.id)) continue

      const [target] = await db
        .select()
        .from(items)
        .where(and(eq(items.id, rel.targetId), notDeleted()))
        .limit(1)
      if (!target) continue

      if (target.itemType === 'PhysicalPart') {
        const added = await this.addPhysicalNode(target.id, ctx)
        this.pushEdge(ctx, {
          id: rel.id,
          sourceId: workOrderId,
          targetId: target.id,
          relationshipType: rel.relationshipType,
          domain: 'same',
          quantity: rel.quantity,
          option: rel.option ?? null,
          derivationMethod: null,
        })
        if (added) await this.walkPhysicalPart(target.id, depth - 1, ctx)
      } else {
        // Bulk line: the target is a pinned part version row. Targets in
        // the focal lineage map onto the focal node; others enter their
        // design domain as pinned-version nodes.
        const isFocalLineage = target.masterId === ctx.focalMasterId
        if (!isFocalLineage) {
          await this.addDesignNode(target, ctx)
        }
        this.pushEdge(ctx, {
          id: rel.id,
          sourceId: workOrderId,
          targetId: isFocalLineage ? ctx.focalId : target.id,
          relationshipType: rel.relationshipType,
          domain: 'cross',
          quantity: rel.quantity,
          option: rel.option ?? null,
          derivationMethod: null,
        })
      }
    }
  }

  /** Producing and consuming work orders of a physical instance. */
  private static async walkPhysicalPart(
    physicalPartId: string,
    depth: number,
    ctx: PhysicalWalkContext,
  ): Promise<void> {
    if (depth <= 0) return

    const woEdges = await db
      .select()
      .from(itemRelationships)
      .where(
        and(
          eq(itemRelationships.targetId, physicalPartId),
          inArray(itemRelationships.relationshipType, [
            RELATIONSHIP_CONSUMES,
            RELATIONSHIP_PRODUCES,
          ]),
        ),
      )

    for (const rel of woEdges) {
      const alreadyRecorded = ctx.relationships.some((r) => r.id === rel.id)
      const added = await this.addPhysicalNode(rel.sourceId, ctx)
      if (!alreadyRecorded) {
        this.pushEdge(ctx, {
          id: rel.id,
          sourceId: rel.sourceId,
          targetId: physicalPartId,
          relationshipType: rel.relationshipType,
          domain: 'same',
          quantity: rel.quantity,
          option: rel.option ?? null,
          derivationMethod: null,
        })
      }
      if (added) await this.walkWorkOrder(rel.sourceId, depth - 1, ctx)
    }
  }

  /**
   * Add a WorkOrder/PhysicalPart node to the physical lane.
   * Returns true when the node is new (caller may recurse from it).
   */
  private static async addPhysicalNode(
    itemId: string,
    ctx: PhysicalWalkContext,
  ): Promise<boolean> {
    const [item] = await db
      .select()
      .from(items)
      .where(and(eq(items.id, itemId), notDeleted()))
      .limit(1)
    if (!item) return false
    if (item.itemType !== 'WorkOrder' && item.itemType !== 'PhysicalPart') {
      return false
    }
    // Track instances for evidence collection even when already visited
    // (the focal instance is pre-visited but still carries evidence).
    if (item.itemType === 'PhysicalPart') ctx.physicalPartIds.add(item.id)

    if (ctx.visitedIds.has(item.id)) return false
    ctx.visitedIds.add(item.id)

    ctx.physicalNodes.push({
      id: item.id,
      masterId: item.masterId,
      itemNumber: item.itemNumber,
      name: item.name,
      itemType: item.itemType,
      revision: item.revision,
      state: item.state,
      domain: 'physical',
      designId: null,
      designCode: null,
      designName: null,
      isFocalItem: false,
    })
    return true
  }

  /** Add a pinned part version row to its design domain (bulk consumption). */
  private static async addDesignNode(
    item: typeof items.$inferSelect,
    ctx: PhysicalWalkContext,
  ): Promise<void> {
    if (ctx.visitedIds.has(item.id)) return
    ctx.visitedIds.add(item.id)

    const node = await this.toNode(item)
    this.pushDesignDomainNode(
      node,
      ctx.engineeringNodes,
      ctx.manufacturingNodes,
    )
  }

  /** WorkOrder focal: bridge to the exact part version it builds. */
  private static async addBuiltPartBridge(
    workOrderId: string,
    ctx: PhysicalWalkContext,
  ): Promise<void> {
    const [wo] = await db
      .select({ partId: workOrders.partId })
      .from(workOrders)
      .where(eq(workOrders.itemId, workOrderId))
      .limit(1)
    if (!wo?.partId) return

    const [part] = await db
      .select()
      .from(items)
      .where(and(eq(items.id, wo.partId), notDeleted()))
      .limit(1)
    if (!part) return

    await this.addDesignNode(part, ctx)
    this.pushEdge(ctx, {
      id: `builds-${workOrderId}-${part.id}`,
      sourceId: workOrderId,
      targetId: part.id,
      relationshipType: BUILDS_RELATIONSHIP,
      domain: 'cross',
      quantity: null,
      derivationMethod: null,
    })
  }

  /** PhysicalPart focal: bridge to the part version it instantiates. */
  private static async addInstancePartBridge(
    physicalPartId: string,
    ctx: PhysicalWalkContext,
  ): Promise<void> {
    const [pp] = await db
      .select({
        partMasterId: physicalParts.partMasterId,
        asBuiltItemId: physicalParts.asBuiltItemId,
      })
      .from(physicalParts)
      .where(eq(physicalParts.itemId, physicalPartId))
      .limit(1)
    if (!pp) return

    // Prefer the as-built pin (exact version); fall back to the lineage's
    // current version for registered-not-yet-produced instances.
    const [part] = pp.asBuiltItemId
      ? await db
          .select()
          .from(items)
          .where(and(eq(items.id, pp.asBuiltItemId), notDeleted()))
          .limit(1)
      : await db
          .select()
          .from(items)
          .where(
            and(
              eq(items.masterId, pp.partMasterId),
              eq(items.itemType, 'Part'),
              eq(items.isCurrent, true),
              notDeleted(),
            ),
          )
          .limit(1)
    if (!part) return

    await this.addDesignNode(part, ctx)
    this.pushEdge(ctx, {
      id: `instance-${physicalPartId}-${part.id}`,
      sourceId: physicalPartId,
      targetId: part.id,
      relationshipType: INSTANCE_OF_RELATIONSHIP,
      domain: 'cross',
      quantity: null,
      derivationMethod: null,
    })
  }

  /** Push an edge unless one with the same id is already recorded. */
  private static pushEdge(ctx: PhysicalWalkContext, edge: ThreadEdge): void {
    this.pushEdgeUnique(ctx.relationships, edge)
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
    // Count upstream relationships
    const upstreamCount = await db
      .select()
      .from(itemRelationships)
      .where(
        and(
          eq(itemRelationships.targetId, itemId),
          eq(itemRelationships.relationshipType, EBOM_SOURCE_RELATIONSHIP),
        ),
      )
      .then((r) => r.length)

    // Count downstream relationships
    const downstreamCount = await db
      .select()
      .from(itemRelationships)
      .where(
        and(
          eq(itemRelationships.sourceId, itemId),
          eq(itemRelationships.relationshipType, EBOM_SOURCE_RELATIONSHIP),
        ),
      )
      .then((r) => r.length)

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

    // Physical relationships: Consumes/Produces edges touching this item,
    // plus — for versioned items — instances of its lineage.
    const physicalEdgeCount = await db
      .select()
      .from(itemRelationships)
      .where(
        and(
          or(
            eq(itemRelationships.sourceId, itemId),
            eq(itemRelationships.targetId, itemId),
          ),
          inArray(itemRelationships.relationshipType, [
            RELATIONSHIP_CONSUMES,
            RELATIONSHIP_PRODUCES,
          ]),
        ),
      )
      .then((r) => r.length)
    const instanceCount =
      item && item.itemType !== 'WorkOrder' && item.itemType !== 'PhysicalPart'
        ? await db
            .select({ itemId: physicalParts.itemId })
            .from(physicalParts)
            .where(eq(physicalParts.partMasterId, item.masterId))
            .then((r) => r.length)
        : 0
    const physicalCount = physicalEdgeCount + instanceCount
    if (physicalCount > 0) {
      domains.push('physical')
    }

    // A type a module package placed in a lane is in that lane
    const ownLane = threadItemType(item?.itemType)?.domain
    if (ownLane) {
      if (!domains.includes(ownLane)) {
        domains.push(ownLane)
      }
    } else if (
      item?.itemType === 'WorkOrder' ||
      item?.itemType === 'PhysicalPart'
    ) {
      if (!domains.includes('physical')) {
        domains.push('physical')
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
