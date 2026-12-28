// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Cascadia PLM LLC

import { useCallback, useEffect, useMemo, useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import {
  Eye,
  FolderTree,
  GitBranch,
  Loader2,
  Lock,
  Plus,
  RefreshCw,
  Table as TableIcon,
  Trash2,
} from 'lucide-react'
import {
  Background,
  Controls,
  ReactFlow,
  useEdgesState,
  useNodesState,
} from '@xyflow/react'
import '@xyflow/react/dist/style.css'
import * as dagre from 'dagre'
import { useTranslation } from 'react-i18next'
import { isWorkingRevisionValue } from '@cascadia/commons/types/lifecycle'
import { ChangeOrderGraphItemNode as ChangeOrderGraphItemNode } from './ChangeOrderGraphItemNode'
import { ChangeOrderDesignStructureTree as ChangeOrderDesignStructureTree } from './ChangeOrderDesignStructureTree'
import { AddToChangeOrderDialog } from './AddToChangeOrderDialog'
import { ParentPropagationDialog } from './ParentPropagationDialog'
import { AddDesignToChangeOrderDialog } from './AddDesignToChangeOrderDialog'
import { AddBomChildToChangeOrderDialog } from './AddBomChildToChangeOrderDialog'
import { BatchAddToChangeOrderDialog } from './BatchAddToChangeOrderDialog'
import { changeOrderAffectedItemsPanel_i18n_namespace } from './ChangeOrderAffectedItemsPanel.i18n'
import type { Edge, Node } from '@xyflow/react'
import type { BOMTreeNode } from './ChangeOrderTreeTable'
import type { ChangeOrderAffectedItem } from '@/query'
import type { DataGridColumn } from '@/components/ui/DataGrid'
import { useErrorHandler } from '@/hooks/useErrorHandler'
import { common_i18n_namespace } from '@/i18n/common.i18n'
import { apiFetch } from '@/api/client'
import { useTheme } from '@/theme'
import {
  GRAPH_EDGE_COLORS,
  directionalMarker,
} from '@/components/graph/edgeStyles'
import { RestrictedStructureNotice } from '@/components/bom/RestrictedStructureNotice'
import { getItemDetailPath } from '@/items/item-type-ui'
import {
  authSessionQuery,
  changeOrderAffectedItemsQuery,
  changeOrderDesignsQuery,
  changeOrderDetailQuery,
  useInvalidateResources,
} from '@/query'
import {
  Badge,
  Button,
  Card,
  CardContent,
  ContextMenuItem,
  ContextMenuSeparator,
  FullscreenGraphWrapper,
  Input,
  Tabs,
  TabsContent,
  TabsList,
  TabsTrigger,
} from '@/components/ui'
import { DataGrid } from '@/components/ui/DataGrid'
import { useLifecyclePhases } from '@/hooks/useLifecyclePhases'

interface ChangeOrderAffectedItemsPanelProps {
  changeOrderId: string
  changeOrderState: string
  readOnly?: boolean
}

/** BOM edges between items the ECO does not touch — structural, so they sit
 * a step back from the cyan affected-item edges without washing out. */
const CHANGE_ORDER_BOM_EDGE_COLOR = GRAPH_EDGE_COLORS.scope

const actionColors: Record<
  string,
  'default' | 'secondary' | 'success' | 'warning' | 'destructive'
> = {
  release: 'success',
  revise: 'default',
  obsolete: 'destructive',
  replace: 'warning',
  add: 'success',
  remove: 'destructive',
  promote: 'warning',
}

// Dagre graph layout
const getLayoutedElements = (
  nodes: Array<Node>,
  edges: Array<Edge>,
  direction = 'TB',
) => {
  const dagreGraph = new dagre.graphlib.Graph()
  dagreGraph.setDefaultEdgeLabel(() => ({}))

  const nodeWidth = 280
  const nodeHeight = 140

  dagreGraph.setGraph({
    rankdir: direction,
    ranksep: 100,
    nodesep: 60,
  })

  nodes.forEach((node) => {
    dagreGraph.setNode(node.id, { width: nodeWidth, height: nodeHeight })
  })

  edges.forEach((edge) => {
    dagreGraph.setEdge(edge.source, edge.target)
  })

  dagre.layout(dagreGraph)

  const layoutedNodes = nodes.map((node) => {
    const nodeWithPosition = dagreGraph.node(node.id)
    return {
      ...node,
      position: {
        x: nodeWithPosition.x - nodeWidth / 2,
        y: nodeWithPosition.y - nodeHeight / 2,
      },
    }
  })

  return { nodes: layoutedNodes, edges }
}

/**
 * The designs a change order touches and the items it affects in them: a tree
 * per design, one graph across them, and a table.
 *
 * Past the ~400-line guideline. The seam is the Graph View: `buildGraph`, its
 * state and the effect that builds it are read by nothing else here, and are a
 * hook. It has not moved because it fetches from that effect, which lint
 * allows only in the files `local/no-indirect-effect-fetch` already lists, and
 * a new file may not join that list — so the move starts with converting it to
 * `changeOrderDesignStructureQuery`. The Table View (`affectedItemRows`,
 * `affectedItemColumns`) is the other seam.
 */
export function ChangeOrderAffectedItemsPanel({
  changeOrderId,
  changeOrderState,
  readOnly = false,
}: ChangeOrderAffectedItemsPanelProps) {
  const { t } = useTranslation(changeOrderAffectedItemsPanel_i18n_namespace)
  const { t: tc } = useTranslation(common_i18n_namespace)
  const { theme } = useTheme()
  const { handleError } = useErrorHandler()
  const invalidate = useInvalidateResources()
  const [activeTab, setActiveTab] = useState<'tree' | 'table' | 'graph'>('tree')

  const { data: designScope, isLoading: loadingDesigns } = useQuery(
    changeOrderDesignsQuery(changeOrderId),
  )
  const designs = designScope?.designs ?? []
  const hasRestricted = designScope?.hasRestricted ?? false
  const { data: affectedItems = [], isLoading: loadingAffectedItems } =
    useQuery(changeOrderAffectedItemsQuery(changeOrderId))
  const { data: changeOrder } = useQuery(changeOrderDetailQuery(changeOrderId))
  const { data: session } = useQuery(authSessionQuery())
  const isSystemAdmin = session?.setupStatus?.isAdmin ?? false
  const loading = loadingDesigns || loadingAffectedItems

  // Dialog states
  const [addToChangeOrderDialogOpen, setAddToChangeOrderDialogOpen] =
    useState(false)
  const [parentPropagationDialogOpen, setParentPropagationDialogOpen] =
    useState(false)
  const [addDesignDialogOpen, setAddDesignDialogOpen] = useState(false)
  const [addBomChildDialogOpen, setAddBomChildDialogOpen] = useState(false)
  const [batchAddDialogOpen, setBatchAddDialogOpen] = useState(false)
  const [batchSelectedNodes, setBatchSelectedNodes] = useState<
    Array<BOMTreeNode>
  >([])
  const [selectedNode, setSelectedNode] = useState<BOMTreeNode | null>(null)
  const [selectedDesignId, setSelectedDesignId] = useState<string | null>(null)
  const [savingInitialRevisionId, setSavingInitialRevisionId] = useState<
    string | null
  >(null)

  // Graph view state
  const [graphNodes, setGraphNodes, onNodesChange] = useNodesState<Node>([])
  const [graphEdges, setGraphEdges, onEdgesChange] = useEdgesState<Edge>([])
  const [graphLoading, setGraphLoading] = useState(false)
  // Whether any design’s structure withheld something the viewer cannot read.
  // A graph cannot show where, so the view says that it did — unless the
  // change order’s own notice above already does.
  const [graphHasRestricted, setGraphHasRestricted] = useState(false)

  const nodeTypes = useMemo(
    () => ({ ecoItemNode: ChangeOrderGraphItemNode }),
    [],
  )

  // Editing stops when the change order's flow has ended - a final state of
  // its Driving workflow, whatever it is called. (The server additionally
  // locks scope once the order leaves its initial state.)
  const { data: coLifecycle } = useLifecyclePhases('ChangeOrder')
  const coStateIsFinal =
    coLifecycle?.states.find((st) => st.id === changeOrderState)?.isFinal ??
    false
  const isEditable = !readOnly && !coStateIsFinal

  // Build graph from design structures (hierarchical BOM view)
  const buildGraph = useCallback(async () => {
    if (designs.length === 0) {
      setGraphNodes([])
      setGraphEdges([])
      setGraphHasRestricted(false)
      return
    }

    setGraphLoading(true)

    try {
      const nodes: Array<Node> = []
      const edges: Array<Edge> = []
      // Track added nodes by masterId (stable across revisions) to prevent duplicates
      // Maps masterId -> nodeId (the actual node ID used in the graph)
      const addedMasterIds = new Map<string, string>()
      let restricted = false

      // Add ECO node at top
      nodes.push({
        id: changeOrderId,
        type: 'ecoItemNode',
        data: {
          itemId: changeOrderId,
          itemNumber: changeOrder?.itemNumber || 'ECO',
          revision: '-',
          itemType: 'ChangeOrder',
          name: changeOrder?.name || '',
          state: changeOrder?.state || changeOrderState,
          isEco: true,
        },
        position: { x: 0, y: 0 },
      })
      addedMasterIds.set(changeOrderId, changeOrderId)

      // Fetch structure for each design and add to graph
      for (const design of designs) {
        try {
          const response = await apiFetch<{
            data: {
              roots: Array<BOMTreeNode>
              affectedItemIds: Array<string>
              hasRestricted: boolean
            }
          }>(
            `/api/v1/change-orders/${changeOrderId}/designs/${design.designId}/structure`,
          )

          const { roots } = response.data
          if (response.data.hasRestricted) restricted = true

          // Recursive function to add nodes and edges from BOM tree
          const processNode = (node: BOMTreeNode, parentId: string | null) => {
            // Use masterId for deduplication, fall back to itemId if not available
            const dedupeKey = node.masterId || node.itemId

            // Check if already added (can happen with shared components across designs)
            const existingNodeId = addedMasterIds.get(dedupeKey)
            if (existingNodeId) {
              // Still add edge if parent exists, but target the existing node
              if (parentId) {
                const edgeId = `${parentId}-${existingNodeId}`
                // Only add if this exact edge doesn't already exist
                if (!edges.some((e) => e.id === edgeId)) {
                  edges.push({
                    id: edgeId,
                    source: parentId,
                    target: existingNodeId,
                    type: 'smoothstep',
                    animated: false,
                    style: {
                      stroke: node.isInEco
                        ? '#22d3ee'
                        : CHANGE_ORDER_BOM_EDGE_COLOR,
                    },
                    markerEnd: directionalMarker(
                      node.isInEco ? '#22d3ee' : CHANGE_ORDER_BOM_EDGE_COLOR,
                    ),
                  })
                }
              }
              return
            }

            // Mark as added using masterId -> itemId mapping
            addedMasterIds.set(dedupeKey, node.itemId)

            // Add node
            nodes.push({
              id: node.itemId,
              type: 'ecoItemNode',
              data: {
                itemId: node.itemId,
                itemNumber: node.itemNumber,
                revision: node.revision,
                itemType: node.itemType,
                name: node.name || '',
                state: node.state,
                isInEco: node.isInEco,
                changeAction: node.changeAction || undefined,
                designCode: node.isExternal ? node.designCode : undefined,
                branchId: design.branchId,
              },
              position: { x: 0, y: 0 },
            })

            // Add edge from parent (or from ECO for root nodes)
            const sourceId = parentId || changeOrderId
            const isAffected = node.isInEco

            edges.push({
              id: `${sourceId}-${node.itemId}`,
              source: sourceId,
              target: node.itemId,
              type: 'smoothstep',
              animated: false,
              label:
                parentId === null && isAffected
                  ? node.changeAction || undefined
                  : undefined,
              style: {
                stroke: isAffected ? '#22d3ee' : CHANGE_ORDER_BOM_EDGE_COLOR,
              },
              labelStyle: {
                fontSize: 10,
                fontWeight: 600,
              },
              // Label background follows React Flow's colorMode theme vars.
              // The arrowhead points parent -> child, so the BOM reads
              // downward even where the layout wraps.
              markerEnd: directionalMarker(
                isAffected ? '#22d3ee' : CHANGE_ORDER_BOM_EDGE_COLOR,
              ),
            })

            // Process children
            if (node.children) {
              node.children.forEach((child) => processNode(child, node.itemId))
            }
          }

          // Process all root nodes
          roots.forEach((root) => processNode(root, null))
        } catch {
          // Skip this design's structure if fetch fails
        }
      }

      // Apply layout
      const { nodes: layoutedNodes, edges: layoutedEdges } =
        getLayoutedElements(nodes, edges)
      setGraphNodes(layoutedNodes)
      setGraphEdges(layoutedEdges)
      setGraphHasRestricted(restricted)
    } catch {
      // Graph build failed - will show empty graph
    } finally {
      setGraphLoading(false)
    }
  }, [
    designs,
    changeOrderId,
    changeOrderState,
    changeOrder,
    setGraphNodes,
    setGraphEdges,
  ])

  // Build graph when switching to graph tab
  useEffect(() => {
    if (
      activeTab === 'graph' &&
      graphNodes.length === 0 &&
      designs.length > 0
    ) {
      buildGraph()
    }
  }, [activeTab, graphNodes.length, designs.length, buildGraph])

  // Handle adding an item to ECO from tree
  const handleAddToChangeOrder = async (
    node: BOMTreeNode,
    designId: string,
  ) => {
    setSelectedNode(node)
    setSelectedDesignId(designId)

    // Check if item has released ancestors that need to be included
    try {
      const response = await apiFetch<{
        data: {
          ancestors: Array<{
            itemId: string
            state: string
          }>
          releasedCount: number
        }
      }>(
        `/api/v1/change-orders/${changeOrderId}/items/${node.itemId}/ancestors?designId=${designId}`,
      )

      if (response.data.releasedCount > 0) {
        // Show parent propagation dialog
        setParentPropagationDialogOpen(true)
      } else {
        // No released parents, show simple add dialog
        setAddToChangeOrderDialogOpen(true)
      }
    } catch {
      // Fall back to simple add dialog on error
      setAddToChangeOrderDialogOpen(true)
    }
  }

  // Handle successful add
  const handleAddSuccess = async () => {
    setAddToChangeOrderDialogOpen(false)
    setParentPropagationDialogOpen(false)
    setAddBomChildDialogOpen(false)
    setSelectedNode(null)
    setSelectedDesignId(null)
    await invalidate('change-orders')
  }

  // Handle adding a BOM child
  const handleAddChild = (node: BOMTreeNode, designId: string) => {
    setSelectedNode(node)
    setSelectedDesignId(designId)
    setAddBomChildDialogOpen(true)
  }

  // Handle batch add to ECO from multi-select
  const handleBatchAddToChangeOrder = (
    nodes: Array<BOMTreeNode>,
    _designId: string,
  ) => {
    setBatchSelectedNodes(nodes)
    setBatchAddDialogOpen(true)
  }

  // Handle successful batch add
  const handleBatchAddSuccess = async () => {
    setBatchAddDialogOpen(false)
    setBatchSelectedNodes([])
    await invalidate('change-orders')
  }

  // Handle successful design add
  const handleDesignAdded = async () => {
    setAddDesignDialogOpen(false)
    await invalidate('change-orders')
  }

  // Handle remove affected item
  const handleRemoveItem = async (itemId: string) => {
    try {
      await apiFetch(
        `/api/v1/change-orders/${changeOrderId}/affected-items?itemId=${itemId}`,
        { method: 'DELETE' },
      )

      await invalidate('change-orders')
    } catch (error) {
      handleError(error, { title: t('failedRemoveAffected') })
    }
  }

  const handleInitialRevisionChange = useCallback(
    async (
      affectedItemId: string,
      revision: string | null,
    ): Promise<boolean> => {
      setSavingInitialRevisionId(affectedItemId)
      try {
        await apiFetch(
          `/api/v1/change-orders/${changeOrderId}/affected-items/${affectedItemId}/initial-revision`,
          {
            method: 'PATCH',
            body: JSON.stringify({ revision }),
          },
        )
        await invalidate('change-orders')
        return true
      } catch (error) {
        handleError(error, { title: t('failedSetInitialRevision') })
        return false
      } finally {
        setSavingInitialRevisionId(null)
      }
    },
    [changeOrderId, handleError, invalidate, t],
  )

  // Table view: enriched data with design info baked in
  type AffectedItemRow = ChangeOrderAffectedItem & {
    designCode?: string
  }

  const affectedItemRows = useMemo<Array<AffectedItemRow>>(
    () =>
      affectedItems.map((item) => {
        const design = designs.find(
          (d) => item.affectedItemDetails?.designId === d.designId,
        )
        return {
          ...item,
          designCode: design?.designCode || design?.designName,
        }
      }),
    [affectedItems, designs],
  )

  const affectedItemColumns = useMemo<Array<DataGridColumn<AffectedItemRow>>>(
    () => [
      {
        id: 'itemNumber',
        header: tc('itemNumber'),
        accessorFn: (row) =>
          row.affectedItemDetails?.itemNumber || t('newItem'),
        enableSorting: true,
        enableFiltering: true,
        cell: ({ getValue }) => (
          <span className="font-mono text-xs font-medium text-fg">
            {getValue() as string}
          </span>
        ),
        meta: { width: '140px' },
      },
      {
        id: 'name',
        header: tc('name'),
        accessorFn: (row) => row.affectedItemDetails?.name || '-',
        enableSorting: true,
        enableFiltering: true,
        cell: ({ getValue }) => (
          <span className="text-fg-secondary">{getValue() as string}</span>
        ),
      },
      {
        id: 'itemType',
        header: tc('type'),
        accessorFn: (row) => row.affectedItemDetails?.itemType || '-',
        enableSorting: true,
        enableFiltering: true,
        filterType: 'multiSelect' as const,
        filterOptions: [
          ...new Set(
            affectedItems
              .map((i) => i.affectedItemDetails?.itemType)
              .filter(Boolean),
          ),
        ].map((value) => ({ label: value!, value: value! })),
        cell: ({ getValue }) => (
          <span className="text-fg-secondary">{getValue() as string}</span>
        ),
        meta: { width: '100px' },
      },
      {
        id: 'design',
        header: tc('design'),
        accessorKey: 'designCode',
        enableSorting: true,
        enableFiltering: true,
        cell: ({ getValue }) => {
          const v = getValue() as string | undefined
          return v ? <span className="font-mono text-xs">{v}</span> : '-'
        },
        meta: { width: '120px' },
      },
      {
        id: 'changeAction',
        header: tc('action'),
        accessorKey: 'changeAction',
        enableSorting: true,
        enableFiltering: true,
        filterType: 'multiSelect' as const,
        filterOptions: [
          { label: 'Release', value: 'release' },
          { label: 'Revise', value: 'revise' },
          { label: 'Obsolete', value: 'obsolete' },
          { label: 'Add', value: 'add' },
          { label: 'Remove', value: 'remove' },
        ],
        cell: ({ getValue }) => {
          const action = getValue() as string
          return (
            <Badge variant={actionColors[action]} className="capitalize">
              {action}
            </Badge>
          )
        },
        meta: { width: '100px' },
      },
      {
        id: 'current',
        header: tc('current'),
        accessorFn: (row) =>
          row.currentState && row.currentRevision
            ? `${row.currentState} ${row.currentRevision}`
            : '-',
        enableSorting: true,
        meta: { width: '100px' },
      },
      {
        id: 'target',
        header: tc('target'),
        accessorFn: (row) =>
          row.targetState && row.targetRevision
            ? `${row.targetState} ${row.targetRevision}`
            : row.targetRevision || row.targetState || '-',
        enableSorting: true,
        meta: { width: '100px' },
      },
      {
        id: 'initialRevisionOverride',
        header: t('initialRevision'),
        accessorFn: (row) =>
          row.initialRevisionOverride ?? row.targetRevision ?? '',
        enableSorting: true,
        cell: ({ row }) => {
          const affected = row.original
          const eligible =
            affected.changeAction === 'release' &&
            isWorkingRevisionValue(
              affected.affectedItemDetails?.revision ??
                affected.currentRevision,
            )

          if (!eligible) return <span className="text-fg-subtle">—</span>

          if (isSystemAdmin && isEditable) {
            const saved = affected.initialRevisionOverride ?? ''
            return (
              <Input
                key={`${affected.id}:${saved}`}
                defaultValue={saved}
                placeholder={
                  !saved && affected.targetRevision
                    ? t('defaultWithRevision', {
                        revision: affected.targetRevision,
                      })
                    : t('lifecycleDefault')
                }
                disabled={savingInitialRevisionId === affected.id}
                className="h-6! w-32 font-mono text-xs"
                aria-label={t('initialRevisionFor', {
                  itemNumber:
                    affected.affectedItemDetails?.itemNumber ??
                    t('affectedItemFallback'),
                })}
                title={t('leaveBlankHint')}
                onKeyDown={(event) => {
                  if (event.key === 'Enter') event.currentTarget.blur()
                  if (event.key === 'Escape') {
                    event.currentTarget.value = saved
                    event.currentTarget.blur()
                  }
                }}
                onBlur={async (event) => {
                  const input = event.currentTarget
                  const next = input.value.trim()
                  if (next === saved) return
                  const success = await handleInitialRevisionChange(
                    affected.id!,
                    next || null,
                  )
                  if (!success) input.value = saved
                }}
              />
            )
          }

          return affected.initialRevisionOverride ? (
            <Badge variant="outline" className="font-mono text-xs">
              {affected.initialRevisionOverride}
            </Badge>
          ) : (
            <span className="text-xs text-fg-muted">
              {affected.targetRevision
                ? t('defaultWithRevision', {
                    revision: affected.targetRevision,
                  })
                : t('defaultLabel')}
            </span>
          )
        },
        meta: { width: '150px' },
      },
    ],
    [
      affectedItems,
      handleInitialRevisionChange,
      isEditable,
      isSystemAdmin,
      savingInitialRevisionId,
      t,
      tc,
    ],
  )

  // Get count statistics
  const totalAffectedItems = affectedItems.length
  const totalDesigns = designs.length
  const designsLabel = tc('designCount', { count: totalDesigns })
  const affectedItemsLabel = t('affectedItemCount', {
    count: totalAffectedItems,
  })

  if (loading) {
    return (
      <div className="flex items-center justify-center py-12">
        <Loader2 className="h-6 w-6 animate-spin text-fg-subtle" />
      </div>
    )
  }

  return (
    <div className="space-y-3">
      {/*
        The one thing this notice must not do is stay quiet. A reviewer who
        cannot see that the change order reaches further than their own
        programs will read a short list as the whole change and sign off on
        it. It says that, and nothing else: no count and no program name —
        both would describe a program they have no access to.
      */}
      {hasRestricted && (
        <div
          className="flex items-start gap-2 rounded-md border border-warning-border bg-warning-soft p-3 text-sm text-warning-fg"
          data-testid="eco-restricted-notice"
        >
          <Lock className="mt-0.5 h-4 w-4 shrink-0" />
          <span>{t('restrictedNotice')}</span>
        </div>
      )}

      {isSystemAdmin &&
        isEditable &&
        affectedItems.some(
          (affected) =>
            affected.changeAction === 'release' &&
            isWorkingRevisionValue(
              affected.affectedItemDetails?.revision ??
                affected.currentRevision,
            ),
        ) && (
          <div className="rounded-md border border-border bg-accent-soft p-3 text-sm text-fg">
            <p className="font-medium">{t('importedBaselineRevisions')}</p>
            <p className="mt-1 text-xs text-fg-secondary">
              {t('importedBaselineHelp')}
            </p>
          </div>
        )}

      {/* Tabs */}
      <Tabs
        value={activeTab}
        onValueChange={(v) => setActiveTab(v as 'tree' | 'table' | 'graph')}
      >
        {/* One row: the view switch, what the change order holds, and the
            one action that grows it. */}
        <div className="flex items-end border-b border-border">
          <TabsList className="border-b-0">
            <TabsTrigger value="tree" className="gap-2">
              <FolderTree className="h-4 w-4" />
              {t('treeView')}
            </TabsTrigger>
            <TabsTrigger value="graph" className="gap-2">
              <GitBranch className="h-4 w-4" />
              {t('graphView')}
            </TabsTrigger>
            <TabsTrigger value="table" className="gap-2">
              <TableIcon className="h-4 w-4" />
              {t('tableView')}
            </TabsTrigger>
          </TabsList>
          <div className="ml-auto flex items-center gap-3 pb-1">
            <span className="text-xs text-fg-muted">
              {t('summaryCounts', {
                designs: designsLabel,
                items: affectedItemsLabel,
              })}
            </span>
            {isEditable && (
              <Button size="sm" onClick={() => setAddDesignDialogOpen(true)}>
                <Plus className="h-3.5 w-3.5 mr-1" />
                {t('addDesign')}
              </Button>
            )}
          </div>
        </div>

        {/* Tree View Tab */}
        <TabsContent value="tree">
          {designs.length > 0 ? (
            <div className="space-y-3">
              {designs.map((design) => (
                <ChangeOrderDesignStructureTree
                  key={design.designId}
                  designId={design.designId}
                  designName={design.designName}
                  designCode={design.designCode}
                  designType={design.designType}
                  branchId={design.branchId}
                  changeOrderId={changeOrderId}
                  changeOrderRestricted={hasRestricted}
                  readOnly={!isEditable}
                  onAddToChangeOrder={handleAddToChangeOrder}
                  onAddChild={isEditable ? handleAddChild : undefined}
                  onBatchAddToChangeOrder={
                    isEditable ? handleBatchAddToChangeOrder : undefined
                  }
                  onItemsAdded={() => {
                    void invalidate('change-orders')
                  }}
                />
              ))}
            </div>
          ) : (
            <Card>
              <CardContent className="py-8">
                <div className="text-center text-sm text-fg-muted">
                  <p className="mb-3">{t('noDesignsAffected')}</p>
                  {isEditable && (
                    <Button
                      size="sm"
                      onClick={() => setAddDesignDialogOpen(true)}
                    >
                      <Plus className="h-3.5 w-3.5 mr-1" />
                      {t('addDesign')}
                    </Button>
                  )}
                </div>
              </CardContent>
            </Card>
          )}
        </TabsContent>

        {/* Graph View Tab */}
        <TabsContent value="graph">
          {graphHasRestricted && !hasRestricted && (
            <RestrictedStructureNotice className="mb-4" />
          )}
          <Card>
            <CardContent className="pt-4">
              {graphLoading ? (
                <div className="flex items-center justify-center py-12">
                  <RefreshCw className="h-5 w-5 animate-spin mr-2 text-fg-subtle" />
                  <span className="text-sm text-fg-muted">
                    {t('loadingStructureGraph')}
                  </span>
                </div>
              ) : designs.length === 0 ? (
                <div className="text-center py-8">
                  <p className="text-sm text-fg-muted">{t('noDesignsAdded')}</p>
                  <p className="text-xs text-fg-subtle mt-1">
                    {t('addDesignHint')}
                  </p>
                </div>
              ) : (
                <FullscreenGraphWrapper
                  title={t('affectedItemsGraph')}
                  subtitle={t('graphSubtitle', {
                    count: graphNodes.length - 1,
                    affected: affectedItems.length,
                  })}
                  inlineHeight="600px"
                  headerControls={
                    <Button
                      variant="ghost"
                      size="sm"
                      onClick={buildGraph}
                      disabled={graphLoading}
                    >
                      <RefreshCw className="h-4 w-4 mr-1" />
                      {tc('refresh')}
                    </Button>
                  }
                  footer={
                    <div className="flex items-center justify-between">
                      <div className="text-xs text-fg-secondary">
                        <span>
                          {t('showingBom', {
                            count: graphNodes.length - 1,
                          })}
                        </span>
                        <span className="ml-2 text-accent-fg">
                          (
                          {t('affectedCount', {
                            count: affectedItems.length,
                          })}
                          )
                        </span>
                        <span className="ml-2 text-fg-subtle">
                          {t('greyedNotice')}
                        </span>
                      </div>
                      <p className="text-xs text-fg-muted">{t('graphHelp')}</p>
                    </div>
                  }
                >
                  <div className="h-full rounded-md border border-border bg-canvas">
                    <ReactFlow
                      nodes={graphNodes}
                      edges={graphEdges}
                      onNodesChange={onNodesChange}
                      onEdgesChange={onEdgesChange}
                      nodeTypes={nodeTypes}
                      colorMode={theme}
                      fitView
                      attributionPosition="bottom-right"
                      minZoom={0.05}
                      maxZoom={2}
                    >
                      <Background gap={16} />
                      <Controls />
                    </ReactFlow>
                  </div>
                </FullscreenGraphWrapper>
              )}
            </CardContent>
          </Card>
        </TabsContent>

        {/* Table View Tab */}
        <TabsContent value="table">
          <DataGrid
            data={affectedItemRows}
            columns={affectedItemColumns}
            getRowId={(row) => row.id!}
            enableSorting
            enableFiltering
            enableGlobalFilter
            enableExport
            exportFilename={`eco-${changeOrder?.itemNumber || changeOrderId}-affected-items`}
            enablePagination={affectedItemRows.length > 25}
            defaultPageSize={25}
            emptyMessage={t('emptyMessage')}
            emptyDescription={t('emptyDescription')}
            enableContextMenu
            renderContextMenuItems={(row) => {
              const details = row.original.affectedItemDetails
              const design = details?.designId
                ? designs.find((d) => d.designId === details.designId)
                : undefined
              const branchSuffix = design?.branchId
                ? `?branch=${design.branchId}`
                : ''
              const detailPath = details?.id
                ? getItemDetailPath(details.itemType, details.id)
                : null
              return (
                <>
                  {detailPath && (
                    <ContextMenuItem
                      onClick={() =>
                        window.open(detailPath + branchSuffix, '_blank')
                      }
                    >
                      <Eye className="mr-2 h-4 w-4" />
                      {tc('view')}
                    </ContextMenuItem>
                  )}
                  {isEditable && (
                    <>
                      {details?.id && <ContextMenuSeparator />}
                      <ContextMenuItem
                        className="text-danger-fg"
                        onClick={() => handleRemoveItem(row.original.id!)}
                      >
                        <Trash2 className="mr-2 h-4 w-4" />
                        {tc('remove')}
                      </ContextMenuItem>
                    </>
                  )}
                </>
              )
            }}
          />
        </TabsContent>
      </Tabs>

      {/* Add to ECO Dialog (simple, single item) */}
      {selectedNode && selectedDesignId && (
        <AddToChangeOrderDialog
          open={addToChangeOrderDialogOpen}
          onOpenChange={setAddToChangeOrderDialogOpen}
          changeOrderId={changeOrderId}
          item={selectedNode}
          onSuccess={handleAddSuccess}
        />
      )}

      {/* Parent Propagation Dialog */}
      {selectedNode && selectedDesignId && (
        <ParentPropagationDialog
          open={parentPropagationDialogOpen}
          onOpenChange={setParentPropagationDialogOpen}
          changeOrderId={changeOrderId}
          designId={selectedDesignId}
          targetItem={selectedNode}
          onSuccess={handleAddSuccess}
        />
      )}

      {/* Add Design Dialog */}
      <AddDesignToChangeOrderDialog
        open={addDesignDialogOpen}
        onOpenChange={setAddDesignDialogOpen}
        changeOrderId={changeOrderId}
        existingDesignIds={designs.map((d) => d.designId)}
        onSuccess={handleDesignAdded}
      />

      {/* Add BOM Child Dialog */}
      {selectedNode && selectedDesignId && (
        <AddBomChildToChangeOrderDialog
          open={addBomChildDialogOpen}
          onOpenChange={setAddBomChildDialogOpen}
          ecoId={changeOrderId}
          parentItemId={selectedNode.itemId}
          parentItemNumber={selectedNode.itemNumber}
          currentDesignId={selectedDesignId}
          currentDesignCode={
            designs.find((d) => d.designId === selectedDesignId)?.designCode ||
            designs.find((d) => d.designId === selectedDesignId)?.designName ||
            ''
          }
          branchId={
            designs.find((d) => d.designId === selectedDesignId)?.branchId
          }
          onSuccess={handleAddSuccess}
        />
      )}

      {/* Batch Add to ECO Dialog */}
      <BatchAddToChangeOrderDialog
        open={batchAddDialogOpen}
        onOpenChange={setBatchAddDialogOpen}
        changeOrderId={changeOrderId}
        items={batchSelectedNodes}
        onSuccess={handleBatchAddSuccess}
      />
    </div>
  )
}
