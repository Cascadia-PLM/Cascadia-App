// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Cascadia PLM LLC
import { useTranslation } from 'react-i18next'
import { Loader2 } from 'lucide-react'
import { whereUsedView_i18n_namespace } from './WhereUsedView.i18n'
import type { WhereUsedNode } from './types'
import { common_i18n_namespace } from '@/i18n/common.i18n'
import { RestrictedStructureNotice } from '@/components/bom/RestrictedStructureNotice'
import { Badge, Card, CardContent } from '@/components/ui'
import { ItemLink } from '@/components/items/ItemLink'
import { StateBadge } from '@/components/items/StateBadge'
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/Table'

/**
 * The where-used tab: every assembly this item appears in, by depth.
 *
 * A flat table with no state of its own — the query lives in the panel, gated
 * on the tab being open.
 */
export function WhereUsedView({
  nodes,
  hasRestricted,
  loading: whereUsedLoading,
}: {
  nodes: Array<WhereUsedNode>
  /** Whether assemblies in programs the viewer cannot open were withheld. */
  hasRestricted: boolean
  loading: boolean
}) {
  const { t } = useTranslation(whereUsedView_i18n_namespace)
  const { t: tc } = useTranslation(common_i18n_namespace)
  // The endpoint answers one row per BOM line, and a parent may use this item
  // on several — at R1 and R2, or under two option conditions — which also
  // repeats every assembly above it. This table lists assemblies, so each
  // appears once per depth.
  const whereUsedData = [
    ...new Map(
      nodes.map((node) => [`${node.itemId}-${node.depth}`, node]),
    ).values(),
  ]

  return (
    <Card>
      <CardContent className="pt-6">
        {hasRestricted && (
          <RestrictedStructureNotice className="mb-4">
            Some of the assemblies this item is used in are in programs you do
            not have access to. Those assemblies are not shown here. Ask your
            administrator for access to the other programs this item is used in.
          </RestrictedStructureNotice>
        )}
        {whereUsedLoading ? (
          <div className="flex items-center justify-center py-12">
            <Loader2 className="h-6 w-6 animate-spin text-fg-muted" />
            <span className="ml-2 text-fg-muted">{t('loading')}</span>
          </div>
        ) : whereUsedData.length === 0 ? (
          <div className="text-center py-12 text-fg-muted">
            {hasRestricted
              ? t('notUsedInAccessibleAssemblies')
              : t('notUsedInAssemblies')}
          </div>
        ) : (
          <div className="space-y-2">
            <p className="text-sm text-fg-muted mb-4">
              {t('found', { count: whereUsedData.length })}
            </p>
            <div className="border rounded-md">
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>{t('itemNumber')}</TableHead>
                    <TableHead>{tc('name')}</TableHead>
                    <TableHead>{tc('type')}</TableHead>
                    <TableHead>{t('revision')}</TableHead>
                    <TableHead>{t('state')}</TableHead>
                    <TableHead>{t('depth')}</TableHead>
                    <TableHead>{t('design')}</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {whereUsedData.map((node) => (
                    <TableRow key={`${node.itemId}-${node.depth}`}>
                      <TableCell>
                        <ItemLink
                          itemType={node.itemType}
                          itemId={node.itemId}
                          className="text-accent-fg hover:underline font-mono text-xs"
                        >
                          {node.itemNumber}
                        </ItemLink>
                      </TableCell>
                      <TableCell>{node.name}</TableCell>
                      <TableCell>
                        <Badge variant="outline">{node.itemType}</Badge>
                      </TableCell>
                      <TableCell className="font-mono text-xs">
                        {node.revision}
                      </TableCell>
                      <TableCell>
                        <StateBadge
                          itemType={node.itemType}
                          state={node.state}
                        />
                      </TableCell>
                      <TableCell className="text-fg-muted">
                        {node.depth}
                      </TableCell>
                      <TableCell className="text-fg-muted text-xs">
                        {node.designName ?? '—'}
                      </TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </div>
          </div>
        )}
      </CardContent>
    </Card>
  )
}
