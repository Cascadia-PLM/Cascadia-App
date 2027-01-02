// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Cascadia PLM LLC

import { useCallback, useEffect, useMemo, useState } from 'react'
import {
  ChevronDown,
  ChevronRight,
  Eye,
  Filter,
  Loader2,
  Plus,
  X,
} from 'lucide-react'
import { useQuery } from '@tanstack/react-query'
import { useTranslation } from 'react-i18next'
import { formatRevision } from '@cascadia/commons/types/lifecycle'
import { ChangeOrderTreeTable } from './ChangeOrderTreeTable'
import { AddPartFromDesignDialog } from './AddPartFromDesignDialog'
import { changeOrderDesignStructureTree_i18n_namespace } from './ChangeOrderDesignStructureTree.i18n'
import type { BOMTreeNode } from './ChangeOrderTreeTable'
import type { OrphanItem } from '@cascadia/commons/types/bom'
import { useTreeSelection } from '@/components/bom/useTreeSelection'
import { RestrictedStructureNotice } from '@/components/bom/RestrictedStructureNotice'
import { Badge, Button, Card, CardContent } from '@/components/ui'
import { common_i18n_namespace } from '@/i18n/common.i18n'
import {
  changeOrderDesignStructureQuery,
  useInvalidateResources,
} from '@/query'

interface ChangeOrderBranch {
  id: string
  mergeStatus: string
  itemsAffected: number
}

const NO_EXPANDED_NODES = new Set<string>()

interface ChangeOrderDesignStructureTreeProps {
  designId: string
  designName: string
  designCode?: string
  designType?: string
  branchId?: string | null
  changeOrderId: string
  readOnly?: boolean
  /**
   * The change order itself reaches past what the viewer can read, which the
   * panel above already says once for all its designs. A structure’s
   * `hasRestricted` counts that reach as well, so without this every tree
   * would repeat the panel’s notice.
   */
  changeOrderRestricted?: boolean
  onAddToChangeOrder: (node: BOMTreeNode, designId: string) => void
  onAddChild?: (node: BOMTreeNode, designId: string) => void
  onBatchAddToChangeOrder?: (
    nodes: Array<BOMTreeNode>,
    designId: string,
  ) => void
  onItemsAdded?: () => void
}

/**
 * The existing add-item dialogs operate on the common BOM node shape, but a
 * design's non-BOM items cross the wire as OrphanItem (`id` instead of
 * `itemId`). Normalize only the shared item fields here so Documents,
 * Software, Requirements, and Parts excluded from the structure can use the
 * same server-resolved ECO action flow as BOM nodes.
 */
function orphanAsCandidate(item: OrphanItem, designId: string): BOMTreeNode {
  return {
    itemId: item.id,
    itemNumber: item.itemNumber,
    name: item.name,
    revision: item.revision,
    state: item.state,
    itemType: item.itemType,
    designId,
    isInEco: item.isInEco,
    isBranchChanged: item.isBranchChanged,
    changeAction: item.changeAction,
  }
}

/**
 * One design's BOM tree as a change order sees it: which items the change
 * order touches and what it does to them, and the design's items outside the
 * tree.
 *
 * Past the ~400-line guideline. The seam is the column filters: `columnFilters`
 * and everything derived from it — the matcher, the flattening, the filtered
 * roots and orphans — is state only the toolbar and the table read, and is a
 * hook; the Other Items table below the tree is a component. Split there when
 * either next grows.
 */
export function ChangeOrderDesignStructureTree({
  designId,
  designName,
  designCode,
  designType,
  branchId,
  changeOrderId,
  readOnly = false,
  changeOrderRestricted = false,
  onAddToChangeOrder: onAddToChangeOrder,
  onAddChild,
  onBatchAddToChangeOrder: onBatchAddToChangeOrder,
  onItemsAdded,
}: ChangeOrderDesignStructureTreeProps) {
  const { t } = useTranslation(changeOrderDesignStructureTree_i18n_namespace)
  const { t: tc } = useTranslation(common_i18n_namespace)
  const invalidate = useInvalidateResources()

  const {
    data: structure,
    isPending: loading,
    error: structureError,
  } = useQuery(
    changeOrderDesignStructureQuery<BOMTreeNode, OrphanItem, ChangeOrderBranch>(
      changeOrderId,
      designId,
    ),
  )

  const roots = structure?.roots ?? []
  const orphans = structure?.orphans ?? []
  const orphanNodes = useMemo(
    () => orphans.map((item) => orphanAsCandidate(item, designId)),
    [orphans, designId],
  )
  const changeOrderBranch = structure?.ecoBranch ?? null
  const error = structureError ? t('loadFailed') : null

  const fetchStructure = () => invalidate('change-orders')

  const [expandedNodes, setExpandedNodes] = useState<Set<string>>(new Set())
  const [isCollapsed, setIsCollapsed] = useState(false)
  const [addFromDesignOpen, setAddFromDesignOpen] = useState(false)

  // Column filter state
  const [columnFilters, setColumnFilters] = useState<Record<string, unknown>>(
    {},
  )

  const handleColumnFilterChange = useCallback(
    (columnId: string, value: unknown) => {
      setColumnFilters((prev) => {
        const next = { ...prev }
        // Remove filter if empty
        const isEmpty =
          value === '' ||
          value === undefined ||
          value === null ||
          (Array.isArray(value) && value.length === 0)
        if (isEmpty) {
          delete next[columnId]
        } else {
          next[columnId] = value
        }
        return next
      })
    },
    [],
  )

  const clearAllFilters = useCallback(() => {
    setColumnFilters({})
  }, [])

  const hasActiveFilters = Object.keys(columnFilters).length > 0

  // Selection only excludes items already in this ECO. The add dialogs ask
  // the server for each item's configured lifecycle actions and explain why an
  // item is blocked; using the Part lifecycle here incorrectly disabled
  // Software, Documents, Requirements, and custom lifecycle assignments.
  const isEligible = useCallback((node: BOMTreeNode) => !node.isInEco, [])
  const selection = useTreeSelection({ isEligible })

  // Node matching function for filters
  const nodeMatchesFilters = useCallback(
    (
      node: {
        itemNumber: string
        name: string | null
        revision: string
        state: string
        isInEco?: boolean
        changeAction?: string | null
      },
      filters: Record<string, unknown>,
    ): boolean => {
      for (const [key, value] of Object.entries(filters)) {
        if (value === undefined || value === null || value === '') continue
        if (Array.isArray(value) && value.length === 0) continue

        switch (key) {
          case 'item': {
            const search = (value as string).toLowerCase()
            if (!node.itemNumber.toLowerCase().includes(search)) return false
            break
          }
          case 'name': {
            const search = (value as string).toLowerCase()
            if (!(node.name ?? '').toLowerCase().includes(search)) return false
            break
          }
          case 'rev': {
            const search = (value as string).toLowerCase()
            if (!formatRevision(node.revision).toLowerCase().includes(search))
              return false
            break
          }
          case 'state': {
            const search = String(value).toLowerCase()
            if (!node.state.toLowerCase().includes(search)) return false
            break
          }
          case 'action': {
            const selected = value as Array<string>
            let matches = false
            for (const s of selected) {
              if (s === '__not_in_eco__') {
                if (!node.isInEco) {
                  matches = true
                  break
                }
              } else if (s === '__in_eco__') {
                if (node.isInEco && !node.changeAction) {
                  matches = true
                  break
                }
              } else {
                if (node.isInEco && node.changeAction === s) {
                  matches = true
                  break
                }
              }
            }
            if (!matches) return false
            break
          }
        }
      }
      return true
    },
    [],
  )

  // Flatten entire tree into a list of leaf-level nodes (no children)
  const flattenTree = useCallback(
    (nodes: Array<BOMTreeNode>): Array<BOMTreeNode> => {
      const result: Array<BOMTreeNode> = []
      const walk = (items: Array<BOMTreeNode>) => {
        for (const node of items) {
          // Push a shallow copy without children so it renders as a flat row
          result.push({ ...node, children: undefined })
          if (node.children?.length) walk(node.children)
        }
      }
      walk(nodes)
      return result
    },
    [],
  )

  // Compute filtered data
  const { filteredRoots, filteredOrphanNodes, filteredResultCount } =
    useMemo(() => {
      if (!hasActiveFilters) {
        return {
          filteredRoots: roots,
          filteredOrphanNodes: orphanNodes,
          filteredResultCount: -1, // sentinel: not filtered
        }
      }

      // Flatten tree and filter
      const allNodes = flattenTree(roots)
      const matchingNodes = allNodes.filter((n) =>
        nodeMatchesFilters(n, columnFilters),
      )

      // Filter orphans too
      const matchingOrphans = orphanNodes.filter((node) =>
        nodeMatchesFilters(node, columnFilters),
      )

      return {
        filteredRoots: matchingNodes,
        filteredOrphanNodes: matchingOrphans,
        filteredResultCount: matchingNodes.length + matchingOrphans.length,
      }
    }, [
      roots,
      orphanNodes,
      columnFilters,
      hasActiveFilters,
      flattenTree,
      nodeMatchesFilters,
    ])

  // Update visible nodes whenever roots/expansion/filters change
  useEffect(() => {
    selection.setVisibleNodes(
      [...filteredRoots, ...filteredOrphanNodes],
      hasActiveFilters ? new Set() : expandedNodes,
    )
  }, [
    filteredRoots,
    filteredOrphanNodes,
    expandedNodes,
    hasActiveFilters,
    selection.setVisibleNodes,
  ])

  // Clear selection when filters change
  useEffect(() => {
    selection.clearSelection()
  }, [columnFilters])

  // Toggle node expansion
  const toggleNode = (itemId: string) => {
    if (hasActiveFilters) return // no-op when filtered (flat view)
    setExpandedNodes((prev) => {
      const next = new Set(prev)
      if (next.has(itemId)) {
        next.delete(itemId)
      } else {
        next.add(itemId)
      }
      return next
    })
  }

  // Expand all nodes
  const expandAll = () => {
    const allIds = new Set<string>()
    const collectIds = (nodes: Array<BOMTreeNode>) => {
      nodes.forEach((node) => {
        if (node.children && node.children.length > 0) {
          allIds.add(node.itemId)
          collectIds(node.children)
        }
      })
    }
    collectIds(roots)
    setExpandedNodes(allIds)
  }

  // Collapse all nodes
  const collapseAll = () => {
    setExpandedNodes(new Set())
  }

  // Expand only the paths needed to reveal affected items
  const showAffectedItems = () => {
    const idsToExpand = new Set<string>()
    const walk = (node: BOMTreeNode, ancestors: Array<string>) => {
      if (node.isInEco) {
        for (const id of ancestors) {
          idsToExpand.add(id)
        }
      }
      if (node.children) {
        for (const child of node.children) {
          walk(child, [...ancestors, node.itemId])
        }
      }
    }
    for (const root of roots) {
      walk(root, [])
    }
    setExpandedNodes(idsToExpand)
  }

  // Handle add to ECO
  const handleAddToChangeOrder = (node: BOMTreeNode) => {
    onAddToChangeOrder(node, designId)
  }

  // Handle add child
  const handleAddChild = (node: BOMTreeNode) => {
    onAddChild?.(node, designId)
  }

  // Handle batch add
  const handleBatchAdd = () => {
    if (!onBatchAddToChangeOrder || selection.selectedCount === 0) return

    // Collect full BOMTreeNode objects for selected IDs
    const selectedNodes = new Map<string, BOMTreeNode>()
    const collect = (nodes: Array<BOMTreeNode>) => {
      for (const node of nodes) {
        if (selection.selectedIds.has(node.itemId)) {
          selectedNodes.set(node.itemId, node)
        }
        if (node.children) collect(node.children)
      }
    }
    // Search both the BOM tree and the flat list of non-BOM items.
    collect(filteredRoots)
    collect(filteredOrphanNodes)

    onBatchAddToChangeOrder([...selectedNodes.values()], designId)
    selection.clearSelection()
  }

  // Whether to show selection UI
  const showSelection = !readOnly && !!onBatchAddToChangeOrder
  const bomExpandedNodes = hasActiveFilters ? NO_EXPANDED_NODES : expandedNodes
  const bomSelectionState = selection.getSelectionStateForNodes(
    filteredRoots,
    bomExpandedNodes,
  )
  const orphanSelectionState = selection.getSelectionStateForNodes(
    filteredOrphanNodes,
    NO_EXPANDED_NODES,
  )

  // Get state badge variant
  // Count active filters
  const activeFilterCount = Object.keys(columnFilters).length
  const filtersLabel = t(activeFilterCount === 1 ? 'filterOne' : 'filterMany', {
    count: activeFilterCount,
  })
  const resultsLabel = t(
    filteredResultCount === 1 ? 'resultOne' : 'resultMany',
    { count: filteredResultCount },
  )

  return (
    <Card>
      {/* Design Header */}
      <div
        className="flex h-9 items-center gap-2 px-3 cursor-pointer hover:bg-surface-muted"
        onClick={() => setIsCollapsed(!isCollapsed)}
      >
        <button
          type="button"
          className="p-0.5"
          aria-label={isCollapsed ? tc('expand') : tc('collapse')}
          aria-expanded={!isCollapsed}
        >
          {isCollapsed ? (
            <ChevronRight className="h-4 w-4 text-fg-muted" />
          ) : (
            <ChevronDown className="h-4 w-4 text-fg-muted" />
          )}
        </button>
        <div className="flex items-center gap-2">
          <h3 className="text-sm font-semibold text-fg">
            {designName || designCode || t('untitledDesign')}
          </h3>
          {designCode && designName && designCode !== designName && (
            <span className="font-mono text-xs text-fg-muted">
              {designCode}
            </span>
          )}
        </div>
        {changeOrderBranch && (
          <span className="ml-auto text-xs text-fg-muted">
            {t('affectedCount', {
              count: changeOrderBranch.itemsAffected,
            })}
          </span>
        )}
      </div>

      {/* Collapsible content */}
      {!isCollapsed && (
        <CardContent className="pt-0">
          {loading ? (
            <div className="flex items-center justify-center py-8">
              <Loader2 className="h-5 w-5 animate-spin text-fg-subtle" />
            </div>
          ) : error ? (
            <div className="text-center py-4 text-sm text-danger-fg">
              {error}
            </div>
          ) : (
            <>
              {structure?.hasRestricted && !changeOrderRestricted && (
                <RestrictedStructureNotice className="mb-4" />
              )}

              {/* Toolbar */}
              <div className="flex items-center justify-between gap-2 mb-2">
                {/* Selection toolbar + filter info (left) */}
                <div className="flex items-center gap-2">
                  {showSelection && selection.selectedCount > 0 && (
                    <>
                      <Badge variant="default" className="text-xs">
                        {t('selectedCount', { count: selection.selectedCount })}
                      </Badge>
                      <Button size="sm" onClick={handleBatchAdd}>
                        <Plus className="h-3.5 w-3.5 mr-1" />
                        {t('addSelectedToEco')}
                      </Button>
                      <Button
                        variant="ghost"
                        size="sm"
                        onClick={selection.clearSelection}
                      >
                        <X className="h-3.5 w-3.5 mr-1" />
                        {tc('clear')}
                      </Button>
                    </>
                  )}
                  {hasActiveFilters && (
                    <>
                      <Badge variant="outline" className="text-xs gap-1">
                        <Filter className="h-3 w-3" />
                        {t('filtersBadge', {
                          filters: filtersLabel,
                          results: resultsLabel,
                        })}
                      </Badge>
                      <Button
                        variant="ghost"
                        size="sm"
                        onClick={clearAllFilters}
                        className="text-fg-muted"
                      >
                        <X className="h-3 w-3 mr-1" />
                        {t('clearFilters')}
                      </Button>
                    </>
                  )}
                </div>

                {/* Expand/collapse buttons (right) — hidden when filters active */}
                {!hasActiveFilters && (
                  <div className="flex items-center gap-2">
                    {!readOnly && (
                      <Button
                        variant="outline"
                        size="sm"
                        onClick={() => setAddFromDesignOpen(true)}
                      >
                        <Plus className="h-3.5 w-3.5 mr-1" />
                        {t('addParts')}
                      </Button>
                    )}
                    <Button
                      variant="outline"
                      size="sm"
                      onClick={showAffectedItems}
                    >
                      <Eye className="h-3.5 w-3.5 mr-1" />
                      {t('showAffected')}
                    </Button>
                    <Button variant="outline" size="sm" onClick={expandAll}>
                      {tc('expandAll')}
                    </Button>
                    <Button variant="outline" size="sm" onClick={collapseAll}>
                      {tc('collapseAll')}
                    </Button>
                  </div>
                )}
              </div>

              {/* BOM Tree Table */}
              {filteredRoots.length > 0 ? (
                <ChangeOrderTreeTable
                  nodes={filteredRoots}
                  expandedNodes={bomExpandedNodes}
                  onToggle={toggleNode}
                  onAddToChangeOrder={handleAddToChangeOrder}
                  onAddChild={onAddChild ? handleAddChild : undefined}
                  readOnly={readOnly}
                  branchId={changeOrderBranch?.id}
                  showCheckboxes={showSelection}
                  selectedIds={selection.selectedIds}
                  onSelectionClick={selection.handleClick}
                  onCheckboxChange={selection.handleCheckboxChange}
                  isItemSelectable={isEligible}
                  onSelectAll={() =>
                    selection.toggleSelectAllForNodes(
                      filteredRoots,
                      bomExpandedNodes,
                    )
                  }
                  isAllSelected={bomSelectionState.isAllSelected}
                  isIndeterminate={bomSelectionState.isIndeterminate}
                  columnFilters={columnFilters}
                  onColumnFilterChange={handleColumnFilterChange}
                />
              ) : hasActiveFilters ? (
                filteredOrphanNodes.length === 0 ? (
                  <div className="text-center py-6 text-sm text-fg-muted">
                    <p className="mb-2">{t('noItemsMatchFilters')}</p>
                    <Button
                      variant="outline"
                      size="sm"
                      onClick={clearAllFilters}
                    >
                      <X className="h-3.5 w-3.5 mr-1" />
                      {t('clearFilters')}
                    </Button>
                  </div>
                ) : null
              ) : (
                <div className="text-center py-6 text-sm text-fg-muted">
                  {t('noBomStructure')}
                </div>
              )}

              {/* Items outside the BOM tree: documents, software,
                  requirements, and parts that are neither a top-level part
                  nor anyone's child. They are still normal ECO candidates;
                  BOM membership is not a release prerequisite. */}
              {filteredOrphanNodes.length > 0 && (
                <div className="mt-4">
                  <h4 className="text-xs font-medium text-fg-secondary mb-1.5">
                    {t('otherItems')}
                  </h4>
                  <ChangeOrderTreeTable
                    nodes={filteredOrphanNodes}
                    expandedNodes={NO_EXPANDED_NODES}
                    onToggle={() => {}}
                    onAddToChangeOrder={handleAddToChangeOrder}
                    readOnly={readOnly}
                    branchId={changeOrderBranch?.id}
                    showCheckboxes={showSelection}
                    selectedIds={selection.selectedIds}
                    onSelectionClick={selection.handleClick}
                    onCheckboxChange={selection.handleCheckboxChange}
                    isItemSelectable={isEligible}
                    onSelectAll={() =>
                      selection.toggleSelectAllForNodes(
                        filteredOrphanNodes,
                        NO_EXPANDED_NODES,
                      )
                    }
                    isAllSelected={orphanSelectionState.isAllSelected}
                    isIndeterminate={orphanSelectionState.isIndeterminate}
                    columnFilters={columnFilters}
                    onColumnFilterChange={handleColumnFilterChange}
                  />
                </div>
              )}
            </>
          )}
        </CardContent>
      )}
      {/* Add Part from Design Dialog */}
      <AddPartFromDesignDialog
        open={addFromDesignOpen}
        onOpenChange={setAddFromDesignOpen}
        designId={designId}
        designName={designName || designCode || t('untitledDesign')}
        changeOrderId={changeOrderId}
        designType={designType}
        branchId={branchId}
        onSuccess={() => {
          fetchStructure()
          onItemsAdded?.()
        }}
      />
    </Card>
  )
}
