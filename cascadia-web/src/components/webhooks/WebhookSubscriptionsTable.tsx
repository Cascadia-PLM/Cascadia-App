// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Cascadia PLM LLC

import { useTranslation } from 'react-i18next'
import {
  KeyRound,
  ListOrdered,
  MoreVertical,
  Pause,
  Pencil,
  Play,
  Trash2,
} from 'lucide-react'
import { webhookSubscriptionsTable_i18n_namespace } from './WebhookSubscriptionsTable.i18n'
import type { DataGridColumn, Row } from '@/components/ui'
import type { WebhookSubscription } from '@/query'
import { Badge, Button, DataGrid } from '@/components/ui'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/components/ui/DropdownMenu'
import { common_i18n_namespace } from '@/i18n/common.i18n'

export interface WebhookSubscriptionsTableProps {
  subscriptions: Array<WebhookSubscription>
  onEdit: (subscription: WebhookSubscription) => void
  onEnable: (subscription: WebhookSubscription) => void
  onDisable: (subscription: WebhookSubscription) => void
  onRotate: (subscription: WebhookSubscription) => void
  onDelete: (subscription: WebhookSubscription) => void
  onViewDeliveries: (subscription: WebhookSubscription) => void
  busyId?: string | null
}

const DESTRUCTIVE_ITEM = 'text-danger-fg focus:text-danger-fg'

function formatWhen(iso: string | null): string {
  if (!iso) return '—'
  return new Date(iso).toLocaleString()
}

/**
 * Every live subscription, with the operator's actions.
 *
 * The state column keeps **auto-disabled** distinct from **off**, mirroring the
 * two columns behind it. They are not the same fact: one is a decision the
 * operator made and can undo, the other is the system reporting that a receiver
 * stopped answering — and collapsing them would leave somebody staring at a
 * subscription they know they left switched on. An auto-disabled row is surfaced
 * the way a parked consumer is, with the reason attached rather than inferred.
 */
export function WebhookSubscriptionsTable({
  subscriptions,
  onEdit,
  onEnable,
  onDisable,
  onRotate,
  onDelete,
  onViewDeliveries,
  busyId = null,
}: WebhookSubscriptionsTableProps) {
  const { t } = useTranslation(webhookSubscriptionsTable_i18n_namespace)
  const { t: tc } = useTranslation(common_i18n_namespace)
  const columns: Array<DataGridColumn<WebhookSubscription>> = [
    {
      id: 'name',
      header: tc('name'),
      accessorKey: 'name',
      enableFiltering: true,
      filterType: 'text',
      filterPlaceholder: t('filterByName'),
    },
    {
      id: 'targetUrl',
      header: tc('target'),
      accessorKey: 'targetUrl',
      cell: ({ getValue }) => (
        <span
          className="font-mono text-xs text-fg-secondary"
          title={getValue() as string}
        >
          {getValue() as string}
        </span>
      ),
    },
    {
      id: 'state',
      header: tc('lifecycleState'),
      accessorFn: (row) =>
        row.disabledAt ? 'auto-disabled' : row.enabled ? 'active' : 'off',
      enableFiltering: true,
      filterType: 'multiSelect',
      filterOptions: [
        { label: tc('active'), value: 'active' },
        { label: t('filterOff'), value: 'off' },
        { label: t('filterAutoDisabled'), value: 'auto-disabled' },
      ],
      cell: ({ row, getValue }) => {
        const state = getValue() as string
        if (state === 'auto-disabled') {
          return (
            <Badge
              variant="destructive"
              title={row.original.disabledReason ?? t('autoDisabledTitle')}
            >
              {t('badgeAutoDisabled')}
            </Badge>
          )
        }
        if (state === 'off')
          return <Badge variant="secondary">{t('badgeOff')}</Badge>
        return <Badge variant="success">{t('badgeActive')}</Badge>
      },
    },
    {
      id: 'eventTypes',
      header: t('events'),
      cell: ({ row }) => {
        const types = row.original.eventTypes
        if (types.length === 0) {
          return (
            <span className="text-fg-muted" title={t('allTypesTitle')}>
              {t('allTypes')}
            </span>
          )
        }
        return (
          <span className="text-xs text-fg-secondary" title={types.join('\n')}>
            {types.length === 1
              ? types[0]
              : t('typesCount', { count: types.length })}
          </span>
        )
      },
    },
    {
      id: 'signing',
      header: t('signing'),
      cell: ({ row }) =>
        row.original.secretPrefix ? (
          <span className="font-mono text-xs text-fg-muted">
            {row.original.secretPrefix}…
          </span>
        ) : (
          <Badge variant="warning" title={t('unsignedTitle')}>
            {t('unsigned')}
          </Badge>
        ),
    },
    {
      id: 'failures',
      header: tc('failures'),
      accessorKey: 'consecutiveFailures',
      cell: ({ getValue }) => {
        const count = getValue() as number
        return count === 0 ? (
          <span className="text-fg-muted">—</span>
        ) : (
          <span className="font-medium text-danger-fg">{count}</span>
        )
      },
    },
    {
      id: 'lastSuccessAt',
      header: t('lastDelivered'),
      accessorKey: 'lastSuccessAt',
      cell: ({ getValue }) => (
        <span className="text-xs text-fg-muted">
          {formatWhen(getValue() as string | null)}
        </span>
      ),
    },
  ]

  const renderRowActions = (row: Row<WebhookSubscription>) => {
    const subscription = row.original
    const isOn = subscription.enabled && !subscription.disabledAt

    return (
      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <Button
            size="icon"
            variant="ghost"
            className="h-8 w-8"
            disabled={busyId === subscription.id}
          >
            <MoreVertical className="h-4 w-4" />
            <span className="sr-only">{tc('openMenu')}</span>
          </Button>
        </DropdownMenuTrigger>
        <DropdownMenuContent align="end">
          <DropdownMenuItem onClick={() => onViewDeliveries(subscription)}>
            <ListOrdered className="mr-2 h-4 w-4" />
            {t('deliveryLog')}
          </DropdownMenuItem>
          <DropdownMenuItem onClick={() => onEdit(subscription)}>
            <Pencil className="mr-2 h-4 w-4" />
            {tc('edit')}
          </DropdownMenuItem>
          {isOn ? (
            <DropdownMenuItem onClick={() => onDisable(subscription)}>
              <Pause className="mr-2 h-4 w-4" />
              {tc('disable')}
            </DropdownMenuItem>
          ) : (
            <DropdownMenuItem onClick={() => onEnable(subscription)}>
              <Play className="mr-2 h-4 w-4" />
              {tc('enable')}
            </DropdownMenuItem>
          )}
          <DropdownMenuSeparator />
          <DropdownMenuItem onClick={() => onRotate(subscription)}>
            <KeyRound className="mr-2 h-4 w-4" />
            {t('rotateSigningSecret')}
          </DropdownMenuItem>
          <DropdownMenuItem
            onClick={() => onDelete(subscription)}
            className={DESTRUCTIVE_ITEM}
          >
            <Trash2 className="mr-2 h-4 w-4" />
            {tc('delete')}
          </DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>
    )
  }

  return (
    <DataGrid
      data={subscriptions}
      columns={columns}
      getRowId={(subscription) => subscription.id}
      enableRowActions={true}
      renderRowActions={renderRowActions}
      emptyMessage={t('emptyMessage')}
      emptyDescription={t('emptyDescription')}
    />
  )
}
