// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Cascadia PLM LLC

import { useState } from 'react'
import { GitBranch, Loader2 } from 'lucide-react'
import { useTranslation } from 'react-i18next'
import { createWorkspaceDialog_i18n_namespace } from './CreateWorkspaceDialog.i18n'
import {
  Button,
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  Input,
  Label,
} from '@/components/ui'
import { apiFetch } from '@/api/client'
import { useErrorHandler } from '@/hooks/useErrorHandler'
import { common_i18n_namespace } from '@/i18n/common.i18n'

interface CreateWorkspaceDialogProps {
  open: boolean
  onOpenChange: (open: boolean) => void
  designId: string
  designName?: string
  onSuccess?: (workspaceId: string, workspaceName: string) => void
}

export function CreateWorkspaceDialog({
  open,
  onOpenChange,
  designId,
  designName,
  onSuccess,
}: CreateWorkspaceDialogProps) {
  const { t } = useTranslation(createWorkspaceDialog_i18n_namespace)
  const { t: tc } = useTranslation(common_i18n_namespace)
  const { handleError, showSuccess } = useErrorHandler()
  const [workspaceName, setWorkspaceName] = useState('')
  const [isSubmitting, setIsSubmitting] = useState(false)

  const handleCreate = async () => {
    if (!workspaceName.trim()) {
      handleError(new Error(t('nameRequired')), {
        title: t('validationError'),
      })
      return
    }

    setIsSubmitting(true)
    try {
      const response = await apiFetch<{
        data: { workspaceId: string; branchName: string }
      }>('/api/v1/workspaces', {
        method: 'POST',
        body: JSON.stringify({
          designId,
          workspaceName: workspaceName.trim(),
        }),
      })

      showSuccess(t('createdTitle'), t('createdDescription', { workspaceName }))

      onOpenChange(false)
      setWorkspaceName('')
      onSuccess?.(response.data.workspaceId, response.data.branchName)
    } catch (error) {
      handleError(error, { title: t('createFailed') })
    } finally {
      setIsSubmitting(false)
    }
  }

  const handleKeyDown = (e: React.KeyboardEvent) => {
    if (e.key === 'Enter' && !isSubmitting) {
      e.preventDefault()
      handleCreate()
    }
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-md">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <GitBranch className="h-5 w-5" />
            {t('dialogTitle')}
          </DialogTitle>
          <DialogDescription>
            {t('dialogDescription', {
              designName: designName || t('thisDesign'),
            })}
          </DialogDescription>
        </DialogHeader>

        <div className="py-4 space-y-4">
          <div className="space-y-2">
            <Label htmlFor="workspace-name">{tc('workspaceName')}</Label>
            <Input
              id="workspace-name"
              placeholder={t('namePlaceholder')}
              value={workspaceName}
              onChange={(e) => setWorkspaceName(e.target.value)}
              onKeyDown={handleKeyDown}
              disabled={isSubmitting}
              autoFocus
            />
            <p className="text-xs text-fg-muted">{t('nameHint')}</p>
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
            onClick={handleCreate}
            disabled={!workspaceName.trim() || isSubmitting}
          >
            {isSubmitting ? (
              <>
                <Loader2 className="h-4 w-4 mr-2 animate-spin" />
                {tc('creating')}
              </>
            ) : (
              <>
                <GitBranch className="h-4 w-4 mr-2" />
                {t('createWorkspace')}
              </>
            )}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
