// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Cascadia PLM LLC

import { createFileRoute } from '@tanstack/react-router'
import { useQuery } from '@tanstack/react-query'
import { useEffect, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { Radio, RefreshCw } from 'lucide-react'
import { adminEvents_i18n_namespace } from './events.i18n'
import type { EventConsumerStatus } from '@/query'
import { Button } from '@/components/ui'
import { ConsumerErrorDialog } from '@/components/events/ConsumerErrorDialog'
import { EventConsumersTable } from '@/components/events/EventConsumersTable'
import { useAlertDialog } from '@/hooks/useAlertDialog'
import { useErrorHandler } from '@/hooks/useErrorHandler'
import { useToast } from '@/hooks/useToast'
import {
  eventConsumersQuery,
  eventTypesQuery,
  useResourceMutation,
} from '@/query'
import { apiFetch } from '@/api/client'
import { common_i18n_namespace } from '@/i18n/common.i18n'
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/Table'

export const Route = createFileRoute('/admin/events')({
  component: EventsPage,
  loader: ({ context: { queryClient } }) =>
    queryClient.ensureQueryData(eventConsumersQuery()),
})

function EventsPage() {
  const { t } = useTranslation(adminEvents_i18n_namespace)
  const { t: tc } = useTranslation(common_i18n_namespace)
  const { addToast } = useToast()
  const { confirm } = useAlertDialog()
  const { handleError } = useErrorHandler()
  const [selected, setSelected] = useState<EventConsumerStatus | null>(null)

  const { data, error, isFetching, refetch } = useQuery(eventConsumersQuery())
  const { data: types = [] } = useQuery(eventTypesQuery())

  const consumers = data?.consumers ?? []
  const latestSeq = data?.latestSeq ?? 0

  const resume = useResourceMutation<unknown, Error, string>({
    mutationFn: (id) =>
      apiFetch(`/api/v1/events/consumers/${id}/resume`, { method: 'POST' }),
    invalidates: ['events'],
    onError: (err) => handleError(err),
    onSuccess: () => setSelected(null),
  })

  const skip = useResourceMutation<unknown, Error, string>({
    mutationFn: (id) =>
      apiFetch(`/api/v1/events/consumers/${id}/skip`, { method: 'POST' }),
    invalidates: ['events'],
    onError: (err) => handleError(err),
    onSuccess: () => setSelected(null),
  })

  const forget = useResourceMutation<unknown, Error, string>({
    mutationFn: (id) =>
      apiFetch(`/api/v1/events/consumers/${id}`, { method: 'DELETE' }),
    invalidates: ['events'],
    onError: (err) => handleError(err),
    onSuccess: () => setSelected(null),
  })

  // Which row's menu to disable while a write is in flight. Read off the
  // mutation's own `variables` rather than mirrored into state, so it cannot
  // drift from what is actually running.
  const busyId = resume.isPending
    ? resume.variables
    : skip.isPending
      ? skip.variables
      : forget.isPending
        ? forget.variables
        : null

  // A parked consumer arrives as a status field on a *successful* response, so
  // announcing it is a toast raised here — never `handleError`, which is for a
  // thrown or API-error value and would report a healthy request as a failure.
  //
  // The dedupe ref keeps a re-render or a refetch from re-announcing the same
  // consumer, and the effect is keyed on the joined string rather than the
  // array: a freshly built array is a new identity every render, which is the
  // documented cause of "maximum update depth exceeded" in this codebase.
  const announced = useRef(new Set<string>())
  const parkedKey = consumers
    .filter((consumer) => consumer.parkedAt !== null)
    .map((consumer) => consumer.id)
    .join('|')

  useEffect(() => {
    if (parkedKey === '') return
    const fresh = parkedKey
      .split('|')
      .filter((id) => !announced.current.has(id))
    if (fresh.length === 0) return
    for (const id of fresh) announced.current.add(id)

    addToast({
      title: t('consumerParkedTitle', { count: fresh.length }),
      description: t('consumerParkedDescription', { ids: fresh.join(', ') }),
      variant: 'warning',
      duration: 10000,
    })
  }, [parkedKey, addToast])

  const confirmForget = (consumer: EventConsumerStatus) => {
    confirm({
      title: t('forgetTitle', { id: consumer.id }),
      description:
        consumer.lag > 0
          ? t('forgetDescriptionWithLag', {
              lag: consumer.lag.toLocaleString(),
            })
          : t('forgetDescriptionWithoutLag'),
      actionLabel: t('forgetCursor'),
      variant: 'destructive',
      onConfirm: () => forget.mutate(consumer.id),
    })
  }

  const parked = consumers.filter(
    (consumer) => consumer.parkedAt !== null && consumer.abandonedAt === null,
  ).length
  const abandoned = consumers.filter(
    (consumer) => consumer.abandonedAt !== null,
  ).length
  const behind = consumers.filter((consumer) => consumer.lag > 0).length

  return (
    <div className="min-h-screen bg-canvas p-6">
      <div className="mb-6 flex items-center justify-between">
        <div className="flex items-center gap-2">
          <Radio size={32} className="text-accent-fg" />
          <h1 className="text-xl font-semibold text-fg">{t('title')}</h1>
        </div>
        <Button
          onClick={() => void refetch()}
          disabled={isFetching}
          variant="outline"
          size="sm"
        >
          <RefreshCw
            className={`mr-2 h-4 w-4 ${isFetching ? 'animate-spin' : ''}`}
          />
          {tc('refresh')}
        </Button>
      </div>

      {error && (
        <div className="mb-6 rounded border border-danger-border bg-danger-soft px-4 py-3 text-danger-fg">
          {error.message}
        </div>
      )}

      <div className="mb-6 grid grid-cols-2 gap-4 md:grid-cols-5">
        <Stat label={t('headOfLog')} value={latestSeq.toLocaleString()} />
        <Stat label={t('consumers')} value={consumers.length} />
        <Stat
          label={t('behind')}
          value={behind}
          tone={behind > 0 ? 'warn' : 'calm'}
        />
        <Stat
          label={t('parked')}
          value={parked}
          tone={parked > 0 ? 'bad' : 'calm'}
        />
        <Stat
          label={t('abandoned')}
          value={abandoned}
          tone={abandoned > 0 ? 'bad' : 'calm'}
        />
      </div>

      <EventConsumersTable
        consumers={consumers}
        latestSeq={latestSeq}
        onResume={(consumer) => resume.mutate(consumer.id)}
        onSkip={(consumer) => skip.mutate(consumer.id)}
        onForget={confirmForget}
        onViewError={setSelected}
        busyId={busyId}
      />

      <ConsumerErrorDialog
        consumer={selected}
        onClose={() => setSelected(null)}
        onResume={(consumer) => resume.mutate(consumer.id)}
        onSkip={(consumer) => skip.mutate(consumer.id)}
        busy={busyId !== null}
      />

      <section className="mt-8">
        <h2 className="mb-1 text-lg font-semibold text-fg">
          {t('eventTypesTitle')}
        </h2>
        <p className="mb-3 text-sm text-fg-muted">
          {t('eventTypesDescription')}
        </p>
        <div className="overflow-hidden rounded-lg border border-border-strong bg-surface">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>{tc('type')}</TableHead>
                <TableHead>{t('subject')}</TableHead>
                <TableHead>{t('versionShort')}</TableHead>
                <TableHead>{tc('description')}</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {types.map((type) => (
                <TableRow key={type.type}>
                  <TableCell className="font-mono text-xs text-fg">
                    {type.type}
                  </TableCell>
                  <TableCell className="text-fg-muted">
                    {type.subjectType ?? '—'}
                  </TableCell>
                  <TableCell className="text-fg-muted">
                    {type.schemaVersion}
                  </TableCell>
                  <TableCell className="text-fg-secondary">
                    {type.description}
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </div>
      </section>
    </div>
  )
}

function Stat({
  label,
  value,
  tone = 'calm',
}: {
  label: string
  value: string | number
  tone?: 'calm' | 'warn' | 'bad'
}) {
  const tones = {
    calm: 'text-fg-secondary',
    warn: 'text-warning-fg',
    bad: 'text-danger-fg',
  }
  return (
    <div className="rounded-lg border border-border-strong bg-surface p-4">
      <div className={`text-2xl font-bold ${tones[tone]}`}>{value}</div>
      <div className="text-sm text-fg-muted">{label}</div>
    </div>
  )
}
