// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Cascadia PLM LLC

import { useState } from 'react'
import { useTranslation } from 'react-i18next'
import { useQueries } from '@tanstack/react-query'
import { webhookDeliveriesDialog_i18n_namespace } from './WebhookDeliveriesDialog.i18n'
import type { WebhookDelivery, WebhookSubscription } from '@/query'
import { Badge, Button, LoadingSpinner } from '@/components/ui'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/Dialog'
import { webhookDeliveriesQuery } from '@/query'
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/Table'
import { common_i18n_namespace } from '@/i18n/common.i18n'

interface WebhookDeliveriesDialogProps {
  subscription: WebhookSubscription | null
  onClose: () => void
}

/** How often the newest page refreshes while it is the only page shown. */
const REFRESH_MS = 15_000

const STATUS_VARIANTS: Record<
  string,
  'success' | 'warning' | 'destructive' | 'secondary'
> = {
  delivered: 'success',
  pending: 'warning',
  dead: 'destructive',
  expired: 'secondary',
}

function StatusBadge({ delivery }: { delivery: WebhookDelivery }) {
  const { t } = useTranslation(webhookDeliveriesDialog_i18n_namespace)
  const variant = STATUS_VARIANTS[delivery.status] ?? 'secondary'
  const title =
    delivery.status === 'dead'
      ? t('deadTitle')
      : delivery.status === 'expired'
        ? t('expiredTitle')
        : undefined
  const statusLabel =
    delivery.status === 'delivered'
      ? t('delivered')
      : delivery.status === 'pending'
        ? t('pending')
        : delivery.status === 'dead'
          ? t('dead')
          : delivery.status === 'expired'
            ? t('expired')
            : delivery.status
  return (
    <Badge variant={variant} title={title}>
      {statusLabel}
    </Badge>
  )
}

/**
 * One subscription's delivery log.
 *
 * Read-only on purpose. There is no redeliver button, and the reason is the
 * ordering promise: deliveries go out in seq order within a subscription, so
 * re-sending one out of band would break the only guarantee a receiver is given.
 * A receiver that missed something replays from the event log instead.
 *
 * Paged backwards by seq. The newest page refreshes by itself while it is the
 * only one open; once older pages are loaded it stops, because a refresh that
 * shifted the newest page would open a gap above the first older one.
 */
export function WebhookDeliveriesDialog({
  subscription,
  onClose,
}: WebhookDeliveriesDialogProps) {
  const { t } = useTranslation(webhookDeliveriesDialog_i18n_namespace)
  const { t: tc } = useTranslation(common_i18n_namespace)
  // The cursor of every older page asked for. The call site keys this dialog on
  // the subscription, so opening another row starts from its newest page.
  const [cursors, setCursors] = useState<Array<number>>([])
  const open = subscription !== null
  const subscriptionId = subscription?.id ?? ''

  const pages = useQueries({
    queries: [
      {
        ...webhookDeliveriesQuery(subscriptionId, { enabled: open }),
        refetchInterval: open && cursors.length === 0 ? REFRESH_MS : false,
      },
      ...cursors.map((beforeSeq) =>
        webhookDeliveriesQuery(subscriptionId, { enabled: open, beforeSeq }),
      ),
    ],
  })

  const newest = pages.at(0)
  const last = pages.at(-1)
  // Keyed by id: a delivery that settles between two page loads can appear in
  // both, and a row listed twice would read as two deliveries.
  const deliveries = [
    ...new Map(
      pages
        .flatMap((page) => page.data?.deliveries ?? [])
        .map((delivery) => [delivery.id, delivery] as const),
    ).values(),
  ]
  const nextBeforeSeq = last?.data?.nextBeforeSeq ?? null
  const loadingOlder = cursors.length > 0 && last?.isPending === true

  return (
    <Dialog open={open} onOpenChange={(next) => !next && onClose()}>
      <DialogContent className="max-w-4xl">
        <DialogHeader>
          <DialogTitle>
            {t('title', { name: subscription?.name ?? '' })}
          </DialogTitle>
          <DialogDescription>{t('description')}</DialogDescription>
        </DialogHeader>

        {newest?.isPending !== false ? (
          <div className="flex justify-center p-8">
            <LoadingSpinner />
          </div>
        ) : deliveries.length === 0 ? (
          <p className="p-6 text-center text-sm text-fg-muted">
            {t('nothingDelivered')}
          </p>
        ) : (
          <div className="max-h-[28rem] overflow-auto rounded border border-border-strong">
            <Table scrollContainer={false}>
              <TableHeader className="sticky top-0">
                <TableRow>
                  <TableHead>{t('seq')}</TableHead>
                  <TableHead>{t('event')}</TableHead>
                  <TableHead>{tc('status')}</TableHead>
                  <TableHead>{tc('attempts')}</TableHead>
                  <TableHead>{t('response')}</TableHead>
                  <TableHead>{tc('when')}</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {deliveries.map((delivery) => (
                  <TableRow key={delivery.id}>
                    <TableCell className="font-mono text-xs">
                      {delivery.eventSeq}
                    </TableCell>
                    <TableCell className="font-mono text-xs">
                      {delivery.eventType}
                    </TableCell>
                    <TableCell>
                      <StatusBadge delivery={delivery} />
                    </TableCell>
                    <TableCell className="tabular-nums">
                      {delivery.attemptCount}
                    </TableCell>
                    <TableCell
                      className="text-xs text-fg-secondary"
                      title={delivery.error ?? delivery.responseSnippet ?? ''}
                    >
                      {delivery.responseStatus ?? '—'}
                    </TableCell>
                    <TableCell className="text-xs text-fg-muted">
                      {new Date(
                        delivery.deliveredAt ?? delivery.createdAt,
                      ).toLocaleString()}
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </div>
        )}

        {deliveries.length > 0 && (
          <div className="flex items-center justify-between gap-4">
            <p className="text-xs text-fg-muted">
              {nextBeforeSeq !== null
                ? t('showingNewest', { count: deliveries.length })
                : t('allOnRecord')}
            </p>
            {nextBeforeSeq !== null && (
              <Button
                variant="outline"
                size="sm"
                disabled={loadingOlder}
                onClick={() =>
                  setCursors((current) => [...current, nextBeforeSeq])
                }
              >
                {loadingOlder ? tc('loadingEllipsis') : t('loadOlder')}
              </Button>
            )}
          </div>
        )}

        <DialogFooter>
          <Button variant="outline" onClick={onClose}>
            {tc('close')}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
