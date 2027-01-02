// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Cascadia PLM LLC

import { useTranslation } from 'react-i18next'
import { Background, Controls, ReactFlow } from '@xyflow/react'
import '@xyflow/react/dist/style.css'
import { GitBranch, RefreshCw } from 'lucide-react'
import { relationshipGraphView_i18n_namespace } from './GraphView.i18n'
import type { DirectionMode } from './types'
import type { useRelationshipGraph } from './useRelationshipGraph'
import { common_i18n_namespace } from '@/i18n/common.i18n'
import { EdgeDirectionLegend } from '@/components/graph/EdgeDirectionLegend'
import {
  Button,
  Card,
  CardContent,
  FullscreenGraphWrapper,
} from '@/components/ui'
import { NativeSelect } from '@/components/ui/NativeSelect'
import { FilterChip } from '@/components/ui/FilterChip'

/**
 * The relationship graph tab: filters, then a React Flow canvas.
 *
 * Pure rendering. Every piece of state it reads is owned by
 * `useRelationshipGraph`, called from the panel — see that file for why the
 * expansion caches cannot live here.
 */
export function GraphView({
  graph,
  theme,
}: {
  graph: ReturnType<typeof useRelationshipGraph>
  theme: 'light' | 'dark'
}) {
  const { t } = useTranslation(relationshipGraphView_i18n_namespace)
  const { t: tc } = useTranslation(common_i18n_namespace)
  return (
    <Card>
      <CardContent className="pt-6">
        {/* Graph Controls */}
        <div className="flex items-center justify-between mb-4 pb-4 border-b border-border-strong">
          <div className="flex items-center gap-4">
            <div className="flex items-center gap-2">
              <label className="text-sm text-fg-secondary">{tc('mode')}:</label>
              <NativeSelect
                aria-label={tc('mode')}
                value={graph.direction}
                onChange={(e) =>
                  graph.setDirection(e.target.value as DirectionMode)
                }
                disabled={graph.loading}
              >
                <option value="all">{t('allRelationships')}</option>
                <option value="outgoing">{t('outgoing')}</option>
                <option value="incoming">{t('incoming')}</option>
              </NativeSelect>
            </div>
            <div className="flex items-center gap-2">
              <label className="text-sm text-fg-secondary">{t('depth')}:</label>
              <NativeSelect
                aria-label={t('depth')}
                value={graph.depth}
                onChange={(e) => graph.setDepth(parseInt(e.target.value, 10))}
                disabled={graph.loading}
              >
                <option value={0}>{t('thisOnly')}</option>
                {[1, 2, 3, 4, 5].map((level) => (
                  <option key={level} value={level}>
                    {t('levels', { count: level })}
                  </option>
                ))}
              </NativeSelect>
            </div>
          </div>
          <Button
            aria-label={tc('refresh')}
            variant="outline"
            size="sm"
            onClick={() => graph.refetch()}
            disabled={graph.loading}
          >
            <RefreshCw
              className={`h-4 w-4 ${graph.loading ? 'animate-spin' : ''}`}
            />
          </Button>
        </div>

        {/* Relationship Type Filter */}
        {graph.availableTypes.length > 0 && (
          <div className="mb-4 pb-4 border-b border-border-strong">
            <div className="flex items-center justify-between mb-2">
              <label className="text-sm font-medium text-fg-secondary">
                {t('relationshipTypes')}
              </label>
              <div className="flex gap-2">
                <button
                  type="button"
                  onClick={() => graph.clearTypes()}
                  disabled={graph.loading || graph.selectedTypes.length === 0}
                  className="text-xs text-accent-fg hover:text-accent-fg disabled:opacity-50 disabled:cursor-not-allowed"
                >
                  {tc('all')}
                </button>
                <span className="text-xs text-fg-subtle">|</span>
                <button
                  type="button"
                  onClick={graph.selectAllTypes}
                  disabled={
                    graph.loading ||
                    graph.selectedTypes.length === graph.availableTypes.length
                  }
                  className="text-xs text-accent-fg hover:text-accent-fg disabled:opacity-50 disabled:cursor-not-allowed"
                >
                  {tc('none')}
                </button>
              </div>
            </div>
            <div className="flex flex-wrap gap-2">
              {graph.availableTypes.map((type) => (
                <FilterChip
                  key={type}
                  onClick={() => graph.toggleType(type)}
                  selected={
                    graph.selectedTypes.length === 0 ||
                    graph.selectedTypes.includes(type)
                  }
                  disabled={graph.loading}
                >
                  {type}
                </FilterChip>
              ))}
            </div>
          </div>
        )}

        {/* Graph Display */}
        {graph.error ? (
          <div className="text-center py-8">
            <p className="text-danger-fg">{graph.error}</p>
            <Button
              variant="outline"
              size="sm"
              className="mt-3"
              onClick={() => graph.refetch()}
            >
              <RefreshCw className="h-4 w-4 mr-1" />
              {tc('retry')}
            </Button>
          </div>
        ) : graph.loading && graph.nodes.length === 0 ? (
          <div className="flex items-center justify-center py-12 text-fg-muted">
            <RefreshCw className="h-6 w-6 animate-spin mr-2" />
            {t('loading')}
          </div>
        ) : graph.nodes.length === 0 ? (
          <div className="text-center py-8">
            <GitBranch className="h-12 w-12 mx-auto mb-4 opacity-50 text-fg-subtle" />
            <p className="text-fg-muted">{t('noRelationships')}</p>
          </div>
        ) : (
          <FullscreenGraphWrapper
            title={t('relationshipGraph')}
            subtitle={t('subtitle', {
              items: graph.nodes.length,
              rels: graph.edges.length,
            })}
            inlineHeight="500px"
            headerControls={
              <Button
                aria-label={tc('refresh')}
                variant="outline"
                size="sm"
                onClick={() => graph.refetch()}
                disabled={graph.loading}
              >
                <RefreshCw
                  className={`h-4 w-4 ${graph.loading ? 'animate-spin' : ''}`}
                />
              </Button>
            }
            footer={
              <div className="text-sm text-fg-secondary">
                <p>
                  {t('showing', {
                    items: graph.nodes.length,
                    rels: graph.edges.length,
                  })}
                </p>
                <div className="mt-2">
                  <EdgeDirectionLegend example={t('directionExample')} />
                </div>
                <p className="mt-1 text-xs">{t('zoomHelp')}</p>
              </div>
            }
          >
            <div className="h-full rounded-lg border border-border bg-canvas">
              <ReactFlow
                nodes={graph.nodes}
                edges={graph.edges}
                onNodesChange={graph.onNodesChange}
                onEdgesChange={graph.onEdgesChange}
                nodeTypes={graph.nodeTypes}
                edgeTypes={graph.edgeTypes}
                onInit={(instance) => {
                  graph.reactFlowRef.current = instance
                }}
                colorMode={theme}
                fitView
                attributionPosition="bottom-right"
                minZoom={0.1}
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
  )
}
