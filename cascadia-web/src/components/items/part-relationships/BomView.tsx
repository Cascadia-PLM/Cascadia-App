// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Cascadia PLM LLC

import { useNavigate } from '@tanstack/react-router'
import {
  Download,
  ExternalLink,
  FolderTree,
  Loader2,
  RefreshCw,
} from 'lucide-react'
import { formatPartDesignation } from '@cascadia/commons/types/variants'
import type { BOMTreeNode } from '@/components/bom/types'
import type { ColumnDefinition } from '@/components/bom/BomTreeView'
import type { OptionModel } from '@cascadia/commons/types/variants'
import { Badge, Button, Card, CardContent } from '@/components/ui'
import { ContextMenuItem } from '@/components/ui/ContextMenu'
import { BomTreeView } from '@/components/bom/BomTreeView'
import { exportBomTreeToCsv } from '@/components/bom/exportBomTree'
import { StateBadge } from '@/components/items/StateBadge'
import { OptionConditionChips } from '@/components/variants/OptionConditionChips'
import { getItemDetailPath } from '@/items/item-type-ui'
import type { CadFileStructure } from '@cascadia/commons/vault/file-structure'
import { CadStructureTable } from './CadStructureTable'

/**
 * The drawing's own BOM structure for the BOM tab, for the same branch
 * context as the linked tree. `anySnapshot` distinguishes "the connector has
 * not sent a structure for any native file" (legacy view unchanged) from
 * "the selected drawing has none while another does" (the section stays,
 * with a note, so the selector remains usable).
 */
export interface BomStructureView {
  snapshot: CadFileStructure | null
  anySnapshot: boolean
  fileName: string
  fileVersion: number
  candidates: Array<{
    id: string
    originalFileName: string
    fileVersion: number
  }>
  selectedFileId: string | null
  onSelectFile: (fileId: string) => void
  loading: boolean
  error: boolean
}

/**
 * The BOM structure tab: the assembly tree, in a grid layout.
 *
 * Owns its column definitions and its context menu, which nothing else reads.
 * Expansion state belongs to the panel — the tree should still be open where
 * the user left it after a trip to another tab.
 */
export function BomView({
  nodes: bomNodes,
  loading: bomLoading,
  expandedNodes: expandedBomNodes,
  onToggle: handleBomToggle,
  onRefresh,
  structure,
  optionModel,
}: {
  nodes: Array<BOMTreeNode>
  loading: boolean
  expandedNodes: Set<string>
  onToggle: (itemId: string) => void
  onRefresh: () => void
  /** The drawing's structure for the same branch context; absent until files load. */
  structure?: BomStructureView | null
  /** The root part's option model, for labelling line conditions. */
  optionModel?: OptionModel | null
}) {
  const navigate = useNavigate()

  // Product variants: show the Option column only when the tree has a
  // conditioned line somewhere, so an unconfigured BOM looks as it always did.
  const hasOption = (list: Array<BOMTreeNode>): boolean =>
    list.some(
      (n) => Boolean(n.option) || (n.children ? hasOption(n.children) : false),
    )
  const showOption = Boolean(optionModel) || hasOption(bomNodes)

  // BOM tree columns
  const bomColumns: Array<ColumnDefinition> = [
    {
      id: 'item',
      label: 'Item',
      width: 'flex-[2] min-w-[200px]',
      renderCell: (node) => (
        <span className="font-medium text-slate-900 dark:text-white truncate">
          {node.targetMakeCode
            ? formatPartDesignation({
                itemNumber: node.itemNumber,
                revision: node.revision,
                makeCode: node.targetMakeCode,
              })
            : node.itemNumber}
        </span>
      ),
    },
    {
      id: 'execution',
      label: 'Execution',
      width: 'w-20 flex-shrink-0',
      align: 'center',
      renderCell: (node) => (
        <span className="text-xs font-mono text-slate-500">
          {node.targetMakeCode ?? '—'}
        </span>
      ),
    },
    {
      id: 'name',
      label: 'Name',
      width: 'flex-[2] min-w-[150px]',
      renderCell: (node) => (
        <span className="truncate text-slate-600 dark:text-slate-400">
          {node.name}
        </span>
      ),
    },
    {
      id: 'type',
      label: 'Type',
      width: 'w-20 flex-shrink-0',
      align: 'center',
      renderCell: (node) => (
        <Badge variant="outline" className="text-xs">
          {node.itemType}
        </Badge>
      ),
    },
    {
      id: 'qty',
      label: 'Qty',
      width: 'w-14 flex-shrink-0',
      align: 'center',
      renderCell: (node) => (
        <span className="text-xs text-slate-500">{node.quantity ?? '—'}</span>
      ),
    },
    {
      id: 'findNum',
      label: 'Find #',
      width: 'w-14 flex-shrink-0',
      align: 'center',
      renderCell: (node) => (
        <span className="text-xs text-slate-500">{node.findNumber ?? '—'}</span>
      ),
    },
    ...(showOption
      ? [
          {
            id: 'option',
            label: 'Option',
            width: 'w-40 flex-shrink-0',
            renderCell: (node: BOMTreeNode) => (
              <OptionConditionChips
                condition={node.option}
                model={optionModel}
                fixedLabel={node.relationshipId ? 'fixed' : undefined}
              />
            ),
          } satisfies ColumnDefinition,
        ]
      : []),
    {
      id: 'rev',
      label: 'Rev',
      width: 'w-14 flex-shrink-0',
      align: 'center',
      renderCell: (node) => (
        <span className="text-xs text-slate-500">{node.revision}</span>
      ),
    },
    {
      id: 'state',
      label: 'State',
      width: 'w-24 flex-shrink-0',
      align: 'center',
      renderCell: (node) => (
        <StateBadge
          itemType={node.itemType}
          state={node.state}
          className="text-xs"
        />
      ),
    },
  ]

  // BOM tree context menu
  const renderBomContextMenu = (node: BOMTreeNode) => {
    const route = getItemDetailPath(node.itemType, node.itemId)
    if (!route) return null
    return (
      <ContextMenuItem onClick={() => navigate({ to: route })}>
        <ExternalLink className="mr-1.5 h-3.5 w-3.5" />
        View
      </ContextMenuItem>
    )
  }

  // A snapshot turns on the separate CAD STRUCTURE section. When no native
  // file has one yet (legacy drawings), the tab renders exactly as before.
  const structureSnapshot = structure?.snapshot ?? null
  const showStructure = Boolean(structure?.anySnapshot)

  return (
    <Card>
      <CardContent className="pt-6">
        {bomLoading && !showStructure ? (
          <div className="flex items-center justify-center py-12">
            <Loader2 className="h-8 w-8 animate-spin text-slate-400" />
          </div>
        ) : showStructure && structure ? (
          <>
            <div
              className="mb-3 flex items-baseline justify-between gap-2"
              data-testid="bom-linked-section"
            >
              <h3 className="text-xs font-semibold uppercase tracking-wide text-slate-500 dark:text-slate-400">
                Linked parts
              </h3>
              <span className="text-[11px] text-slate-400 dark:text-slate-500">
                PDM BOM tree for this item
              </span>
            </div>
            {bomLoading ? (
              <div className="flex items-center justify-center py-6">
                <Loader2 className="h-5 w-5 animate-spin text-slate-400" />
              </div>
            ) : bomNodes.length === 0 ? (
              <div
                className="rounded-md border border-dashed border-slate-200 px-4 py-5 text-center text-sm text-slate-500 dark:border-slate-700 dark:text-slate-400"
                data-testid="bom-linked-empty"
              >
                No linked parts in this BOM tree
              </div>
            ) : (
              <BomTreeView
                nodes={bomNodes}
                expandedNodes={expandedBomNodes}
                onToggle={handleBomToggle}
                layout="grid"
                columns={bomColumns}
                renderContextMenu={renderBomContextMenu}
              />
            )}
            <div
              className="mt-6 border-t border-slate-200 pt-5 dark:border-slate-700"
              data-testid="cad-structure-section"
            >
              <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-baseline gap-2">
                  <h3 className="text-xs font-semibold uppercase tracking-wide text-slate-500 dark:text-slate-400">
                    CAD structure
                  </h3>
                  <span
                    className="text-xs text-slate-600 dark:text-slate-300"
                    data-testid="cad-structure-file-label"
                  >
                    {structure.fileName}{' '}
                    <span className="text-slate-400 dark:text-slate-500">
                      v{structure.fileVersion}
                    </span>
                  </span>
                </div>
                {structure.candidates.length > 1 ? (
                  <label className="flex items-center gap-1.5 text-xs text-slate-500 dark:text-slate-400">
                    <span>Drawing</span>
                    <select
                      aria-label="Drawing file"
                      data-testid="cad-structure-file"
                      className="h-7 max-w-[18rem] rounded-md border border-slate-200 bg-white px-2 text-xs text-slate-700 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200"
                      value={structure.selectedFileId ?? ''}
                      onChange={(event) =>
                        structure.onSelectFile(event.target.value)
                      }
                    >
                      {structure.candidates.map((candidate) => (
                        <option key={candidate.id} value={candidate.id}>
                          {candidate.originalFileName} v{candidate.fileVersion}
                        </option>
                      ))}
                    </select>
                  </label>
                ) : null}
              </div>
              {structureSnapshot ? (
                <>
                  <CadStructureTable
                    key={structure.selectedFileId ?? 'snapshot'}
                    snapshot={structureSnapshot}
                  />
                  <p
                    className="mt-2 text-[11px] leading-relaxed text-slate-400 dark:text-slate-500"
                    data-testid="cad-structure-caption"
                  >
                    Parts as the drawing names them. Linked PDM items stay in
                    the BOM tree above; matching drawing rows to PDM items
                    arrives in a follow-up.
                  </p>
                </>
              ) : structure.loading ? (
                <div
                  className="flex items-center gap-2 py-4 text-xs text-slate-500 dark:text-slate-400"
                  data-testid="cad-structure-loading"
                >
                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                  Loading CAD structure…
                </div>
              ) : structure.error ? (
                <p
                  className="py-3 text-xs text-slate-500 dark:text-slate-400"
                  data-testid="cad-structure-error"
                >
                  Could not load the CAD structure for this file.
                </p>
              ) : (
                <p
                  className="py-3 text-xs text-slate-400 dark:text-slate-500"
                  data-testid="cad-structure-absent"
                >
                  No CAD structure has been sent for this drawing yet.
                </p>
              )}
            </div>
            <div className="mt-4 flex items-center justify-end">
              <Button
                variant="ghost"
                size="sm"
                onClick={onRefresh}
                disabled={bomLoading || structure.loading}
                data-testid="bom-refresh"
              >
                <RefreshCw className="h-4 w-4 mr-1" />
                Refresh
              </Button>
            </div>
          </>
        ) : bomNodes.length === 0 ? (
          <div className="text-center py-8">
            <FolderTree className="h-12 w-12 mx-auto mb-4 opacity-50 text-slate-400" />
            <p className="text-slate-500 dark:text-slate-400">
              No BOM structure found
            </p>
            <p className="text-sm text-slate-400 dark:text-slate-500 mt-2">
              Add BOM relationships to see the hierarchy
            </p>
          </div>
        ) : (
          <>
            <BomTreeView
              nodes={bomNodes}
              expandedNodes={expandedBomNodes}
              onToggle={handleBomToggle}
              layout="grid"
              columns={bomColumns}
              renderContextMenu={renderBomContextMenu}
            />
            <div className="mt-4 flex items-center justify-between">
              <p className="text-sm text-slate-500 dark:text-slate-400">
                Showing BOM hierarchy with direct children
              </p>
              <div className="flex items-center gap-2">
                <Button
                  variant="outline"
                  size="sm"
                  onClick={() =>
                    exportBomTreeToCsv(bomNodes, {
                      filename: 'bom-structure',
                    })
                  }
                >
                  <Download className="h-4 w-4 mr-1" />
                  Export CSV
                </Button>
                <Button
                  variant="ghost"
                  size="sm"
                  onClick={onRefresh}
                  disabled={bomLoading}
                >
                  <RefreshCw className="h-4 w-4 mr-1" />
                  Refresh
                </Button>
              </div>
            </div>
          </>
        )}
      </CardContent>
    </Card>
  )
}
