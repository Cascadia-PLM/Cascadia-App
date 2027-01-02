// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Cascadia PLM LLC

import { useCallback, useEffect, useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { AlertTriangle, ChevronRight, Loader2 } from 'lucide-react'
import { useTranslation } from 'react-i18next'
import { formatRevision } from '@cascadia/commons/types/lifecycle'
import { leftOutDesignsNote } from './added-items-answer'
import { parentPropagationDialog_i18n_namespace } from './ParentPropagationDialog.i18n'
import type { AddedItemsAnswer } from './added-items-answer'
import type { BOMTreeNode } from './ChangeOrderTreeTable'
import { changeActionOptionsQuery } from '@/query'
import {
  Badge,
  Button,
  Checkbox,
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  Label,
  Textarea,
} from '@/components/ui'
import { apiFetch } from '@/api/client'
import { common_i18n_namespace } from '@/i18n/common.i18n'
import { useAlertDialog } from '@/hooks/useAlertDialog'
import { useErrorHandler } from '@/hooks/useErrorHandler'

interface AncestorNode {
  itemId: string
  itemNumber: string
  revision: string
  name: string
  itemType: string
  state: string
  designId: string | null
  depth: number
}

interface ParentPropagationDialogProps {
  open: boolean
  onOpenChange: (open: boolean) => void
  changeOrderId: string
  designId: string
  targetItem: BOMTreeNode
  onSuccess: () => void
}

export function ParentPropagationDialog({
  open,
  onOpenChange,
  changeOrderId,
  designId,
  targetItem,
  onSuccess,
}: ParentPropagationDialogProps) {
  const { t } = useTranslation(parentPropagationDialog_i18n_namespace)
  const { t: tc } = useTranslation(common_i18n_namespace)
  const { alert } = useAlertDialog()
  const { handleError, showWarning } = useErrorHandler()
  const [loading, setLoading] = useState(true)
  const [submitting, setSubmitting] = useState(false)
  const [ancestors, setAncestors] = useState<Array<AncestorNode>>([])
  const [selectedAncestorIds, setSelectedAncestorIds] = useState<Set<string>>(
    new Set(),
  )
  const [description, setDescription] = useState('')

  // Fetch ancestors
  const fetchAncestors = useCallback(async () => {
    setLoading(true)
    try {
      const response = await apiFetch<{
        data: {
          item: any
          ancestors: Array<AncestorNode>
          releasedCount: number
          draftCount: number
        }
      }>(
        `/api/v1/change-orders/${changeOrderId}/items/${targetItem.itemId}/ancestors?designId=${designId}`,
      )

      setAncestors(response.data.ancestors)
    } catch (error) {
      handleError(error, { title: t('failedLoadParents') })
    } finally {
      setLoading(false)
    }
  }, [changeOrderId, targetItem.itemId, designId, alert])

  useEffect(() => {
    if (open) {
      fetchAncestors()
    }
  }, [open, fetchAncestors])

  // What the server will do to the target and each ancestor. Replaces a
  // client-side prediction that grouped ancestors by the literal state names
  // 'Released'/'Draft' and previewed revisions with an increment that returned
  // '[' for an item at revision Z.
  const { data: actionOptions, isLoading: loadingOptions } = useQuery({
    ...changeActionOptionsQuery(changeOrderId, [
      targetItem.itemId,
      ...ancestors.map((a) => a.itemId),
    ]),
    enabled: open && !loading,
  })
  const optionsByItemId = new Map(
    (actionOptions ?? []).map((o) => [o.itemId, o]),
  )

  const describeTarget = (itemId: string): string | null => {
    const option = optionsByItemId.get(itemId)
    const action = option?.defaultAction
    if (!action) return option?.blockedReason ?? null
    const target = option.actions.find((a) => a.action === action)
    if (!target?.targetState) return option.actions[0]?.label ?? null
    return target.targetRevision
      ? tc('revisionWithState', {
          revision: target.targetRevision,
          state: target.targetState,
        })
      : target.targetState
  }

  // Auto-select the ancestors that will take a new revision — the parents
  // whose action assigns one, whatever their lifecycle calls that state.
  useEffect(() => {
    if (!actionOptions) return
    setSelectedAncestorIds(
      new Set(
        actionOptions
          .filter((option) => {
            if (option.itemId === targetItem.itemId) return false
            const action = option.defaultAction
            if (!action) return false
            return (
              option.actions.find((o) => o.action === action)?.targetRevision !=
              null
            )
          })
          .map((option) => option.itemId),
      ),
    )
  }, [actionOptions, targetItem.itemId])

  // Toggle ancestor selection
  const toggleAncestor = (itemId: string) => {
    setSelectedAncestorIds((prev) => {
      const next = new Set(prev)
      if (next.has(itemId)) {
        next.delete(itemId)
      } else {
        next.add(itemId)
      }
      return next
    })
  }

  // Submit - add all selected items to ECO
  const handleSubmit = async () => {
    setSubmitting(true)
    try {
      // Build items to add: target + selected ancestors
      const itemsToAdd = []

      // Add target item first. Items with no available action are skipped
      // rather than sent with a guessed one.
      const targetAction = optionsByItemId.get(targetItem.itemId)?.defaultAction
      if (targetAction) {
        itemsToAdd.push({
          affectedItemId: targetItem.itemId,
          changeAction: targetAction,
          changeDescription: description || null,
        })
      }

      // Add selected ancestors
      for (const ancestor of ancestors) {
        if (selectedAncestorIds.has(ancestor.itemId)) {
          const action = optionsByItemId.get(ancestor.itemId)?.defaultAction
          if (!action) continue
          itemsToAdd.push({
            affectedItemId: ancestor.itemId,
            changeAction: action,
            changeDescription: t('parentOf', {
              itemNumber: targetItem.itemNumber,
            }),
          })
        }
      }

      if (itemsToAdd.length === 0) {
        showWarning(t('nothingToAdd'), t('nothingToAddDescription'))
        return
      }

      // Batch add
      const answer = await apiFetch<AddedItemsAnswer>(
        `/api/v1/change-orders/${changeOrderId}/affected-items`,
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ items: itemsToAdd }),
        },
      )

      alert({
        title: t('itemsAdded'),
        description: `${t('addedDescription', { count: itemsToAdd.length })}${leftOutDesignsNote(answer)}`,
      })

      onSuccess()
    } catch (error) {
      handleError(error, { title: t('failedAddItemsChangeOrder') })
    } finally {
      setSubmitting(false)
    }
  }

  // Split by what the ECO can actually do to each parent, not by state name:
  // parents that will take a new revision need a decision, the rest are shown
  // for context.
  const revisableAncestors = ancestors.filter((a) => {
    const option = optionsByItemId.get(a.itemId)
    const action = option?.defaultAction
    if (!action) return false
    return (
      option.actions.find((o) => o.action === action)?.targetRevision != null
    )
  })
  const otherAncestors = ancestors.filter(
    (a) => !revisableAncestors.includes(a),
  )

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>{t('title')}</DialogTitle>
          <DialogDescription>
            {t('description', { itemNumber: targetItem.itemNumber })}
          </DialogDescription>
        </DialogHeader>

        {loading || loadingOptions ? (
          <div className="flex items-center justify-center py-8">
            <Loader2 className="h-6 w-6 animate-spin text-fg-subtle" />
          </div>
        ) : (
          <div className="space-y-4 py-4 max-h-96 overflow-y-auto auto-hide-scroll">
            {/* Target item */}
            <div className="bg-accent-soft p-3 rounded-lg border border-accent">
              <div className="flex items-center gap-2">
                <Badge variant="default">{tc('target')}</Badge>
                <span className="font-semibold text-fg">
                  {targetItem.itemNumber}
                </span>
                <span className="text-sm text-fg-secondary">
                  {targetItem.name}
                </span>
              </div>
              <div className="text-sm text-fg-secondary mt-1">
                {tc('revisionWithState', {
                  revision: formatRevision(targetItem.revision),
                  state: targetItem.state,
                })}{' '}
                → {describeTarget(targetItem.itemId) ?? t('noActionAvailable')}
              </div>
            </div>

            {/* Parents that will take a new revision */}
            {revisableAncestors.length > 0 && (
              <div className="space-y-2">
                <div className="flex items-center gap-2 text-sm font-medium text-warning-fg">
                  <AlertTriangle className="h-4 w-4" />
                  {t('parentsNewRevision')}
                </div>
                {revisableAncestors.map((ancestor) => (
                  <div
                    key={ancestor.itemId}
                    className="flex items-center gap-3 p-2 bg-warning-soft rounded-lg border border-warning-border"
                  >
                    <Checkbox
                      id={`ancestor-${ancestor.itemId}`}
                      checked={selectedAncestorIds.has(ancestor.itemId)}
                      onCheckedChange={() => toggleAncestor(ancestor.itemId)}
                    />
                    <div className="flex-1">
                      <div className="flex items-center gap-2">
                        <ChevronRight className="h-3 w-3 text-fg-subtle" />
                        <span className="font-medium text-fg">
                          {ancestor.itemNumber}
                        </span>
                        <span className="text-sm text-fg-secondary truncate">
                          {ancestor.name}
                        </span>
                      </div>
                      <div className="text-xs text-fg-secondary ml-5">
                        {tc('revisionWithState', {
                          revision: formatRevision(ancestor.revision),
                          state: ancestor.state,
                        })}{' '}
                        → {describeTarget(ancestor.itemId)}
                      </div>
                    </div>
                    <Badge variant="warning" className="text-xs">
                      {t('levelValue', { level: ancestor.depth })}
                    </Badge>
                  </div>
                ))}
              </div>
            )}

            {/* Parents this ECO will not re-revision */}
            {otherAncestors.length > 0 && (
              <div className="space-y-2">
                <div className="text-sm font-medium text-fg-muted">
                  {t('otherParents')}
                </div>
                {otherAncestors.map((ancestor) => (
                  <div
                    key={ancestor.itemId}
                    className="flex items-center gap-3 p-2 bg-surface-muted rounded-lg opacity-60"
                  >
                    <Checkbox
                      id={`ancestor-${ancestor.itemId}`}
                      disabled
                      checked={false}
                    />
                    <div className="flex-1">
                      <div className="flex items-center gap-2">
                        <ChevronRight className="h-3 w-3 text-fg-subtle" />
                        <span className="font-medium text-fg">
                          {ancestor.itemNumber}
                        </span>
                        <span className="text-sm text-fg-secondary truncate">
                          {ancestor.name}
                        </span>
                      </div>
                      <div className="text-xs text-fg-secondary ml-5">
                        {tc('revisionWithState', {
                          revision: formatRevision(ancestor.revision),
                          state: ancestor.state,
                        })}{' '}
                        —{' '}
                        {describeTarget(ancestor.itemId) ?? t('noChangeNeeded')}
                      </div>
                    </div>
                    <Badge variant="secondary" className="text-xs">
                      {t('levelValue', { level: ancestor.depth })}
                    </Badge>
                  </div>
                ))}
              </div>
            )}

            {/* Description */}
            <div className="space-y-2">
              <Label htmlFor="description">{tc('descriptionOptional')}</Label>
              <Textarea
                id="description"
                placeholder={t('describeChangePlaceholder')}
                value={description}
                onChange={(e) => setDescription(e.target.value)}
                rows={2}
              />
            </div>
          </div>
        )}

        <DialogFooter>
          <Button variant="outline" onClick={() => onOpenChange(false)}>
            {tc('cancel')}
          </Button>
          <Button onClick={handleSubmit} disabled={loading || submitting}>
            {submitting && <Loader2 className="h-4 w-4 mr-2 animate-spin" />}
            {t('addButton', { count: 1 + selectedAncestorIds.size })}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
