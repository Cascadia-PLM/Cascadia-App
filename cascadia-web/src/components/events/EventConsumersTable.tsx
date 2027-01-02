// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Cascadia PLM LLC

import { MoreVertical, RotateCcw, SkipForward, Trash2 } from 'lucide-react'
import { useTranslation } from 'react-i18next'
import { eventConsumersTable_i18n_namespace } from './EventConsumersTable.i18n'
import type { DataGridColumn, Row } from '@/components/ui'
import type { EventConsumerStatus } from '@/query'
import { Badge, Button, DataGrid } from '@/components/ui'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/components/ui/DropdownMenu'
import { common_i18n_namespace } from '@/i18n/common.i18n'

export interface EventConsumersTableProps {
  consumers: Array<EventConsumerStatus>
  latestSeq: number
  onResume: (consumer: EventConsumerStatus) => void
  onSkip: (consumer: EventConsumerStatus) => void
  onForget: (consumer: EventConsumerStatus) => void
  onViewError: (consumer: EventConsumerStatus) => void
  busyId?: string | null
}

const DESTRUCTIVE_ITEM = 'text-danger-fg focus:text-danger-fg'

function formatWhen(iso: string | null): string {
  if (!iso) return '—'
  return new Date(iso).toLocaleString()
}

/**
 * Cursor state for every event consumer, with the actions an operator has.
 *
 * Two presentation rules that look like details and are not:
 *
 * - **`registeredHere: false` is not a fault** and must not render as one.
 *   Each process registers only the consumers it runs — the RabbitMQ relay and
 *   the webhook dispatcher run in the jobs worker alone — so the process
 *   serving this page legitimately reports false for those. What says "nothing
 *   is draining this" is lag that grows while `updatedAt` stays stale — which
 *   is why this table shows both columns next to each other instead of a
 *   single health light.
 * - **Abandoned is worse than parked**, and is shown as such. A parked consumer
 *   still holds its backlog and the retention horizon with it; an abandoned one
 *   has forfeited both and has to be re-registered to come back.
 */
export function EventConsumersTable({
  consumers,
  latestSeq,
  onResume,
  onSkip,
  onForget,
  onViewError,
  busyId = null,
}: EventConsumersTableProps) {
  const { t } = useTranslation(eventConsumersTable_i18n_namespace)
  const { t: tc } = useTranslation(common_i18n_namespace)
  const columns: Array<DataGridColumn<EventConsumerStatus>> = [
    {
      id: 'id',
      header: t('consumer'),
      accessorKey: 'id',
      enableFiltering: true,
      filterType: 'text',
      filterPlaceholder: t('filterById'),
      cell: ({ getValue }) => (
        <span className="font-mono text-sm text-fg-secondary">
          {getValue() as string}
        </span>
      ),
    },
    {
      id: 'state',
      header: tc('lifecycleState'),
      accessorFn: (row) =>
        row.abandonedAt
          ? 'abandoned'
          : row.parkedAt
            ? 'parked'
            : row.nextAttemptAt
              ? 'retrying'
              : row.lag > 0
                ? 'behind'
                : 'current',
      enableFiltering: true,
      filterType: 'multiSelect',
      filterOptions: [
        { label: tc('current'), value: 'current' },
        { label: t('filterBehind'), value: 'behind' },
        { label: t('filterRetrying'), value: 'retrying' },
        { label: t('filterParked'), value: 'parked' },
        { label: t('filterAbandoned'), value: 'abandoned' },
      ],
      cell: ({ getValue }) => {
        const state = getValue() as string
        if (state === 'abandoned') {
          return (
            <Badge variant="destructive" title={t('abandonedTitle')}>
              {t('badgeAbandoned')}
            </Badge>
          )
        }
        if (state === 'parked') {
          return (
            <Badge variant="destructive" title={t('parkedTitle')}>
              {t('badgeParked')}
            </Badge>
          )
        }
        if (state === 'retrying')
          return <Badge variant="warning">{t('badgeRetrying')}</Badge>
        if (state === 'behind')
          return <Badge variant="outline">{t('badgeBehind')}</Badge>
        return <Badge variant="success">{t('badgeCurrent')}</Badge>
      },
    },
    {
      id: 'lag',
      header: t('lag'),
      accessorKey: 'lag',
      cell: ({ getValue }) => {
        const lag = getValue() as number
        return (
          <span
            className={
              lag > 0 ? 'font-medium text-warning-fg' : 'text-fg-muted'
            }
          >
            {lag > 0 ? lag.toLocaleString() : '—'}
          </span>
        )
      },
    },
    {
      id: 'cursor',
      header: t('cursor'),
      accessorKey: 'lastSeq',
      cell: ({ getValue }) => (
        <span className="font-mono text-xs text-fg-muted">
          {(getValue() as number).toLocaleString()} /{' '}
          {latestSeq.toLocaleString()}
        </span>
      ),
    },
    {
      id: 'failures',
      header: tc('failures'),
      accessorKey: 'failureCount',
      cell: ({ row }) => {
        const consumer = row.original
        if (consumer.failureCount === 0) {
          return <span className="text-fg-muted">—</span>
        }
        return (
          <Button
            variant="link"
            size="sm"
            className="h-auto p-0 text-danger-fg"
            onClick={() => onViewError(consumer)}
          >
            {t('seeError', { count: consumer.failureCount })}
          </Button>
        )
      },
    },
    {
      id: 'updatedAt',
      header: t('lastProgress'),
      accessorKey: 'updatedAt',
      cell: ({ getValue }) => (
        <span className="text-xs text-fg-muted">
          {formatWhen(getValue() as string)}
        </span>
      ),
    },
    {
      id: 'registeredHere',
      header: t('polledBy'),
      accessorKey: 'registeredHere',
      cell: ({ getValue }) => {
        const here = getValue() as boolean
        // Deliberately neutral in both cases: see the rule in this file's
        // docstring. `false` is what an API process reports for every
        // consumer, and rendering it as a warning would cry wolf on every row.
        return (
          <span
            className="text-xs text-fg-muted"
            title={here ? t('thisProcessTitle') : t('elsewhereTitle')}
          >
            {here ? t('thisProcess') : t('elsewhere')}
          </span>
        )
      },
    },
  ]

  const renderRowActions = (row: Row<EventConsumerStatus>) => {
    const consumer = row.original
    return (
      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <Button
            size="icon"
            variant="ghost"
            className="h-8 w-8"
            disabled={busyId === consumer.id}
          >
            <MoreVertical className="h-4 w-4" />
            <span className="sr-only">{tc('openMenu')}</span>
          </Button>
        </DropdownMenuTrigger>
        <DropdownMenuContent align="end">
          {/* An abandoned consumer's backlog may already be pruned, so the
              server refuses both actions; forgetting it is the way back. */}
          <DropdownMenuItem
            onClick={() => onResume(consumer)}
            disabled={consumer.abandonedAt !== null}
          >
            <RotateCcw className="mr-2 h-4 w-4" />
            {t('resume')}
          </DropdownMenuItem>
          <DropdownMenuItem
            onClick={() => onSkip(consumer)}
            disabled={
              consumer.lastErrorSeq === null || consumer.abandonedAt !== null
            }
          >
            <SkipForward className="mr-2 h-4 w-4" />
            {t('skipEvent')}
          </DropdownMenuItem>
          <DropdownMenuSeparator />
          <DropdownMenuItem
            onClick={() => onForget(consumer)}
            className={DESTRUCTIVE_ITEM}
          >
            <Trash2 className="mr-2 h-4 w-4" />
            {t('forgetCursor')}
          </DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>
    )
  }

  return (
    <DataGrid
      data={consumers}
      columns={columns}
      getRowId={(consumer) => consumer.id}
      enableRowActions={true}
      renderRowActions={renderRowActions}
      emptyMessage={t('emptyMessage')}
      emptyDescription={t('emptyDescription')}
    />
  )
}
