// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Cascadia PLM LLC

import { Link, createFileRoute } from '@tanstack/react-router'
import { useQuery } from '@tanstack/react-query'
import { useTranslation } from 'react-i18next'
import { ArrowLeft, KeyRound } from 'lucide-react'
import { profile_i18n_namespace } from './profile.i18n'
import { PageContainer } from '@/components/layout'
import {
  Badge,
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from '@/components/ui'
import { ApiKeyManager } from '@/components/api-keys'
import { MyConnectedAppsCard } from '@/components/connected-apps'
import { myApiKeysQuery, myConnectedAppsQuery } from '@/query'

export const Route = createFileRoute('/profile/api-keys')({
  component: MyApiKeysPage,
  loader: ({ context: { queryClient } }) =>
    Promise.all([
      queryClient.ensureQueryData(myApiKeysQuery()),
      queryClient.ensureQueryData(myConnectedAppsQuery()),
    ]),
})

/**
 * Self-service key management.
 *
 * Every read and write here is scoped server-side to the signed-in user, so
 * this page needs no permission beyond being authenticated — which is the
 * point: issuing a key for your own integrations should not require an admin.
 */
function MyApiKeysPage() {
  const { t } = useTranslation(profile_i18n_namespace)
  const { data, isPending, error } = useQuery(myApiKeysQuery())

  const keys = data?.apiKeys ?? []
  const activeCount = keys.filter((k) => k.status === 'active').length

  return (
    <PageContainer maxWidth="wide">
      <div>
        <Link
          to="/profile"
          className="inline-flex items-center gap-1 text-sm text-fg-secondary hover:underline"
        >
          <ArrowLeft className="w-4 h-4" />
          {t('backToProfile')}
        </Link>
        <div className="flex items-center gap-3 mt-3">
          <KeyRound className="w-5 h-5 text-fg-secondary" />
          <div>
            <h1 className="text-xl font-semibold text-fg">{t('apiKeys')}</h1>
            <p className="text-sm text-fg-muted mt-0.5">
              {t('apiKeysSubtitle')}
            </p>
          </div>
        </div>
      </div>

      <Card>
        <CardHeader>
          <div className="flex items-center gap-2">
            <CardTitle>{t('yourKeys')}</CardTitle>
            <Badge variant="secondary">
              {t('activeCount', { count: activeCount })}
            </Badge>
          </div>
          <CardDescription>
            {t('keysScopeDescription')}
          </CardDescription>
        </CardHeader>
        <CardContent>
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
              keys={data.apiKeys}
              scopableRoles={data.scopableRoles}
              basePath="/api/v1/auth/api-keys"
              scope="self"
            />
          )}
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>{t('usingAKey')}</CardTitle>
          <CardDescription>
            {t('usingAKeyDescription')}
          </CardDescription>
        </CardHeader>
        <CardContent>
          <pre className="p-3 bg-surface-muted rounded text-xs overflow-x-auto">
            {`curl -H "Authorization: Bearer csc_..." \\
  ${typeof window === 'undefined' ? '' : window.location.origin}/api/v1/programs`}
          </pre>
          <p className="text-xs text-fg-muted mt-3">
            {t('mcpHint')}
          </p>
        </CardContent>
      </Card>

      <MyConnectedAppsCard />
    </PageContainer>
  )
}
