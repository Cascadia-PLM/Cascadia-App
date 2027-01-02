// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Cascadia PLM LLC

import { useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { GitMerge, Loader2 } from 'lucide-react'
import { useTranslation } from 'react-i18next'
import { mergeToChangeOrderDialog_i18n_namespace } from './MergeToChangeOrderDialog.i18n'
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
} from '@/components/ui'
import {
  Select,
  SelectContent,
  SelectGroup,
  SelectItem,
  SelectLabel,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/Select'
import { apiFetch } from '@/api/client'
import { useErrorHandler } from '@/hooks/useErrorHandler'
import { common_i18n_namespace } from '@/i18n/common.i18n'
import { editableChangeOrdersQuery } from '@/query'

interface MergeToChangeOrderDialogProps {
  open: boolean
  onOpenChange: (open: boolean) => void
  workspaceId: string
  workspaceName: string
  designId: string
  itemCount: number
  onSuccess?: (changeOrderId: string) => void
}

export function MergeToChangeOrderDialog({
  open,
  onOpenChange,
  workspaceId,
  workspaceName,
  designId,
  itemCount,
  onSuccess,
}: MergeToChangeOrderDialogProps) {
  const { t } = useTranslation(mergeToChangeOrderDialog_i18n_namespace)
  const { t: tc } = useTranslation(common_i18n_namespace)
  const { handleError, showSuccess } = useErrorHandler()
  const [selectedChangeOrderId, setSelectedChangeOrderId] = useState<string>('')
  const [deleteWorkspace, setDeleteWorkspace] = useState(false)
  const [isSubmitting, setIsSubmitting] = useState(false)

  // ECOs that can still accept items (scope not locked), for this design
  const { data: changeOrders = [], isLoading: loading } = useQuery({
    ...editableChangeOrdersQuery(designId),
    enabled: open && !!designId,
  })

  const handleMerge = async () => {
    if (!selectedChangeOrderId) {
      handleError(new Error(t('selectChangeOrderError')), {
        title: t('validationError'),
      })
      return
    }

    setIsSubmitting(true)
    try {
      const response = await apiFetch<{
        data: {
          ecoId: string
          itemsAdded: number
          itemsSkipped: number
          workspaceDeleted: boolean
        }
      }>(`/api/v1/workspaces/${workspaceId}/merge-to-change-order`, {
        method: 'POST',
        body: JSON.stringify({
          ecoId: selectedChangeOrderId,
          deleteWorkspace,
        }),
      })

      const changeOrder = changeOrders.find(
        (e) => e.id === selectedChangeOrderId,
      )
      const target = changeOrder?.itemNumber || t('ecoFallback')
      const skipped = response.data.itemsSkipped
      const description =
        skipped > 0
          ? t('mergedDescriptionSkipped', {
              count: response.data.itemsAdded,
              target,
              skipped,
            })
          : t('mergedDescription', {
              count: response.data.itemsAdded,
              target,
            })
      showSuccess(t('mergedTitle'), description)

      onOpenChange(false)
      setSelectedChangeOrderId('')
      setDeleteWorkspace(false)
      onSuccess?.(response.data.ecoId)
    } catch (error) {
      handleError(error, {
        title: t('mergeFailed'),
      })
    } finally {
      setIsSubmitting(false)
    }
  }

  const selectedChangeOrder = changeOrders.find(
    (e) => e.id === selectedChangeOrderId,
  )

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-lg">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <GitMerge className="h-5 w-5" />
            {t('dialogTitle')}
          </DialogTitle>
          <DialogDescription>
            {t('dialogDescription', { count: itemCount, workspaceName })}
          </DialogDescription>
        </DialogHeader>

        <div className="py-4 space-y-4">
          {loading ? (
            <div className="flex items-center justify-center py-8">
              <Loader2 className="h-6 w-6 animate-spin text-fg-subtle" />
              <span className="ml-2 text-fg-muted">
                {t('loadingChangeOrders')}
              </span>
            </div>
          ) : changeOrders.length === 0 ? (
            <div className="p-4 bg-warning-soft border border-warning-border rounded-lg">
              <p className="text-sm text-warning-fg">
                {t('noEditableChangeOrders')}
              </p>
              <p className="text-sm text-warning-fg mt-2">
                {t('considerConvert')}
              </p>
            </div>
          ) : (
            <>
              <div className="space-y-2">
                <Label htmlFor="eco-select">
                  {t('selectChangeOrderLabel')}
                </Label>
                <Select
                  value={selectedChangeOrderId}
                  onValueChange={setSelectedChangeOrderId}
                >
                  <SelectTrigger
                    aria-label={t('selectChangeOrderAria')}
                    className="w-full"
                  >
                    <SelectValue placeholder={t('chooseChangeOrder')}>
                      {selectedChangeOrder
                        ? `${selectedChangeOrder.itemNumber}${selectedChangeOrder.name ? ` - ${selectedChangeOrder.name}` : ''}`
                        : t('selectChangeOrder')}
                    </SelectValue>
                  </SelectTrigger>
                  <SelectContent>
                    <SelectGroup>
                      <SelectLabel>{t('availableChangeOrders')}</SelectLabel>
                      {changeOrders.map((changeOrder) => (
                        <SelectItem key={changeOrder.id} value={changeOrder.id}>
                          <div className="flex items-center gap-2">
                            <span className="font-medium">
                              {changeOrder.itemNumber}
                            </span>
                            <span className="text-fg-secondary">
                              {changeOrder.name}
                            </span>
                            <Badge
                              variant="secondary"
                              className="ml-auto text-xs"
                            >
                              {changeOrder.state}
                            </Badge>
                          </div>
                        </SelectItem>
                      ))}
                    </SelectGroup>
                  </SelectContent>
                </Select>
              </div>

              {selectedChangeOrder && (
                <div className="p-3 bg-accent-soft border border-accent rounded-lg">
                  <div className="text-sm">
                    <div className="font-medium text-accent-fg mb-1">
                      {selectedChangeOrder.itemNumber}
                    </div>
                    <div className="text-accent-fg">
                      {selectedChangeOrder.name}
                    </div>
                    <div className="flex items-center gap-2 mt-2">
                      <Badge variant="secondary">
                        {selectedChangeOrder.changeType}
                      </Badge>
                      <Badge variant="secondary">
                        {selectedChangeOrder.state}
                      </Badge>
                    </div>
                  </div>
                </div>
              )}

              <div className="flex items-center space-x-2 pt-2">
                <Checkbox
                  id="delete-workspace-merge"
                  checked={deleteWorkspace}
                  onCheckedChange={(checked) =>
                    setDeleteWorkspace(checked === true)
                  }
                  disabled={isSubmitting}
                />
                <label
                  htmlFor="delete-workspace-merge"
                  className="text-sm font-medium leading-none text-fg peer-disabled:cursor-not-allowed peer-disabled:opacity-70"
                >
                  {t('deleteWorkspaceAfterMerge')}
                </label>
              </div>
            </>
          )}
        </div>

        <DialogFooter>
          <Button
            variant="outline"
            onClick={() => onOpenChange(false)}
            disabled={isSubmitting}
          >
            {tc('cancel')}
          </Button>
          <Button
            onClick={handleMerge}
            disabled={
              !selectedChangeOrderId ||
              isSubmitting ||
              loading ||
              changeOrders.length === 0
            }
          >
            {isSubmitting ? (
              <>
                <Loader2 className="h-4 w-4 mr-2 animate-spin" />
                {tc('merging')}
              </>
            ) : (
              <>
                <GitMerge className="h-4 w-4 mr-2" />
                {t('mergeToChangeOrder')}
              </>
            )}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
