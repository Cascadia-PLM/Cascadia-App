// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Cascadia PLM LLC

/**
 * Item relationship graph — the walk behind GET /items/:id/graph.
 *
 * Extracted from the route file (GRAPH-2) and restructured from a per-node
 * queue into per-depth-level frontiers: every query the old walk ran once per
 * node — the item row, its lineage, its relationships, pinned incoming edges,
 * usage lookups, the physical-domain bridges, attached files — now runs once
 * per *level* over the whole frontier, so a walk's query count is O(depth),
 * not O(nodes).
 *
 * The output contract is unchanged and deliberately frozen: node and edge
 * construction, the canonical-node dedup across revisions (first seen wins,
 * in frontier order), the edge remap second pass, and level assignment all
 * work exactly as the route-resident walk did. Batched rows are sorted by id
 * before grouping so repeated walks of the same graph produce identical
 * output — the old per-node queries had no ORDER BY, which left edge and
 * enqueue order to the heap.
 */

import { and, eq, inArray, isNull, ne, or } from 'drizzle-orm'
import { referenceDesignatorKey } from '@cascadia/commons/types/bom'
import { optionConditionKey } from '@cascadia/commons/types/variants'
import { UsageService } from './UsageService'
import {
  graphDerivedEdgeLabel,
  graphEdgeSources,
  isGraphPinnedSourceEdgeType,
} from './graph-contributions'
import type { GraphDerivedEdge } from './graph-contributions'
import type { OptionCondition } from '@cascadia/commons/types/variants'
import { db } from '@/db'
import { itemRelationships, items, vaultFiles } from '@/db/schema'
import { notDeleted } from '@/db/filters'
import { designs } from '@/db/schema/designs'

export interface GraphNode {
  id: string
  type: 'itemNode'
  data: {
    itemId: string
    itemNumber: string
    revision: string
    itemType: string
    name: string
    state: string
    level: number // 0 = center, 1 = direct relation, 2 = second-level relation
    // Definition/Usage pattern fields
    isDefinition: boolean
    isUsage: boolean
    usageCount?: number // For definitions: how many usages reference this
    definitionItemNumber?: string // For usages: the item number of the definition
    isCrossDesign?: boolean // True if item is in a different design than the center item
    designCodes?: Array<string> // Design code(s) for cross-design items
  }
  position: { x: number; y: number }
}

// Vault files attached to an item, rendered as leaf nodes hanging below it.
// Files are not items: they never enter the relationship walk and carry no
// expand state — the client renders them with a dedicated component.
export interface FileGraphNode {
  id: string // vault file id
  type: 'fileNode'
  data: {
    fileId: string
    fileName: string
    fileSize: number
    mimeType: string
    fileCategory: string | null
    isPrimaryModel: boolean
    fileVersion: number
    level: number
  }
  position: { x: number; y: number }
}

export interface GraphEdge {
  id: string
  source: string
  target: string
  label?: string
  data: {
    relationshipType: string
    quantity?: string | null
    referenceDesignator?: string | null
    findNumber?: number | null
    option?: OptionCondition | null // Product variants: condition on a BOM line
    targetMakeCode?: string | null
    isUsageRelationship?: boolean // True for usageOf edges
    isPhysicalRelationship?: boolean // True for an edge a module derived from a column
    isFileRelationship?: boolean // True for derived ATTACHED_FILE edges
  }
}

export interface GraphData {
  nodes: Array<GraphNode | FileGraphNode>
  edges: Array<GraphEdge>
}

export interface ItemGraphOptions {
  depth: number
  direction: 'all' | 'outgoing' | 'incoming'
  /** Empty array = no type filter. */
  relationshipTypes: Array<string>
  includeUsages: boolean
  includeFiles: boolean
  /** Branch context for file visibility only. */
  fileBranchId?: string
  /**
   * The caller's reachable designs: null is unrestricted; a Set reaches only
   * those designs, and an empty Set reaches none. Conflating null with the
   * empty set would invert the whole check — resolve it with
   * `AccessControlService.getAccessibleDesignIds` and pass it verbatim.
   */
  designScope: Set<string> | null
  /** The center item's design, for cross-design flagging. */
  centerDesignId: string | null
}

/**
 * Synthetic attachment edge from an item to a vault file it carries
 * (vault_files.itemId is a column, not a stored relationship). Emitted
 * top-down — item → file — so files hang below their owner and expanding
 * an item downstream reveals them. Opt-in via ?includeFiles=true.
 */
const GRAPH_ATTACHED_FILE = 'ATTACHED_FILE'

/**
 * Display labels for core's own derived edges (arrow reads source → target).
 * A module's derived edge types carry theirs on the edge source they
 * registered (`graph-contributions`).
 */
const SYNTHETIC_EDGE_LABELS: Record<string, string> = {
  [GRAPH_ATTACHED_FILE]: 'file',
}

function syntheticEdgeLabel(relationshipType: string): string | undefined {
  return (
    SYNTHETIC_EDGE_LABELS[relationshipType] ??
    graphDerivedEdgeLabel(relationshipType)
  )
}

/** The base-table projection the walk reads — no type-specific enrichment. */
interface WalkItem {
  id: string
  masterId: string | null
  designId: string | null
  itemNumber: string | null
  revision: string
  itemType: string
  name: string | null
  state: string | null
  usageOf: string | null
}

interface CollectedRelationship {
  sourceId: string
  targetId: string
  relationshipType: string
  quantity: string | null
  referenceDesignator: string | null
  option?: OptionCondition | null
  targetMakeCode?: string | null
  findNumber: number | null
  isUsageRelationship?: boolean
  isPhysicalRelationship?: boolean
}

/** Stable in-code ordering for batched rows (queries carry no ORDER BY). */
function byId<T extends { id: string }>(a: T, b: T): number {
  return a.id < b.id ? -1 : a.id > b.id ? 1 : 0
}

export class GraphService {
  /**
   * Walk the relationship neighbourhood of `rootId` and return the graph the
   * client renders — `{ nodes, edges }`, un-enveloped by design.
   *
   * Access decisions stay with the caller: the route gates the center item
   * and resolves `designScope`; the walk only prunes with it. Skipping an
   * unreachable item before it enters the key maps is what also drops its
   * edges — the second pass adds an edge only when both endpoints resolved
   * to a node.
   */
  static async buildItemGraph(
    rootId: string,
    opts: ItemGraphOptions,
  ): Promise<GraphData> {
    const {
      depth,
      direction,
      relationshipTypes,
      includeUsages,
      includeFiles,
      fileBranchId,
      designScope,
      centerDesignId,
    } = opts

    const typeAllowed = (relationshipType: string) =>
      relationshipTypes.length === 0 ||
      relationshipTypes.includes(relationshipType)

    const graphData: GraphData = { nodes: [], edges: [] }

    // Track visited items by itemNumber+designId to deduplicate revisions
    // but keep usages and definitions as separate nodes (they may share
    // itemNumber). Map (itemNumber + designId) -> canonical node ID.
    const visitedItemKeys = new Map<string, string>()
    // Cache itemId -> composite key for edge remapping
    const itemIdToKey = new Map<string, string>()
    // Cache itemId -> designId for cross-design detection
    const itemIdToDesignId = new Map<string, string | null>()
    // Also track raw item IDs we've processed to avoid reprocessing
    const processedItemIds = new Set<string>()
    // Collect all relationships for edge creation after nodes are processed
    const collectedRelationships: Array<CollectedRelationship> = []

    let frontier: Array<{ itemId: string; level: number }> = [
      { itemId: rootId, level: 0 },
    ]

    while (frontier.length > 0) {
      const level = frontier[0]!.level
      if (level > depth) break

      // Dedup the frontier in first-enqueued order — the same order the old
      // queue would have shifted them, which is what "first seen wins" keys
      // canonical-node selection to.
      const ids: Array<string> = []
      for (const entry of frontier) {
        if (!processedItemIds.has(entry.itemId)) {
          processedItemIds.add(entry.itemId)
          ids.push(entry.itemId)
        }
      }
      const nextFrontier: Array<{ itemId: string; level: number }> = []
      if (ids.length === 0) break

      // ---- Level batch: the item rows (base columns only) ----
      const rows = await db
        .select({
          id: items.id,
          masterId: items.masterId,
          designId: items.designId,
          itemNumber: items.itemNumber,
          revision: items.revision,
          itemType: items.itemType,
          name: items.name,
          state: items.state,
          usageOf: items.usageOf,
        })
        .from(items)
        .where(and(inArray(items.id, ids), notDeleted()))
      const rowById = new Map<string, WalkItem>(rows.map((r) => [r.id, r]))

      // Reachability pass, in frontier order. Out of the caller's reach:
      // drop it before it reaches itemIdToKey. A design-less item stays,
      // matching every other read, which gates only on a design the item
      // actually has.
      const levelItems: Array<WalkItem> = []
      for (const id of ids) {
        const row = rowById.get(id)
        if (!row) continue
        if (designScope && row.designId && !designScope.has(row.designId)) {
          continue
        }
        levelItems.push(row)
      }
      if (levelItems.length === 0) {
        frontier = nextFrontier
        continue
      }

      // Canonical-node resolution, in frontier order, before the dependent
      // batches — usage counts and files are fetched only for canonical rows.
      const canonicalIds = new Set<string>()
      for (const item of levelItems) {
        const compositeKey = `${item.itemNumber ?? ''}::${item.designId ?? 'no-design'}`
        itemIdToKey.set(item.id, compositeKey)
        itemIdToDesignId.set(item.id, item.designId)
        if (!visitedItemKeys.has(compositeKey)) {
          visitedItemKeys.set(compositeKey, item.id)
          canonicalIds.add(item.id)
        }
      }

      const levelIds = levelItems.map((i) => i.id)

      // ---- Level batch: every row of each item's lineage ----
      // A stored edge names one item *version*, and the row rendered here is
      // often not the one it names, so both the relationship walk and the
      // physical bridge need to know which other rows stand for the same item.
      const masterIds = [
        ...new Set(
          levelItems
            .map((i) => i.masterId)
            .filter((m): m is string => m !== null),
        ),
      ]
      const lineageRows =
        masterIds.length > 0
          ? await db
              .select({ id: items.id, masterId: items.masterId })
              .from(items)
              .where(and(inArray(items.masterId, masterIds), notDeleted()))
          : []
      lineageRows.sort(byId)
      const lineageByMaster = new Map<string, Array<string>>()
      for (const row of lineageRows) {
        if (!row.masterId) continue
        const list = lineageByMaster.get(row.masterId) ?? []
        list.push(row.id)
        lineageByMaster.set(row.masterId, list)
      }
      const lineageIdsOf = (item: WalkItem): Array<string> =>
        item.masterId ? (lineageByMaster.get(item.masterId) ?? []) : []
      const otherVersionIdsOf = (item: WalkItem): Array<string> =>
        lineageIdsOf(item).filter((id) => id !== item.id)

      // Which lineage row belongs to which frontier item, for regrouping the
      // pinned-incoming rows below.
      const otherVersionOwner = new Map<string, Array<string>>()
      for (const item of levelItems) {
        for (const versionId of otherVersionIdsOf(item)) {
          const owners = otherVersionOwner.get(versionId) ?? []
          owners.push(item.id)
          otherVersionOwner.set(versionId, owners)
        }
      }
      const allOtherVersionIds = [...otherVersionOwner.keys()]

      // ---- Level batch: stored relationships — direct and lineage-pinned
      // in one query, split in code ----
      const directConditions = []
      if (direction === 'outgoing') {
        directConditions.push(inArray(itemRelationships.sourceId, levelIds))
      } else if (direction === 'incoming') {
        directConditions.push(inArray(itemRelationships.targetId, levelIds))
      } else {
        directConditions.push(
          inArray(itemRelationships.sourceId, levelIds),
          inArray(itemRelationships.targetId, levelIds),
        )
      }
      // Incoming edges pinned to another row of a lineage: a merge re-points
      // only the lines owned by the items the change order touched, so an
      // assembly it never touched keeps naming the row the release
      // superseded. Matching the rendered row alone, a released revision
      // looked unused the moment it was released.
      if (direction !== 'outgoing' && allOtherVersionIds.length > 0) {
        directConditions.push(
          inArray(itemRelationships.targetId, allOtherVersionIds),
        )
      }
      const relationshipRows = await db
        .select()
        .from(itemRelationships)
        .where(or(...directConditions))
      relationshipRows.sort(byId)

      const levelIdSet = new Set(levelIds)
      const directRelsByItem = new Map<
        string,
        Array<(typeof relationshipRows)[number]>
      >()
      const pinnedRelsByItem = new Map<
        string,
        Array<(typeof relationshipRows)[number]>
      >()
      const attach = (
        map: Map<string, Array<(typeof relationshipRows)[number]>>,
        itemId: string,
        rel: (typeof relationshipRows)[number],
      ) => {
        const list = map.get(itemId) ?? []
        list.push(rel)
        map.set(itemId, list)
      }
      for (const rel of relationshipRows) {
        // Direct hits — matching the old per-node queries, a relationship
        // between two frontier items is collected once per matching endpoint
        // (the edge-id dedup in the second pass collapses the duplicates).
        if (direction !== 'incoming' && levelIdSet.has(rel.sourceId)) {
          attach(directRelsByItem, rel.sourceId, rel)
        }
        if (direction !== 'outgoing' && levelIdSet.has(rel.targetId)) {
          attach(directRelsByItem, rel.targetId, rel)
        }
        // Lineage-pinned hits, regrouped to the frontier item whose lineage
        // carries the named version row.
        if (direction !== 'outgoing') {
          for (const owner of otherVersionOwner.get(rel.targetId) ?? []) {
            attach(pinnedRelsByItem, owner, rel)
          }
        }
      }

      // ---- Level batch: usage rows for every definition in the frontier ----
      // One query serves both getUsageCount (group size) and
      // getUsagesOfDefinition (the rows): the walk only asks for items that
      // are themselves definitions, so UsageService's resolveDefinition chain
      // is the identity here.
      const definitionIds = includeUsages
        ? levelItems
            .filter((i) => UsageService.isDefinition(i))
            .map((i) => i.id)
        : []
      const usageRows =
        definitionIds.length > 0
          ? await db
              .select({ id: items.id, usageOf: items.usageOf })
              .from(items)
              .where(and(inArray(items.usageOf, definitionIds), notDeleted()))
          : []
      usageRows.sort(byId)
      const usagesByDefinition = new Map<string, Array<string>>()
      for (const row of usageRows) {
        if (!row.usageOf) continue
        const list = usagesByDefinition.get(row.usageOf) ?? []
        list.push(row.id)
        usagesByDefinition.set(row.usageOf, list)
      }

      // ---- Level batch: definition item numbers for the frontier's usages ----
      const usageDefinitionIds = [
        ...new Set(
          levelItems
            .map((i) => i.usageOf)
            .filter((d): d is string => d !== null),
        ),
      ]
      const definitionRows =
        usageDefinitionIds.length > 0
          ? await db
              .select({ id: items.id, itemNumber: items.itemNumber })
              .from(items)
              .where(and(inArray(items.id, usageDefinitionIds), notDeleted()))
          : []
      const definitionNumberById = new Map(
        definitionRows.map((r) => [r.id, r.itemNumber]),
      )

      // ---- Level batch: edges a module derives from its own columns ----
      // A link that is a column rather than a relationship row (an instance
      // naming the part it is an instance of) belongs to the package that
      // owns the table. Each registered source is asked once per level.
      const walkPinnedSources = direction !== 'outgoing'
      const derivedByItem = new Map<string, Array<GraphDerivedEdge>>()
      const edgeSources = graphEdgeSources()
      if (edgeSources.length > 0) {
        const levelForSources = {
          items: levelItems.map((item) => ({
            id: item.id,
            itemType: item.itemType,
            masterId: item.masterId,
            lineageIds: lineageIdsOf(item),
          })),
          direction,
          typeAllowed,
        }
        for (const source of edgeSources) {
          const derived = await source.deriveEdges(levelForSources)
          for (const [derivedItemId, found] of derived) {
            const list = derivedByItem.get(derivedItemId) ?? []
            list.push(...found)
            derivedByItem.set(derivedItemId, list)
          }
        }
      }

      // ---- Level batch: attached vault files ----
      // Files hang off the canonical (first-rendered) row of an item, one
      // level below their owner: frontier items at the depth cap contribute
      // none — their files appear when the node is expanded instead.
      const fileOwnerIds =
        includeFiles &&
        direction !== 'incoming' &&
        level < depth &&
        typeAllowed(GRAPH_ATTACHED_FILE)
          ? levelIds.filter((id) => canonicalIds.has(id))
          : []
      let filesByOwner = new Map<
        string,
        Array<typeof vaultFiles.$inferSelect>
      >()
      if (fileOwnerIds.length > 0) {
        const fileConditions = [
          inArray(vaultFiles.itemId, fileOwnerIds),
          eq(vaultFiles.isLatestVersion, true),
          isNull(vaultFiles.deletedAt),
          // Generated thumbnails are internal artifacts, not attachments
          or(
            isNull(vaultFiles.fileCategory),
            ne(vaultFiles.fileCategory, 'thumbnail'),
          ),
        ]
        if (fileBranchId) {
          fileConditions.push(
            or(
              isNull(vaultFiles.branchId),
              eq(vaultFiles.branchId, fileBranchId),
            ),
          )
        }
        const fileRows = await db
          .select()
          .from(vaultFiles)
          .where(and(...fileConditions))
        fileRows.sort(byId)
        filesByOwner = new Map()
        for (const file of fileRows) {
          if (!file.itemId) continue
          const list = filesByOwner.get(file.itemId) ?? []
          list.push(file)
          filesByOwner.set(file.itemId, list)
        }
      }

      // ---- Emit pass: nodes, collected edges, and the next frontier, in
      // frontier order — the same order and logic the queue walk used ----
      const enqueue = (itemId: string) => {
        if (!processedItemIds.has(itemId)) {
          nextFrontier.push({ itemId, level: level + 1 })
        }
      }

      for (const item of levelItems) {
        const itemId = item.id
        const isCanonical = canonicalIds.has(itemId)

        if (isCanonical) {
          const isDefinition = UsageService.isDefinition(item)
          const isUsage = UsageService.isUsage(item)

          let usageCount: number | undefined
          if (isDefinition && includeUsages) {
            usageCount = (usagesByDefinition.get(itemId) ?? []).length
          }

          let definitionItemNumber: string | undefined
          if (isUsage && item.usageOf) {
            definitionItemNumber =
              definitionNumberById.get(item.usageOf) ?? undefined
          }

          const isCrossDesign =
            item.designId != null &&
            centerDesignId != null &&
            item.designId !== centerDesignId

          graphData.nodes.push({
            id: itemId,
            type: 'itemNode',
            data: {
              itemId,
              itemNumber: item.itemNumber ?? '',
              revision: item.revision,
              itemType: item.itemType,
              name: item.name || '',
              state: item.state || '',
              level,
              isDefinition,
              isUsage,
              usageCount,
              definitionItemNumber,
              isCrossDesign,
            },
            position: { x: 0, y: 0 }, // Calculated by the client layout
          })
        }

        // Stored relationships touching this row directly.
        for (const rel of directRelsByItem.get(itemId) ?? []) {
          if (!typeAllowed(rel.relationshipType)) continue

          collectedRelationships.push({
            sourceId: rel.sourceId,
            targetId: rel.targetId,
            relationshipType: rel.relationshipType,
            quantity: rel.quantity,
            referenceDesignator: rel.referenceDesignator,
            findNumber: rel.findNumber,
            option: rel.option ?? null,
            targetMakeCode: rel.targetMakeCode ?? null,
            isUsageRelationship: false,
          })

          const relatedItemId =
            rel.sourceId === itemId ? rel.targetId : rel.sourceId
          enqueue(relatedItemId)
        }

        // Incoming edges pinned to another row of this lineage, rendered
        // against this one. Types a module declared as pinned-source are
        // re-pointed further down instead.
        for (const rel of pinnedRelsByItem.get(itemId) ?? []) {
          if (isGraphPinnedSourceEdgeType(rel.relationshipType)) continue
          if (!typeAllowed(rel.relationshipType)) continue

          collectedRelationships.push({
            sourceId: rel.sourceId,
            targetId: itemId,
            relationshipType: rel.relationshipType,
            quantity: rel.quantity,
            referenceDesignator: rel.referenceDesignator,
            findNumber: rel.findNumber,
            option: rel.option ?? null,
            targetMakeCode: rel.targetMakeCode ?? null,
            isUsageRelationship: false,
          })
          enqueue(rel.sourceId)
        }

        // Usage/definition edges. Included for ALL directions (the client
        // visually swaps UsageOf edges so definitions appear upstream).
        if (includeUsages) {
          if (item.usageOf) {
            collectedRelationships.push({
              sourceId: itemId,
              targetId: item.usageOf,
              relationshipType: 'UsageOf',
              quantity: null,
              referenceDesignator: null,
              findNumber: null,
              isUsageRelationship: true,
            })
            enqueue(item.usageOf)
          }

          if (UsageService.isDefinition(item) && direction !== 'outgoing') {
            for (const usageId of usagesByDefinition.get(itemId) ?? []) {
              collectedRelationships.push({
                sourceId: usageId,
                targetId: itemId,
                relationshipType: 'UsageOf',
                quantity: null,
                referenceDesignator: null,
                findNumber: null,
                isUsageRelationship: true,
              })
              enqueue(usageId)
            }
          }
        }

        // ---- What modules contribute (the physical domain, when present) ----
        // Two gaps the stored-edge walk cannot cover: derived links (a column,
        // not a relationship), and stored edges from an operational item that
        // pin an exact *version row* other than the one rendered here.
        const collectContributed = (
          sourceId: string,
          targetId: string,
          relationshipType: string,
          derived: boolean,
          quantity: string | null = null,
        ) => {
          collectedRelationships.push({
            sourceId,
            targetId,
            relationshipType,
            quantity,
            referenceDesignator: null,
            findNumber: null,
            isPhysicalRelationship: derived,
          })
          enqueue(sourceId === itemId ? targetId : sourceId)
        }

        // Versioned item: stored pinned-source edges that name any OTHER
        // version row of its lineage, re-pointed onto this rendered row.
        if (item.masterId && walkPinnedSources) {
          for (const rel of pinnedRelsByItem.get(itemId) ?? []) {
            if (!isGraphPinnedSourceEdgeType(rel.relationshipType)) continue
            if (!typeAllowed(rel.relationshipType)) continue
            collectContributed(
              rel.sourceId,
              itemId,
              rel.relationshipType,
              false,
              rel.quantity,
            )
          }
        }

        for (const edge of derivedByItem.get(itemId) ?? []) {
          collectContributed(
            edge.sourceId,
            edge.targetId,
            edge.relationshipType,
            true,
          )
        }

        // ---- Attached vault files ----
        for (const file of filesByOwner.get(itemId) ?? []) {
          graphData.nodes.push({
            id: file.id,
            type: 'fileNode',
            data: {
              fileId: file.id,
              fileName: file.originalFileName,
              fileSize: file.fileSize,
              mimeType: file.mimeType,
              fileCategory: file.fileCategory,
              isPrimaryModel: file.isPrimaryModel ?? false,
              fileVersion: file.fileVersion,
              level: level + 1,
            },
            position: { x: 0, y: 0 },
          })
          // File edges skip the second-pass remap: each file belongs to
          // exactly one item row, canonical by construction here, and file
          // nodes need no key bookkeeping.
          graphData.edges.push({
            id: `${itemId}-${file.id}-${GRAPH_ATTACHED_FILE}`,
            source: itemId,
            target: file.id,
            label: SYNTHETIC_EDGE_LABELS[GRAPH_ATTACHED_FILE],
            data: {
              relationshipType: GRAPH_ATTACHED_FILE,
              isFileRelationship: true,
            },
          })
        }
      }

      frontier = nextFrontier
    }

    // Enrich cross-design nodes with design codes
    const crossDesignIds = new Set<string>()
    for (const node of graphData.nodes) {
      if (node.type === 'itemNode' && node.data.isCrossDesign) {
        const designId = itemIdToDesignId.get(node.id)
        if (designId) crossDesignIds.add(designId)
      }
    }

    if (crossDesignIds.size > 0) {
      const designRows = await db
        .select({ id: designs.id, code: designs.code })
        .from(designs)
        .where(inArray(designs.id, [...crossDesignIds]))

      const designCodeMap = new Map(designRows.map((d) => [d.id, d.code]))

      for (const node of graphData.nodes) {
        if (node.type === 'itemNode' && node.data.isCrossDesign) {
          const designId = itemIdToDesignId.get(node.id)
          if (designId) {
            const code = designCodeMap.get(designId)
            if (code) node.data.designCodes = [code]
          }
        }
      }
    }

    // Second pass: add edges with remapped IDs using cached data
    const addedEdges = new Set<string>()
    for (const rel of collectedRelationships) {
      const sourceKey = itemIdToKey.get(rel.sourceId)
      const targetKey = itemIdToKey.get(rel.targetId)

      // Endpoints the walk never admitted (out of scope, past the depth cap,
      // or deleted) contribute no edge.
      if (!sourceKey || !targetKey) continue

      const canonicalSourceId = visitedItemKeys.get(sourceKey)
      const canonicalTargetId = visitedItemKeys.get(targetKey)
      if (!canonicalSourceId || !canonicalTargetId) continue

      // Skip self-loops (can happen when remapping different revisions)
      if (canonicalSourceId === canonicalTargetId) continue

      const edgeId = [
        canonicalSourceId,
        canonicalTargetId,
        rel.relationshipType,
        optionConditionKey(rel.option),
        rel.targetMakeCode ?? '',
        referenceDesignatorKey(rel.relationshipType, rel.referenceDesignator),
      ].join('\u0000')
      if (!addedEdges.has(edgeId)) {
        addedEdges.add(edgeId)
        graphData.edges.push({
          id: edgeId,
          source: canonicalSourceId,
          target: canonicalTargetId,
          label: rel.isUsageRelationship
            ? 'usage of'
            : (syntheticEdgeLabel(rel.relationshipType) ??
              rel.relationshipType),
          data: {
            relationshipType: rel.relationshipType,
            quantity: rel.quantity,
            referenceDesignator: rel.referenceDesignator,
            findNumber: rel.findNumber,
            option: rel.option ?? null,
            targetMakeCode: rel.targetMakeCode ?? null,
            isUsageRelationship: rel.isUsageRelationship ?? false,
            isPhysicalRelationship: rel.isPhysicalRelationship ?? false,
          },
        })
      }
    }

    return graphData
  }
}
