// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Cascadia PLM LLC
import { useTranslation } from 'react-i18next'

import { useNavigate } from '@tanstack/react-router'
import {
  Download,
  ExternalLink,
  FolderTree,
  Loader2,
  RefreshCw,
} from 'lucide-react'
import { formatPartDesignation } from '@cascadia/commons/types/variants'
import { bomView_i18n_namespace } from './BomView.i18n'
import { CadStructureTable } from './CadStructureTable'
import type { BOMTreeNode } from '@/components/bom/types'
import type { ColumnDefinition } from '@/components/bom/BomTreeView'
import type { OptionModel } from '@cascadia/commons/types/variants'
import type { CadFileStructure } from '@cascadia/commons/vault/file-structure'
import { common_i18n_namespace } from '@/i18n/common.i18n'
import { NativeSelect } from '@/components/ui/NativeSelect'
import { Badge, Button, Card, CardContent } from '@/components/ui'
import { ContextMenuItem } from '@/components/ui/ContextMenu'
import { BomTreeView } from '@/components/bom/BomTreeView'
import { exportBomTreeToCsv } from '@/components/bom/exportBomTree'
import { StateBadge } from '@/components/items/StateBadge'
import { OptionConditionChips } from '@/components/variants/OptionConditionChips'
import { getItemDetailPath } from '@/items/item-type-ui'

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
  const { t } = useTranslation(bomView_i18n_namespace)
  const { t: tc } = useTranslation(common_i18n_namespace)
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
      label: t('item'),
      width: 'flex-[2] min-w-[200px]',
      renderCell: (node) => (
        <span className="font-medium text-fg truncate">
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
      label: t('execution'),
      width: 'w-20 flex-shrink-0',
      align: 'center',
      renderCell: (node) => (
        <span className="text-xs font-mono text-fg-muted">
          {node.targetMakeCode ?? '—'}
        </span>
      ),
    },
    {
      id: 'name',
      label: tc('name'),
      width: 'flex-[2] min-w-[150px]',
      renderCell: (node) => (
        <span className="truncate text-fg-secondary">{node.name}</span>
      ),
    },
    {
      id: 'type',
      label: tc('type'),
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
      label: t('qty'),
      width: 'w-14 flex-shrink-0',
      align: 'center',
      renderCell: (node) => (
        <span className="text-xs text-fg-muted">{node.quantity ?? '—'}</span>
      ),
    },
    {
      id: 'findNum',
      label: t('findNumber'),
      width: 'w-14 flex-shrink-0',
      align: 'center',
      renderCell: (node) => (
        <span className="text-xs text-fg-muted">{node.findNumber ?? '—'}</span>
      ),
    },
    ...(showOption
      ? [
          {
            id: 'option',
            label: t('option'),
            width: 'w-40 flex-shrink-0',
            renderCell: (node: BOMTreeNode) => (
              <OptionConditionChips
                condition={node.option}
                model={optionModel}
                fixedLabel={node.relationshipId ? t('fixed') : undefined}
              />
            ),
          } satisfies ColumnDefinition,
        ]
      : []),
    {
      id: 'rev',
      label: t('revision'),
      width: 'w-14 flex-shrink-0',
      align: 'center',
      renderCell: (node) => (
        <span className="text-xs text-fg-muted">{node.revision}</span>
      ),
    },
    {
      id: 'state',
      label: t('state'),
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
        {tc('view')}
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
            <Loader2 className="h-8 w-8 animate-spin text-fg-subtle" />
          </div>
        ) : showStructure && structure ? (
          <>
            <div
              className="mb-3 flex items-baseline justify-between gap-2"
              data-testid="bom-linked-section"
            >
              <h3 className="text-xs font-semibold uppercase tracking-wide text-fg-muted">
                {t('linkedParts')}
              </h3>
              <span className="text-[11px] text-fg-subtle">{t('pdmTree')}</span>
            </div>
            {bomLoading ? (
              <div className="flex items-center justify-center py-6">
                <Loader2 className="h-5 w-5 animate-spin text-fg-subtle" />
              </div>
            ) : bomNodes.length === 0 ? (
              <div
                className="rounded-md border border-dashed border-border px-4 py-5 text-center text-sm text-fg-muted"
                data-testid="bom-linked-empty"
              >
                {t('noLinkedParts')}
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
              className="mt-6 border-t border-border pt-5"
              data-testid="cad-structure-section"
            >
              <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-baseline gap-2">
                  <h3 className="text-xs font-semibold uppercase tracking-wide text-fg-muted">
                    {t('cadStructure')}
                  </h3>
                  <span
                    className="text-xs text-fg-secondary"
                    data-testid="cad-structure-file-label"
                  >
                    {structure.fileName}{' '}
                    <span className="text-fg-subtle">
                      v{structure.fileVersion}
                    </span>
                  </span>
                </div>
                {structure.candidates.length > 1 ? (
                  <label className="flex items-center gap-1.5 text-xs text-fg-muted">
                    <span>{t('drawing')}</span>
                    <NativeSelect
                      aria-label={t('drawingFile')}
                      data-testid="cad-structure-file"
                      size="sm"
                      className="max-w-[18rem]"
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
                    </NativeSelect>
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
                    className="mt-2 text-[11px] leading-relaxed text-fg-subtle"
                    data-testid="cad-structure-caption"
                  >
                    {t('caption')}
                  </p>
                </>
              ) : structure.loading ? (
                <div
                  className="flex items-center gap-2 py-4 text-xs text-fg-muted"
                  data-testid="cad-structure-loading"
                >
                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                  {t('loadingCad')}
                </div>
              ) : structure.error ? (
                <p
                  className="py-3 text-xs text-fg-muted"
                  data-testid="cad-structure-error"
                >
                  {t('cadError')}
                </p>
              ) : (
                <p
                  className="py-3 text-xs text-fg-subtle"
                  data-testid="cad-structure-absent"
                >
                  {t('cadAbsent')}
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
                {tc('refresh')}
              </Button>
            </div>
          </>
        ) : bomNodes.length === 0 ? (
          <div className="text-center py-8">
            <FolderTree className="h-12 w-12 mx-auto mb-4 opacity-50 text-fg-subtle" />
            <p className="text-fg-muted">{t('noBom')}</p>
            <p className="text-sm text-fg-subtle mt-2">
              {t('addBomRelationships')}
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
              <p className="text-sm text-fg-muted">{t('showingHierarchy')}</p>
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
                  {t('exportCsv')}
                </Button>
                <Button
                  variant="ghost"
                  size="sm"
                  onClick={onRefresh}
                  disabled={bomLoading}
                >
                  <RefreshCw className="h-4 w-4 mr-1" />
                  {tc('refresh')}
                </Button>
              </div>
            </div>
          </>
        )}
      </CardContent>
    </Card>
  )
}
