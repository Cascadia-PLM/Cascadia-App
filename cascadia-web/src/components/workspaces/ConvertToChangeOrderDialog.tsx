// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Cascadia PLM LLC

import { useState } from 'react'
import { FileBox, Loader2 } from 'lucide-react'
import { useTranslation } from 'react-i18next'
import { convertToChangeOrderDialog_i18n_namespace } from './ConvertToChangeOrderDialog.i18n'
import {
  Button,
  Checkbox,
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  Input,
  Label,
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
  Textarea,
} from '@/components/ui'
import { apiFetch } from '@/api/client'
import { useErrorHandler } from '@/hooks/useErrorHandler'
import { common_i18n_namespace } from '@/i18n/common.i18n'

interface ConvertToChangeOrderDialogProps {
  open: boolean
  onOpenChange: (open: boolean) => void
  workspaceId: string
  workspaceName: string
  itemCount: number
  onSuccess?: (changeOrderId: string, changeOrderNumber: string) => void
}

export function ConvertToChangeOrderDialog({
  open,
  onOpenChange,
  workspaceId,
  workspaceName,
  itemCount,
  onSuccess,
}: ConvertToChangeOrderDialogProps) {
  const { t } = useTranslation(convertToChangeOrderDialog_i18n_namespace)
  const { t: tc } = useTranslation(common_i18n_namespace)
  const { handleError, showSuccess } = useErrorHandler()
  const [changeOrderTitle, setChangeOrderTitle] = useState('')
  const [changeOrderDescription, setChangeOrderDescription] = useState('')
  const [changeType, setChangeType] = useState<
    'ECO' | 'ECN' | 'MCO' | 'Deviation'
  >('ECO')
  const [deleteWorkspace, setDeleteWorkspace] = useState(false)
  const [isSubmitting, setIsSubmitting] = useState(false)

  const handleConvert = async () => {
    if (!changeOrderTitle.trim()) {
      handleError(new Error(t('titleRequired')), {
        title: t('validationError'),
      })
      return
    }

    setIsSubmitting(true)
    try {
      const response = await apiFetch<{
        data: {
          ecoId: string
          ecoNumber: string
          itemsConverted: number
          itemsSkipped: number
          workspaceDeleted: boolean
        }
      }>(`/api/v1/workspaces/${workspaceId}/convert-to-change-order`, {
        method: 'POST',
        body: JSON.stringify({
          ecoTitle: changeOrderTitle.trim(),
          ecoDescription: changeOrderDescription.trim(),
          changeType,
          deleteWorkspace,
        }),
      })

      const { ecoNumber, itemsConverted, itemsSkipped } = response.data
      const description =
        itemsSkipped > 0
          ? t('convertedDescriptionSkipped', {
              ecoNumber,
              count: itemsConverted,
              skipped: itemsSkipped,
            })
          : t('convertedDescription', {
              ecoNumber,
              count: itemsConverted,
            })
      showSuccess(t('convertedTitle'), description)

      onOpenChange(false)
      setChangeOrderTitle('')
      setChangeOrderDescription('')
      setDeleteWorkspace(false)
      onSuccess?.(response.data.ecoId, response.data.ecoNumber)
    } catch (error) {
      handleError(error, {
        title: t('convertFailed'),
      })
    } finally {
      setIsSubmitting(false)
    }
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-lg">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <FileBox className="h-5 w-5" />
            {t('dialogTitle')}
          </DialogTitle>
          <DialogDescription>
            {t('dialogDescription', {
              workspaceName,
              count: itemCount,
            })}
          </DialogDescription>
        </DialogHeader>

        <div className="py-4 space-y-4">
          <div className="space-y-2">
            <Label htmlFor="eco-title">{t('titleLabel')}</Label>
            <Input
              id="eco-title"
              placeholder={t('titlePlaceholder')}
              value={changeOrderTitle}
              onChange={(e) => setChangeOrderTitle(e.target.value)}
              disabled={isSubmitting}
              autoFocus
            />
          </div>

          <div className="space-y-2">
            <Label htmlFor="eco-description">{tc('description')}</Label>
            <Textarea
              id="eco-description"
              placeholder={t('descriptionPlaceholder')}
              value={changeOrderDescription}
              onChange={(e) => setChangeOrderDescription(e.target.value)}
              disabled={isSubmitting}
              rows={4}
            />
          </div>

          <div className="space-y-2">
            <Label htmlFor="change-type">{tc('changeType')}</Label>
            <Select
              value={changeType}
              onValueChange={(value) =>
                setChangeType(value as 'ECO' | 'ECN' | 'MCO' | 'Deviation')
              }
              disabled={isSubmitting}
            >
              <SelectTrigger aria-label={tc('changeType')}>
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="ECO">{t('ecoOption')}</SelectItem>
                <SelectItem value="ECN">{t('ecnOption')}</SelectItem>
                <SelectItem value="MCO">{t('mcoOption')}</SelectItem>
                <SelectItem value="Deviation">{t('deviation')}</SelectItem>
              </SelectContent>
            </Select>
          </div>

          <div className="flex items-center space-x-2 pt-2">
            <Checkbox
              id="delete-workspace"
              checked={deleteWorkspace}
              onCheckedChange={(checked) =>
                setDeleteWorkspace(checked === true)
              }
              disabled={isSubmitting}
            />
            <label
              htmlFor="delete-workspace"
              className="text-sm font-medium leading-none peer-disabled:cursor-not-allowed peer-disabled:opacity-70"
            >
              {t('deleteWorkspace')}
            </label>
          </div>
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
            onClick={handleConvert}
            disabled={!changeOrderTitle.trim() || isSubmitting}
          >
            {isSubmitting ? (
              <>
                <Loader2 className="h-4 w-4 mr-2 animate-spin" />
                {tc('converting')}
              </>
            ) : (
              <>
                <FileBox className="h-4 w-4 mr-2" />
                {t('convertToChangeOrder')}
              </>
            )}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
