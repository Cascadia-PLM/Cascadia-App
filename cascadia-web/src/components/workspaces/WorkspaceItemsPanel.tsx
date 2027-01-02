// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Cascadia PLM LLC

import { useTranslation } from 'react-i18next'
import { useQuery } from '@tanstack/react-query'
import { GitBranch, Loader2, X } from 'lucide-react'
import { workspaceItemsPanel_i18n_namespace } from './WorkspaceItemsPanel.i18n'
import type { WorkspaceItem } from '@/query'
import {
  Badge,
  Button,
  Card,
  CardContent,
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui'
import { apiFetch } from '@/api/client'
import { ItemLink } from '@/components/items/ItemLink'
import { useAlertDialog } from '@/hooks/useAlertDialog'
import { useErrorHandler } from '@/hooks/useErrorHandler'
import { useInvalidateResources, workspaceItemsQuery } from '@/query'
import { common_i18n_namespace } from '@/i18n/common.i18n'
import { getItemTypeLabel } from '@/items/item-type-ui'

interface WorkspaceItemsPanelProps {
  workspaceId: string
  readOnly?: boolean
}

const changeTypeColor: Record<
  string,
  'default' | 'secondary' | 'success' | 'warning' | 'destructive'
> = {
  added: 'success',
  modified: 'default',
  deleted: 'destructive',
}

export function WorkspaceItemsPanel({
  workspaceId,
  readOnly = false,
}: WorkspaceItemsPanelProps) {
  const { t } = useTranslation(workspaceItemsPanel_i18n_namespace)
  const { t: tc } = useTranslation(common_i18n_namespace)
  const { confirm } = useAlertDialog()
  const { handleError, showSuccess } = useErrorHandler()
  const invalidate = useInvalidateResources()
  const { data: items = [], isLoading } = useQuery(
    workspaceItemsQuery(workspaceId),
  )

  const removeItem = async (item: WorkspaceItem) => {
    const label = item.itemNumber ?? tc('item')
    try {
      await apiFetch(
        `/api/v1/workspaces/${workspaceId}/items/${item.itemMasterId}`,
        { method: 'DELETE' },
      )
      showSuccess(
        t('itemRemovedTitle'),
        t('itemRemovedDescription', { item: label }),
      )
      await invalidate('workspaces')
    } catch (error) {
      handleError(error, { title: t('removeFailed') })
    }
  }

  // Removing an item a workspace created destroys the draft itself; removing
  // a modified item discards the workspace's edits. Both deserve a warning —
  // undoing an untouched checkout does not.
  const handleRemove = (item: WorkspaceItem) => {
    const label = item.itemNumber ?? tc('thisItem')
    if (item.otherDesign) {
      confirm({
        title: t('removeOtherDesignTitle'),
        description: t('removeOtherDesignDescription', { item: label }),
        actionLabel: tc('remove'),
        cancelLabel: tc('cancel'),
        onConfirm: () => removeItem(item),
      })
    } else if (item.changeType === 'added') {
      confirm({
        title: t('deleteDraftTitle'),
        description: t('deleteDraftDescription', { item: label }),
        actionLabel: t('deleteDraftAction'),
        cancelLabel: tc('cancel'),
        variant: 'destructive',
        onConfirm: () => removeItem(item),
      })
    } else if (
      item.changeType === 'modified' ||
      item.changeType === 'deleted'
    ) {
      confirm({
        title: t('discardChangesTitle'),
        description: t('discardChangesDescription', { item: label }),
        actionLabel: t('discardChangesAction'),
        cancelLabel: tc('cancel'),
        variant: 'destructive',
        onConfirm: () => removeItem(item),
      })
    } else {
      void removeItem(item)
    }
  }

  const changeTypeLabel = (changeType: string | null | undefined): string => {
    if (changeType === 'added') return tc('added')
    if (changeType === 'modified') return tc('modified')
    if (changeType === 'deleted') return tc('deleted')
    return changeType ?? ''
  }

  // Get count statistics
  const totalItems = items.length
  const addedCount = items.filter((i) => i.changeType === 'added').length
  const modifiedCount = items.filter((i) => i.changeType === 'modified').length
  const deletedCount = items.filter((i) => i.changeType === 'deleted').length

  if (isLoading) {
    return (
      <Card>
        <CardContent className="py-12">
          <div className="flex items-center justify-center">
            <Loader2 className="h-8 w-8 animate-spin text-fg-subtle" />
          </div>
        </CardContent>
      </Card>
    )
  }

  return (
    <div className="space-y-4">
      {/* Header */}
      <div className="flex items-center justify-between">
        <div className="flex items-center gap-4">
          <h2 className="text-lg font-semibold text-fg">
            {tc('workspaceItems')}
          </h2>
          <div className="flex items-center gap-2">
            <Badge variant="outline">
              {t('totalCount', { count: totalItems })}
            </Badge>
            {addedCount > 0 && (
              <Badge variant="success">
                {t('addedCount', { count: addedCount })}
              </Badge>
            )}
            {modifiedCount > 0 && (
              <Badge variant="default">
                {t('modifiedCount', { count: modifiedCount })}
              </Badge>
            )}
            {deletedCount > 0 && (
              <Badge variant="destructive">
                {t('deletedCount', { count: deletedCount })}
              </Badge>
            )}
          </div>
        </div>
      </div>

      <Card>
        <CardContent className="pt-6">
          {items.length === 0 ? (
            <div className="text-center py-8 border rounded-lg">
              <GitBranch className="h-12 w-12 mx-auto mb-4 opacity-50 text-fg-subtle" />
              <p className="text-fg-muted">{t('noItemsTitle')}</p>
              <p className="text-sm text-fg-subtle mt-2">
                {t('noItemsDescription')}
              </p>
            </div>
          ) : (
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>{tc('itemNumber')}</TableHead>
                  <TableHead>{tc('name')}</TableHead>
                  <TableHead>{tc('type')}</TableHead>
                  <TableHead>{tc('changeType')}</TableHead>
                  <TableHead>{tc('lifecycleState')}</TableHead>
                  <TableHead>{tc('revision')}</TableHead>
                  {!readOnly && (
                    <TableHead className="text-right">
                      {tc('actions')}
                    </TableHead>
                  )}
                </TableRow>
              </TableHeader>
              <TableBody>
                {items.map((item) => (
                  <TableRow key={item.id}>
                    <TableCell className="font-medium">
                      {item.itemId && item.itemType ? (
                        <ItemLink
                          itemType={item.itemType}
                          itemId={item.itemId}
                          search={
                            item.otherDesign
                              ? undefined
                              : { branch: workspaceId }
                          }
                          className="text-accent-fg hover:underline"
                        >
                          {item.itemNumber}
                        </ItemLink>
                      ) : (
                        (item.itemNumber ??
                        (item.otherDesign ? 'Item of another design' : '-'))
                      )}
                    </TableCell>
                    <TableCell className="text-fg-secondary">
                      {item.itemName || '-'}
                    </TableCell>
                    <TableCell>
                      <Badge variant="secondary">
                        {item.itemType ? getItemTypeLabel(item.itemType) : '-'}
                      </Badge>
                    </TableCell>
                    <TableCell>
                      {item.changeType ? (
                        <Badge variant={changeTypeColor[item.changeType]}>
                          {changeTypeLabel(item.changeType)}
                        </Badge>
                      ) : (
                        <span className="text-sm text-fg-subtle">
                          {tc('checkedOut')}
                        </span>
                      )}
                    </TableCell>
                    <TableCell>
                      <span className="text-sm">{item.state ?? '-'}</span>
                    </TableCell>
                    <TableCell>
                      <span className="text-sm font-mono">
                        {item.revision ?? '-'}
                      </span>
                    </TableCell>
                    {!readOnly && (
                      <TableCell className="text-right">
                        <div className="flex items-center justify-end gap-2">
                          <Button
                            size="sm"
                            variant="ghost"
                            onClick={() => handleRemove(item)}
                            title={t('removeFromWorkspace')}
                          >
                            <X className="h-4 w-4 text-danger-fg" />
                          </Button>
                        </div>
                      </TableCell>
                    )}
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          )}
        </CardContent>
      </Card>
    </div>
  )
}
