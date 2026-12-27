// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Cascadia PLM LLC

import { useEffect, useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { CheckCircle, Loader2, Plus, UserPlus, Users } from 'lucide-react'
import { useTranslation } from 'react-i18next'
import { setup_i18n_namespace } from '../setup.i18n'
import { common_i18n_namespace } from '@/i18n/common.i18n'
import { roleListQuery } from '@/query'
import {
  Badge,
  Button,
  Card,
  CardContent,
  Input,
  Label,
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui'

interface UserDraft {
  email: string
  name: string
  password: string
  roleId: string
}

interface CreatedUser {
  id: string
  email: string
  name: string
  roleName: string
}

const EMPTY_DRAFT: UserDraft = {
  email: '',
  name: '',
  password: '',
  roleId: '',
}

interface UsersStepProps {
  onCompleted: () => void
}

export function UsersStep({ onCompleted }: UsersStepProps) {
  const { t } = useTranslation(setup_i18n_namespace)
  const { t: tc } = useTranslation(common_i18n_namespace)
  const [draft, setDraft] = useState<UserDraft>(EMPTY_DRAFT)
  const [creating, setCreating] = useState(false)
  const [created, setCreated] = useState<Array<CreatedUser>>([])
  const [error, setError] = useState('')

  const { data: roles = [] } = useQuery(roleListQuery())

  // Pre-select a sensible role once the list arrives, without overriding a
  // choice the user has already made.
  useEffect(() => {
    if (roles.length === 0 || draft.roleId) return
    const defaultRole = roles.find((r) => r.name === 'User') ?? roles[0]
    if (defaultRole) {
      setDraft((d) => ({ ...d, roleId: defaultRole.id }))
    }
  }, [roles, draft.roleId])

  const handleAdd = async () => {
    if (!draft.email.trim() || !draft.name.trim() || !draft.password) {
      setError(t('emailRequired'))
      return
    }
    if (draft.password.length < 8) {
      setError(t('passwordMinimum'))
      return
    }
    if (!draft.roleId) {
      setError(t('pickRole'))
      return
    }
    setCreating(true)
    setError('')
    try {
      const response = await fetch('/api/v1/users', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          email: draft.email.trim(),
          name: draft.name.trim(),
          password: draft.password,
        }),
      })
      if (!response.ok) {
        const json = await response.json().catch(() => ({}))
        throw new Error(json.error?.message ?? t('failedToCreateUser'))
      }
      const json = await response.json()
      const newUser = json.data?.user ?? json.data
      const userId = newUser.id

      // Assign the chosen role.
      const roleResponse = await fetch(`/api/v1/users/${userId}/roles`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ roleIds: [draft.roleId] }),
      })
      if (!roleResponse.ok) {
        // User created but role assignment failed — surface but don't block.
        const json2 = await roleResponse.json().catch(() => ({}))
        setError(
          t('roleAssignFailed', {
            email: newUser.email,
            message: json2.error?.message ?? t('unknownError'),
          }),
        )
      }

      const role = roles.find((r) => r.id === draft.roleId)
      setCreated((prev) => [
        ...prev,
        {
          id: userId,
          email: newUser.email ?? draft.email,
          name: newUser.name ?? draft.name,
          roleName: role?.name ?? 'User',
        },
      ])
      setDraft({ ...EMPTY_DRAFT, roleId: draft.roleId })
    } catch (err) {
      setError((err as Error).message)
    } finally {
      setCreating(false)
    }
  }

  const handleContinue = () => {
    onCompleted()
  }

  return (
    <div className="space-y-6">
      <div className="flex items-center gap-3">
        <Users className="w-6 h-6 text-fg-secondary" />
        <div>
          <h2 className="text-2xl font-semibold text-fg">{t('usersTitle')}</h2>
          <p className="text-sm text-fg-secondary">{t('usersDescription')}</p>
        </div>
      </div>

      <Card>
        <CardContent className="pt-6 space-y-4">
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <div className="space-y-2">
              <Label htmlFor="user-email">{tc('email')}</Label>
              <Input
                id="user-email"
                type="email"
                value={draft.email}
                onChange={(e) => setDraft({ ...draft, email: e.target.value })}
                placeholder={t('emailPlaceholder')}
              />
            </div>
            <div className="space-y-2">
              <Label htmlFor="user-name">{tc('name')}</Label>
              <Input
                id="user-name"
                value={draft.name}
                onChange={(e) => setDraft({ ...draft, name: e.target.value })}
                placeholder={t('namePlaceholder')}
              />
            </div>
            <div className="space-y-2">
              <Label htmlFor="user-password">{t('initialPasswordLabel')}</Label>
              <Input
                id="user-password"
                type="password"
                value={draft.password}
                onChange={(e) =>
                  setDraft({ ...draft, password: e.target.value })
                }
                placeholder={t('initialPasswordPlaceholder')}
              />
            </div>
            <div className="space-y-2">
              <Label htmlFor="user-role">{t('roleLabel')}</Label>
              <Select
                value={draft.roleId}
                onValueChange={(v) => setDraft({ ...draft, roleId: v })}
              >
                <SelectTrigger id="user-role">
                  <SelectValue placeholder={t('pickRolePlaceholder')} />
                </SelectTrigger>
                <SelectContent>
                  {roles.map((role) => (
                    <SelectItem key={role.id} value={role.id}>
                      {role.name}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
          </div>

          {error && <p className="text-sm text-danger-fg">{error}</p>}

          <div className="flex items-center gap-3">
            <Button onClick={handleAdd} disabled={creating} variant="outline">
              {creating ? (
                <Loader2 className="w-4 h-4 mr-2 animate-spin" />
              ) : (
                <Plus className="w-4 h-4 mr-2" />
              )}
              {t('addUser')}
            </Button>
            <Button onClick={handleContinue} disabled={creating}>
              <UserPlus className="w-4 h-4 mr-2" />
              {t('continue')}
            </Button>
          </div>
        </CardContent>
      </Card>

      {created.length > 0 && (
        <div className="space-y-2">
          <h3 className="text-sm font-medium text-fg-secondary">
            {t('addedThisSession')}
          </h3>
          <div className="space-y-1">
            {created.map((user) => (
              <div
                key={user.id}
                className="flex items-center gap-3 px-3 py-2 rounded border border-border"
              >
                <CheckCircle className="w-4 h-4 text-success-fg" />
                <span className="text-sm text-fg">{user.name}</span>
                <span className="text-sm text-fg-muted">{user.email}</span>
                <Badge variant="outline" className="ml-auto">
                  {user.roleName}
                </Badge>
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  )
}
