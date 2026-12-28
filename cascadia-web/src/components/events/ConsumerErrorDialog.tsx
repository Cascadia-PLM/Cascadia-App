// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Cascadia PLM LLC

import { RotateCcw, SkipForward } from 'lucide-react'
import { useTranslation } from 'react-i18next'
import { consumerErrorDialog_i18n_namespace } from './ConsumerErrorDialog.i18n'
import type { EventConsumerStatus } from '@/query'
import { Button } from '@/components/ui'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/Dialog'
import { common_i18n_namespace } from '@/i18n/common.i18n'

export interface ConsumerErrorDialogProps {
  consumer: EventConsumerStatus | null
  onClose: () => void
  onResume: (consumer: EventConsumerStatus) => void
  onSkip: (consumer: EventConsumerStatus) => void
  busy?: boolean
}

function Field({
  label,
  children,
}: {
  label: string
  children: React.ReactNode
}) {
  return (
    <div>
      <dt className="text-xs font-medium text-fg-muted">{label}</dt>
      <dd className="text-sm text-fg">{children}</dd>
    </div>
  )
}

function formatWhen(iso: string | null): string {
  if (!iso) return '—'
  return new Date(iso).toLocaleString()
}

/**
 * Why a consumer stopped, and the two ways out of it.
 *
 * Both actions are offered from here rather than from the menu alone because
 * the choice between them depends on what the error says: resume re-attempts
 * the same event, so it is right for a transient failure, while skip advances
 * the cursor past it and is the only way forward for a genuinely poisonous
 * event — at the cost of that event never being handled.
 */
export function ConsumerErrorDialog({
  consumer,
  onClose,
  onResume,
  onSkip,
  busy = false,
}: ConsumerErrorDialogProps) {
  const { t } = useTranslation(consumerErrorDialog_i18n_namespace)
  const { t: tc } = useTranslation(common_i18n_namespace)
  return (
    <Dialog
      open={consumer !== null}
      onOpenChange={(open) => !open && onClose()}
    >
      <DialogContent className="max-w-2xl">
        {consumer && (
          <>
            <DialogHeader>
              <DialogTitle className="font-mono text-base">
                {consumer.id}
              </DialogTitle>
              <DialogDescription>
                {consumer.abandonedAt
                  ? t('abandonedDescription')
                  : consumer.parkedAt
                    ? t('parkedDescription')
                    : t('retryingDescription')}
              </DialogDescription>
            </DialogHeader>

            <dl className="grid grid-cols-2 gap-4 sm:grid-cols-3">
              <Field label={t('consecutiveFailures')}>
                {consumer.failureCount}
              </Field>
              <Field label={t('stuckAtSeq')}>
                {consumer.lastErrorSeq ?? '—'}
              </Field>
              <Field label={t('cursor')}>{consumer.lastSeq}</Field>
              <Field label={t('lastFailure')}>
                {formatWhen(consumer.lastErrorAt)}
              </Field>
              <Field label={t('nextAttempt')}>
                {formatWhen(consumer.nextAttemptAt)}
              </Field>
              <Field label={t('parked')}>{formatWhen(consumer.parkedAt)}</Field>
            </dl>

            <div>
              <div className="mb-1 text-xs font-medium text-fg-muted">
                {tc('error')}
              </div>
              <pre className="max-h-64 overflow-auto rounded border border-border-strong bg-surface-muted p-3 font-mono text-xs whitespace-pre-wrap text-danger-fg">
                {consumer.lastError ?? t('noErrorRecorded')}
              </pre>
            </div>

            <DialogFooter>
              <Button variant="outline" onClick={onClose}>
                {tc('close')}
              </Button>
              <Button
                variant="outline"
                disabled={busy || consumer.lastErrorSeq === null}
                onClick={() => onSkip(consumer)}
              >
                <SkipForward className="mr-2 h-4 w-4" />
                {t('skipSeq', { seq: consumer.lastErrorSeq ?? '' })}
              </Button>
              <Button disabled={busy} onClick={() => onResume(consumer)}>
                <RotateCcw className="mr-2 h-4 w-4" />
                {t('resume')}
              </Button>
            </DialogFooter>
          </>
        )}
      </DialogContent>
    </Dialog>
  )
}
