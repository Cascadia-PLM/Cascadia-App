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
import { useMemo } from 'react'
import { parseCadBom } from '@cascadia/commons/connectors/cad-bom'
import { formatPartDesignation } from '@cascadia/commons/types/variants'
import { CadBomTable } from './CadBomTable'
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

/**
 * Display wording for the two BOM sources. Deliberately CAD-neutral: `XREF`,
 * `CAD_BOM` and "local part" are our internal vocabulary or one CAD system's,
 * not something an engineer using another CAD should have to learn. Kept as
 * constants so a future settings surface can override them in one place; today
 * Cascadia has no runtime label configuration, so this is code.
 *
 * - `LINKED_PARTS` is the assembly's real `BOM` edges: parts resolved to PDM items.
 * - `CAD_ONLY_PARTS` is the connector-reported `attributes.CAD_BOM` rows: parts
 *   that exist only in the drawing and have no PDM item.
 */
const SECTION_LINKED_PARTS = 'LINKED PARTS'
const SECTION_CAD_ONLY_PARTS = 'CAD-ONLY PARTS'

/**
 * The BOM structure tab: the assembly tree, in a grid layout.
 *
 * Two sources make up the tab. Real `BOM` relationship edges — the resolved /
 * XREF lines — are the tree. Local CAD parts that are not Cascadia items yet
 * arrive on the item's `attributes.CAD_BOM` (written by the connector) and
 * render below the tree as flat virtual rows; they are neither items nor
 * edges, so they have no tree, no expansion and no item links.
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
  optionModel,
  attributes,
}: {
  nodes: Array<BOMTreeNode>
  loading: boolean
  expandedNodes: Set<string>
  onToggle: (itemId: string) => void
  onRefresh: () => void
  /** The root part's option model, for labelling line conditions. */
  optionModel?: OptionModel | null
  /**
   * The item's `attributes` JSON. Its `CAD_BOM` entry is the connector's
   * local-part list; the item is already loaded by the page, so reading it
   * here costs no request.
   */
  attributes?: Record<string, unknown>
}) {
  const navigate = useNavigate()

  // Local CAD parts, from the attribute the connector writes. They are not
  // relationship edges and not items — just rows the connector reports.
  const cadBomRows = useMemo(() => parseCadBom(attributes), [attributes])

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

  return (
    <Card>
      <CardContent className="pt-6">
        {bomLoading ? (
          <div className="flex items-center justify-center py-12">
            <Loader2 className="h-8 w-8 animate-spin text-slate-400" />
          </div>
        ) : bomNodes.length === 0 && cadBomRows.length === 0 ? (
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
            {bomNodes.length > 0 && (
              <section>
                <h3 className="text-xs font-semibold text-slate-500 dark:text-slate-400 uppercase tracking-wider mb-2">
                  {SECTION_LINKED_PARTS}
                </h3>
                <BomTreeView
                  nodes={bomNodes}
                  expandedNodes={expandedBomNodes}
                  onToggle={handleBomToggle}
                  layout="grid"
                  columns={bomColumns}
                  renderContextMenu={renderBomContextMenu}
                />
              </section>
            )}

            {cadBomRows.length > 0 && (
              <section
                className={
                  bomNodes.length > 0
                    ? 'mt-6 border-t border-slate-200 dark:border-slate-700 pt-4'
                    : undefined
                }
              >
                <h3 className="text-xs font-semibold text-slate-500 dark:text-slate-400 uppercase tracking-wider mb-2">
                  {SECTION_CAD_ONLY_PARTS}
                </h3>
                <CadBomTable rows={cadBomRows} />
              </section>
            )}

            <div className="mt-4 flex items-center justify-between">
              <p className="text-sm text-slate-500 dark:text-slate-400">
                {bomNodes.length > 0
                  ? 'Showing BOM hierarchy with direct children'
                  : 'Showing local CAD parts only'}
              </p>
              <div className="flex items-center gap-2">
                {bomNodes.length > 0 && (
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
                )}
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
