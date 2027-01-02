// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Cascadia PLM LLC

import { Link, createFileRoute } from '@tanstack/react-router'
import { useQuery } from '@tanstack/react-query'
import { useState } from 'react'
import { useTranslation } from 'react-i18next'
import {
  AlertCircle,
  CheckCircle,
  Cog,
  Edit,
  Package,
  RefreshCw,
  Settings,
} from 'lucide-react'
import { adminItemTypes_i18n_namespace } from './index.i18n'
import { getItemTypeDescription, getItemTypeLabel } from '@/items/item-type-ui'
import { PageContainer } from '@/components/layout'
import {
  Badge,
  Button,
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from '@/components/ui'
import { itemTypeConfigListQuery, useInvalidateResources } from '@/query'
import { apiFetch } from '@/api/client'
import { common_i18n_namespace } from '@/i18n/common.i18n'

export const Route = createFileRoute('/admin/item-types/')({
  component: ItemTypesConfigPage,
  loader: ({ context: { queryClient } }) =>
    queryClient.ensureQueryData(itemTypeConfigListQuery()),
})

function ItemTypesConfigPage() {
  const { t } = useTranslation(adminItemTypes_i18n_namespace)
  const { t: tc } = useTranslation(common_i18n_namespace)
  const invalidate = useInvalidateResources()
  const {
    data: configs = [],
    isPending,
    error: loadError,
  } = useQuery(itemTypeConfigListQuery())
  const [error, setError] = useState<string | null>(null)
  const [reloading, setReloading] = useState(false)
  const [successMessage, setSuccessMessage] = useState<string | null>(null)

  const handleReloadConfigs = async () => {
    setReloading(true)
    setError(null)
    setSuccessMessage(null)

    try {
      await apiFetch('/api/v1/admin/reload-config', { method: 'POST' })

      await invalidate('admin')
      setSuccessMessage(t('reloadedSuccessfully'))
      setTimeout(() => setSuccessMessage(null), 5000)
    } catch (err) {
      setError(err instanceof Error ? err.message : tc('errorOccurred'))
    } finally {
      setReloading(false)
    }
  }

  if (isPending) {
    return (
      <PageContainer>
        <p className="text-fg-secondary">{t('loadingConfigurations')}</p>
      </PageContainer>
    )
  }

  const errorMessage = error ?? loadError?.message ?? null

  return (
    <PageContainer>
      {/* Header */}
      <div className="flex items-center justify-between">
        <div className="flex items-center gap-3">
          <Settings className="w-5 h-5 text-fg-secondary" />
          <div>
            <h1 className="text-xl font-semibold text-fg">{t('title')}</h1>
            <p className="text-sm text-fg-muted mt-0.5">{t('subtitle')}</p>
          </div>
        </div>
        <div className="flex items-center gap-3">
          <Badge variant="secondary">
            {t('typeCount', { count: configs.length })}
          </Badge>
          <Button
            variant="outline"
            onClick={handleReloadConfigs}
            disabled={reloading}
          >
            <RefreshCw
              className={`w-4 h-4 mr-2 ${reloading ? 'animate-spin' : ''}`}
            />
            {reloading ? t('reloading') : t('reloadAll')}
          </Button>
        </div>
      </div>

      {/* Error message */}
      {errorMessage && (
        <div className="bg-danger-soft border border-danger-border text-danger-fg px-4 py-3 rounded">
          <div className="flex items-center gap-2">
            <AlertCircle className="w-4 h-4" />
            {errorMessage}
          </div>
        </div>
      )}

      {/* Success message */}
      {successMessage && (
        <div className="bg-success-soft border border-success-border text-success-fg px-4 py-3 rounded">
          <div className="flex items-center gap-2">
            <CheckCircle className="w-4 h-4" />
            {successMessage}
          </div>
        </div>
      )}

      {/* Info card */}
      <Card className="bg-accent-soft border-accent">
        <CardContent className="pt-6">
          <div className="flex items-start gap-3">
            <Cog className="w-5 h-5 text-accent-fg mt-0.5" />
            <div className="space-y-2 text-sm">
              <p className="text-accent-fg">
                <strong>{t('codeFirstLabel')}</strong>{' '}
                {t('codeFirstDescription')}
              </p>
              <p className="text-accent-fg">
                {t('accessByRolePrefix')}{' '}
                <Link to="/admin/roles" className="underline">
                  {tc('roles')}
                </Link>
                .
              </p>
            </div>
          </div>
        </CardContent>
      </Card>

      {/* Item type cards */}
      <div className="grid gap-6 md:grid-cols-2">
        {configs.map((config) => (
          <Card key={config.itemType}>
            <CardHeader>
              <div className="flex items-start justify-between">
                <div className="flex items-center gap-2">
                  <Package className="w-5 h-5 text-fg-secondary" />
                  <div>
                    <CardTitle>{getItemTypeLabel(config.itemType)}</CardTitle>
                    <CardDescription>
                      {getItemTypeDescription(config.itemType)}
                    </CardDescription>
                    <p className="text-xs text-fg-subtle">
                      {tc('type')}:{' '}
                      <code className="text-xs">{config.itemType}</code>
                    </p>
                  </div>
                </div>
                <Link
                  to="/admin/item-types/$itemType"
                  params={{ itemType: config.itemType }}
                >
                  <Button variant="outline" size="sm">
                    <Edit className="w-4 h-4 mr-2" />
                    {t('configure')}
                  </Button>
                </Link>
              </div>
            </CardHeader>
            <CardContent className="space-y-4">
              {/* Status badges */}
              <div className="flex gap-2">
                <Badge variant="secondary">{t('codeDefinition')}</Badge>
                {config.hasRuntimeConfig && (
                  <Badge
                    variant="plain"
                    className="bg-success-soft text-success-fg"
                  >
                    {t('runtimeOverride')}
                    {config.runtimeConfig &&
                      ` (v${config.runtimeConfig.version})`}
                  </Badge>
                )}
              </div>

              {/* Relationships */}
              <div>
                <h4 className="text-sm font-semibold text-fg-secondary mb-2">
                  {t('relationshipsCount', {
                    count: config.mergedConfig.relationships.length,
                  })}
                </h4>
                <p className="text-sm text-fg-secondary">
                  {config.mergedConfig.relationships
                    .map((rel) => rel.label)
                    .join(', ') || t('noneDefined')}
                </p>
              </div>
            </CardContent>
          </Card>
        ))}
      </div>

      {configs.length === 0 && (
        <Card className="text-center py-12">
          <CardContent>
            <Package className="w-12 h-12 mx-auto text-fg-subtle mb-4" />
            <h3 className="text-lg font-semibold text-fg-secondary">
              {t('noItemTypesFound')}
            </h3>
            <p className="text-fg-muted mt-2">{t('noItemTypesDescription')}</p>
          </CardContent>
        </Card>
      )}
    </PageContainer>
  )
}
