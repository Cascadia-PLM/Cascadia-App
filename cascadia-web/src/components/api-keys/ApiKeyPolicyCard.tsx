// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Cascadia PLM LLC

import { useState } from 'react'
import { useTranslation } from 'react-i18next'
import { useQuery } from '@tanstack/react-query'
import { AlertCircle, CheckCircle, Clock, RotateCcw, Save } from 'lucide-react'
import { apiKeyPolicyCard_i18n_namespace } from './ApiKeyPolicyCard.i18n'
import type { ApiKeyPolicy } from '@cascadia/commons/auth/api-key-policy-types'
import {
  Button,
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
  Input,
  Label,
  Switch,
} from '@/components/ui'
import { apiKeyPolicyQuery, useInvalidateResources } from '@/query'
import { ApiError, apiFetch } from '@/api/client'
import { common_i18n_namespace } from '@/i18n/common.i18n'

/**
 * Instance-wide expiration policy editor.
 *
 * Governs issuance only. A shorter policy does not retroactively clip keys
 * already in the field — those have to be revoked deliberately, which the key
 * list above supports.
 */
export function ApiKeyPolicyCard() {
  const { t } = useTranslation(apiKeyPolicyCard_i18n_namespace)
  const { t: tc } = useTranslation(common_i18n_namespace)
  const invalidate = useInvalidateResources()
  const { data, isPending } = useQuery(apiKeyPolicyQuery())

  const [draft, setDraft] = useState<ApiKeyPolicy | null>(null)
  const [saving, setSaving] = useState(false)
  const [status, setStatus] = useState<'idle' | 'success' | 'error'>('idle')
  const [errorMessage, setErrorMessage] = useState('')

  // The server answer stays authoritative until the admin edits something.
  const policy = draft ?? data?.policy ?? null
  const defaults = data?.defaults ?? null

  const update = (patch: Partial<ApiKeyPolicy>) => {
    if (!policy) return
    setDraft({ ...policy, ...patch })
    setStatus('idle')
  }

  const handleSave = async () => {
    if (!policy) return
    setSaving(true)
    setStatus('idle')
    try {
      await apiFetch('/api/v1/admin/api-key-policy', {
        method: 'PUT',
        body: JSON.stringify(policy),
      })
      await invalidate('admin')
      setDraft(null)
      setStatus('success')
    } catch (err) {
      setErrorMessage(err instanceof ApiError ? err.message : t('failedToSave'))
      setStatus('error')
    } finally {
      setSaving(false)
    }
  }

  if (isPending || !policy) {
    return (
      <Card>
        <CardHeader>
          <CardTitle>{t('expirationPolicy')}</CardTitle>
        </CardHeader>
        <CardContent>
          <p className="text-sm text-fg-muted">{t('loadingPolicy')}</p>
        </CardContent>
      </Card>
    )
  }

  return (
    <Card>
      <CardHeader>
        <div className="flex items-center gap-2">
          <Clock className="w-5 h-5 text-fg-secondary" />
          <CardTitle>{t('expirationPolicy')}</CardTitle>
        </div>
        <CardDescription>{t('policyDescription')}</CardDescription>
      </CardHeader>
      <CardContent className="space-y-4">
        <div className="grid gap-4 md:grid-cols-2">
          <div className="space-y-2">
            <Label htmlFor="default-days">{t('defaultLifetime')}</Label>
            <Input
              id="default-days"
              type="number"
              min={1}
              placeholder={t('noDefault')}
              value={policy.defaultExpirationDays ?? ''}
              onChange={(e) =>
                update({
                  defaultExpirationDays:
                    e.target.value === '' ? null : Number(e.target.value),
                })
              }
            />
            <p className="text-xs text-fg-muted">{t('defaultLifetimeHelp')}</p>
          </div>

          <div className="space-y-2">
            <Label htmlFor="max-days">{t('maxLifetime')}</Label>
            <Input
              id="max-days"
              type="number"
              min={1}
              placeholder={t('noCeiling')}
              value={policy.maxExpirationDays ?? ''}
              onChange={(e) =>
                update({
                  maxExpirationDays:
                    e.target.value === '' ? null : Number(e.target.value),
                })
              }
            />
            <p className="text-xs text-fg-muted">{t('maxLifetimeHelp')}</p>
          </div>
        </div>

        <div className="flex items-start gap-3 pt-2">
          <Switch
            id="require-expiration"
            checked={policy.requireExpiration}
            onCheckedChange={(checked) =>
              update({ requireExpiration: checked })
            }
          />
          <div>
            <Label htmlFor="require-expiration">{t('requireExpiry')}</Label>
            <p className="text-xs text-fg-muted">{t('requireExpiryHelp')}</p>
          </div>
        </div>

        {status === 'error' && (
          <div className="flex items-center gap-2 text-sm text-danger-fg">
            <AlertCircle className="w-4 h-4" />
            {errorMessage}
          </div>
        )}
        {status === 'success' && (
          <div className="flex items-center gap-2 text-sm text-success-fg">
            <CheckCircle className="w-4 h-4" />
            {t('policySaved')}
          </div>
        )}

        <div className="flex items-center gap-2">
          <Button onClick={handleSave} disabled={saving || draft === null}>
            <Save className="w-4 h-4 mr-2" />
            {saving ? tc('saving') : t('savePolicy')}
          </Button>
          {draft !== null && (
            <Button
              variant="outline"
              onClick={() => {
                setDraft(null)
                setStatus('idle')
              }}
            >
              {tc('cancel')}
            </Button>
          )}
          {defaults && (
            <Button
              variant="ghost"
              onClick={() => {
                setDraft(defaults)
                setStatus('idle')
              }}
            >
              <RotateCcw className="w-4 h-4 mr-2" />
              {t('restoreDefaults')}
            </Button>
          )}
        </div>
      </CardContent>
    </Card>
  )
}
