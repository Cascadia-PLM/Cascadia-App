// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Cascadia PLM LLC

import { useState } from 'react'
import { useTranslation } from 'react-i18next'
import { AlertTriangle, Check, Copy } from 'lucide-react'
import { apiKeySecretDialog_i18n_namespace } from './ApiKeySecretDialog.i18n'
import { common_i18n_namespace } from '@/i18n/common.i18n'
import { Button } from '@/components/ui'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/Dialog'

interface ApiKeySecretDialogProps {
  secret: string | null
  /** Distinguishes a freshly minted key from a rotated one in the copy. */
  mode: 'created' | 'rotated'
  onClose: () => void
}

/**
 * The one and only time a key's secret is visible.
 *
 * Shared by create and rotate so the "copy it now, it is gone forever"
 * moment looks and behaves identically in both — the two paths differ only in
 * what the old secret means afterwards.
 */
export function ApiKeySecretDialog({
  secret,
  mode,
  onClose,
}: ApiKeySecretDialogProps) {
  const { t } = useTranslation(apiKeySecretDialog_i18n_namespace)
  const { t: tc } = useTranslation(common_i18n_namespace)
  const [copied, setCopied] = useState(false)

  const handleCopy = () => {
    if (!secret) return
    void navigator.clipboard.writeText(secret)
    setCopied(true)
  }

  const handleClose = () => {
    setCopied(false)
    onClose()
  }

  return (
    <Dialog
      open={secret !== null}
      onOpenChange={(open) => {
        if (!open) handleClose()
      }}
    >
      <DialogContent>
        <DialogHeader>
          <DialogTitle>
            {mode === 'created' ? t('apiKeyCreated') : t('apiKeyRotated')}
          </DialogTitle>
          <DialogDescription>{t('copyNowDescription')}</DialogDescription>
        </DialogHeader>

        <div className="space-y-4">
          <div className="flex items-center gap-2">
            <code className="flex-1 p-3 bg-surface-muted rounded text-sm break-all">
              {secret}
            </code>
            <Button variant="outline" onClick={handleCopy}>
              {copied ? (
                <Check className="w-4 h-4 mr-1" />
              ) : (
                <Copy className="w-4 h-4 mr-1" />
              )}
              {copied ? tc('copied') : tc('copy')}
            </Button>
          </div>

          {mode === 'rotated' && (
            <div className="flex items-start gap-2 text-sm text-warning-fg">
              <AlertTriangle className="w-4 h-4 mt-0.5 shrink-0" />
              <span>{t('previousSecretWarning')}</span>
            </div>
          )}
        </div>

        <DialogFooter>
          <Button onClick={handleClose}>{tc('done')}</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
