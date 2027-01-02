// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Cascadia PLM LLC

import { useState } from 'react'
import { useTranslation } from 'react-i18next'
import { AlertTriangle, Check, Copy } from 'lucide-react'
import { webhookSecretDialog_i18n_namespace } from './WebhookSecretDialog.i18n'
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

interface WebhookSecretDialogProps {
  secret: string | null
  /** Distinguishes a freshly created subscription from a rotated one. */
  mode: 'created' | 'rotated'
  onClose: () => void
}

/**
 * The one and only time a signing secret is visible.
 *
 * Deliberately the same moment as the API-key experience, because it is the same
 * promise: copy it now, it is gone. The difference worth stating in the copy is
 * *why* — an API key is stored as a one-way hash, while a webhook secret is
 * stored encrypted and simply never read back out to a human. Either way a lost
 * secret is rotated, not recovered.
 */
export function WebhookSecretDialog({
  secret,
  mode,
  onClose,
}: WebhookSecretDialogProps) {
  const { t } = useTranslation(webhookSecretDialog_i18n_namespace)
  const { t: tc } = useTranslation(common_i18n_namespace)
  const [copy, setCopy] = useState<'idle' | 'copied' | 'failed'>('idle')

  const handleClose = () => {
    setCopy('idle')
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
            {mode === 'created'
              ? t('subscriptionCreated')
              : t('signingSecretRotated')}
          </DialogTitle>
          <DialogDescription>{t('copyDescription')}</DialogDescription>
        </DialogHeader>

        <div className="space-y-4">
          <div className="flex items-center gap-2">
            <code className="flex-1 rounded bg-surface-muted p-3 text-sm break-all">
              {secret}
            </code>
            <Button
              variant="outline"
              size="icon"
              onClick={() => {
                if (!secret) return
                // The clipboard can refuse — an insecure context, a denied
                // permission — and a "copied" tick when it did would send an
                // operator away without the only copy of the secret.
                void navigator.clipboard.writeText(secret).then(
                  () => setCopy('copied'),
                  () => setCopy('failed'),
                )
              }}
              title={t('copyToClipboard')}
            >
              {copy === 'copied' ? (
                <Check className="h-4 w-4 text-success-fg" />
              ) : (
                <Copy className="h-4 w-4" />
              )}
            </Button>
          </div>

          {copy === 'failed' && (
            <p className="text-sm text-danger-fg">{t('copyFailed')}</p>
          )}

          <div className="flex gap-2 rounded border border-warning-border bg-warning-soft p-3 text-sm text-warning-fg">
            <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
            <div>
              {mode === 'rotated' ? (
                <>{t('rotatedWarning')}</>
              ) : (
                <>
                  {t('createdHelp1')} <code>X-Cascadia-Signature</code>{' '}
                  {t('createdHelp2')}{' '}
                  <code>t=&lt;timestamp&gt;,v1=&lt;hmac&gt;</code>
                  {t('createdHelp3')}{' '}
                  <code>v1.&lt;timestamp&gt;.&lt;body&gt;</code>{' '}
                  {t('createdHelp4')}
                </>
              )}
            </div>
          </div>
        </div>

        <DialogFooter>
          <Button onClick={handleClose}>
            {copy === 'copied' ? tc('done') : t('haveCopied')}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
