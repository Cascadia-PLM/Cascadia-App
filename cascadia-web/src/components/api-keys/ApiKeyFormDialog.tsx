// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Cascadia PLM LLC

import { useEffect, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { useQuery } from '@tanstack/react-query'
import { AlertCircle } from 'lucide-react'
import {
  ApiKeyScopeEditor,
  UNRESTRICTED_SCOPE,
  scopeStateFromKey,
  scopeStateToPayload,
} from './ApiKeyScopeEditor'
import { apiKeyFormDialog_i18n_namespace } from './ApiKeyFormDialog.i18n'
import type { ApiKeyRecord } from '@/query'
import type { ScopeState } from './ApiKeyScopeEditor'
import { Button, Input, Label } from '@/components/ui'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/Dialog'
import { apiKeyPolicyQuery } from '@/query'
import { ApiError, apiFetch } from '@/api/client'
import { common_i18n_namespace } from '@/i18n/common.i18n'

interface ApiKeyFormDialogProps {
  open: boolean
  /** Null creates a key; a record edits that key in place. */
  editing: ApiKeyRecord | null
  /** Roles the key's owner may grant. */
  scopableRoles: Array<string>
  /** Base path — '/api/v1/auth/api-keys' or '/api/v1/admin/api-keys'. */
  basePath: string
  onClose: () => void
  onCreated: (secret: string) => void
  onSaved: () => void
}

/**
 * Create and edit share one dialog because they configure the same thing.
 * The differences are narrow: create can set an expiry and returns a secret;
 * edit cannot change either, since an expiry change would silently extend a
 * credential past what the policy allowed at issuance.
 */
export function ApiKeyFormDialog({
  open,
  editing,
  scopableRoles,
  basePath,
  onClose,
  onCreated,
  onSaved,
}: ApiKeyFormDialogProps) {
  const { t } = useTranslation(apiKeyFormDialog_i18n_namespace)
  const { t: tc } = useTranslation(common_i18n_namespace)
  const { data: policyData } = useQuery(apiKeyPolicyQuery())
  const policy = policyData?.policy

  const [name, setName] = useState('')
  const [expiresInDays, setExpiresInDays] = useState('')
  const [scope, setScope] = useState<ScopeState>(UNRESTRICTED_SCOPE)
  const [saving, setSaving] = useState(false)
  const [errorMessage, setErrorMessage] = useState('')

  // Reload the form whenever it opens, so a previous edit never bleeds into
  // the next one.
  useEffect(() => {
    if (!open) return
    setName(editing?.name ?? '')
    setExpiresInDays('')
    setScope(editing ? scopeStateFromKey(editing) : UNRESTRICTED_SCOPE)
    setErrorMessage('')
  }, [open, editing])

  const handleSubmit = async () => {
    setSaving(true)
    setErrorMessage('')
    try {
      const scopePayload = scopeStateToPayload(scope)

      if (editing) {
        await apiFetch(`${basePath}/${editing.id}`, {
          method: 'PATCH',
          body: JSON.stringify({ name, ...scopePayload }),
        })
        onSaved()
        onClose()
      } else {
        const expiresAt =
          expiresInDays === ''
            ? undefined
            : new Date(
                Date.now() + Number(expiresInDays) * 24 * 60 * 60 * 1000,
              ).toISOString()

        const result = await apiFetch<{ data: { key: string } }>(basePath, {
          method: 'POST',
          body: JSON.stringify({ name, ...scopePayload, expiresAt }),
        })
        onSaved()
        onClose()
        onCreated(result.data.key)
      }
    } catch (err) {
      setErrorMessage(err instanceof ApiError ? err.message : t('failedSave'))
    } finally {
      setSaving(false)
    }
  }

  const effectiveLifetime =
    expiresInDays === ''
      ? (policy?.defaultExpirationDays ?? null)
      : Number(expiresInDays)

  const getExpiryHint = (
    lifetime: number | null,
    requireExpiration: boolean | undefined,
  ): string => {
    if (lifetime !== null) {
      return t('expiresInDaysValue', { days: String(lifetime) })
    }
    if (requireExpiration) {
      return t('expiryRequired')
    }
    return t('neverExpires')
  }

  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        if (!next) onClose()
      }}
    >
      <DialogContent className="max-w-2xl max-h-[85vh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle>
            {editing ? t('editTitle') : t('createTitle')}
          </DialogTitle>
          <DialogDescription>
            {editing ? t('editDescription') : t('createDescription')}
          </DialogDescription>
        </DialogHeader>

        <div className="space-y-5">
          <div className="space-y-2">
            <Label htmlFor="key-name">{tc('name')}</Label>
            <Input
              id="key-name"
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder={t('namePlaceholder')}
            />
          </div>

          {!editing && (
            <div className="space-y-2">
              <Label htmlFor="key-expiry">{t('expiresInDays')}</Label>
              <Input
                id="key-expiry"
                type="number"
                min={1}
                value={expiresInDays}
                onChange={(e) => setExpiresInDays(e.target.value)}
                placeholder={
                  policy?.defaultExpirationDays == null
                    ? t('policyDefault')
                    : t('policyDefaultValue', {
                        days: String(policy.defaultExpirationDays),
                      })
                }
              />
              <p className="text-xs text-fg-muted">
                {getExpiryHint(effectiveLifetime, policy?.requireExpiration)}
                {policy?.maxExpirationDays != null &&
                  ` ${t('maximumAllowed', {
                    days: String(policy.maxExpirationDays),
                  })}`}
              </p>
            </div>
          )}

          <div className="border-t border-border pt-4">
            <ApiKeyScopeEditor
              value={scope}
              onChange={setScope}
              scopableRoles={scopableRoles}
            />
          </div>

          {errorMessage && (
            <div className="flex items-center gap-2 text-sm text-danger-fg">
              <AlertCircle className="w-4 h-4" />
              {errorMessage}
            </div>
          )}
        </div>

        <DialogFooter>
          <Button variant="outline" onClick={onClose}>
            {tc('cancel')}
          </Button>
          <Button
            onClick={handleSubmit}
            disabled={saving || name.trim().length === 0}
          >
            {saving
              ? tc('saving')
              : editing
                ? tc('saveChanges')
                : t('createKey')}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
