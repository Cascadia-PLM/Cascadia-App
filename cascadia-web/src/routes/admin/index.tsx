// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Cascadia PLM LLC

import { Link, createFileRoute } from '@tanstack/react-router'
import { useQuery } from '@tanstack/react-query'
import {
  AlertCircle,
  CheckCircle,
  Cloud,
  FolderOpen,
  HardDrive,
  KeyRound,
  Loader2,
  Lock,
  Package,
  PlayCircle,
  Save,
  Settings,
  Users,
} from 'lucide-react'
import { useState } from 'react'
import { useTranslation } from 'react-i18next'
import { SettingKeys } from '@cascadia/commons/config/SettingKeys'
import { APP_VERSION } from '@cascadia/commons/version'
import { adminIndex_i18n_namespace } from './index.i18n'
import { PageContainer } from '@/components/layout'
import { ObjectStoreConfig } from '@/components/vault/ObjectStoreConfig'
import { Slot } from '@/ui/slot-registry'
import {
  Badge,
  Button,
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
  Input,
  Label,
} from '@/components/ui'
import { useInvalidateResources, vaultConfigQuery } from '@/query'
import { apiFetch } from '@/api/client'
import { common_i18n_namespace } from '@/i18n/common.i18n'

export const Route = createFileRoute('/admin/')({
  component: AdminPage,
  loader: ({ context: { queryClient } }) =>
    queryClient.ensureQueryData(vaultConfigQuery()),
})

function AdminPage() {
  const { t } = useTranslation(adminIndex_i18n_namespace)
  const { t: tc } = useTranslation(common_i18n_namespace)
  const invalidate = useInvalidateResources()
  const { data: vaultConfig, isPending: loading } = useQuery(vaultConfigQuery())
  // `null` means untouched, so the field tracks the server until it is edited
  const [draftVaultLocation, setDraftVaultLocation] = useState<string | null>(
    null,
  )
  const [saving, setSaving] = useState(false)
  const [saveStatus, setSaveStatus] = useState<'idle' | 'success' | 'error'>(
    'idle',
  )
  const [errorMessage, setErrorMessage] = useState('')

  const isLocal = vaultConfig?.type === 'local'
  const effectiveVaultLocation = isLocal ? (vaultConfig.rootPath ?? '') : ''
  const savedVaultLocation = isLocal
    ? (vaultConfig.dbSettings.vaultRoot ?? '')
    : ''
  const vaultLocation = draftVaultLocation ?? effectiveVaultLocation

  const handleSave = async () => {
    if (!vaultLocation.trim()) return

    try {
      setSaving(true)
      setSaveStatus('idle')
      setErrorMessage('')

      await apiFetch('/api/v1/admin/settings', {
        method: 'POST',
        body: JSON.stringify({
          key: SettingKeys.VAULT_ROOT,
          value: vaultLocation.trim(),
          description: 'Root path for vault file storage',
        }),
      })

      setDraftVaultLocation(null)
      setSaveStatus('success')
      await invalidate('admin')
      setTimeout(() => setSaveStatus('idle'), 3000)
    } catch (error) {
      console.error('Error saving settings:', error)
      setSaveStatus('error')
      setErrorMessage((error as Error).message)
    } finally {
      setSaving(false)
    }
  }

  // For local storage, check if the vault root is locked by env var
  const isVaultRootLocked = isLocal && vaultConfig.envVars.VAULT_ROOT

  const hasChanges =
    isLocal && !isVaultRootLocked && vaultLocation.trim() !== savedVaultLocation

  // Helper to get source description
  const getSourceDescription = (
    source: 'env' | 'db' | 'default' | undefined,
    envVarName?: string,
  ) => {
    switch (source) {
      case 'env':
        return envVarName
          ? t('fromEnvWithName', { name: envVarName })
          : t('fromEnv')
      case 'db':
        return t('databaseOverride')
      case 'default':
        return t('defaultValue')
      default:
        return ''
    }
  }

  return (
    <PageContainer>
      {/* Header */}
      <div className="flex items-center gap-3">
        <Settings className="w-5 h-5 text-fg-secondary" />
        <div>
          <h1 className="text-xl font-semibold text-fg">{t('adminTitle')}</h1>
          <p className="text-sm text-fg-muted mt-0.5">{t('adminSubtitle')}</p>
        </div>
      </div>

      {/* Vault Settings Card */}
      <Card>
        <CardHeader>
          <div className="flex items-center gap-2">
            <FolderOpen className="w-5 h-5 text-fg-secondary" />
            <CardTitle>{t('vaultConfigTitle')}</CardTitle>
          </div>
          <CardDescription>{t('vaultConfigDescription')}</CardDescription>
        </CardHeader>
        <CardContent>
          {loading ? (
            <div className="flex items-center gap-2 text-fg-secondary">
              <Loader2 className="w-4 h-4 animate-spin" />
              {t('loadingConfig')}
            </div>
          ) : vaultConfig ? (
            <div className="space-y-6">
              {/* Storage Type */}
              <div className="space-y-2">
                <Label className="flex items-center gap-2">
                  {t('storageType')}
                  {vaultConfig.sources.type === 'env' && (
                    <Lock className="w-3.5 h-3.5 text-warning-fg" />
                  )}
                </Label>
                <div className="flex items-center gap-2">
                  {vaultConfig.type !== 'local' ? (
                    <Badge variant="secondary" className="gap-1.5">
                      <Cloud className="w-3.5 h-3.5" />
                      {vaultConfig.type === 's3'
                        ? t('s3Storage')
                        : t('azureStorage')}
                    </Badge>
                  ) : (
                    <Badge variant="outline" className="gap-1.5">
                      <HardDrive className="w-3.5 h-3.5" />
                      {t('localFilesystem')}
                    </Badge>
                  )}
                </div>
                <p className="text-xs text-fg-muted">
                  {getSourceDescription(vaultConfig.sources.type, 'VAULT_TYPE')}
                </p>
              </div>

              {/* S3 or Azure configuration, set by environment variables */}
              <ObjectStoreConfig config={vaultConfig} />

              {/* Local Storage Configuration */}
              {vaultConfig.type === 'local' && (
                <div className="space-y-4 border-l-2 border-border-strong pl-4">
                  <h4 className="text-sm font-medium text-fg-secondary flex items-center gap-2">
                    <HardDrive className="w-4 h-4" />
                    {t('localStorage')}
                  </h4>

                  <div className="space-y-2">
                    <Label
                      htmlFor="vaultLocation"
                      className="flex items-center gap-2"
                    >
                      {t('vaultLocation')}
                      {isVaultRootLocked && (
                        <Lock className="w-3 h-3 text-warning-fg" />
                      )}
                    </Label>
                    <div className="flex gap-2">
                      <Input
                        id="vaultLocation"
                        type="text"
                        placeholder="C:\CascadiaVault or /var/cascadia/vault"
                        value={vaultLocation}
                        onChange={(e) => setDraftVaultLocation(e.target.value)}
                        disabled={isVaultRootLocked}
                        className={
                          isVaultRootLocked
                            ? 'flex-1 bg-surface-muted'
                            : 'flex-1'
                        }
                      />
                      <Button
                        variant="outline"
                        size="icon"
                        title={t('browse')}
                        disabled
                      >
                        <FolderOpen className="w-4 h-4" />
                      </Button>
                    </div>
                    <p className="text-xs text-fg-muted">
                      {getSourceDescription(
                        vaultConfig.sources.rootPath,
                        'VAULT_ROOT',
                      )}
                    </p>
                    {!isVaultRootLocked && (
                      <p className="text-sm text-fg-secondary">
                        {t('vaultLocationHelp')}
                      </p>
                    )}
                  </div>

                  {/* Save button for local storage when editable */}
                  {!isVaultRootLocked && (
                    <div className="flex items-center gap-2 pt-2">
                      <Button
                        onClick={handleSave}
                        disabled={
                          !vaultLocation.trim() || saving || !hasChanges
                        }
                      >
                        {saving ? (
                          <Loader2 className="w-4 h-4 mr-2 animate-spin" />
                        ) : (
                          <Save className="w-4 h-4 mr-2" />
                        )}
                        {saving ? tc('saving') : t('saveConfiguration')}
                      </Button>
                      {saveStatus === 'success' && (
                        <span className="flex items-center gap-1 text-sm text-success-fg">
                          <CheckCircle className="w-4 h-4" />
                          {t('settingsSaved')}
                        </span>
                      )}
                      {saveStatus === 'error' && (
                        <span className="flex items-center gap-1 text-sm text-danger-fg">
                          <AlertCircle className="w-4 h-4" />
                          {errorMessage || t('failedToSave')}
                        </span>
                      )}
                    </div>
                  )}
                </div>
              )}
            </div>
          ) : (
            <div className="text-fg-secondary">
              {t('failedLoadVaultConfig')}
            </div>
          )}
        </CardContent>
      </Card>

      {/* Item Type Configuration */}
      <Card>
        <CardHeader>
          <div className="flex items-center gap-2">
            <Package className="w-5 h-5 text-fg-secondary" />
            <CardTitle>{t('itemTypeConfigTitle')}</CardTitle>
          </div>
          <CardDescription>{t('itemTypeConfigDescription')}</CardDescription>
        </CardHeader>
        <CardContent>
          <div className="space-y-4">
            <p className="text-sm text-fg-secondary">
              {t('itemTypeConfigBody')}
            </p>
            <Link to="/admin/item-types">
              <Button>
                <Settings className="w-4 h-4 mr-2" />
                {t('configureItemTypes')}
              </Button>
            </Link>
          </div>
        </CardContent>
      </Card>

      {/* User Management */}
      <Card>
        <CardHeader>
          <div className="flex items-center gap-2">
            <Users className="w-5 h-5 text-fg-secondary" />
            <CardTitle>{t('userManagementTitle')}</CardTitle>
          </div>
          <CardDescription>{t('userManagementDescription')}</CardDescription>
        </CardHeader>
        <CardContent>
          <div className="space-y-4">
            <p className="text-sm text-fg-secondary">
              {t('userManagementBody')}
            </p>
            <Link to="/admin/users">
              <Button>
                <Users className="w-4 h-4 mr-2" />
                {t('manageUsers')}
              </Button>
            </Link>
          </div>
        </CardContent>
      </Card>

      {/* API Keys */}
      <Card>
        <CardHeader>
          <div className="flex items-center gap-2">
            <KeyRound className="w-5 h-5 text-fg-secondary" />
            <CardTitle>{t('apiKeysTitle')}</CardTitle>
          </div>
          <CardDescription>{t('apiKeysDescription')}</CardDescription>
        </CardHeader>
        <CardContent>
          <div className="space-y-4">
            <p className="text-sm text-fg-secondary">{t('apiKeysBody')}</p>
            <Link to="/admin/api-keys">
              <Button>
                <KeyRound className="w-4 h-4 mr-2" />
                {t('manageApiKeys')}
              </Button>
            </Link>
          </div>
        </CardContent>
      </Card>

      {/* Component Catalog */}
      <Card>
        <CardHeader>
          <div className="flex items-center gap-2">
            <Package className="w-5 h-5 text-fg-secondary" />
            <CardTitle>{t('componentCatalogTitle')}</CardTitle>
          </div>
          <CardDescription>{t('componentCatalogDescription')}</CardDescription>
        </CardHeader>
        <CardContent>
          <div className="space-y-4">
            <p className="text-sm text-fg-secondary">
              {t('componentCatalogBody')}
            </p>
            <Link to="/admin/component-catalog">
              <Button>
                <Package className="w-4 h-4 mr-2" />
                {t('manageCatalog')}
              </Button>
            </Link>
          </div>
        </CardContent>
      </Card>

      {/* First-time setup wizard */}
      <Card>
        <CardHeader>
          <div className="flex items-center gap-2">
            <PlayCircle className="w-5 h-5 text-fg-secondary" />
            <CardTitle>{t('setupWizardTitle')}</CardTitle>
          </div>
          <CardDescription>{t('setupWizardDescription')}</CardDescription>
        </CardHeader>
        <CardContent>
          <div className="space-y-4">
            <p className="text-sm text-fg-secondary">{t('setupWizardBody')}</p>
            <Link to="/setup">
              <Button>
                <PlayCircle className="w-4 h-4 mr-2" />
                {t('runSetupWizard')}
              </Button>
            </Link>
          </div>
        </CardContent>
      </Card>

      {/* Sections contributed by optional packages */}
      <Slot name="admin-settings-sections" props={{}} />

      {/* System */}
      <Card>
        <CardHeader>
          <CardTitle>{t('systemTitle')}</CardTitle>
          <CardDescription>{t('systemDescription')}</CardDescription>
        </CardHeader>
        <CardContent>
          <div className="flex items-center justify-between">
            <div>
              <p className="text-sm font-medium text-fg-secondary">
                {tc('version')}
              </p>
              <p className="text-sm text-fg-secondary">
                {t('versionReported')} <code>GET /api/v1/health</code>
              </p>
            </div>
            <Badge variant="outline">{APP_VERSION}</Badge>
          </div>
        </CardContent>
      </Card>
    </PageContainer>
  )
}
