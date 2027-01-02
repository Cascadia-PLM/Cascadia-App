// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Cascadia PLM LLC

import { useQuery } from '@tanstack/react-query'
import { useTranslation } from 'react-i18next'
import { Info } from 'lucide-react'
import { apiKeyActivityDialog_i18n_namespace } from './ApiKeyActivityDialog.i18n'
import type { ApiKeyEvent, ApiKeyRecord } from '@/query'
import { Badge } from '@/components/ui'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/Dialog'
import { adminApiKeyActivityQuery, myApiKeyActivityQuery } from '@/query'
import { common_i18n_namespace } from '@/i18n/common.i18n'
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/Table'

interface ApiKeyActivityDialogProps {
  apiKey: Pick<ApiKeyRecord, 'id' | 'name' | 'keyPrefix'> | null
  /** Admin reads any key's activity; self-service only the caller's own. */
  scope: 'admin' | 'self'
  onClose: () => void
}

function outcomeVariant(outcome: string) {
  return outcome === 'success' ? 'secondary' : 'destructive'
}

function formatTimestamp(value: string): string {
  return new Date(value).toLocaleString(undefined, {
    year: 'numeric',
    month: 'short',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  })
}

export function ApiKeyActivityDialog({
  apiKey,
  scope,
  onClose,
}: ApiKeyActivityDialogProps) {
  const { t } = useTranslation(apiKeyActivityDialog_i18n_namespace)
  return (
    <Dialog
      open={apiKey !== null}
      onOpenChange={(open) => {
        if (!open) onClose()
      }}
    >
      <DialogContent className="max-w-3xl max-h-[85vh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle>{t('title')}</DialogTitle>
          <DialogDescription>
            {apiKey
              ? t('description', {
                  name: apiKey.name,
                  prefix: apiKey.keyPrefix,
                })
              : ''}
          </DialogDescription>
        </DialogHeader>

        {apiKey && <ActivityBody keyId={apiKey.id} scope={scope} />}
      </DialogContent>
    </Dialog>
  )
}

/**
 * Split out so the query only mounts (and fetches) once a key is selected —
 * hooks cannot be called conditionally in the parent.
 */
function ActivityBody({
  keyId,
  scope,
}: {
  keyId: string
  scope: 'admin' | 'self'
}) {
  const { t } = useTranslation(apiKeyActivityDialog_i18n_namespace)
  const { t: tc } = useTranslation(common_i18n_namespace)
  const {
    data: events = [],
    isPending,
    error,
  } = useQuery(
    scope === 'admin'
      ? adminApiKeyActivityQuery(keyId)
      : myApiKeyActivityQuery(keyId),
  )

  if (isPending) {
    return <p className="text-sm text-fg-muted">{t('loading')}</p>
  }

  if (error) {
    return (
      <div className="bg-danger-soft border border-danger-border text-danger-fg px-4 py-3 rounded text-sm">
        {error.message}
      </div>
    )
  }

  return (
    <div className="space-y-3">
      <div className="flex items-start gap-2 text-xs text-fg-muted">
        <Info className="w-3.5 h-3.5 mt-0.5 shrink-0" />
        <span>{t('samplingNote')}</span>
      </div>

      {events.length === 0 ? (
        <p className="text-sm text-fg-muted">{t('noActivity')}</p>
      ) : (
        <div className="overflow-x-auto">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>{tc('when')}</TableHead>
                <TableHead>{t('outcome')}</TableHead>
                <TableHead>{t('request')}</TableHead>
                <TableHead>{tc('source')}</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {events.map((event: ApiKeyEvent) => (
                <TableRow key={event.id}>
                  <TableCell className="whitespace-nowrap">
                    {formatTimestamp(event.occurredAt)}
                  </TableCell>
                  <TableCell>
                    <Badge
                      variant={outcomeVariant(event.outcome)}
                      className="text-xs"
                    >
                      {(() => {
                        switch (event.outcome) {
                          case 'success':
                            return t('outcomeSuccess')
                          case 'expired':
                            return t('outcomeExpired')
                          case 'disabled':
                            return t('outcomeDisabled')
                          case 'revoked':
                            return t('outcomeRevoked')
                          case 'inactive_user':
                            return t('outcomeInactiveUser')
                          default:
                            return event.outcome
                        }
                      })()}
                    </Badge>
                  </TableCell>
                  <TableCell>
                    {event.method || event.path ? (
                      <code className="text-xs">
                        {event.method} {event.path}
                      </code>
                    ) : (
                      <span className="text-fg-muted">—</span>
                    )}
                  </TableCell>
                  <TableCell>
                    <div className="text-xs">{event.ipAddress ?? '—'}</div>
                    {event.userAgent && (
                      <div
                        className="text-xs text-fg-muted truncate max-w-[16rem]"
                        title={event.userAgent}
                      >
                        {event.userAgent}
                      </div>
                    )}
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </div>
      )}
    </div>
  )
}
