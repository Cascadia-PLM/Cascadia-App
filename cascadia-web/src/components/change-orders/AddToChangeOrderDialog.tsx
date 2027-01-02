// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Cascadia PLM LLC

import { useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { Loader2 } from 'lucide-react'
import { useTranslation } from 'react-i18next'
import { formatRevision } from '@cascadia/commons/types/lifecycle'
import { leftOutDesignsNote } from './added-items-answer'
import { addToChangeOrderDialog_i18n_namespace } from './AddToChangeOrderDialog.i18n'
import type { AddedItemsAnswer } from './added-items-answer'
import type { BOMTreeNode } from './ChangeOrderTreeTable'
import type { ChangeAction } from '@cascadia/commons/types/lifecycle'
import { changeActionOptionsQuery } from '@/query'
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
import { common_i18n_namespace } from '@/i18n/common.i18n'
import { useAlertDialog } from '@/hooks/useAlertDialog'
import { useErrorHandler } from '@/hooks/useErrorHandler'

interface AddToChangeOrderDialogProps {
  open: boolean
  onOpenChange: (open: boolean) => void
  changeOrderId: string
  item: BOMTreeNode
  onSuccess: () => void
}

export function AddToChangeOrderDialog({
  open,
  onOpenChange,
  changeOrderId,
  item,
  onSuccess,
}: AddToChangeOrderDialogProps) {
  const { t } = useTranslation(addToChangeOrderDialog_i18n_namespace)
  const { t: tc } = useTranslation(common_i18n_namespace)
  const { alert } = useAlertDialog()
  const { handleError } = useErrorHandler()
  const [loading, setLoading] = useState(false)
  const [selectedAction, setSelectedAction] = useState<ChangeAction | null>(
    null,
  )
  const [description, setDescription] = useState('')

  // What the server will actually do, resolved from the item's lifecycle
  const { data: options, isLoading: loadingOptions } = useQuery({
    ...changeActionOptionsQuery(changeOrderId, [item.itemId]),
    enabled: open,
  })
  const itemOptions = options?.at(0)
  const availableActions = itemOptions?.actions ?? []
  const changeAction = selectedAction ?? itemOptions?.defaultAction ?? null
  const targetInfo = availableActions.find((a) => a.action === changeAction)

  const handleSubmit = async () => {
    if (!changeAction) return
    setLoading(true)
    try {
      const answer = await apiFetch<AddedItemsAnswer>(
        `/api/v1/change-orders/${changeOrderId}/affected-items`,
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            affectedItemId: item.itemId,
            changeAction,
            changeDescription: description || null,
          }),
        },
      )

      alert({
        title: t('itemAdded'),
        description: `${t('itemAddedDescription', { itemNumber: item.itemNumber })}${leftOutDesignsNote(answer)}`,
      })

      onSuccess()
    } catch (error) {
      handleError(error, { title: t('addFailed') })
    } finally {
      setLoading(false)
    }
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>{t('title')}</DialogTitle>
          <DialogDescription>
            {t('description', { itemNumber: item.itemNumber })}
          </DialogDescription>
        </DialogHeader>

        <div className="space-y-4 py-4">
          {/* Item info */}
          <div className="bg-surface-muted p-3 rounded-lg">
            <div className="flex items-center gap-2 mb-2">
              <span className="font-semibold text-fg">{item.itemNumber}</span>
              <Badge variant="outline">{item.itemType}</Badge>
            </div>
            <div className="text-sm text-fg-secondary">{item.name}</div>
            <div className="text-sm text-fg-muted mt-1">
              {t('currentValue', {
                revision: formatRevision(item.revision),
                state: item.state,
              })}
            </div>
          </div>

          {/* Change action */}
          <div className="space-y-2">
            <Label>{tc('changeAction')}</Label>
            {loadingOptions ? (
              <div className="flex items-center gap-2 text-sm text-fg-muted">
                <Loader2 className="h-4 w-4 animate-spin" />
                {t('resolvingActions')}
              </div>
            ) : availableActions.length > 0 ? (
              <Select
                value={changeAction ?? undefined}
                onValueChange={(v) => setSelectedAction(v as ChangeAction)}
              >
                <SelectTrigger aria-label={tc('changeAction')}>
                  <SelectValue placeholder={t('selectAction')} />
                </SelectTrigger>
                <SelectContent>
                  {availableActions.map((action) => (
                    <SelectItem key={action.action} value={action.action}>
                      {action.label}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            ) : (
              <div className="text-sm text-fg-muted">
                {itemOptions?.blockedReason ??
                  t('noActionForState', { state: item.state })}
              </div>
            )}
          </div>

          {/* Target info. Revision is what the server predicts today; for a
              revision it is recomputed against main at release. */}
          {targetInfo?.targetState && (
            <div className="text-sm">
              <span className="text-fg-muted">{t('targetLabel')} </span>
              <span className="font-medium text-fg">
                {targetInfo.targetRevision
                  ? tc('revisionWithState', {
                      revision: targetInfo.targetRevision,
                      state: targetInfo.targetState,
                    })
                  : targetInfo.targetState}
              </span>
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
              rows={3}
            />
          </div>
        </div>

        <DialogFooter>
          <Button variant="outline" onClick={() => onOpenChange(false)}>
            {tc('cancel')}
          </Button>
          <Button
            onClick={handleSubmit}
            disabled={loading || loadingOptions || !changeAction}
          >
            {loading && <Loader2 className="h-4 w-4 mr-2 animate-spin" />}
            {t('addToEco')}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
