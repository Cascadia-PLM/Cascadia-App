// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Cascadia PLM LLC

import { useCallback, useMemo, useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import '@xyflow/react/dist/style.css'
import { AlertCircle, GitBranch, Loader2 } from 'lucide-react'
import { useTranslation } from 'react-i18next'
import {
  Background,
  Controls,
  MiniMap,
  ReactFlow,
  ReactFlowProvider,
} from '@xyflow/react'
import { changeOrderHistoryGraphView_i18n_namespace } from './ChangeOrderHistoryGraphView.i18n'
import type { Node } from '@xyflow/react'
import type {
  CommitGraphData,
  CommitGraphNode,
} from '@cascadia/commons/versioning/graph-types'
import { CommitNode } from '@/components/versioning/CommitNode'
import {
  BRANCH_COLUMN_WIDTH,
  NODE_HEIGHT,
  NODE_WIDTH,
  computeDagrePositions,
  computeSimpleBranchColumns,
  styleEdges,
} from '@/components/versioning/graph-layout'
import {
  Badge,
  Button,
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
  FullscreenGraphWrapper,
} from '@/components/ui'
import { changeOrderBranchGraphQuery } from '@/query/options/change-orders'
import { useTheme } from '@/theme'

interface ChangeOrderGraphData extends CommitGraphData {
  ecoNumber: string
  ecoName: string
  affectedDesigns: Array<{
    designId: string
    designName: string
    branchId: string
    branchName: string
  }>
}

interface ChangeOrderHistoryGraphViewProps {
  changeOrderId: string
}

const nodeTypes = {
  commitNode: CommitNode,
}

/**
 * Layout commit graph with simple branch-aware horizontal positioning
 */
function layoutChangeOrderGraph(
  nodes: Array<CommitGraphNode>,
  edges: Array<{ source: string; target: string }>,
  mainBranchId: string,
): Array<CommitGraphNode> {
  if (nodes.length === 0) return []

  const dagreGraph = computeDagrePositions(
    nodes,
    edges,
    NODE_WIDTH,
    NODE_HEIGHT,
  )
  const branchColumns = computeSimpleBranchColumns(
    nodes,
    mainBranchId,
    dagreGraph,
  )

  return nodes.map((node) => {
    const dagrePos = dagreGraph.node(node.id)
    const column = branchColumns.get(node.data.branchId) ?? 0

    return {
      ...node,
      position: {
        x: column * BRANCH_COLUMN_WIDTH,
        y: dagrePos.y - NODE_HEIGHT / 2,
      },
    }
  })
}

function ChangeOrderHistoryGraphViewInner({
  changeOrderId,
}: ChangeOrderHistoryGraphViewProps) {
  const { t } = useTranslation(changeOrderHistoryGraphView_i18n_namespace)
  const { theme } = useTheme()
  // Null until the user picks: the server draws the first affected design, and
  // the switcher below reflects that back rather than a second render setting
  // state from the response.
  const [pickedDesignId, setPickedDesignId] = useState<string | null>(null)

  const {
    data: graphData,
    isPending: loading,
    isError,
  } = useQuery(
    changeOrderBranchGraphQuery<ChangeOrderGraphData>(
      changeOrderId,
      pickedDesignId,
    ),
  )
  const error = isError ? t('loadFailed') : null

  const selectedDesignId =
    pickedDesignId ?? graphData?.affectedDesigns[0]?.designId ?? null
  const setSelectedDesignId = setPickedDesignId

  // Handle commit click (no-op for now, could navigate to commit view)
  const handleCommitClick = useCallback((_commitId: string) => {
    // Could implement viewing historical state if needed
  }, [])

  // Process nodes and edges
  const { nodes, edges } = useMemo(() => {
    if (!graphData) return { nodes: [], edges: [] }

    const nodesWithHandlers: Array<CommitGraphNode> = graphData.nodes.map(
      (node) => ({
        ...node,
        data: {
          ...node.data,
          onViewCommit: handleCommitClick,
        },
      }),
    )

    // Layout nodes using original edges (before source/target swap)
    const layoutedNodes = layoutChangeOrderGraph(
      nodesWithHandlers,
      graphData.edges,
      graphData.mainBranchId,
    )

    // Style edges after layout (includes source/target swap for BT visual flow)
    // Eco view uses smoothstep for all edges (parent and merge)
    const styledEdges = styleEdges(graphData.edges, {
      parentEdgeType: 'smoothstep',
    })

    return { nodes: layoutedNodes, edges: styledEdges }
  }, [graphData, handleCommitClick])

  // Get minimap node color
  const getMinimapNodeColor = useCallback((node: Node) => {
    const branchType = (node.data as CommitGraphNode['data']).branchType
    switch (branchType) {
      case 'main':
        return '#22c55e'
      case 'eco':
        return '#f97316'
      case 'workspace':
        return '#3b82f6'
      case 'release':
        return '#a855f7'
      default:
        return '#94a3b8'
    }
  }, [])

  if (loading) {
    return (
      <div className="flex items-center justify-center py-12">
        <Loader2 className="h-8 w-8 animate-spin text-fg-subtle" />
      </div>
    )
  }

  if (error || !graphData) {
    return (
      <Card className="border-warning-border bg-warning-soft">
        <CardContent className="py-4">
          <div className="flex items-center gap-3">
            <AlertCircle className="h-5 w-5 text-warning-fg" />
            <p className="text-warning-fg">{error || t('noHistory')}</p>
          </div>
        </CardContent>
      </Card>
    )
  }

  if (graphData.affectedDesigns.length === 0 || nodes.length === 0) {
    return (
      <Card>
        <CardContent className="py-12">
          <div className="text-center space-y-3">
            <GitBranch className="h-12 w-12 mx-auto text-fg-subtle" />
            <h3 className="text-lg font-medium text-fg">
              {t('noEcoBranches')}
            </h3>
            <p className="text-sm text-fg-secondary max-w-md mx-auto">
              {t('noEcoBranchesDescription')}
            </p>
          </div>
        </CardContent>
      </Card>
    )
  }

  const selectedDesign = graphData.affectedDesigns.find(
    (d) => d.designId === selectedDesignId,
  )

  const legend = (
    <div className="flex items-center gap-4 text-xs">
      <div className="flex items-center gap-1.5">
        <div className="w-3 h-3 rounded-full bg-success" />
        <span className="text-fg-secondary">main</span>
      </div>
      <div className="flex items-center gap-1.5">
        <div className="w-3 h-3 rounded-full bg-warning" />
        <span className="text-fg-secondary">
          {selectedDesign?.branchName || t('changeOrderBranch')}
        </span>
      </div>
      <div className="flex items-center gap-1.5">
        <div className="w-6 h-0.5 bg-surface-stronger" />
        <span className="text-fg-secondary">{t('parentEdge')}</span>
      </div>
      <div className="flex items-center gap-1.5">
        <div
          className="w-6 h-0.5 bg-warning"
          style={{ borderStyle: 'dashed' }}
        />
        <span className="text-fg-secondary">{t('mergeEdge')}</span>
      </div>
    </div>
  )

  return (
    <div className="space-y-6">
      {/* Design selector if multiple designs */}
      {graphData.affectedDesigns.length > 1 && (
        <Card>
          <CardHeader>
            <CardTitle>{t('designSelection')}</CardTitle>
            <CardDescription>{t('designSelectionDescription')}</CardDescription>
          </CardHeader>
          <CardContent>
            <div className="flex flex-wrap gap-2">
              {graphData.affectedDesigns.map((design) => (
                <Button
                  key={design.designId}
                  variant={
                    selectedDesignId === design.designId ? 'default' : 'outline'
                  }
                  onClick={() => setSelectedDesignId(design.designId)}
                >
                  {design.designName}
                  <Badge variant="secondary" className="ml-2">
                    {design.branchName}
                  </Badge>
                </Button>
              ))}
            </div>
          </CardContent>
        </Card>
      )}

      {/* Graph */}
      <FullscreenGraphWrapper
        title={t('branchHistory', {
          design: selectedDesign?.designName || '',
        })}
        subtitle={t('commitCount', { count: nodes.length })}
        inlineHeight="600px"
        footer={legend}
      >
        <div className="h-full rounded-lg border border-border-strong overflow-hidden">
          <ReactFlow
            nodes={nodes}
            edges={edges}
            nodeTypes={nodeTypes}
            colorMode={theme}
            fitView
            fitViewOptions={{ padding: 0.2 }}
            attributionPosition="bottom-left"
            minZoom={0.25}
            maxZoom={1.5}
            nodesDraggable={false}
            nodesConnectable={false}
            elementsSelectable={true}
            className="bg-canvas"
          >
            <Background gap={20} size={1} />
            <Controls showInteractive={false} />
            <MiniMap
              nodeColor={getMinimapNodeColor}
              maskColor="rgba(0, 0, 0, 0.1)"
              className="!bg-surface !border-border-strong"
            />
          </ReactFlow>
        </div>
      </FullscreenGraphWrapper>
    </div>
  )
}

export function ChangeOrderHistoryGraphView(
  props: ChangeOrderHistoryGraphViewProps,
) {
  return (
    <ReactFlowProvider>
      <ChangeOrderHistoryGraphViewInner {...props} />
    </ReactFlowProvider>
  )
}
