// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Cascadia PLM LLC

import { useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { Loader2 } from 'lucide-react'
import { formatRevision } from '@cascadia/commons/types/lifecycle'
import { leftOutDesignsNote } from './added-items-answer'
import type { AddedItemsAnswer } from './added-items-answer'
import type { BOMTreeNode } from './ChangeOrderTreeTable'
import type { ChangeAction } from '@cascadia/commons/types/lifecycle'
import { changeActionOptionsQuery } from '@/query'
import { StateBadge } from '@/components/items/StateBadge'
import {
  Badge,
  Button,
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  Label,
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
  Textarea,
} from '@/components/ui'
import { apiFetch } from '@/api/client'
import { useAlertDialog } from '@/hooks/useAlertDialog'
import { useErrorHandler } from '@/hooks/useErrorHandler'
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/Table'

interface BatchAddToChangeOrderDialogProps {
  open: boolean
  onOpenChange: (open: boolean) => void
  changeOrderId: string
  items: Array<BOMTreeNode>
  onSuccess: () => void
}

export function BatchAddToChangeOrderDialog({
  open,
  onOpenChange,
  changeOrderId,
  items,
  onSuccess,
}: BatchAddToChangeOrderDialogProps) {
  const { alert } = useAlertDialog()
  const { handleError, showWarning } = useErrorHandler()
  const [loading, setLoading] = useState(false)
  const [description, setDescription] = useState('')

  // Per-item action overrides; the default comes from the server
  const [actionOverrides, setActionOverrides] = useState<
    Record<string, ChangeAction>
  >({})

  const { data: options, isLoading: loadingOptions } = useQuery({
    ...changeActionOptionsQuery(
      changeOrderId,
      items.map((i) => i.itemId),
    ),
    enabled: open,
  })
  const optionsByItemId = new Map((options ?? []).map((o) => [o.itemId, o]))

  const getItemAction = (item: BOMTreeNode): ChangeAction | null => {
    return (
      actionOverrides[item.itemId] ??
      optionsByItemId.get(item.itemId)?.defaultAction ??
      null
    )
  }

  const setItemAction = (itemId: string, action: ChangeAction) => {
    setActionOverrides((prev) => ({ ...prev, [itemId]: action }))
  }

  const addableCount = items.filter((i) => getItemAction(i) !== null).length

  const handleSubmit = async () => {
    setLoading(true)
    try {
      // Items with no available action are left out rather than sent with a
      // guessed one - the server would reject them anyway, and a partial batch
      // is worse than a short one.
      const itemsPayload = items.flatMap((item) => {
        const action = getItemAction(item)
        if (!action) return []
        return [
          {
            affectedItemId: item.itemId,
            changeAction: action,
            changeDescription: description || null,
          },
        ]
      })

      if (itemsPayload.length === 0) {
        showWarning(
          'Nothing to add',
          'None of the selected items are in a state this change order can act on.',
        )
        return
      }

      const answer = await apiFetch<AddedItemsAnswer>(
        `/api/v1/change-orders/${changeOrderId}/affected-items`,
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ items: itemsPayload }),
        },
      )

      alert({
        title: 'Items Added',
        description: `${itemsPayload.length} item${itemsPayload.length !== 1 ? 's' : ''} added to the change order.${leftOutDesignsNote(answer)}`,
      })

      setDescription('')
      setActionOverrides({})
      onSuccess()
    } catch (error) {
      handleError(error, { title: 'Failed to add items to the change order' })
    } finally {
      setLoading(false)
    }
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-3xl max-h-[85vh] grid-rows-[auto_1fr_auto] overflow-hidden">
        <DialogHeader>
          <DialogTitle>Add {items.length} Items to Change Order</DialogTitle>
          <DialogDescription>
            Review the change actions for each item before adding them to the
            ECO.
          </DialogDescription>
        </DialogHeader>

        <div className="space-y-4 py-4 overflow-y-auto min-h-0">
          {/* Items table */}
          <div className="border rounded-lg border-border">
            <Table scrollContainer={false}>
              <TableHeader className="sticky top-0">
                <TableRow>
                  <TableHead>Item</TableHead>
                  <TableHead>Name</TableHead>
                  <TableHead className="text-center!">Rev</TableHead>
                  <TableHead className="text-center!">State</TableHead>
                  <TableHead className="text-center!">Action</TableHead>
                  <TableHead className="text-center!">Target</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {items.map((item) => {
                  const action = getItemAction(item)
                  const itemOptions = optionsByItemId.get(item.itemId)
                  const available = itemOptions?.actions ?? []
                  const target = available.find((a) => a.action === action)

                  return (
                    <TableRow key={item.itemId}>
                      <TableCell className="font-medium text-fg whitespace-nowrap">
                        {item.itemNumber}
                      </TableCell>
                      <TableCell className="text-fg-secondary truncate max-w-[150px]">
                        {item.name}
                      </TableCell>
                      <TableCell className="text-center text-xs text-fg-muted">
                        {formatRevision(item.revision)}
                      </TableCell>
                      <TableCell className="text-center">
                        <StateBadge
                          itemType={item.itemType}
                          state={item.state}
                          className="text-xs"
                        />
                      </TableCell>
                      <TableCell className="text-center">
                        {loadingOptions ? (
                          <Loader2 className="h-3 w-3 animate-spin mx-auto text-fg-subtle" />
                        ) : available.length > 1 ? (
                          <Select
                            value={action ?? undefined}
                            onValueChange={(v) =>
                              setItemAction(item.itemId, v as ChangeAction)
                            }
                          >
                            <SelectTrigger
                              aria-label="Change action"
                              className="h-7 w-24 text-xs"
                            >
                              <SelectValue />
                            </SelectTrigger>
                            <SelectContent>
                              {available.map((a) => (
                                <SelectItem key={a.action} value={a.action}>
                                  {a.label}
                                </SelectItem>
                              ))}
                            </SelectContent>
                          </Select>
                        ) : (
                          <Badge
                            variant={
                              action === 'release'
                                ? 'success'
                                : action === 'obsolete'
                                  ? 'destructive'
                                  : action
                                    ? 'default'
                                    : 'outline'
                            }
                            className="text-xs"
                          >
                            {available.at(0)?.label ?? 'No action available'}
                          </Badge>
                        )}
                      </TableCell>
                      <TableCell className="text-center text-xs text-fg-muted">
                        {target?.targetState
                          ? target.targetRevision
                            ? `Rev ${target.targetRevision} (${target.targetState})`
                            : target.targetState
                          : (itemOptions?.blockedReason ?? '—')}
                      </TableCell>
                    </TableRow>
                  )
                })}
              </TableBody>
            </Table>
          </div>

          {/* Description */}
          <div className="space-y-2">
            <Label htmlFor="batch-description">Description (optional)</Label>
            <Textarea
              id="batch-description"
              placeholder="Describe the changes..."
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              rows={2}
            />
          </div>
        </div>

        <DialogFooter>
          <Button variant="outline" onClick={() => onOpenChange(false)}>
            Cancel
          </Button>
          <Button
            onClick={handleSubmit}
            disabled={loading || loadingOptions || addableCount === 0}
          >
            {loading && <Loader2 className="h-4 w-4 mr-2 animate-spin" />}
            Add {addableCount} Item{addableCount !== 1 ? 's' : ''} to ECO
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
