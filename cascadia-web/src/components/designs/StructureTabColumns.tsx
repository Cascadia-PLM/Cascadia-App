// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Cascadia PLM LLC

import { useMemo } from 'react'
import { useTranslation } from 'react-i18next'
import { Link2 } from 'lucide-react'
import { formatPartDesignation } from '@cascadia/commons/types/variants'
import { structureTabColumns_i18n_namespace } from './StructureTabColumns.i18n'
import type { ColumnDefinition } from '@/components/bom/BomTreeView'
import type { BOMTreeNode } from '@/components/bom/types'
import { common_i18n_namespace } from '@/i18n/common.i18n'
import { Badge } from '@/components/ui'
import { getStateBadgeVariant } from '@/components/bom/helpers'
import { OptionConditionChips } from '@/components/variants/OptionConditionChips'

/**
 * The design structure grid's columns. Extracted from `StructureTab` — the
 * editor is large and its columns are the one region nothing else in it
 * reads.
 *
 * The Option column (product variants) appears only when a line in the tree
 * carries a condition, so a design with no variants looks as it always did.
 */
export function useStructureColumns(
  isHistoricalView: boolean,
  roots: Array<BOMTreeNode>,
): Array<ColumnDefinition> {
  const { t } = useTranslation(structureTabColumns_i18n_namespace)
  const { t: tc } = useTranslation(common_i18n_namespace)
  const showOption = useMemo(() => {
    const has = (list: Array<BOMTreeNode>): boolean =>
      list.some(
        (n) => Boolean(n.option) || (n.children ? has(n.children) : false),
      )
    return has(roots)
  }, [roots])

  return useMemo(
    () => {
      const columns: Array<ColumnDefinition> = [
        {
          id: 'item',
          label: t('item'),
          width: 'flex-[2] min-w-[200px]',
          renderCell: (node) => (
            <>
              <span
                className={`font-medium truncate ${
                  node.isCrossDesignRef ? 'text-fg-muted' : 'text-fg'
                }`}
              >
                {node.targetMakeCode
                  ? formatPartDesignation({
                      itemNumber: node.itemNumber,
                      revision: node.revision,
                      makeCode: node.targetMakeCode,
                    })
                  : node.itemNumber}
              </span>
              {node.isCrossDesignRef && node.designCode && (
                <Badge
                  variant="outline"
                  className="text-xs text-accent-fg border-accent flex-shrink-0"
                  title={t('crossDesignRef', {
                    design: node.designName || node.designCode,
                  })}
                >
                  XREF {node.designCode}
                </Badge>
              )}
              {!node.isCrossDesignRef && node.isExternal && node.designCode && (
                <Badge
                  variant="outline"
                  className="text-xs text-warning-fg border-warning-border flex-shrink-0"
                  title={t('fromDesign', {
                    design: node.designName || node.designCode,
                  })}
                >
                  <Link2 className="h-3 w-3 mr-1" />
                  {node.designCode}
                </Badge>
              )}
            </>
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
            <span className="text-xs text-fg-muted">
              {node.quantity ?? '—'}
            </span>
          ),
        },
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
            <Badge
              variant={getStateBadgeVariant(node.state)}
              className="text-xs"
            >
              {node.state}
            </Badge>
          ),
        },
        {
          id: 'inwork',
          label: '',
          width: 'w-6 flex-shrink-0',
          align: 'center',
          renderCell: (node) =>
            node.isInWork ? (
              <span className="text-warning-fg" title={t('inWork')}>
                &#8635;
              </span>
            ) : null,
        },
      ]
      if (showOption) {
        columns.splice(4, 0, {
          id: 'option',
          label: t('option'),
          width: 'w-40 flex-shrink-0',
          renderCell: (node) => (
            <OptionConditionChips
              condition={node.option}
              fixedLabel={node.relationshipId ? t('fixed') : undefined}
            />
          ),
        })
      }
      // Reference designators are what tell two lines of one child apart, so
      // a tree that carries any shows them.
      if (
        roots.some((root) => {
          const hasRefDes = (node: BOMTreeNode): boolean =>
            Boolean(node.referenceDesignator) ||
            Boolean(node.children?.some(hasRefDes))
          return hasRefDes(root)
        })
      ) {
        columns.splice(4, 0, {
          id: 'refdes',
          label: t('refDes'),
          width: 'w-28 flex-shrink-0',
          renderCell: (node) => (
            <span
              className="truncate text-xs font-mono text-fg-muted"
              title={node.referenceDesignator ?? undefined}
            >
              {node.referenceDesignator ?? '—'}
            </span>
          ),
        })
      }
      if (
        roots.some((root) => {
          const hasExecution = (node: BOMTreeNode): boolean =>
            Boolean(node.targetMakeCode) ||
            Boolean(node.children?.some(hasExecution))
          return hasExecution(root)
        })
      ) {
        columns.splice(4, 0, {
          id: 'execution',
          label: t('execution'),
          width: 'w-20 flex-shrink-0',
          align: 'center',
          renderCell: (node) => (
            <span className="text-xs font-mono text-fg-muted">
              {node.targetMakeCode ?? '—'}
            </span>
          ),
        })
      }
      return columns
    },
    // isHistoricalView was the original memo key; the columns read it lazily.
    [isHistoricalView, roots, showOption, t],
  )
}
