// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Cascadia PLM LLC

import { CheckCircle, Cloud, Key, Lock } from 'lucide-react'
import { useTranslation } from 'react-i18next'
import { objectStoreConfig_i18n_namespace } from './ObjectStoreConfig.i18n'
import type { TFunction } from 'i18next'
import type { VaultConfigInfo } from '@cascadia/commons/vault/types'
import { Badge, Input, Label } from '@/components/ui'

interface ConfigField {
  label: string
  value: string | undefined
  /** The environment variable it comes from; null when it is the default. */
  envVar: string | null
}

/**
 * What the admin page shows for each object store: its fields, and what the
 * credentials line says with and without explicit credentials.
 */
function describeStore(
  config: VaultConfigInfo,
  t: TFunction<typeof objectStoreConfig_i18n_namespace>,
) {
  if (config.type === 'azure') {
    return {
      title: t('azureTitle'),
      fields: [
        {
          label: t('container'),
          value: config.container ?? '',
          envVar: 'AZURE_STORAGE_CONTAINER',
        },
        {
          label: t('storageAccount'),
          value: config.account,
          envVar: config.hasCredentials
            ? 'AZURE_STORAGE_CONNECTION_STRING'
            : 'AZURE_STORAGE_ACCOUNT',
        },
        {
          label: t('keyPrefix'),
          value: config.keyPrefix,
          envVar: 'AZURE_STORAGE_KEY_PREFIX',
        },
        {
          label: t('customEndpoint'),
          value: config.endpoint,
          envVar: 'AZURE_STORAGE_ENDPOINT',
        },
      ] satisfies Array<ConfigField>,
      explicitCredentials: t('configuredConnectionString'),
      ambientCredentials: t('ambientCredentialsAzure'),
    }
  }

  return {
    title: t('s3Title'),
    fields: [
      { label: t('bucket'), value: config.bucket ?? '', envVar: 'S3_BUCKET' },
      {
        label: t('region'),
        value: config.region || 'us-east-1',
        envVar: config.envVars.S3_REGION ? 'S3_REGION' : null,
      },
      {
        label: t('keyPrefix'),
        value: config.keyPrefix,
        envVar: 'S3_KEY_PREFIX',
      },
      {
        label: t('customEndpoint'),
        value: config.endpoint,
        envVar: 'S3_ENDPOINT',
      },
    ] satisfies Array<ConfigField>,
    explicitCredentials: t('configuredExplicitKeys'),
    ambientCredentials: t('ambientCredentialsS3'),
  }
}

/**
 * The effective configuration of a vault kept in an object store. Read-only:
 * every value comes from the environment of the server.
 */
export function ObjectStoreConfig({ config }: { config: VaultConfigInfo }) {
  const { t } = useTranslation(objectStoreConfig_i18n_namespace)
  if (config.type === 'local') return null

  const store = describeStore(config, t)

  return (
    <div className="space-y-4 border-l-2 border-border-strong pl-4">
      <h4 className="text-sm font-medium text-fg-secondary flex items-center gap-2">
        <Cloud className="w-4 h-4" />
        {store.title}
      </h4>

      {store.fields.map(({ label, value, envVar }) =>
        value === undefined ? null : (
          <div key={label} className="space-y-1">
            <Label className="text-sm flex items-center gap-2">
              {label}
              {envVar && <Lock className="w-3 h-3 text-warning-fg" />}
            </Label>
            <Input value={value} disabled className="bg-surface-muted" />
            <p className="text-xs text-fg-muted">
              {envVar
                ? t('fromEnvironmentVariable', { envVar })
                : t('defaultValue')}
            </p>
          </div>
        ),
      )}

      {/* Credentials Status */}
      <div className="space-y-1">
        <Label className="text-sm flex items-center gap-2">
          <Key className="w-3.5 h-3.5" />
          {t('credentials')}
        </Label>
        <div className="flex items-center gap-2">
          {config.hasCredentials ? (
            <Badge variant="secondary" className="gap-1.5 text-success-fg">
              <CheckCircle className="w-3 h-3" />
              {store.explicitCredentials}
            </Badge>
          ) : (
            <Badge variant="outline" className="gap-1.5">
              <CheckCircle className="w-3 h-3" />
              {store.ambientCredentials}
            </Badge>
          )}
        </div>
      </div>
    </div>
  )
}
