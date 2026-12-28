// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Cascadia PLM LLC

import { createFileRoute } from '@tanstack/react-router'
import { useQuery } from '@tanstack/react-query'
import { useMemo, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { KeyRound, Search, ShieldAlert } from 'lucide-react'
import { adminApiKeys_i18n_namespace } from './api-keys.i18n'
import type { ApiKeyStatus } from '@cascadia/commons/auth/api-key-types'
import { common_i18n_namespace } from '@/i18n/common.i18n'
import { PageContainer } from '@/components/layout'
import {
  Badge,
  Button,
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
  Input,
} from '@/components/ui'
import { ApiKeyManager, ApiKeyPolicyCard } from '@/components/api-keys'
import { ConnectedAppsTable } from '@/components/connected-apps'
import {
  adminApiKeysQuery,
  adminConnectedAppsQuery,
  myApiKeysQuery,
} from '@/query'

export const Route = createFileRoute('/admin/api-keys')({
  component: AdminApiKeysPage,
  loader: ({ context: { queryClient } }) =>
    Promise.all([
      queryClient.ensureQueryData(adminApiKeysQuery()),
      // The create dialog offers the *signed-in admin's* roles, since keys are
      // always minted for whoever is creating them.
      queryClient.ensureQueryData(myApiKeysQuery()),
      queryClient.ensureQueryData(adminConnectedAppsQuery()),
    ]),
})

const STATUS_FILTERS = [
  { value: 'all' },
  { value: 'active' },
  { value: 'disabled' },
  { value: 'expired' },
  { value: 'revoked' },
] as const satisfies ReadonlyArray<{ value: ApiKeyStatus | 'all' }>

type StatusFilterValue = (typeof STATUS_FILTERS)[number]['value']

function AdminApiKeysPage() {
  const { t } = useTranslation(adminApiKeys_i18n_namespace)
  const { t: tc } = useTranslation(common_i18n_namespace)
  const { data: keys = [], isPending, error } = useQuery(adminApiKeysQuery())

  const statusLabel = (status: StatusFilterValue): string => {
    switch (status) {
      case 'all':
        return tc('all')
      case 'active':
        return tc('active')
      case 'disabled':
        return tc('disabled')
      case 'expired':
        return t('statusExpired')
      case 'revoked':
        return t('statusRevoked')
    }
  }
  const { data: mine } = useQuery(myApiKeysQuery())
  const { data: connectedApps = [] } = useQuery(adminConnectedAppsQuery())

  const [search, setSearch] = useState('')
  const [statusFilter, setStatusFilter] = useState<ApiKeyStatus | 'all'>('all')

  const filtered = useMemo(() => {
    const needle = search.trim().toLowerCase()
    return keys.filter((key) => {
      if (statusFilter !== 'all' && key.status !== statusFilter) return false
      if (!needle) return true
      return (
        key.name.toLowerCase().includes(needle) ||
        key.keyPrefix.toLowerCase().includes(needle) ||
        key.userEmail.toLowerCase().includes(needle) ||
        (key.userName?.toLowerCase().includes(needle) ?? false)
      )
    })
  }, [keys, search, statusFilter])

  // Keys that inherit every role their owner holds are the ones worth
  // noticing: they clear role gates their permission scope says nothing about.
  const unscopedRoleKeys = keys.filter(
    (k) => k.roles === null && k.status === 'active',
  ).length

  const counts = useMemo(() => {
    const byStatus = new Map<string, number>()
    for (const key of keys) {
      byStatus.set(key.status, (byStatus.get(key.status) ?? 0) + 1)
    }
    return byStatus
  }, [keys])

  return (
    <PageContainer maxWidth="wide">
      <div className="flex items-center gap-3">
        <KeyRound className="w-5 h-5 text-fg-secondary" />
        <div>
          <h1 className="text-xl font-semibold text-fg">{t('title')}</h1>
          <p className="text-sm text-fg-muted mt-0.5">{t('subtitle')}</p>
        </div>
      </div>

      {unscopedRoleKeys > 0 && (
        <div className="flex items-start gap-2 p-4 rounded border border-warning-border bg-warning-soft">
          <ShieldAlert className="w-5 h-5 text-warning-fg shrink-0 mt-0.5" />
          <div className="text-sm">
            <p className="font-medium text-warning-fg">
              {t('unscopedRoleWarning', { count: unscopedRoleKeys })}
            </p>
            <p className="text-warning-fg mt-1">
              {t('unscopedRoleExplanation')}
            </p>
          </div>
        </div>
      )}

      <Card>
        <CardHeader>
          <div className="flex items-center gap-2 flex-wrap">
            <CardTitle>{t('keysTitle')}</CardTitle>
            {STATUS_FILTERS.filter((f) => f.value !== 'all').map((filter) => {
              const count = counts.get(filter.value) ?? 0
              if (count === 0) return null
              return (
                <Badge key={filter.value} variant="secondary">
                  {t('statusCount', {
                    count,
                    label: statusLabel(filter.value).toLowerCase(),
                  })}
                </Badge>
              )
            })}
          </div>
          <CardDescription>{t('keysDescription')}</CardDescription>
        </CardHeader>
        <CardContent className="space-y-4">
          <div className="flex flex-wrap items-center gap-2">
            <div className="relative flex-1 min-w-[16rem]">
              <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-fg-muted" />
              <Input
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder={t('searchPlaceholder')}
                className="pl-9"
              />
            </div>
            <div className="flex gap-1">
              {STATUS_FILTERS.map((filter) => (
                <Button
                  key={filter.value}
                  variant={
                    statusFilter === filter.value ? 'default' : 'outline'
                  }
                  size="sm"
                  onClick={() => setStatusFilter(filter.value)}
                >
                  {statusLabel(filter.value)}
                </Button>
              ))}
            </div>
          </div>

          {isPending && (
            <p className="text-sm text-fg-muted">{t('loadingKeys')}</p>
          )}
          {error && (
            <div className="bg-danger-soft border border-danger-border text-danger-fg px-4 py-3 rounded">
              {error.message}
            </div>
          )}
          {!isPending && !error && (
            <ApiKeyManager
              keys={filtered}
              scopableRoles={mine?.scopableRoles ?? []}
              basePath="/api/v1/admin/api-keys"
              createPath="/api/v1/auth/api-keys"
              scope="admin"
              showOwner
            />
          )}
        </CardContent>
      </Card>

      {connectedApps.length > 0 && (
        <Card>
          <CardHeader>
            <CardTitle>{t('connectedAppsTitle')}</CardTitle>
            <CardDescription>{t('connectedAppsDescription')}</CardDescription>
          </CardHeader>
          <CardContent>
            <ConnectedAppsTable
              apps={connectedApps}
              basePath="/api/v1/admin/connected-apps"
              showOwner
            />
          </CardContent>
        </Card>
      )}

      <ApiKeyPolicyCard />
    </PageContainer>
  )
}
