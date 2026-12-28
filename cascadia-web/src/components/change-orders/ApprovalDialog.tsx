// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Cascadia PLM LLC

import { useState } from 'react'
import { Check, Loader2, X } from 'lucide-react'
import { useTranslation } from 'react-i18next'
import { approvalDialog_i18n_namespace } from './ApprovalDialog.i18n'
import type { CanApproveResult } from '@cascadia/commons/lifecycles/types'
import {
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
} from '@/components/ui'
import { apiFetch } from '@/api/client'
import { common_i18n_namespace } from '@/i18n/common.i18n'
import { useErrorHandler } from '@/hooks/useErrorHandler'
import { useApprovalFormSlots } from '@/lifecycles/approval-form-registry'

interface ApprovalDialogProps {
  open: boolean
  onOpenChange: (open: boolean) => void
  changeOrderId: string
  stateId: string
  canApprove: CanApproveResult
  onApprovalSubmitted: () => void
  /** Shown in the attestation line, e.g. "ECO-000123". */
  changeOrderNumber?: string
}

export function ApprovalDialog({
  open,
  onOpenChange,
  changeOrderId,
  stateId,
  canApprove,
  onApprovalSubmitted,
  changeOrderNumber,
}: ApprovalDialogProps) {
  const { t } = useTranslation(approvalDialog_i18n_namespace)
  const { t: tc } = useTranslation(common_i18n_namespace)
  const { handleError, showSuccess } = useErrorHandler()
  const [submitting, setSubmitting] = useState(false)
  const [selectedRoleId, setSelectedRoleId] = useState<string | undefined>(
    undefined,
  )
  const [comments, setComments] = useState('')

  // Whatever registered modules want in this dialog: what to render, whether
  // they are ready to let it submit, and what to add to the request. Empty
  // when no module contributes, which is what lets this dialog stand alone.
  const {
    slots: moduleSlots,
    blocked: moduleBlocked,
    body: moduleBody,
  } = useApprovalFormSlots({
    open,
    disabled: submitting,
    subjectLabel: changeOrderNumber ?? null,
  })

  // Determine approval options
  const canApproveAsUser = canApprove.asUser
  const canApproveAsRoles = canApprove.asRoles
  const hasMultipleOptions =
    (canApproveAsUser ? 1 : 0) + canApproveAsRoles.length > 1

  const submitDisabled = submitting || moduleBlocked

  const handleSubmit = async (vote: 'approved' | 'rejected') => {
    setSubmitting(true)
    try {
      await apiFetch(`/api/v1/change-orders/${changeOrderId}/approvals`, {
        method: 'POST',
        body: JSON.stringify({
          vote,
          stateId,
          roleId: selectedRoleId,
          comments: comments.trim() || undefined,
          ...moduleBody,
        }),
      })

      showSuccess(
        vote === 'approved' ? t('approvalSubmitted') : t('rejectionSubmitted'),
        vote === 'approved' ? t('approvalRecorded') : t('rejectionRecorded'),
      )
      onApprovalSubmitted()
      onOpenChange(false)
      // Reset the fields this dialog owns. Module contributions reset
      // themselves — closing the dialog unmounts them along with their state,
      // and a failed submit deliberately leaves the dialog (and their input)
      // standing so the signer can retry without retyping.
      setSelectedRoleId(undefined)
      setComments('')
    } catch (error) {
      handleError(error, { title: t('submitFailed') })
    } finally {
      setSubmitting(false)
    }
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>{t('submitApproval')}</DialogTitle>
          <DialogDescription>{t('description')}</DialogDescription>
        </DialogHeader>

        <div className="space-y-4 py-4">
          {/* Approval Identity Selection */}
          {hasMultipleOptions && (
            <div className="space-y-2">
              <Label>{t('approveAs')}</Label>
              <Select
                value={selectedRoleId || 'self'}
                onValueChange={(value) =>
                  setSelectedRoleId(value === 'self' ? undefined : value)
                }
              >
                <SelectTrigger aria-label={t('approveAs')}>
                  <SelectValue placeholder={t('selectHowApprove')} />
                </SelectTrigger>
                <SelectContent>
                  {canApproveAsUser && (
                    <SelectItem value="self">{t('yourself')}</SelectItem>
                  )}
                  {canApproveAsRoles.map((role) => (
                    <SelectItem key={role.id} value={role.id}>
                      {t('roleSuffix', { name: role.name })}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
          )}

          {/* Single option display */}
          {!hasMultipleOptions && (
            <div className="p-3 bg-surface-muted rounded-md">
              <p className="text-sm text-fg-secondary">
                {t('approvingAs')}{' '}
                <span className="font-medium text-fg">
                  {canApproveAsUser
                    ? t('yourself')
                    : canApproveAsRoles[0]?.name || tc('unknown')}
                </span>
              </p>
            </div>
          )}

          {/* Comments */}
          <div className="space-y-2">
            <Label htmlFor="comments">{t('commentsOptional')}</Label>
            <textarea
              id="comments"
              value={comments}
              onChange={(e) => setComments(e.target.value)}
              placeholder={t('commentsPlaceholder')}
              className="w-full h-24 px-3 py-2 text-sm rounded-md border border-border-strong bg-surface resize-none"
            />
          </div>

          {moduleSlots}
        </div>

        <DialogFooter className="flex gap-2 sm:gap-2">
          <Button
            type="button"
            variant="outline"
            onClick={() => onOpenChange(false)}
            disabled={submitting}
          >
            {tc('cancel')}
          </Button>
          <Button
            type="button"
            variant="destructive"
            onClick={() => handleSubmit('rejected')}
            disabled={submitDisabled}
          >
            {submitting ? (
              <Loader2 className="h-4 w-4 animate-spin" />
            ) : (
              <>
                <X className="h-4 w-4 mr-2" />
                {t('reject')}
              </>
            )}
          </Button>
          <Button
            type="button"
            onClick={() => handleSubmit('approved')}
            disabled={submitDisabled}
          >
            {submitting ? (
              <Loader2 className="h-4 w-4 animate-spin" />
            ) : (
              <>
                <Check className="h-4 w-4 mr-2" />
                {t('approve')}
              </>
            )}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
