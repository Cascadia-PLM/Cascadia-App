// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Cascadia PLM LLC

import { useCallback, useEffect, useMemo, useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { ArrowDownToLine, Download, Loader2, Plus, X } from 'lucide-react'
import { useTranslation } from 'react-i18next'
import { structureTab_i18n_namespace } from './StructureTab.i18n'
import { AddPartToDesignDialog } from './AddPartToDesignDialog'
import { AddPartToStructureDialog } from './AddPartToStructureDialog'
import { useStructureColumns } from './StructureTabColumns'
import { useStructureRowActions } from './useStructureRowActions'
import type { NonStructureItem } from './useStructureRowActions'
import type { VersionContext } from '@/hooks/useVersionContext'
import type { BOMTreeNode } from '@/components/bom/types'
import type { DataGridColumn } from '@/components/ui/DataGrid'
import { common_i18n_namespace } from '@/i18n/common.i18n'
import {
  Badge,
  Button,
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
  Checkbox,
  Collapsible,
  CollapsibleContent,
  CollapsibleTrigger,
  Input,
  Label,
  Progress,
} from '@/components/ui'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/Dialog'
import { apiFetch } from '@/api/client'
import { useErrorHandler } from '@/hooks/useErrorHandler'
import {
  designStructureQuery,
  useInvalidateResources,
  useResourceMutation,
} from '@/query'
import { BomTreeView } from '@/components/bom/BomTreeView'
import { exportBomTreeToCsv } from '@/components/bom/exportBomTree'
import { useTreeSelection } from '@/components/bom/useTreeSelection'
import { getStateBadgeVariant } from '@/components/bom/helpers'
import { RestrictedStructureNotice } from '@/components/bom/RestrictedStructureNotice'
import { ItemLink } from '@/components/items/ItemLink'
import { getItemDetailPath } from '@/items/item-type-ui'
import { DataGrid } from '@/components/ui/DataGrid'

interface PullInChainInfo {
  targetNode: BOMTreeNode
  chainItemIds: Array<string> // topmost first, target last
  chainNodes: Array<BOMTreeNode> // for display in dialog
  refId: string | null // if chain starts from XREF root
  parentBomRelationshipId: string | null // if chain starts below a native parent
}

// Module-scope so the "no data yet" render keeps a stable array identity.
// `filteredRoots` is memoized on `roots`, and the filter auto-expand effect
// below writes a fresh Set whenever `filteredRoots` changes — a `?? []`
// written inline would hand it a new array every render and spin.
const NO_ROOTS: Array<BOMTreeNode> = []
const NO_NON_STRUCTURE_ITEMS: Array<NonStructureItem> = []

interface StructureTabProps {
  designId: string
  designCode: string
  designName: string
  versionContext: VersionContext
  isHistoricalView: boolean
}

/**
 * The BOM tree for one design, plus the items that belong to it without
 * sitting in the hierarchy.
 *
 * Well past the ~400-line guideline, and the seam is the pull-in machinery:
 * chain construction (`handlePullInReference`, `buildBatchChains`), the two
 * dialogs that render a chain, and the writes that execute one are a feature
 * of their own — everything they need from the tree is `roots`, and nothing
 * else in the file reads their state. Split there when either the single or
 * the batch flow next grows. The tree, its filter and its column definitions
 * stay behind; the non-structure grid is the second-cheapest cut after that.
 * What each row offers — both of its menus, and the writes behind them — was
 * cut out first, and lives in `useStructureRowActions`.
 */
export function StructureTab({
  designId,
  designCode,
  designName,
  versionContext,
  isHistoricalView,
}: StructureTabProps) {
  const { t } = useTranslation(structureTab_i18n_namespace)
  const { t: tc } = useTranslation(common_i18n_namespace)
  const { handleError } = useErrorHandler()
  const invalidate = useInvalidateResources()

  // The structure read. Keyed on the three scalar version-context fields
  // rather than the `versionContext` object they came from — see
  // `designStructureQuery` for why that distinction is load-bearing. Living in
  // the shared cache is what lets a write made anywhere in the app — the add
  // dialogs below, an ECO release two pages away — refresh this tab.
  const {
    data: structure,
    isPending,
    isError,
    dataUpdatedAt,
  } = useQuery(
    designStructureQuery<BOMTreeNode, NonStructureItem>(designId, {
      branchId: versionContext.branchId,
      tagId: versionContext.tagId,
      commitId: versionContext.commitId,
    }),
  )
  const roots = structure?.roots ?? NO_ROOTS
  const nonStructureItems = structure?.orphans ?? NO_NON_STRUCTURE_ITEMS

  // Expanded on load whenever the design has any non-structure items.
  const [nonStructureOpen, setNonStructureOpen] = useState(false)
  const [filter, setFilter] = useState('')
  const [expandedNodes, setExpandedNodes] = useState<Set<string>>(new Set())
  const [isAddPartDialogOpen, setIsAddPartDialogOpen] = useState(false)
  // State for AddPartToStructureDialog (add child to BOM)
  const [addChildDialogOpen, setAddChildDialogOpen] = useState(false)
  const [parentForAddChild, setParentForAddChild] = useState<{
    id: string
    number: string
  } | null>(null)

  // State for Pull-In dialog (single item)
  const [pullInDialogOpen, setPullInDialogOpen] = useState(false)
  const [pullInChainInfo, setPullInChainInfo] =
    useState<PullInChainInfo | null>(null)
  const [pullInSuffix, setPullInSuffix] = useState(false)

  // State for batch Pull-In dialog
  const [batchPullInDialogOpen, setBatchPullInDialogOpen] = useState(false)
  const [batchChains, setBatchChains] = useState<Array<PullInChainInfo>>([])
  const [batchTotalItems, setBatchTotalItems] = useState(0)
  const [batchPullInSuffix, setBatchPullInSuffix] = useState(true)
  const [batchPullInLoading, setBatchPullInLoading] = useState(false)
  const [batchProgress, setBatchProgress] = useState(0)
  const [batchErrors, setBatchErrors] = useState<
    Array<{ itemNumber: string; error: string }>
  >([])

  // Multi-select for batch pull-in
  const isEligible = useCallback(
    (node: BOMTreeNode) => !!(node.isExternal || node.isCrossDesignRef),
    [],
  )
  const selection = useTreeSelection({ isEligible })

  // Filter tree nodes recursively - keep nodes that match or have matching descendants
  const filterTree = (
    nodes: Array<BOMTreeNode>,
    searchTerm: string,
  ): Array<BOMTreeNode> => {
    if (!searchTerm.trim()) return nodes

    const lowerSearch = searchTerm.toLowerCase()

    const filterNode = (node: BOMTreeNode): BOMTreeNode | null => {
      const nodeMatches =
        node.itemNumber.toLowerCase().includes(lowerSearch) ||
        (node.name ?? '').toLowerCase().includes(lowerSearch)

      // Recursively filter children
      const filteredChildren = node.children
        ? node.children
            .map((child) => filterNode(child))
            .filter((child): child is BOMTreeNode => child !== null)
        : []

      // Keep node if it matches or has matching descendants
      if (nodeMatches || filteredChildren.length > 0) {
        return {
          ...node,
          children:
            filteredChildren.length > 0 ? filteredChildren : node.children,
        }
      }

      return null
    }

    return nodes
      .map((node) => filterNode(node))
      .filter((node): node is BOMTreeNode => node !== null)
  }

  // Memoized filtered data
  const filteredRoots = useMemo(
    () => filterTree(roots, filter),
    [roots, filter],
  )

  // Sync visible nodes for selection hook
  useEffect(() => {
    selection.setVisibleNodes(filteredRoots, expandedNodes)
  }, [filteredRoots, expandedNodes, selection.setVisibleNodes])

  // Auto-expand all nodes when filtering to show matches
  useEffect(() => {
    if (filter.trim()) {
      const allIds = new Set<string>()
      const collectIds = (nodes: Array<BOMTreeNode>) => {
        nodes.forEach((node) => {
          if (node.children && node.children.length > 0) {
            allIds.add(node.itemId)
            collectIds(node.children)
          }
        })
      }
      collectIds(filteredRoots)
      setExpandedNodes(allIds)
    }
  }, [filter, filteredRoots])

  // The read used to clear the selection and re-open the non-structure panel
  // on every successful reload, from inside the fetch function. `dataUpdatedAt`
  // advances on each settled fetch — including one that returns identical bytes
  // — so hanging both off it fires them at exactly the same moments, now that
  // the fetch itself belongs to the query layer. Zero means nothing has loaded.
  const clearSelection = selection.clearSelection
  useEffect(() => {
    if (dataUpdatedAt === 0) return
    setNonStructureOpen(nonStructureItems.length > 0)
    clearSelection()
  }, [dataUpdatedAt, nonStructureItems, clearSelection])

  // What each row offers: both of its menus, and the writes behind them.
  // Pull-in goes in as a closure because its machinery is declared further
  // down; nothing calls it before a row is clicked.
  const rowActions = useStructureRowActions({
    designId,
    designCode,
    versionContext,
    isHistoricalView,
    onAddChild: (node) => {
      setParentForAddChild({ id: node.itemId, number: node.itemNumber })
      setAddChildDialogOpen(true)
    },
    onPullIn: (node) => handlePullInReference(node),
  })

  // Toggle node expansion
  const toggleNode = (itemId: string) => {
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

  // Column definitions live in StructureTabColumns.tsx; this file is the
  // structure editor, and the grid's columns are the one region that is
  // independent of its editing state.
  const structureColumns = useStructureColumns(isHistoricalView, roots)

  // Filter options are derived from the data since the grid mixes item types
  const nonStructureTypeOptions = useMemo(
    () =>
      Array.from(new Set(nonStructureItems.map((item) => item.itemType))).map(
        (itemType) => ({ label: itemType, value: itemType }),
      ),
    [nonStructureItems],
  )

  const nonStructureStateOptions = useMemo(
    () =>
      Array.from(new Set(nonStructureItems.map((item) => item.state))).map(
        (state) => ({ label: state, value: state }),
      ),
    [nonStructureItems],
  )

  const nonStructureColumns: Array<DataGridColumn<NonStructureItem>> = useMemo(
    () => [
      {
        id: 'itemNumber',
        header: t('item'),
        accessorKey: 'itemNumber',
        enableFiltering: true,
        filterType: 'text',
        filterPlaceholder: t('filterItem'),
        cell: ({ row }) => (
          <ItemLink
            itemType={row.original.itemType}
            itemId={row.original.id}
            search={{ branch: versionContext.branchId }}
            className="font-medium text-accent-fg hover:text-accent-fg"
          >
            {row.original.itemNumber}
          </ItemLink>
        ),
      },
      {
        id: 'name',
        header: tc('name'),
        accessorKey: 'name',
        enableFiltering: true,
        filterType: 'text',
        filterPlaceholder: t('filterName'),
      },
      {
        id: 'itemType',
        header: tc('type'),
        accessorKey: 'itemType',
        enableFiltering: true,
        filterType: 'multiSelect',
        filterOptions: nonStructureTypeOptions,
        meta: { width: '110px', align: 'center' },
        cell: ({ getValue }) => (
          <Badge variant="outline" className="text-xs">
            {getValue() as string}
          </Badge>
        ),
      },
      {
        id: 'revision',
        header: t('revision'),
        accessorKey: 'revision',
        meta: { width: '70px', align: 'center' },
      },
      {
        id: 'state',
        header: t('state'),
        accessorKey: 'state',
        enableFiltering: true,
        filterType: 'multiSelect',
        filterOptions: nonStructureStateOptions,
        meta: { width: '110px', align: 'center' },
        cell: ({ getValue }) => {
          const state = getValue() as string
          return (
            <Badge variant={getStateBadgeVariant(state)} className="text-xs">
              {state}
            </Badge>
          )
        },
      },
    ],
    [
      nonStructureTypeOptions,
      nonStructureStateOptions,
      versionContext.branchId,
      t,
    ],
  )

  // Build a parent map from the tree: node -> parent
  const buildParentMap = (
    treeRoots: Array<BOMTreeNode>,
  ): Map<BOMTreeNode, BOMTreeNode | null> => {
    const map = new Map<BOMTreeNode, BOMTreeNode | null>()
    const walk = (node: BOMTreeNode, parent: BOMTreeNode | null) => {
      map.set(node, parent)
      if (node.children) {
        for (const child of node.children) {
          walk(child, node)
        }
      }
    }
    for (const root of treeRoots) {
      walk(root, null)
    }
    return map
  }

  // Open the Pull-In dialog for any external item
  const handlePullInReference = (node: BOMTreeNode) => {
    const parentMap = buildParentMap(roots)

    // Walk up collecting external ancestors until we hit a native parent or XREF root
    const chain: Array<BOMTreeNode> = [node]
    let current = parentMap.get(node)

    while (current) {
      if (current.isCrossDesignRef && current.crossReferenceId) {
        // Reached an XREF root - include it in the chain
        chain.unshift(current)
        break
      }
      if (!current.isExternal && !current.isCrossDesignRef) {
        // Reached a native parent - stop (don't include it)
        break
      }
      // External ancestor - add to chain
      chain.unshift(current)
      current = parentMap.get(current)
    }

    // Determine refId and parentBomRelationshipId
    let refId: string | null = null
    let parentBomRelationshipId: string | null = null

    // `chain` is seeded with `node`, so index 0 always exists.
    const topmostNode = chain[0] ?? node
    if (topmostNode.isCrossDesignRef && topmostNode.crossReferenceId) {
      refId = topmostNode.crossReferenceId
    } else {
      // The topmost chain node is external but not an XREF root
      // Its parent is native - use the BOM relationship from parent to topmost
      parentBomRelationshipId = topmostNode.relationshipId ?? null
    }

    setPullInChainInfo({
      targetNode: node,
      chainItemIds: chain.map((n) => n.itemId),
      chainNodes: chain,
      refId,
      parentBomRelationshipId,
    })
    setPullInSuffix(false)
    setPullInDialogOpen(true)
  }

  // Execute the pull-in after user confirms options. A pull-in rewrites BOM
  // and cross-reference edges, so the resource written is 'relationships';
  // its dependents carry the refresh on to items, parts, designs and mbom.
  const pullIn = useResourceMutation({
    mutationFn: (chain: PullInChainInfo) =>
      apiFetch(`/api/v1/designs/${designId}/cross-references`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          refId: chain.refId || undefined,
          itemIds: chain.chainItemIds,
          parentBomRelationshipId: chain.parentBomRelationshipId || undefined,
          branchId: versionContext.branchId || null,
          suffixItemNumber: pullInSuffix || undefined,
        }),
      }),
    invalidates: ['relationships'],
    onSuccess: () => {
      setPullInDialogOpen(false)
    },
    onError: (error: Error) => handleError(error, { title: t('pullInFailed') }),
  })

  const executePullIn = () => {
    if (!pullInChainInfo) return
    pullIn.mutate(pullInChainInfo)
  }

  // Build deduplicated chains for batch pull-in
  const buildBatchChains = useCallback(
    (
      selectedItemIds: Set<string>,
    ): { chains: Array<PullInChainInfo>; totalUniqueItems: number } => {
      const parentMap = buildParentMap(roots)
      const allChains: Array<PullInChainInfo> = []

      // Build a map of XREF root nodes keyed by itemId so we find the
      // node that carries crossReferenceId rather than a BOM-child duplicate.
      const xrefRootsByItemId = new Map<string, BOMTreeNode>()
      for (const root of roots) {
        if (root.isCrossDesignRef && root.crossReferenceId) {
          xrefRootsByItemId.set(root.itemId, root)
        }
      }

      const findNode = (
        nodes: Array<BOMTreeNode>,
        id: string,
      ): BOMTreeNode | null => {
        for (const n of nodes) {
          if (n.itemId === id) return n
          if (n.children) {
            const found = findNode(n.children, id)
            if (found) return found
          }
        }
        return null
      }

      // Build a chain for each selected item using the same logic as handlePullInReference
      for (const itemId of selectedItemIds) {
        // Prefer the XREF root occurrence (has crossReferenceId) over a BOM-child duplicate
        const targetNode: BOMTreeNode | null =
          xrefRootsByItemId.get(itemId) ?? findNode(roots, itemId)
        if (!targetNode) continue

        const chain: Array<BOMTreeNode> = [targetNode]
        let current = parentMap.get(targetNode)

        while (current) {
          if (current.isCrossDesignRef && current.crossReferenceId) {
            chain.unshift(current)
            break
          }
          if (!current.isExternal && !current.isCrossDesignRef) {
            break
          }
          chain.unshift(current)
          current = parentMap.get(current)
        }

        let refId: string | null = null
        let parentBomRelationshipId: string | null = null
        // `chain` is seeded with `targetNode`, so index 0 always exists.
        const topmostNode = chain[0] ?? targetNode
        if (topmostNode.isCrossDesignRef && topmostNode.crossReferenceId) {
          refId = topmostNode.crossReferenceId
        } else {
          parentBomRelationshipId = topmostNode.relationshipId ?? null
        }

        allChains.push({
          targetNode,
          chainItemIds: chain.map((n) => n.itemId),
          chainNodes: chain,
          refId,
          parentBomRelationshipId,
        })
      }

      // Deduplicate: sort chains by length descending, skip chains whose items are fully covered
      allChains.sort((a, b) => b.chainItemIds.length - a.chainItemIds.length)
      const coveredItemIds = new Set<string>()
      const deduped: Array<PullInChainInfo> = []

      for (const chain of allChains) {
        // Check if the target is already covered by a longer chain
        if (coveredItemIds.has(chain.targetNode.itemId)) continue
        deduped.push(chain)
        for (const id of chain.chainItemIds) {
          coveredItemIds.add(id)
        }
      }

      return { chains: deduped, totalUniqueItems: coveredItemIds.size }
    },
    [roots],
  )

  // Open batch pull-in dialog
  const handleBatchPullIn = () => {
    const { chains, totalUniqueItems } = buildBatchChains(selection.selectedIds)
    if (chains.length === 0) return
    setBatchChains(chains)
    setBatchTotalItems(totalUniqueItems)
    setBatchPullInSuffix(false)
    setBatchPullInLoading(false)
    setBatchProgress(0)
    setBatchErrors([])
    setBatchPullInDialogOpen(true)
  }

  // Execute batch pull-in — chains that share their topmost part go in one API call
  const executeBatchPullIn = async () => {
    setBatchPullInLoading(true)
    setBatchProgress(0)
    setBatchErrors([])
    const errors: Array<{ itemNumber: string; error: string }> = []

    // Chains that replace the same reference, or hang under the same line,
    // share their topmost part — one request brings them in together. Apart,
    // the second would find its ancestor already copied by the first.
    const groups = new Map<string, Array<PullInChainInfo>>()
    for (const chain of batchChains) {
      const key =
        chain.refId ??
        chain.parentBomRelationshipId ??
        chain.chainItemIds.join()
      groups.set(key, [...(groups.get(key) ?? []), chain])
    }

    let progress = 0

    for (const chains of groups.values()) {
      const [first] = chains
      try {
        await apiFetch(`/api/v1/designs/${designId}/cross-references`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            refId: first?.refId || undefined,
            itemIds: [
              ...new Set(chains.flatMap((chain) => chain.chainItemIds)),
            ],
            parentBomRelationshipId:
              first?.parentBomRelationshipId || undefined,
            branchId: versionContext.branchId || null,
            suffixItemNumber: batchPullInSuffix || undefined,
          }),
        })
      } catch (error) {
        for (const chain of chains) {
          errors.push({
            itemNumber: chain.targetNode.itemNumber,
            error: error instanceof Error ? error.message : t('failedToPullIn'),
          })
        }
      }
      progress += chains.length
      setBatchProgress(progress)
    }

    setBatchErrors(errors)
    setBatchPullInLoading(false)

    if (errors.length === 0) {
      setBatchPullInDialogOpen(false)
      selection.clearSelection()
    }

    // One invalidation for the whole batch rather than one per chain: the
    // dialog already reports its own progress, so the intermediate states are
    // visible without paying for a tree re-read between every write. It runs
    // even on a partial failure — the chains that did land are real writes,
    // and leaving them out of the cache is what "stale after an edit" means.
    await invalidate('relationships')
  }

  // Only the first load of a version context blanks the tab. A refetch after a
  // write keeps the tree on screen and swaps it when the new answer lands,
  // where the old fetch-in-an-effect flashed the whole tab back to a spinner.
  if (isPending) {
    return (
      <div className="flex items-center justify-center py-12">
        <Loader2 className="h-8 w-8 animate-spin text-fg-subtle" />
      </div>
    )
  }

  return (
    <div className="space-y-6">
      {/* Error message */}
      {isError && (
        <Card className="border-warning-border bg-warning-soft">
          <CardContent className="py-4">
            <p className="text-warning-fg">{t('loadFailed')}</p>
            <p className="text-sm text-warning-fg mt-1">{t('loadHint')}</p>
          </CardContent>
        </Card>
      )}

      {structure?.hasRestricted && <RestrictedStructureNotice />}

      {/* BOM Tree */}
      <Card>
        <CardHeader>
          <div className="flex items-center justify-between">
            <div>
              <CardTitle>{t('designStructure')}</CardTitle>
              <CardDescription>
                {t('bomHierarchy')}
                {isHistoricalView && (
                  <span className="text-warning-fg ml-2">
                    {t('historical')}
                  </span>
                )}
              </CardDescription>
            </div>
            <div className="flex items-center gap-2">
              <div className="w-80 flex-shrink-0">
                <Input
                  placeholder={t('filterPlaceholder')}
                  value={filter}
                  onChange={(e) => setFilter(e.target.value)}
                />
              </div>
              <Button variant="outline" size="sm" onClick={expandAll}>
                {tc('expandAll')}
              </Button>
              <Button variant="outline" size="sm" onClick={collapseAll}>
                {tc('collapseAll')}
              </Button>
              {roots.length > 0 && (
                <Button
                  variant="outline"
                  size="sm"
                  onClick={() =>
                    exportBomTreeToCsv(roots, { filename: `${designCode}-bom` })
                  }
                >
                  <Download className="h-4 w-4 mr-1" />
                  {t('exportCsv')}
                </Button>
              )}
              {!isHistoricalView && (
                <Button size="sm" onClick={() => setIsAddPartDialogOpen(true)}>
                  <Plus className="h-4 w-4 mr-1" />
                  {t('addPart')}
                </Button>
              )}
            </div>
          </div>
          {/* Bulk action bar when items are selected */}
          {!isHistoricalView && selection.selectedCount > 0 && (
            <div className="flex items-center gap-2 mt-3 pt-3 border-t border-border">
              <Badge variant="secondary" className="text-xs">
                {t('selectedCount', { count: selection.selectedCount })}
              </Badge>
              <Button size="sm" onClick={handleBatchPullIn}>
                <ArrowDownToLine className="h-3.5 w-3.5 mr-1" />
                {t('pullInSelected')}
              </Button>
              <Button
                variant="ghost"
                size="sm"
                onClick={selection.clearSelection}
              >
                <X className="h-3.5 w-3.5 mr-1" />
                {tc('clear')}
              </Button>
            </div>
          )}
        </CardHeader>
        <CardContent>
          {filteredRoots.length > 0 ? (
            <BomTreeView
              nodes={filteredRoots}
              expandedNodes={expandedNodes}
              onToggle={toggleNode}
              layout="grid"
              columns={[...structureColumns, rowActions.menuColumn]}
              renderContextMenu={rowActions.renderNodeContextMenu}
              {...(!isHistoricalView && {
                showCheckboxes: true,
                selectedIds: selection.selectedIds,
                onSelectionClick: selection.handleClick,
                onCheckboxChange: selection.handleCheckboxChange,
                isItemSelectable: isEligible,
                onSelectAll: selection.isAllSelected
                  ? selection.clearSelection
                  : selection.selectAll,
                isAllSelected: selection.isAllSelected,
                isIndeterminate: selection.isIndeterminate,
              })}
            />
          ) : roots.length > 0 ? (
            <div className="text-center py-8 text-fg-muted">{t('noMatch')}</div>
          ) : (
            !isError && (
              <div className="text-center py-8 text-fg-muted">{t('noBom')}</div>
            )
          )}
        </CardContent>
      </Card>

      {/* Non-Structure Items */}
      {nonStructureItems.length > 0 && (
        <Collapsible open={nonStructureOpen} onOpenChange={setNonStructureOpen}>
          <Card>
            <CardHeader>
              <CollapsibleTrigger className="hover:opacity-70">
                <CardTitle>{t('nonStructureItems')}</CardTitle>
              </CollapsibleTrigger>
              <CardDescription>{t('nonStructureDescription')}</CardDescription>
            </CardHeader>
            <CollapsibleContent>
              <CardContent>
                <DataGrid
                  data={nonStructureItems}
                  columns={nonStructureColumns}
                  getRowId={(row) => row.id}
                  enablePagination={nonStructureItems.length > 10}
                  defaultPageSize={10}
                  enableGlobalFilter={nonStructureItems.length > 5}
                  defaultSorting={[{ id: 'itemNumber', desc: false }]}
                  enableContextMenu
                  getRowUrl={(row) => {
                    const path = getItemDetailPath(row.itemType, row.id)
                    if (!path) return undefined
                    return versionContext.branchId
                      ? `${path}?branch=${versionContext.branchId}`
                      : path
                  }}
                  renderContextMenuItems={
                    rowActions.renderNonStructureContextMenu
                  }
                  enableRowActions={!isHistoricalView}
                  renderRowActions={rowActions.renderNonStructureRowActions}
                  exportFilename={`${designCode}-non-structure-items`}
                  emptyMessage={t('noItemsMatch')}
                  emptyDescription={t('adjustFilters')}
                />
              </CardContent>
            </CollapsibleContent>
          </Card>
        </Collapsible>
      )}

      {/* Add Part to Design Dialog */}
      <AddPartToDesignDialog
        open={isAddPartDialogOpen}
        onOpenChange={setIsAddPartDialogOpen}
        designId={designId}
        designCode={designCode}
        designName={designName}
        branchId={versionContext.branchId}
      />

      {/* Add Part to BOM Dialog (cross-design aware) */}
      {parentForAddChild && (
        <AddPartToStructureDialog
          open={addChildDialogOpen}
          onOpenChange={setAddChildDialogOpen}
          parentItemId={parentForAddChild.id}
          parentItemNumber={parentForAddChild.number}
          currentDesignId={designId}
          currentDesignCode={designCode}
          branchId={versionContext.branchId}
        />
      )}

      {/* Batch Pull In Dialog */}
      <Dialog
        open={batchPullInDialogOpen}
        onOpenChange={(open) => {
          if (!batchPullInLoading) setBatchPullInDialogOpen(open)
        }}
      >
        <DialogContent className="max-w-md">
          <DialogHeader>
            <DialogTitle>{t('pullInSelectedTitle')}</DialogTitle>
            <DialogDescription>
              {t('pullInSelectedDescription', { count: batchTotalItems })}
            </DialogDescription>
          </DialogHeader>

          {/* Chain list */}
          <div className="max-h-60 overflow-y-auto space-y-1 py-1">
            <p className="text-xs font-medium text-fg-muted">
              {t('chainsToProcess', { count: batchChains.length })}
            </p>
            <div className="space-y-0.5 ml-1">
              {batchChains.map((chain) => (
                <div
                  key={chain.targetNode.itemId}
                  className="flex items-center gap-1.5 text-sm"
                >
                  <span className="font-medium text-fg">
                    {chain.targetNode.itemNumber}
                  </span>
                  <span className="text-xs text-fg-subtle truncate">
                    {chain.targetNode.name}
                  </span>
                  {chain.chainNodes.length > 1 && (
                    <Badge variant="outline" className="text-xs px-1 py-0">
                      {t('ancestorCount', {
                        count: chain.chainNodes.length - 1,
                      })}
                    </Badge>
                  )}
                </div>
              ))}
            </div>
          </div>

          {/* Progress bar during execution */}
          {batchPullInLoading && (
            <div className="space-y-1 py-1">
              <Progress value={batchProgress} max={batchChains.length} />
              <p className="text-xs text-fg-muted text-center">
                {t('completed', {
                  done: batchProgress,
                  total: batchChains.length,
                })}
              </p>
            </div>
          )}

          {/* Error display for partial failures */}
          {batchErrors.length > 0 && (
            <div className="space-y-1 py-1">
              <p className="text-xs font-medium text-danger-fg">
                {t('failedCount', { count: batchErrors.length })}
              </p>
              <div className="space-y-0.5 ml-1">
                {batchErrors.map((err) => (
                  <div key={err.itemNumber} className="text-xs text-danger-fg">
                    {err.itemNumber}: {err.error}
                  </div>
                ))}
              </div>
            </div>
          )}

          <div className="space-y-3 py-2">
            <div className="flex items-center space-x-2">
              <Checkbox
                id="batchPullInSuffix"
                checked={batchPullInSuffix}
                onCheckedChange={(checked) =>
                  setBatchPullInSuffix(checked as boolean)
                }
                disabled={batchPullInLoading}
              />
              <Label
                htmlFor="batchPullInSuffix"
                className="text-sm font-normal cursor-pointer"
              >
                {t('suffixItemNumbers')}
              </Label>
            </div>
            {batchPullInSuffix && designCode && batchChains[0] && (
              <p className="text-xs text-fg-muted ml-6">
                {t('example', {
                  value: `${batchChains[0].targetNode.itemNumber}-${designCode}`,
                })}
              </p>
            )}
          </div>

          <DialogFooter>
            <Button
              variant="outline"
              onClick={() => setBatchPullInDialogOpen(false)}
              disabled={batchPullInLoading}
            >
              {tc('cancel')}
            </Button>
            <Button onClick={executeBatchPullIn} disabled={batchPullInLoading}>
              {batchPullInLoading
                ? t('pullingInProgress', {
                    done: batchProgress,
                    total: batchChains.length,
                  })
                : t('pullInCount', { count: batchChains.length })}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Pull In Reference Dialog (single item) */}
      <Dialog open={pullInDialogOpen} onOpenChange={setPullInDialogOpen}>
        <DialogContent className="max-w-md">
          <DialogHeader>
            <DialogTitle>{t('pullInAsUsageCopy')}</DialogTitle>
            <DialogDescription>
              {pullInChainInfo && pullInChainInfo.chainNodes.length === 1 ? (
                <>
                  {t('usageCopyDescription', {
                    item: pullInChainInfo.targetNode.itemNumber,
                  })}
                </>
              ) : pullInChainInfo ? (
                <>
                  {t('usageCopyWithAncestors', {
                    item: pullInChainInfo.targetNode.itemNumber,
                    count: pullInChainInfo.chainNodes.length - 1,
                  })}
                </>
              ) : null}
            </DialogDescription>
          </DialogHeader>

          {/* Show chain items when more than one */}
          {pullInChainInfo && pullInChainInfo.chainNodes.length > 1 && (
            <div className="space-y-1 py-1">
              <p className="text-xs font-medium text-fg-muted">
                {t('itemsToPullIn')}
              </p>
              <div className="space-y-0.5 ml-1">
                {pullInChainInfo.chainNodes.map((chainNode, idx) => (
                  <div
                    key={chainNode.itemId}
                    className="flex items-center gap-1.5 text-sm"
                  >
                    <span className="text-fg-subtle">
                      {'  '.repeat(idx)}
                      {idx > 0 ? '└ ' : ''}
                    </span>
                    <span
                      className={
                        chainNode.itemId === pullInChainInfo.targetNode.itemId
                          ? 'font-medium text-fg'
                          : 'text-fg-secondary'
                      }
                    >
                      {chainNode.itemNumber}
                    </span>
                    <span className="text-xs text-fg-subtle truncate">
                      {chainNode.name}
                    </span>
                    {chainNode.itemId === pullInChainInfo.targetNode.itemId && (
                      <Badge variant="outline" className="text-xs px-1 py-0">
                        {t('target')}
                      </Badge>
                    )}
                  </div>
                ))}
              </div>
            </div>
          )}

          <div className="space-y-3 py-2">
            <div className="flex items-center space-x-2">
              <Checkbox
                id="pullInSuffix"
                checked={pullInSuffix}
                onCheckedChange={(checked) =>
                  setPullInSuffix(checked as boolean)
                }
              />
              <Label
                htmlFor="pullInSuffix"
                className="text-sm font-normal cursor-pointer"
              >
                {t('suffixItemNumbers')}
              </Label>
            </div>
            {pullInSuffix && designCode && pullInChainInfo && (
              <p className="text-xs text-fg-muted ml-6">
                {t('example', {
                  value: `${pullInChainInfo.targetNode.itemNumber}-${designCode}`,
                })}
              </p>
            )}
          </div>

          <DialogFooter>
            <Button
              variant="outline"
              onClick={() => setPullInDialogOpen(false)}
              disabled={pullIn.isPending}
            >
              {tc('cancel')}
            </Button>
            <Button onClick={executePullIn} disabled={pullIn.isPending}>
              {pullIn.isPending ? t('pullingIn') : t('pullIn')}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  )
}
