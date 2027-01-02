// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Cascadia PLM LLC

import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import {
  Background,
  Controls,
  MarkerType,
  Panel,
  ReactFlow,
  ReactFlowProvider,
  addEdge,
  useEdgesState,
  useNodesState,
} from '@xyflow/react'
import '@xyflow/react/dist/style.css'
import dagre from 'dagre'
import { LayoutGrid, Loader2, Plus, Save } from 'lucide-react'
import { useTranslation } from 'react-i18next'
import { lifecycleInstanceEditor_i18n_namespace } from './LifecycleInstanceEditor.i18n'
import { InstanceStatePropertiesPanel } from './InstanceStatePropertiesPanel'
import { InstanceTransitionPropertiesPanel } from './InstanceTransitionPropertiesPanel'
import type { Connection, Edge, Node, OnConnect } from '@xyflow/react'
import type { StateNodeType } from '@/components/lifecycles/StateNode'
import type { TransitionEdgeType } from '@/components/lifecycles/TransitionEdge'
import type {
  InstanceState,
  InstanceTransition,
  LifecycleState,
} from '@cascadia/commons/lifecycles/types'
import { StateNode } from '@/components/lifecycles/StateNode'
import { TransitionEdge } from '@/components/lifecycles/TransitionEdge'
import { Button } from '@/components/ui/Button'
import { useTheme } from '@/theme'
import { apiErrorFromResponse } from '@/api/client'
import { common_i18n_namespace } from '@/i18n/common.i18n'

interface LifecycleInstanceEditorProps {
  changeOrderId: string
  instanceId: string
  states: Array<LifecycleState>
  transitions: Array<InstanceTransition>
  currentState: string
  canEdit: boolean
  onStructureChange?: () => void
}

const nodeTypes = {
  stateNode: StateNode,
}

const edgeTypes = {
  transitionEdge: TransitionEdge,
}

// Dagre layout for auto-arranging nodes
function getLayoutedElements(
  nodes: Array<Node>,
  edges: Array<Edge>,
  direction: 'TB' | 'LR' = 'TB',
): { nodes: Array<Node>; edges: Array<Edge> } {
  const dagreGraph = new dagre.graphlib.Graph()
  dagreGraph.setDefaultEdgeLabel(() => ({}))

  const nodeWidth = 180
  const nodeHeight = 80

  // Kept in step with `withLayout` in items/default-lifecycles.ts — see
  // the note there on why the separations are wider than the boxes need.
  dagreGraph.setGraph({
    rankdir: direction,
    ranksep: 120,
    nodesep: 120,
    marginx: 20,
    marginy: 20,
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

function WorkflowInstanceEditorInner({
  changeOrderId,
  states,
  transitions,
  currentState,
  canEdit,
  onStructureChange,
}: LifecycleInstanceEditorProps) {
  const { t } = useTranslation(lifecycleInstanceEditor_i18n_namespace)
  const { t: tc } = useTranslation(common_i18n_namespace)
  const { theme } = useTheme()
  // Convert states/transitions to React Flow nodes/edges
  const initialNodes = useMemo((): Array<StateNodeType> => {
    return states.map((state) => ({
      id: state.id,
      type: 'stateNode',
      position: state.position || { x: 0, y: 0 },
      data: {
        state,
        isCurrent: state.id === currentState,
      },
    }))
  }, [])

  const initialEdges = useMemo((): Array<TransitionEdgeType> => {
    return transitions.map((transition) => ({
      id: transition.id,
      source: transition.fromStateId,
      target: transition.toStateId,
      type: 'transitionEdge',
      markerEnd: { type: MarkerType.ArrowClosed },
      data: {
        transition,
        kind: 'workflow' as const,
        readOnly: !canEdit,
      },
    }))
  }, [])

  const [nodes, setNodes, onNodesChange] = useNodesState(initialNodes)
  const [edges, setEdges, onEdgesChange] = useEdgesState(initialEdges)
  const [selectedState, setSelectedState] = useState<InstanceState | null>(null)
  const [selectedTransition, setSelectedTransition] =
    useState<InstanceTransition | null>(null)
  const [isSaving, setIsSaving] = useState(false)
  const [hasChanges, setHasChanges] = useState(false)
  const [error, setError] = useState<string | null>(null)

  const isInitialRender = useRef(true)

  // Track changes
  useEffect(() => {
    if (isInitialRender.current) {
      isInitialRender.current = false
      return
    }
    setHasChanges(true)
  }, [nodes, edges])

  // Update node data to show current state highlighting. Returns the same
  // array when nothing moved, so the mount pass — where `initialNodes` already
  // set `isCurrent` — does not re-render and trip the change tracker above
  // into offering "Save Changes" on an untouched workflow.
  useEffect(() => {
    setNodes((nds) =>
      nds.some((node) => node.data.isCurrent !== (node.id === currentState))
        ? nds.map((node) => ({
            ...node,
            data: {
              ...node.data,
              isCurrent: node.id === currentState,
            },
          }))
        : nds,
    )
  }, [currentState, setNodes])

  // Handle node selection
  const handleNodeClick = useCallback(
    (_event: React.MouseEvent, node: Node) => {
      const state = nodes.find((n) => n.id === node.id)?.data
        .state as InstanceState
      setSelectedState(state)
      setSelectedTransition(null)
    },
    [nodes],
  )

  // Handle edge selection
  const handleEdgeClick = useCallback(
    (_event: React.MouseEvent, edge: Edge) => {
      const transition = edges.find((e) => e.id === edge.id)?.data
        ?.transition as InstanceTransition
      setSelectedTransition(transition)
      setSelectedState(null)
    },
    [edges],
  )

  // Handle pane click to deselect
  const handlePaneClick = useCallback(() => {
    setSelectedState(null)
    setSelectedTransition(null)
  }, [])

  // Handle connecting nodes (creating transitions)
  const onConnect: OnConnect = useCallback(
    (params: Connection) => {
      if (!canEdit) return

      const newTransition: InstanceTransition = {
        id: `transition-${Date.now()}`,
        name: t('newTransition'),
        fromStateId: params.source,
        toStateId: params.target,
      }

      setEdges((eds) =>
        addEdge(
          {
            ...params,
            id: newTransition.id,
            type: 'transitionEdge',
            markerEnd: { type: MarkerType.ArrowClosed },
            data: {
              transition: newTransition,
              kind: 'workflow',
              readOnly: false,
            },
          },
          eds,
        ),
      )
    },
    [canEdit, setEdges],
  )

  // Add new state
  const addState = useCallback(() => {
    if (!canEdit) return

    const newState: InstanceState = {
      id: `state-${Date.now()}`,
      name: t('newState'),
      color: 'blue',
      isInitial: false,
      isFinal: false,
      position: { x: 250, y: 150 },
    }

    setNodes((nds) => [
      ...nds,
      {
        id: newState.id,
        type: 'stateNode',
        position: newState.position!,
        data: { state: newState, isCurrent: false },
      },
    ])
  }, [canEdit, setNodes])

  // Update state
  const updateState = useCallback(
    (updatedState: InstanceState) => {
      setNodes((nds) =>
        nds.map((node) =>
          node.id === updatedState.id
            ? {
                ...node,
                data: {
                  ...node.data,
                  state: updatedState,
                },
              }
            : node,
        ),
      )
      setSelectedState(updatedState)
    },
    [setNodes],
  )

  // Delete state
  const deleteState = useCallback(
    (stateId: string) => {
      if (!canEdit || stateId === currentState) return

      setNodes((nds) => nds.filter((node) => node.id !== stateId))
      setEdges((eds) =>
        eds.filter(
          (edge) => edge.source !== stateId && edge.target !== stateId,
        ),
      )
      setSelectedState(null)
    },
    [canEdit, currentState, setNodes, setEdges],
  )

  // Update transition
  const updateTransition = useCallback(
    (updatedTransition: InstanceTransition) => {
      setEdges((eds) =>
        eds.map((edge) =>
          edge.id === updatedTransition.id
            ? {
                ...edge,
                data: {
                  ...edge.data,
                  transition: updatedTransition,
                },
              }
            : edge,
        ),
      )
      setSelectedTransition(updatedTransition)
    },
    [setEdges],
  )

  // Delete transition
  const deleteTransition = useCallback(
    (transitionId: string) => {
      if (!canEdit) return

      setEdges((eds) => eds.filter((edge) => edge.id !== transitionId))
      setSelectedTransition(null)
    },
    [canEdit, setEdges],
  )

  // Auto layout
  const autoLayout = useCallback(() => {
    const { nodes: layoutedNodes, edges: layoutedEdges } = getLayoutedElements(
      nodes,
      edges,
    )
    setNodes(layoutedNodes as Array<StateNodeType>)
    setEdges(layoutedEdges as Array<TransitionEdgeType>)
  }, [nodes, edges, setNodes, setEdges])

  // Save changes
  const handleSave = useCallback(async () => {
    setIsSaving(true)
    setError(null)

    try {
      // Extract states with positions from nodes
      const updatedStates: Array<LifecycleState> = nodes.map((node) => ({
        ...node.data.state,
        position: node.position,
      }))

      // Extract transitions from edges
      // React Flow types an edge's `data` as optional; every edge here is
      // created with it set, so skip any that somehow lack a transition rather
      // than emit a partial one.
      const updatedTransitions: Array<InstanceTransition> = edges.flatMap(
        (edge) => {
          const transition = edge.data?.transition
          if (!transition) return []
          return [
            { ...transition, fromStateId: edge.source, toStateId: edge.target },
          ]
        },
      )

      const response = await fetch(
        `/api/v1/change-orders/${changeOrderId}/workflow/structure`,
        {
          method: 'PUT',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            states: updatedStates,
            transitions: updatedTransitions,
          }),
        },
      )

      if (!response.ok) {
        throw await apiErrorFromResponse(response, t('failedSave'))
      }

      setHasChanges(false)
      onStructureChange?.()
    } catch (err) {
      setError(err instanceof Error ? err.message : t('failedSave'))
    } finally {
      setIsSaving(false)
    }
  }, [nodes, edges, changeOrderId, onStructureChange, t])

  // Update node/edge data with callbacks
  const nodesWithCallbacks = useMemo(() => {
    return nodes.map((node) => ({
      ...node,
      data: {
        ...node.data,
        onEdit: canEdit
          ? (state: LifecycleState) => setSelectedState(state)
          : undefined,
        onDelete:
          canEdit && node.id !== currentState
            ? (stateId: string) => deleteState(stateId)
            : undefined,
      },
    }))
  }, [nodes, canEdit, currentState, deleteState])

  const edgesWithCallbacks = useMemo(() => {
    return edges.map((edge) => ({
      ...edge,
      data: {
        ...edge.data,
        onEdit: canEdit
          ? (transition: InstanceTransition) =>
              setSelectedTransition(transition)
          : undefined,
        onDelete: canEdit
          ? (transitionId: string) => deleteTransition(transitionId)
          : undefined,
      },
    }))
  }, [edges, canEdit, deleteTransition])

  return (
    <div className="h-full w-full relative">
      <ReactFlow
        nodes={nodesWithCallbacks}
        edges={edgesWithCallbacks}
        onNodesChange={canEdit ? onNodesChange : undefined}
        onEdgesChange={canEdit ? (onEdgesChange as any) : undefined}
        onConnect={canEdit ? onConnect : undefined}
        onNodeClick={handleNodeClick}
        onEdgeClick={handleEdgeClick}
        onPaneClick={handlePaneClick}
        nodeTypes={nodeTypes}
        edgeTypes={edgeTypes}
        colorMode={theme}
        fitView
        minZoom={0.5}
        maxZoom={2}
        defaultEdgeOptions={{
          type: 'transitionEdge',
          markerEnd: { type: MarkerType.ArrowClosed },
        }}
      >
        <Background />
        <Controls />

        {/* Toolbar */}
        <Panel position="top-left" className="flex gap-2">
          {canEdit && (
            <>
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={addState}
              >
                <Plus className="h-4 w-4 mr-1" />
                {t('addState')}
              </Button>
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={autoLayout}
              >
                <LayoutGrid className="h-4 w-4 mr-1" />
                {t('autoLayout')}
              </Button>
            </>
          )}
        </Panel>

        {/* Save button */}
        <Panel position="top-right" className="flex flex-col gap-2">
          {canEdit && hasChanges && (
            <Button
              type="button"
              variant="default"
              size="sm"
              onClick={handleSave}
              disabled={isSaving}
            >
              {isSaving ? (
                <Loader2 className="h-4 w-4 mr-1 animate-spin" />
              ) : (
                <Save className="h-4 w-4 mr-1" />
              )}
              {tc('saveChanges')}
            </Button>
          )}
          {error && (
            <div className="max-w-xs p-3 text-sm text-danger-fg bg-danger-soft border border-danger-border rounded-md">
              {error}
            </div>
          )}
        </Panel>
      </ReactFlow>

      {/* Properties panels */}
      {selectedState && (
        <div className="absolute top-4 right-4 z-10">
          <InstanceStatePropertiesPanel
            state={selectedState}
            isCurrent={selectedState.id === currentState}
            onUpdate={updateState}
            onClose={() => setSelectedState(null)}
            readOnly={!canEdit}
            changeOrderId={changeOrderId}
          />
        </div>
      )}

      {selectedTransition && (
        <div className="absolute top-4 right-4 z-10">
          <InstanceTransitionPropertiesPanel
            transition={selectedTransition}
            onUpdate={updateTransition}
            onDelete={deleteTransition}
            onClose={() => setSelectedTransition(null)}
            readOnly={!canEdit}
          />
        </div>
      )}
    </div>
  )
}

// Main component with provider
export function LifecycleInstanceEditor(props: LifecycleInstanceEditorProps) {
  return (
    <ReactFlowProvider>
      <WorkflowInstanceEditorInner {...props} />
    </ReactFlowProvider>
  )
}
