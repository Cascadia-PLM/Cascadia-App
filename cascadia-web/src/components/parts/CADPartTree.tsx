// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Cascadia PLM LLC

import { useEffect, useMemo, useRef, useState } from 'react'
import {
  ChevronDown,
  ChevronRight,
  ChevronsDownUp,
  ChevronsUpDown,
  Eye,
  EyeOff,
  Link2,
  Search,
  X,
} from 'lucide-react'
import type { CadModelNode } from '@cascadia/commons/vault/cad-nodes'
import type { CADSelectionState } from './useCADSelectionState'
import { Button } from '@/components/ui'

/**
 * The part structure of the assembly currently on the canvas, as a navigable
 * tree over the viewport.
 *
 * The data is the same `CADSelectionState` the canvas already picks against:
 * one `CadModelNode` per selectable part, with its instance path
 * (assembly-root → leaf). The tree is therefore built client-side from paths —
 * no extra query — and a leaf row is a node, addressed by its glTF `nodeKey`,
 * which is exactly what `selection.select` and the canvas highlight use.
 *
 * Rows above the leaves are assemblies: they expand/collapse and are not
 * selectable. Selection can arrive from the canvas too, so the panel expands
 * the selected leaf's ancestors and scrolls it into view.
 */
/** What the tree can do to the model's per-part visibility. */
export interface CADPartTreeVisibility {
  hiddenNodeKeys: Array<string>
  soloNodeKey: string | null
  onHide: (nodeKey: string) => void
  onShowOnly: (nodeKey: string) => void
  onShowAll: () => void
}

export function CADPartTree({
  selection,
  visibility,
  onClose,
}: {
  selection: CADSelectionState
  visibility: CADPartTreeVisibility
  onClose: () => void
}) {
  const nodes = selection.nodes
  const tree = useMemo(() => buildPartTree(nodes), [nodes])
  const [expanded, setExpanded] = useState<Set<string>>(new Set())
  const [query, setQuery] = useState('')
  const rowRefs = useRef(new Map<string, HTMLDivElement>())

  const hiddenPaths = useMemo(
    () =>
      visibility.hiddenNodeKeys.map(
        (key) => tree.byKey.get(key)?.node?.path ?? key.split('/'),
      ),
    [visibility.hiddenNodeKeys, tree],
  )
  const soloPath = useMemo(
    () =>
      visibility.soloNodeKey
        ? (tree.byKey.get(visibility.soloNodeKey)?.node?.path ??
          visibility.soloNodeKey.split('/'))
        : null,
    [visibility.soloNodeKey, tree],
  )
  const hasHiddenOrSolo =
    visibility.hiddenNodeKeys.length > 0 || visibility.soloNodeKey !== null

  // Initial expansion: the root assemblies and their immediate children. The
  // leaf parts of a converted assembly sit one level below that.
  useEffect(() => {
    const next = new Set<string>()
    for (const [id, item] of tree.byId) {
      if (item.depth <= 1) next.add(id)
    }
    setExpanded(next)
  }, [tree])

  const normalizedQuery = query.trim().toLowerCase()

  // While filtering, a row is visible when it matches or has a matching
  // descendant; ancestors of a match are what keep the tree readable.
  const filteredIds = useMemo(() => {
    if (normalizedQuery === '') return null
    const visible = new Set<string>()
    for (const [id, item] of tree.byId) {
      if (item.matchText.includes(normalizedQuery)) visible.add(id)
    }
    // Add every ancestor of a visible row.
    for (const id of [...visible]) {
      let item = tree.byId.get(id)
      while (item?.parentId) {
        visible.add(item.parentId)
        item = tree.byId.get(item.parentId)
      }
    }
    return visible
  }, [normalizedQuery, tree])

  const rows = useMemo(() => {
    const out: Array<PartTreeItem> = []
    const visitFiltered = (item: PartTreeItem): void => {
      out.push(item)
      for (const child of item.children) {
        if (filteredIds?.has(child.id)) visitFiltered(child)
      }
    }
    const visitExpanded = (item: PartTreeItem): void => {
      out.push(item)
      if (!expanded.has(item.id)) return
      for (const child of item.children) visitExpanded(child)
    }
    if (filteredIds) {
      for (const root of tree.roots)
        if (filteredIds.has(root.id)) visitFiltered(root)
    } else {
      for (const root of tree.roots) visitExpanded(root)
    }
    return out
  }, [expanded, filteredIds, tree])

  // Canvas (or link) selection → open its ancestors and reveal the row.
  const selectedNodeKey = selection.selectedNodeKey
  useEffect(() => {
    if (!selectedNodeKey) return
    const item = tree.byKey.get(selectedNodeKey)
    if (!item) return
    setExpanded((previous) => {
      let changed = false
      const next = new Set(previous)
      let current = item.parentId
      while (current !== null) {
        if (!next.has(current)) {
          next.add(current)
          changed = true
        }
        current = tree.byId.get(current)?.parentId ?? null
      }
      return changed ? next : previous
    })
    const frame = window.requestAnimationFrame(() => {
      rowRefs.current.get(item.id)?.scrollIntoView({ block: 'nearest' })
    })
    return () => window.cancelAnimationFrame(frame)
  }, [selectedNodeKey, tree, filteredIds])

  const toggleExpanded = (id: string): void => {
    setExpanded((previous) => {
      const next = new Set(previous)
      if (next.has(id)) next.delete(id)
      else next.add(id)
      return next
    })
  }

  const expandAll = (): void => {
    setExpanded(new Set(tree.byId.keys()))
  }

  const collapseAll = (): void => {
    setExpanded(new Set(tree.roots.map((root) => root.id)))
  }

  const partCount = nodes.length
  const selectedNode = selection.selectedNode

  return (
    <aside
      className="absolute right-3 top-3 bottom-3 z-20 flex w-[320px] max-w-[calc(100%-1.5rem)] flex-col overflow-hidden rounded-lg border border-slate-200 bg-white/95 text-slate-900 shadow-lg backdrop-blur-sm dark:border-slate-700 dark:bg-slate-900/95 dark:text-slate-100"
      aria-label="Part structure"
      data-testid="cad-part-tree"
    >
      <div className="flex shrink-0 items-start justify-between gap-2 border-b border-slate-200 px-3 py-2 dark:border-slate-700">
        <div className="min-w-0">
          <div className="flex items-center gap-1.5">
            <h3 className="text-xs font-semibold uppercase tracking-wide text-slate-500 dark:text-slate-400">
              Part structure
            </h3>
            {tree.byKey.size > 0 && (
              <span className="text-[11px] text-slate-400 dark:text-slate-500">
                {tree.byKey.size}
              </span>
            )}
          </div>
          <p className="mt-0.5 truncate text-[11px] text-slate-500 dark:text-slate-400">
            {partCount > 0
              ? `${partCount} selectable ${partCount === 1 ? 'part' : 'parts'}`
              : 'No part structure in this model'}
          </p>
        </div>
        <button
          type="button"
          onClick={onClose}
          aria-label="Close part tree"
          className="rounded p-1 text-slate-400 hover:bg-slate-100 hover:text-slate-700 dark:hover:bg-slate-800 dark:hover:text-slate-200"
        >
          <X className="h-3.5 w-3.5" />
        </button>
      </div>

      {nodes.length === 0 ? (
        <div className="flex flex-1 items-center justify-center px-4 text-center">
          <p className="text-xs text-slate-500 dark:text-slate-400">
            No part structure in this model
          </p>
        </div>
      ) : (
        <>
          <div className="shrink-0 space-y-1.5 border-b border-slate-200 px-3 py-2 dark:border-slate-700">
            <div className="relative">
              <Search className="pointer-events-none absolute left-2 top-1/2 h-3 w-3 -translate-y-1/2 text-slate-400" />
              <input
                type="search"
                value={query}
                onChange={(event) => setQuery(event.target.value)}
                placeholder="Filter by name, number or path…"
                aria-label="Filter parts"
                data-testid="cad-part-tree-filter"
                className="h-7 w-full rounded border border-slate-300 bg-white pl-7 pr-2 text-xs text-slate-900 placeholder:text-slate-400 focus:border-cyan-500 focus:outline-none dark:border-slate-600 dark:bg-slate-800 dark:text-slate-100"
              />
            </div>
            <div className="flex items-center justify-between">
              <span className="text-[11px] text-slate-500 dark:text-slate-400">
                {filteredIds
                  ? `${filteredIds.size} matching rows`
                  : tree.roots.length === 0
                    ? 'No assemblies'
                    : `${tree.roots.length} ${tree.roots.length === 1 ? 'assembly' : 'assemblies'}`}
              </span>
              <div className="flex items-center gap-1">
                <Button
                  variant="ghost"
                  size="sm"
                  className="h-6 gap-1 px-1.5 text-[11px]"
                  onClick={expandAll}
                  title="Expand all"
                >
                  <ChevronsUpDown className="h-3 w-3" />
                  Expand
                </Button>
                <Button
                  variant="ghost"
                  size="sm"
                  className="h-6 gap-1 px-1.5 text-[11px]"
                  onClick={collapseAll}
                  title="Collapse all"
                >
                  <ChevronsDownUp className="h-3 w-3" />
                  Collapse
                </Button>
                <Button
                  variant="ghost"
                  size="sm"
                  className="h-6 gap-1 px-1.5 text-[11px]"
                  onClick={visibility.onShowAll}
                  disabled={!hasHiddenOrSolo}
                  title="Show all parts"
                  data-testid="cad-part-tree-show-all"
                >
                  <Eye className="h-3 w-3" />
                  Show all
                </Button>
              </div>
            </div>
          </div>

          {selectedNode && (
            <div
              className="flex shrink-0 items-center gap-1 border-b border-slate-200 px-2 py-1.5 text-[11px] dark:border-slate-700"
              data-testid="cad-part-tree-selected-actions"
            >
              <span
                className="min-w-0 flex-1 truncate text-slate-500 dark:text-slate-400"
                title={selectedNode.name}
              >
                {selectedNode.name}
              </span>
              <Button
                variant="ghost"
                size="sm"
                className="h-6 gap-1 px-1.5 text-[11px]"
                onClick={() => visibility.onShowOnly(selectedNode.nodeKey)}
                title="Show only this part"
                data-testid="cad-part-tree-selected-show-only"
              >
                <Eye className="h-3 w-3" />
                Only
              </Button>
              <Button
                variant="ghost"
                size="sm"
                className="h-6 gap-1 px-1.5 text-[11px]"
                onClick={() => visibility.onHide(selectedNode.nodeKey)}
                title="Hide this part"
                data-testid="cad-part-tree-selected-hide"
              >
                <EyeOff className="h-3 w-3" />
                Hide
              </Button>
              <Button
                variant="ghost"
                size="sm"
                className="h-6 gap-1 px-1.5 text-[11px]"
                onClick={visibility.onShowAll}
                disabled={!hasHiddenOrSolo}
                title="Show all parts"
                data-testid="cad-part-tree-selected-show-all"
              >
                <Eye className="h-3 w-3" />
                All
              </Button>
            </div>
          )}

          <div
            className="min-h-0 flex-1 overflow-auto py-1"
            role="tree"
            aria-label="Part structure tree"
            data-testid="cad-part-tree-rows"
          >
            {rows.length === 0 ? (
              <p className="px-3 py-2 text-xs text-slate-500 dark:text-slate-400">
                No parts match “{query.trim()}”.
              </p>
            ) : (
              rows.map((item) => {
                const node = item.node
                const isSelected =
                  node !== null && node.nodeKey === selectedNodeKey
                const nodePath = node?.path ?? null
                const hiddenRow =
                  nodePath !== null &&
                  (hiddenPaths.some((hidden) =>
                    isTreePathPrefix(hidden, nodePath),
                  ) ||
                    (soloPath !== null &&
                      !isTreePathPrefix(nodePath, soloPath) &&
                      !isTreePathPrefix(soloPath, nodePath)))
                return (
                  <div
                    key={item.id}
                    ref={(element) => {
                      if (element) rowRefs.current.set(item.id, element)
                      else rowRefs.current.delete(item.id)
                    }}
                    onContextMenu={
                      // Let the shared context menu open (it owns Link / Open /
                      // Copy); it reads the selection, so set that first.
                      node ? () => selection.select(node.nodeKey) : undefined
                    }
                    className={`group flex h-7 items-center pr-1 text-xs ${
                      isSelected
                        ? 'bg-cyan-600/20 text-slate-900 dark:bg-cyan-500/25 dark:text-white'
                        : 'hover:bg-slate-100 dark:hover:bg-slate-800/70'
                    }${hiddenRow ? ' opacity-40' : ''}`}
                    style={{ paddingLeft: `${4 + item.depth * 12}px` }}
                  >
                    {node === null ? (
                      <button
                        type="button"
                        role="treeitem"
                        aria-level={item.depth + 1}
                        aria-expanded={expanded.has(item.id)}
                        onClick={() => toggleExpanded(item.id)}
                        className="flex min-w-0 flex-1 items-center gap-1 pr-1 text-left text-[12px] font-medium text-slate-600 dark:text-slate-300"
                        title={item.label}
                        data-testid="cad-part-tree-assembly"
                      >
                        {expanded.has(item.id) ? (
                          <ChevronDown className="h-3 w-3 shrink-0 text-slate-400" />
                        ) : (
                          <ChevronRight className="h-3 w-3 shrink-0 text-slate-400" />
                        )}
                        <span className="truncate">{item.label}</span>
                        <span className="ml-auto shrink-0 text-[10px] font-normal text-slate-400 dark:text-slate-500">
                          {item.partCount}
                        </span>
                      </button>
                    ) : (
                      <button
                        type="button"
                        role="treeitem"
                        aria-level={item.depth + 1}
                        aria-selected={isSelected}
                        onClick={() => selection.select(node.nodeKey)}
                        className="flex min-w-0 flex-1 items-center gap-1.5 text-left"
                        title={[
                          ...(node.path.length ? node.path : []),
                          node.name,
                        ].join(' / ')}
                        data-testid="cad-part-tree-row"
                        data-node-key={node.nodeKey}
                      >
                        <span className="w-3 shrink-0" />
                        {node.part ? (
                          <>
                            <span className="shrink-0 font-medium">
                              {node.part.itemNumber}
                            </span>
                            <span className="truncate text-slate-500 dark:text-slate-400">
                              {node.part.name ?? node.name}
                            </span>
                          </>
                        ) : (
                          <span className="truncate">{node.name}</span>
                        )}
                        <ResolutionBadge node={node} />
                        {hiddenRow && (
                          <EyeOff
                            className="h-3 w-3 shrink-0 text-slate-400"
                            aria-label="Hidden part"
                          />
                        )}
                        {node.polygonCount !== undefined &&
                          node.polygonCount > 0 && (
                            <span className="ml-auto shrink-0 text-[10px] tabular-nums text-slate-400 dark:text-slate-500">
                              {formatPolygons(node.polygonCount)}
                            </span>
                          )}
                      </button>
                    )}
                    {node && (
                      <div className="ml-1 flex shrink-0 items-center gap-0.5 opacity-0 transition-opacity group-hover:opacity-100 focus-within:opacity-100">
                        <button
                          type="button"
                          aria-label="Show only this part"
                          title="Show only this part"
                          data-testid="cad-part-tree-row-show-only"
                          onClick={(event) => {
                            event.stopPropagation()
                            visibility.onShowOnly(node.nodeKey)
                          }}
                          className="rounded p-0.5 text-slate-400 hover:bg-slate-200 hover:text-slate-700 dark:hover:bg-slate-700 dark:hover:text-slate-200"
                        >
                          <Eye className="h-3 w-3" />
                        </button>
                        <button
                          type="button"
                          aria-label="Hide this part"
                          title="Hide this part"
                          data-testid="cad-part-tree-row-hide"
                          onClick={(event) => {
                            event.stopPropagation()
                            visibility.onHide(node.nodeKey)
                          }}
                          className="rounded p-0.5 text-slate-400 hover:bg-slate-200 hover:text-slate-700 dark:hover:bg-slate-700 dark:hover:text-slate-200"
                        >
                          <EyeOff className="h-3 w-3" />
                        </button>
                      </div>
                    )}
                  </div>
                )
              })
            )}
          </div>
        </>
      )}
    </aside>
  )
}

/** True when the first instance path is the second or one of its ancestors. */
function isTreePathPrefix(prefix: Array<string>, path: Array<string>): boolean {
  if (prefix.length > path.length) return false
  return prefix.every((segment, index) => segment === path[index])
}

/** Small badge describing how a node's PLM part was resolved. */
function ResolutionBadge({ node }: { node: CadModelNode }) {
  if (node.resolution === 'manual') {
    return (
      <span className="inline-flex shrink-0 items-center gap-0.5 rounded bg-emerald-500/15 px-1 text-[10px] font-medium text-emerald-600 dark:text-emerald-300">
        <Link2 className="h-2.5 w-2.5" />
        linked
      </span>
    )
  }
  if (node.resolution === 'unmatched') {
    return (
      <span
        className="h-1.5 w-1.5 shrink-0 rounded-full bg-amber-500"
        title="No matching part"
        aria-label="No matching part"
        data-testid="cad-part-tree-unmatched"
      />
    )
  }
  if (node.resolution === 'excluded') {
    return (
      <span
        className="shrink-0 text-[10px] text-slate-400 dark:text-slate-500"
        title="Not a BOM part"
      >
        not a BOM part
      </span>
    )
  }
  return null
}

/** Polygon counts are only useful at a glance, so they are abbreviated. */
function formatPolygons(count: number): string {
  if (count >= 1000) return `${(count / 1000).toFixed(1)}k`
  return `${count}`
}

interface PartTreeItem {
  /** Path-derived identity: strings joined by a separator no CAD name holds. */
  id: string
  depth: number
  label: string
  parentId: string | null
  node: CadModelNode | null
  children: Array<PartTreeItem>
  /** Selectable leaves in this subtree. */
  partCount: number
  /** Lowercased text a search compares against. */
  matchText: string
}

interface PartTree {
  roots: Array<PartTreeItem>
  byId: Map<string, PartTreeItem>
  /** Selected-key → the leaf row it belongs to. */
  byKey: Map<string, PartTreeItem>
}

const ID_SEPARATOR = '\u0001'

/**
 * Build the nested tree from the nodes' instance paths.
 *
 * `CadModelNode.path` is the assembly-root → leaf chain, with the leaf name as
 * its last segment; older/partial data may omit the leaf, so it is appended
 * when absent. Ancestors are shared by path, which is what groups siblings
 * under one assembly row.
 */
function buildPartTree(nodes: Array<CadModelNode>): PartTree {
  const roots: Array<PartTreeItem> = []
  const byId = new Map<string, PartTreeItem>()
  const byKey = new Map<string, PartTreeItem>()

  const ensure = (segments: Array<string>): PartTreeItem => {
    const id = segments.join(ID_SEPARATOR)
    const existing = byId.get(id)
    if (existing) return existing
    const parent = segments.length > 1 ? ensure(segments.slice(0, -1)) : null
    const item: PartTreeItem = {
      id,
      depth: segments.length - 1,
      label: segments[segments.length - 1] ?? '',
      parentId: parent?.id ?? null,
      node: null,
      children: [],
      partCount: 0,
      matchText: '',
    }
    byId.set(id, item)
    if (parent) parent.children.push(item)
    else roots.push(item)
    return item
  }

  for (const node of nodes) {
    const leafName = node.name.length > 0 ? node.name : node.nodeKey
    const path = node.path.slice()
    const last = path[path.length - 1]
    if (last === leafName || last === node.nodeKey) path.pop()
    const segments = [...path, leafName]
    const leaf = ensure(segments)
    if (leaf.node === null) {
      leaf.node = node
      leaf.matchText = [
        leafName,
        node.nodeKey,
        [...path, leafName].join(' '),
        node.part?.itemNumber,
        node.part?.name,
      ]
        .filter(
          (text): text is string => typeof text === 'string' && text.length > 0,
        )
        .join(' ')
        .toLowerCase()
      byKey.set(node.nodeKey, leaf)
    }
  }

  const finalize = (item: PartTreeItem): number => {
    let count = item.node !== null ? 1 : 0
    for (const child of item.children) count += finalize(child)
    item.partCount = count
    return count
  }
  for (const root of roots) finalize(root)

  return { roots, byId, byKey }
}
