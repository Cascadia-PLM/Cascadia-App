// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Cascadia PLM LLC

import { useQuery } from '@tanstack/react-query'
import { GitBranch, Loader2, X } from 'lucide-react'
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
  const { confirm } = useAlertDialog()
  const { handleError, showSuccess } = useErrorHandler()
  const invalidate = useInvalidateResources()
  const { data: items = [], isLoading } = useQuery(
    workspaceItemsQuery(workspaceId),
  )

  const removeItem = async (item: WorkspaceItem) => {
    const label = item.itemNumber ?? 'Item'
    try {
      await apiFetch(
        `/api/v1/workspaces/${workspaceId}/items/${item.itemMasterId}`,
        { method: 'DELETE' },
      )
      showSuccess('Item removed', `${label} removed from workspace`)
      await invalidate('workspaces')
    } catch (error) {
      handleError(error, { title: 'Failed to remove item' })
    }
  }

  // Removing an item a workspace created destroys the draft itself; removing
  // a modified item discards the workspace's edits. Both deserve a warning —
  // undoing an untouched checkout does not.
  const handleRemove = (item: WorkspaceItem) => {
    const label = item.itemNumber ?? 'this item'
    if (item.otherDesign) {
      confirm({
        title: 'Remove Item of Another Design',
        description: `Remove "${label}" from this workspace? It belongs to another design and stays there as it is. Any changes made to it on this workspace are discarded.`,
        actionLabel: 'Remove',
        cancelLabel: 'Cancel',
        onConfirm: () => removeItem(item),
      })
    } else if (item.changeType === 'added') {
      confirm({
        title: 'Delete Draft Item',
        description: `"${label}" was created on this workspace and exists nowhere else. Removing it permanently deletes the draft.\n\nThis action cannot be undone.`,
        actionLabel: 'Delete Draft',
        cancelLabel: 'Cancel',
        variant: 'destructive',
        onConfirm: () => removeItem(item),
      })
    } else if (
      item.changeType === 'modified' ||
      item.changeType === 'deleted'
    ) {
      confirm({
        title: 'Discard Workspace Changes',
        description: `Remove "${label}" from this workspace? The changes made on this workspace are discarded and the item reverts to its released version.\n\nThis action cannot be undone.`,
        actionLabel: 'Discard Changes',
        cancelLabel: 'Cancel',
        variant: 'destructive',
        onConfirm: () => removeItem(item),
      })
    } else {
      void removeItem(item)
    }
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
          <h2 className="text-lg font-semibold text-fg">Workspace Items</h2>
          <div className="flex items-center gap-2">
            <Badge variant="outline">{totalItems} total</Badge>
            {addedCount > 0 && (
              <Badge variant="success">{addedCount} added</Badge>
            )}
            {modifiedCount > 0 && (
              <Badge variant="default">{modifiedCount} modified</Badge>
            )}
            {deletedCount > 0 && (
              <Badge variant="destructive">{deletedCount} deleted</Badge>
            )}
          </div>
        </div>
      </div>

      <Card>
        <CardContent className="pt-6">
          {items.length === 0 ? (
            <div className="text-center py-8 border rounded-lg">
              <GitBranch className="h-12 w-12 mx-auto mb-4 opacity-50 text-fg-subtle" />
              <p className="text-fg-muted">No items in this workspace yet</p>
              <p className="text-sm text-fg-subtle mt-2">
                Check out items to this workspace to start working on them
              </p>
            </div>
          ) : (
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Item Number</TableHead>
                  <TableHead>Name</TableHead>
                  <TableHead>Type</TableHead>
                  <TableHead>Change Type</TableHead>
                  <TableHead>State</TableHead>
                  <TableHead>Rev</TableHead>
                  {!readOnly && (
                    <TableHead className="text-right">Actions</TableHead>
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
                      <Badge variant="secondary">{item.itemType ?? '-'}</Badge>
                    </TableCell>
                    <TableCell>
                      {item.changeType ? (
                        <Badge variant={changeTypeColor[item.changeType]}>
                          {item.changeType}
                        </Badge>
                      ) : (
                        <span className="text-sm text-fg-subtle">
                          checked out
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
                            title="Remove from workspace"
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
