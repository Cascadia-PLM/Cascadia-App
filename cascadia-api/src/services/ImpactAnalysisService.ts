// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Cascadia PLM LLC

import { and, eq } from 'drizzle-orm'
import { z } from 'zod'
import { db } from '../db'
import { notDeleted } from '../db/filters'
import { designs, itemRelationships, items } from '../db/schema'
import { NotFoundError } from '../errors'
import { ItemRelationshipService } from '../items/services/ItemRelationshipService'
import { moduleHiddenItemIds } from '../modules/visibility'
import { EBOM_SOURCE_RELATIONSHIP } from './MbomService'
import {
  impactRelationshipTypes,
  impactRule,
  threadItemType,
} from './thread-lanes'
import { LifecycleService } from './LifecycleService'
import type { ThreadDomain } from './ThreadService'

// ============================================================================
// Types
// ============================================================================

import type {
  ChangeType,
  ImpactAnalysisRequest,
  ImpactAnalysisResult,
  ImpactDirection,
  ImpactSeverity,
  ImpactedItem,
} from '@cascadia/commons/services/types/impact-analysis'
// Wire types live in commons so the web can name them; re-exported so
// server callers keep importing them from here.
export type {
  ChangeType,
  ImpactDirection,
  ImpactSeverity,
  ImpactType,
  ImpactedItem,
  ImpactAnalysisRequest,
  ImpactAnalysisResult,
} from '@cascadia/commons/services/types/impact-analysis'

// ============================================================================
// Zod Schema for API validation
// ============================================================================

export const impactAnalysisRequestSchema = z.object({
  changeType: z.enum([
    'revision',
    'obsolescence',
    'bom_removal',
    'specification_change',
  ]),
  direction: z.enum(['upstream', 'downstream', 'both']),
  maxDepth: z.number().int().min(1).max(10).optional().default(5),
  includeDomains: z
    .array(
      z.enum(['requirements', 'engineering', 'manufacturing', 'validation']),
    )
    .optional()
    .default(['requirements', 'engineering', 'manufacturing', 'validation']),
})

export type ImpactAnalysisRequestInput = z.input<
  typeof impactAnalysisRequestSchema
>

// ============================================================================
// Internal Types
// ============================================================================

interface TraversalNode {
  itemId: string
  masterId: string
  itemNumber: string
  name: string | null
  itemType: string
  revision: string
  state: string
  designId: string | null
  designName?: string
  depth: number
  path: Array<string> // itemNumbers in order
  relationshipType: string
  domain: ThreadDomain
}

// ============================================================================
// Service Implementation
// ============================================================================

/**
 * Service for analyzing potential impact of changes to items.
 *
 * Unlike ImpactAssessmentService (ECO-focused), this service provides
 * exploratory "what if" analysis for engineers before making changes.
 */
export class ImpactAnalysisService {
  /**
   * Analyze the potential impact of a change to an item.
   *
   * @param request - Analysis parameters including item, change type, and direction
   * @returns Complete impact analysis result with impacted items and recommendations
   */
  static async analyze(
    request: ImpactAnalysisRequest,
  ): Promise<ImpactAnalysisResult> {
    const {
      itemId,
      changeType,
      direction,
      maxDepth = 5,
      includeDomains = [
        'requirements',
        'engineering',
        'manufacturing',
        'validation',
      ],
    } = request

    // Get source item
    const [sourceItem] = await db
      .select({
        id: items.id,
        masterId: items.masterId,
        itemNumber: items.itemNumber,
        name: items.name,
        itemType: items.itemType,
        revision: items.revision,
        state: items.state,
        designId: items.designId,
      })
      .from(items)
      .where(eq(items.id, itemId))
      .limit(1)

    if (!sourceItem) {
      throw new NotFoundError('Item', itemId, { operation: 'impactAnalysis' })
    }

    // Collect impacted items through traversal
    const visitedIds = new Set<string>([itemId])
    const impactedNodes: Array<TraversalNode> = []

    // Traverse based on direction
    if (direction === 'upstream' || direction === 'both') {
      await this.traverseUpstream(
        itemId,
        sourceItem.itemNumber,
        maxDepth,
        visitedIds,
        impactedNodes,
        includeDomains,
      )
    }

    if (direction === 'downstream' || direction === 'both') {
      await this.traverseDownstream(
        itemId,
        sourceItem.itemNumber,
        maxDepth,
        visitedIds,
        impactedNodes,
        includeDomains,
      )
    }

    // Also traverse cross-domain relationships
    await this.traverseCrossDomain(
      itemId,
      sourceItem.itemNumber,
      maxDepth,
      visitedIds,
      impactedNodes,
      includeDomains,
      direction,
    )

    // Items of a switched-off feature module are not reported: the deployment
    // has no screen to act on them from, and naming them here would be the
    // one read that still showed them. Pruned before the summary and the
    // recommendations, so the counts describe the list that is returned.
    const hidden = await moduleHiddenItemIds(
      impactedNodes.map((node) => node.itemId),
    )
    const reportedNodes =
      hidden.size === 0
        ? impactedNodes
        : impactedNodes.filter((node) => !hidden.has(node.itemId))

    // Convert nodes to ImpactedItem with severity and actions
    const impactedItems = await Promise.all(
      reportedNodes.map((node) =>
        this.buildImpactedItem(node, changeType, sourceItem.designId),
      ),
    )

    // Calculate summary
    const summary = this.calculateSummary(impactedItems, sourceItem.designId)

    // Generate recommendations
    const recommendations = await this.generateRecommendations(
      impactedItems,
      changeType,
      summary,
    )

    return {
      sourceItem,
      changeType,
      impactedItems,
      summary,
      recommendations,
      analyzedAt: new Date(),
    }
  }

  /**
   * Traverse upstream (where-used) relationships via BOM.
   * Finds parent assemblies that contain the item.
   */
  private static async traverseUpstream(
    itemId: string,
    sourceItemNumber: string,
    maxDepth: number,
    visitedIds: Set<string>,
    results: Array<TraversalNode>,
    includeDomains: Array<ThreadDomain>,
    currentDepth: number = 1,
    currentPath: Array<string> = [],
  ): Promise<void> {
    if (currentDepth > maxDepth) return

    // Find BOM relationships where this item is the child (target)
    const parentRels = await db
      .select({
        relId: itemRelationships.id,
        sourceId: itemRelationships.sourceId,
        relationshipType: itemRelationships.relationshipType,
      })
      .from(itemRelationships)
      .where(
        and(
          eq(itemRelationships.targetId, itemId),
          eq(itemRelationships.relationshipType, 'BOM'),
        ),
      )

    for (const rel of parentRels) {
      if (visitedIds.has(rel.sourceId)) continue

      // Get parent item details
      const [parentItem] = await db
        .select({
          id: items.id,
          masterId: items.masterId,
          itemNumber: items.itemNumber,
          name: items.name,
          itemType: items.itemType,
          revision: items.revision,
          state: items.state,
          designId: items.designId,
          isCurrent: items.isCurrent,
        })
        .from(items)
        .where(and(eq(items.id, rel.sourceId), eq(items.isCurrent, true)))
        .limit(1)

      if (!parentItem) continue

      visitedIds.add(parentItem.id)

      // Get design info
      const designName = parentItem.designId
        ? await this.getDesignName(parentItem.designId)
        : undefined

      // Determine domain
      const domain = await this.inferDomain(
        parentItem.designId,
        parentItem.itemType,
      )

      // Skip if domain not included
      if (!includeDomains.includes(domain)) continue

      const path = [
        ...currentPath,
        sourceItemNumber,
        parentItem.itemNumber,
      ].filter((p, i, arr) => arr.indexOf(p) === i)

      const node: TraversalNode = {
        itemId: parentItem.id,
        masterId: parentItem.masterId,
        itemNumber: parentItem.itemNumber,
        name: parentItem.name,
        itemType: parentItem.itemType,
        revision: parentItem.revision,
        state: parentItem.state,
        designId: parentItem.designId,
        designName,
        depth: currentDepth,
        path,
        relationshipType: 'BOM',
        domain,
      }

      results.push(node)

      // Continue traversing up
      await this.traverseUpstream(
        parentItem.id,
        sourceItemNumber,
        maxDepth,
        visitedIds,
        results,
        includeDomains,
        currentDepth + 1,
        path,
      )
    }
  }

  /**
   * Traverse downstream relationships via BOM.
   * Finds child components.
   */
  private static async traverseDownstream(
    itemId: string,
    sourceItemNumber: string,
    maxDepth: number,
    visitedIds: Set<string>,
    results: Array<TraversalNode>,
    includeDomains: Array<ThreadDomain>,
    currentDepth: number = 1,
    currentPath: Array<string> = [],
  ): Promise<void> {
    if (currentDepth > maxDepth) return

    // Find BOM relationships where this item is the parent (source)
    const childRels = await db
      .select({
        relId: itemRelationships.id,
        targetId: itemRelationships.targetId,
        relationshipType: itemRelationships.relationshipType,
      })
      .from(itemRelationships)
      .where(
        and(
          eq(itemRelationships.sourceId, itemId),
          eq(itemRelationships.relationshipType, 'BOM'),
        ),
      )

    for (const rel of childRels) {
      if (visitedIds.has(rel.targetId)) continue

      // Get child item details
      const [childItem] = await db
        .select({
          id: items.id,
          masterId: items.masterId,
          itemNumber: items.itemNumber,
          name: items.name,
          itemType: items.itemType,
          revision: items.revision,
          state: items.state,
          designId: items.designId,
          isCurrent: items.isCurrent,
        })
        .from(items)
        .where(and(eq(items.id, rel.targetId), eq(items.isCurrent, true)))
        .limit(1)

      if (!childItem) continue

      visitedIds.add(childItem.id)

      // Get design info
      const designName = childItem.designId
        ? await this.getDesignName(childItem.designId)
        : undefined

      // Determine domain
      const domain = await this.inferDomain(
        childItem.designId,
        childItem.itemType,
      )

      // Skip if domain not included
      if (!includeDomains.includes(domain)) continue

      const path = [
        ...currentPath,
        sourceItemNumber,
        childItem.itemNumber,
      ].filter((p, i, arr) => arr.indexOf(p) === i)

      const node: TraversalNode = {
        itemId: childItem.id,
        masterId: childItem.masterId,
        itemNumber: childItem.itemNumber,
        name: childItem.name,
        itemType: childItem.itemType,
        revision: childItem.revision,
        state: childItem.state,
        designId: childItem.designId,
        designName,
        depth: currentDepth,
        path,
        relationshipType: 'BOM',
        domain,
      }

      results.push(node)

      // Continue traversing down
      await this.traverseDownstream(
        childItem.id,
        sourceItemNumber,
        maxDepth,
        visitedIds,
        results,
        includeDomains,
        currentDepth + 1,
        path,
      )
    }
  }

  /**
   * Traverse cross-domain relationships: EBOM_SOURCE and the edge types
   * module packages registered.
   */
  private static async traverseCrossDomain(
    itemId: string,
    sourceItemNumber: string,
    maxDepth: number,
    visitedIds: Set<string>,
    results: Array<TraversalNode>,
    includeDomains: Array<ThreadDomain>,
    direction: ImpactDirection,
    currentDepth: number = 1,
  ): Promise<void> {
    if (currentDepth > maxDepth) return

    // The MBOM derivation, then every edge type a module package registered
    // (`registerImpactRule`).
    const crossDomainTypes = [
      EBOM_SOURCE_RELATIONSHIP,
      ...impactRelationshipTypes(),
    ]

    // The claims naming this item, and the ones it names, read through the
    // version lineage rather than by exact id: a revision moves only the
    // referring item's own side of an edge (items/version-lineage.ts), so a
    // test case that verifies a requirement goes on naming the revision a
    // release superseded, and a part a requirement is allocated to may have
    // revised since the edge was made. Upstream — who names me — is what the
    // current row inherited, without the claims a revision of the source left
    // behind; downstream — what I name — follows a stale reference to the
    // row that replaced it.
    //   EBOM_SOURCE: source = EBOM (engineering), target = MBOM (manufacturing)
    const found: Array<{ relatedItemId: string; relationshipType: string }> = []
    for (const relationshipType of crossDomainTypes) {
      if (direction !== 'downstream') {
        const incoming =
          (
            await ItemRelationshipService.findIncomingLinks(
              [itemId],
              relationshipType,
            )
          ).get(itemId) ?? []
        for (const rel of incoming) {
          found.push({ relatedItemId: rel.sourceId, relationshipType })
        }
      }
      if (direction !== 'upstream') {
        const outgoing =
          (
            await ItemRelationshipService.findOutgoingLinks(
              [itemId],
              relationshipType,
            )
          ).get(itemId) ?? []
        for (const rel of outgoing) {
          found.push({ relatedItemId: rel.targetId, relationshipType })
        }
      }
    }

    for (const rel of found) {
      const { relatedItemId } = rel
      if (visitedIds.has(relatedItemId)) continue

      // The lineage reads above answer with the row that stands for the item
      // now, so there is no `isCurrent` filter here: a working copy on the
      // analysed item's own branch is a legitimate answer.
      const [relatedItem] = await db
        .select({
          id: items.id,
          masterId: items.masterId,
          itemNumber: items.itemNumber,
          name: items.name,
          itemType: items.itemType,
          revision: items.revision,
          state: items.state,
          designId: items.designId,
          isCurrent: items.isCurrent,
        })
        .from(items)
        .where(and(eq(items.id, relatedItemId), notDeleted()))
        .limit(1)

      if (!relatedItem) continue

      visitedIds.add(relatedItem.id)

      // Get design info
      const designName = relatedItem.designId
        ? await this.getDesignName(relatedItem.designId)
        : undefined

      // Determine domain
      const domain = await this.inferDomain(
        relatedItem.designId,
        relatedItem.itemType,
      )

      // Skip if domain not included
      if (!includeDomains.includes(domain)) continue

      const node: TraversalNode = {
        itemId: relatedItem.id,
        masterId: relatedItem.masterId,
        itemNumber: relatedItem.itemNumber,
        name: relatedItem.name,
        itemType: relatedItem.itemType,
        revision: relatedItem.revision,
        state: relatedItem.state,
        designId: relatedItem.designId,
        designName,
        depth: currentDepth,
        path: [sourceItemNumber, relatedItem.itemNumber],
        relationshipType: rel.relationshipType,
        domain,
      }

      results.push(node)

      // Continue traversing cross-domain relationships
      await this.traverseCrossDomain(
        relatedItem.id,
        sourceItemNumber,
        maxDepth,
        visitedIds,
        results,
        includeDomains,
        direction,
        currentDepth + 1,
      )
    }
  }

  /**
   * Build an ImpactedItem from a traversal node.
   */
  private static async buildImpactedItem(
    node: TraversalNode,
    changeType: ChangeType,
    sourceDesignId: string | null,
  ): Promise<ImpactedItem> {
    const severity = await this.calculateSeverity(
      node,
      changeType,
      sourceDesignId,
    )
    const { reason, requiredAction } = this.generateImpactDetails(
      node,
      changeType,
      severity,
    )

    return {
      item: {
        id: node.itemId,
        masterId: node.masterId,
        itemNumber: node.itemNumber,
        name: node.name,
        itemType: node.itemType,
        revision: node.revision,
        state: node.state,
        designId: node.designId,
        designName: node.designName,
      },
      impactPath: node.path,
      impactType: node.depth === 1 ? 'direct' : 'indirect',
      domain: node.domain,
      severity,
      reason,
      requiredAction,
      depth: node.depth,
      relationshipType: node.relationshipType,
    }
  }

  /**
   * Calculate severity based on item properties and change type.
   */
  private static async calculateSeverity(
    node: TraversalNode,
    changeType: ChangeType,
    sourceDesignId: string | null,
  ): Promise<ImpactSeverity> {
    // Critical: released-lineage items, cross-design impacts
    if (
      await LifecycleService.isReleasedFamilyState(node.itemType, node.state)
    ) {
      if (changeType === 'obsolescence') return 'critical'
      if (node.designId !== sourceDesignId && sourceDesignId !== null) {
        return 'critical'
      }
      return 'high'
    }

    if (node.domain === 'manufacturing') {
      return changeType === 'obsolescence' ? 'critical' : 'high'
    }

    // High: Direct children/parents (depth=1)
    if (node.depth === 1) {
      return 'high'
    }

    // Cross-design impacts are higher severity
    if (node.designId !== sourceDesignId && sourceDesignId !== null) {
      return node.depth <= 2 ? 'high' : 'medium'
    }

    // Medium: Indirect impacts (depth 2-3)
    if (node.depth <= 3) {
      return 'medium'
    }

    // Low: distant impacts (depth 4+), items still in their initial state
    if (await LifecycleService.isInitialState(node.itemType, node.state)) {
      return 'low'
    }

    return 'low'
  }

  /**
   * Generate human-readable impact reason and suggested action.
   */
  private static generateImpactDetails(
    node: TraversalNode,
    changeType: ChangeType,
    severity: ImpactSeverity,
  ): { reason: string; requiredAction?: string } {
    // Base reason on relationship type and domain
    let reason = ''
    let requiredAction: string | undefined

    switch (node.relationshipType) {
      case 'BOM':
        if (node.depth === 1) {
          reason = `Directly ${node.domain === 'engineering' ? 'uses' : 'contains'} this item in BOM`
        } else {
          reason = `Indirectly affected through ${node.depth}-level BOM hierarchy`
        }
        if (changeType === 'obsolescence') {
          requiredAction = 'Update BOM to use replacement part'
        } else if (changeType === 'bom_removal') {
          requiredAction =
            'Verify assembly still functional without this component'
        }
        break

      case EBOM_SOURCE_RELATIONSHIP:
        reason = 'Manufacturing BOM derived from this engineering item'
        if (changeType === 'revision') {
          requiredAction = 'Update MBOM derivation to new revision'
        } else if (changeType === 'obsolescence') {
          requiredAction = 'Re-derive MBOM from replacement item'
        }
        break

      default: {
        // An edge type a module package registered describes itself.
        const rule = impactRule(node.relationshipType)
        if (rule) {
          reason = rule.reason
          requiredAction = rule.requiredAction?.[changeType]
        } else {
          reason = `Related through ${node.relationshipType} relationship`
        }
      }
    }

    // Add severity-specific context
    if (severity === 'critical') {
      reason += ` [${node.state}${node.designId ? ', cross-design' : ''}]`
    }

    return { reason, requiredAction }
  }

  /**
   * Calculate summary statistics.
   */
  private static calculateSummary(
    impactedItems: Array<ImpactedItem>,
    sourceDesignId: string | null,
  ): ImpactAnalysisResult['summary'] {
    const byDomain: Record<ThreadDomain, number> = {
      requirements: 0,
      engineering: 0,
      manufacturing: 0,
      validation: 0,
      physical: 0,
    }

    const bySeverity: Record<ImpactSeverity, number> = {
      critical: 0,
      high: 0,
      medium: 0,
      low: 0,
    }

    let crossDesignCount = 0

    for (const item of impactedItems) {
      byDomain[item.domain]++
      bySeverity[item.severity]++

      if (
        sourceDesignId &&
        item.item.designId &&
        item.item.designId !== sourceDesignId
      ) {
        crossDesignCount++
      }
    }

    return {
      totalImpacted: impactedItems.length,
      byDomain,
      bySeverity,
      crossDesignCount,
    }
  }

  /**
   * Generate actionable recommendations.
   */
  private static async generateRecommendations(
    impactedItems: Array<ImpactedItem>,
    changeType: ChangeType,
    summary: ImpactAnalysisResult['summary'],
  ): Promise<Array<string>> {
    const recommendations: Array<string> = []

    // Cross-design warning
    if (summary.crossDesignCount > 0) {
      recommendations.push(
        `Coordinate with ${summary.crossDesignCount} other design team(s) before proceeding`,
      )
    }

    // Critical items warning
    if (summary.bySeverity.critical > 0) {
      recommendations.push(
        `Review ${summary.bySeverity.critical} critical impact(s) with stakeholders before making changes`,
      )
    }

    // Manufacturing impact
    if (summary.byDomain.manufacturing > 0) {
      if (changeType === 'obsolescence') {
        recommendations.push(
          'Update MBOM mappings to use replacement parts before release',
        )
      } else {
        recommendations.push(
          `Verify ${summary.byDomain.manufacturing} manufacturing item(s) will be updated automatically`,
        )
      }
    }

    // Requirements impact
    if (summary.byDomain.requirements > 0) {
      recommendations.push(
        `Re-verify ${summary.byDomain.requirements} requirement(s) after change implementation`,
      )
    }

    // Validation impact
    if (summary.byDomain.validation > 0) {
      recommendations.push(
        `Re-run ${summary.byDomain.validation} test case(s) to validate changes`,
      )
    }

    // High-volume changes
    if (summary.totalImpacted > 20) {
      recommendations.push(
        'Consider phased rollout due to high number of impacted items',
      )
    }

    // Change-type specific recommendations
    if (changeType === 'obsolescence') {
      const releasedFlags = await Promise.all(
        impactedItems.map((item) =>
          LifecycleService.isReleasedFamilyState(
            item.item.itemType,
            item.item.state,
          ),
        ),
      )
      const released = impactedItems.filter((_, i) => releasedFlags[i])
      if (released.length > 0) {
        recommendations.push(
          `Ensure replacement items are defined for ${released.length} released item(s)`,
        )
      }
    }

    if (changeType === 'bom_removal') {
      const assemblies = impactedItems.filter(
        (item) => item.relationshipType === 'BOM' && item.depth === 1,
      )
      if (assemblies.length > 0) {
        recommendations.push(
          `Verify ${assemblies.length} parent assembly(-ies) will function without this component`,
        )
      }
    }

    // If no specific recommendations, add a general one
    if (recommendations.length === 0) {
      recommendations.push('No critical issues detected - proceed with caution')
    }

    return recommendations
  }

  /**
   * Get design name by ID.
   */
  private static async getDesignName(
    designId: string,
  ): Promise<string | undefined> {
    const [design] = await db
      .select({ name: designs.name })
      .from(designs)
      .where(eq(designs.id, designId))
      .limit(1)

    return design?.name
  }

  /**
   * Infer thread domain from design type and item type.
   */
  private static async inferDomain(
    designId: string | null,
    itemType: string,
  ): Promise<ThreadDomain> {
    // A type a module package placed in a lane of its own
    const registered = threadItemType(itemType)
    if (registered) return registered.domain

    if (!designId) {
      return 'engineering'
    }

    // Check design type
    const [design] = await db
      .select({ designType: designs.designType })
      .from(designs)
      .where(eq(designs.id, designId))
      .limit(1)

    if (design?.designType === 'Manufacturing') {
      return 'manufacturing'
    }

    return 'engineering'
  }
}
