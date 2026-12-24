// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Cascadia PLM LLC

import { useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { AlertCircle, CheckCircle, Clock, RotateCcw, Save } from 'lucide-react'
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

/**
 * Instance-wide expiration policy editor.
 *
 * Governs issuance only. A shorter policy does not retroactively clip keys
 * already in the field — those have to be revoked deliberately, which the key
 * list above supports.
 */
export function ApiKeyPolicyCard() {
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
      setErrorMessage(
        err instanceof ApiError ? err.message : 'Failed to save policy',
      )
      setStatus('error')
    } finally {
      setSaving(false)
    }
  }

  if (isPending || !policy) {
    return (
      <Card>
        <CardHeader>
          <CardTitle>Expiration policy</CardTitle>
        </CardHeader>
        <CardContent>
          <p className="text-sm text-fg-muted">Loading policy…</p>
        </CardContent>
      </Card>
    )
  }

  return (
    <Card>
      <CardHeader>
        <div className="flex items-center gap-2">
          <Clock className="w-5 h-5 text-fg-secondary" />
          <CardTitle>Expiration policy</CardTitle>
        </div>
        <CardDescription>
          Applied when a key is issued. Changing it never shortens a key already
          in the field — revoke those explicitly.
        </CardDescription>
      </CardHeader>
      <CardContent className="space-y-4">
        <div className="grid gap-4 md:grid-cols-2">
          <div className="space-y-2">
            <Label htmlFor="default-days">Default lifetime (days)</Label>
            <Input
              id="default-days"
              type="number"
              min={1}
              placeholder="No default"
              value={policy.defaultExpirationDays ?? ''}
              onChange={(e) =>
                update({
                  defaultExpirationDays:
                    e.target.value === '' ? null : Number(e.target.value),
                })
              }
            />
            <p className="text-xs text-fg-muted">
              Used when a key is created without an explicit expiry. Blank means
              no default.
            </p>
          </div>

          <div className="space-y-2">
            <Label htmlFor="max-days">Maximum lifetime (days)</Label>
            <Input
              id="max-days"
              type="number"
              min={1}
              placeholder="No ceiling"
              value={policy.maxExpirationDays ?? ''}
              onChange={(e) =>
                update({
                  maxExpirationDays:
                    e.target.value === '' ? null : Number(e.target.value),
                })
              }
            />
            <p className="text-xs text-fg-muted">
              Requests beyond this are rejected, not silently clamped. Also how
              long a connected app may go before its owner must sign in again.
              Blank means no ceiling.
            </p>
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
            <Label htmlFor="require-expiration">Require an expiry</Label>
            <p className="text-xs text-fg-muted">
              Reject key creation that would produce a key that never expires.
            </p>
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
            Policy saved.
          </div>
        )}

        <div className="flex items-center gap-2">
          <Button onClick={handleSave} disabled={saving || draft === null}>
            <Save className="w-4 h-4 mr-2" />
            {saving ? 'Saving…' : 'Save policy'}
          </Button>
          {draft !== null && (
            <Button
              variant="outline"
              onClick={() => {
                setDraft(null)
                setStatus('idle')
              }}
            >
              Cancel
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
              Restore defaults
            </Button>
          )}
        </div>
      </CardContent>
    </Card>
  )
}
