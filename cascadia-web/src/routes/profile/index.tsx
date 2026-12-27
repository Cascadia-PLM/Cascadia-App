// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Cascadia PLM LLC
import { common_i18n_namespace } from '@/i18n/common.i18n'


import { Link, createFileRoute, redirect } from '@tanstack/react-router'
import { useState } from 'react'
import { useTranslation } from 'react-i18next'
import { KeyRound, LockKeyhole, Mail, User } from 'lucide-react'
import { profile_i18n_namespace } from './profile.i18n'
import type { FormEvent } from 'react'
import { PageContainer } from '@/components/layout'
import {
  Button,
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
  Input,
  Label,
} from '@/components/ui'
import { apiFetch } from '@/api/client'
import { authSessionQuery } from '@/query'

export const Route = createFileRoute('/profile/')({
  component: ProfilePage,
  beforeLoad: async ({ context }) => {
    // Read the session through the shared cache the root route already
    // primed, rather than firing a second /auth/session for this page.
    const session = await context.queryClient.fetchQuery(authSessionQuery())
    if (!session.authenticated || !session.user) {
      throw redirect({ to: '/login' })
    }
    return { user: session.user }
  },
})

function ProfilePage() {
  const { t } = useTranslation(profile_i18n_namespace)
  const { t: tc } = useTranslation(common_i18n_namespace)
  const { user } = Route.useRouteContext()

  // Generate initials from name or email
  const getInitials = () => {
    if (user.name) {
      return user.name
        .split(' ')
        .map((n: string) => n[0])
        .join('')
        .toUpperCase()
        .slice(0, 2)
    }
    return user.email[0].toUpperCase()
  }

  return (
    <PageContainer maxWidth="wide">
      {/* Header */}
      <div>
        <h1 className="text-xl font-semibold text-fg">{t('profile')}</h1>
        <p className="text-sm text-fg-muted mt-0.5">{t('profileSubtitle')}</p>
      </div>

      {/* Profile Card */}
      <Card>
        <CardHeader>
          <CardTitle>{t('accountInformation')}</CardTitle>
          <CardDescription>{t('personalDetails')}</CardDescription>
        </CardHeader>
        <CardContent className="space-y-6">
          {/* Avatar */}
          <div className="flex items-center gap-4">
            <div className="flex items-center justify-center w-20 h-20 rounded-full bg-accent text-white font-bold text-2xl">
              {getInitials()}
            </div>
            <div>
              <h3 className="text-lg font-semibold text-fg">
                {user.name || t('user')}
              </h3>
              <p className="text-sm text-fg-secondary">{user.email}</p>
            </div>
          </div>

          {/* User Details */}
          <div className="space-y-4 pt-6 border-t border-border-strong">
            <div className="flex items-start gap-3">
              <User className="w-5 h-5 text-fg-subtle mt-0.5" />
              <div className="flex-1">
                <label className="text-sm font-medium text-fg-secondary">
                  {t('name')}
                </label>
                <p className="text-fg">{user.name || t('notSet')}</p>
              </div>
            </div>

            <div className="flex items-start gap-3">
              <Mail className="w-5 h-5 text-fg-subtle mt-0.5" />
              <div className="flex-1">
                <label className="text-sm font-medium text-fg-secondary">
                  {tc('email')}
                </label>
                <p className="text-fg">{user.email}</p>
              </div>
            </div>
          </div>

          {/* Coming Soon Notice */}
          <div className="pt-6 border-t border-border-strong">
            <p className="text-sm text-fg-secondary text-center py-4">
              {t('editingComingSoon')}
            </p>
          </div>
        </CardContent>
      </Card>

      <PasswordChangeCard />

      {/* API Keys */}
      <Card>
        <CardHeader>
          <div className="flex items-center gap-2">
            <KeyRound className="w-5 h-5 text-fg-secondary" />
            <CardTitle>{t('apiKeys')}</CardTitle>
          </div>
          <CardDescription>{t('apiKeysDescription')}</CardDescription>
        </CardHeader>
        <CardContent>
          <div className="space-y-4">
            <p className="text-sm text-fg-secondary">
              {t('apiKeysLongDescription')}
            </p>
            <Link to="/profile/api-keys">
              <Button>
                <KeyRound className="w-4 h-4 mr-2" />
                {t('manageApiKeys')}
              </Button>
            </Link>
          </div>
        </CardContent>
      </Card>
    </PageContainer>
  )
}

function PasswordChangeCard() {
  const { t } = useTranslation(profile_i18n_namespace)
  const [currentPassword, setCurrentPassword] = useState('')
  const [password, setPassword] = useState('')
  const [confirmPassword, setConfirmPassword] = useState('')
  const [isSubmitting, setIsSubmitting] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [success, setSuccess] = useState<string | null>(null)

  const handleSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    setError(null)
    setSuccess(null)

    if (password.length < 8) {
      setError(t('passwordTooShort'))
      return
    }

    if (password.length > 128) {
      setError(t('passwordTooLong'))
      return
    }

    if (password !== confirmPassword) {
      setError(t('passwordsDoNotMatch'))
      return
    }

    setIsSubmitting(true)
    try {
      await apiFetch('/api/v1/auth/password', {
        method: 'PUT',
        body: JSON.stringify({ currentPassword, password }),
        retry: false,
      })

      setCurrentPassword('')
      setPassword('')
      setConfirmPassword('')
      setSuccess(t('passwordChanged'))
    } catch (changeError) {
      setError(
        changeError instanceof Error
          ? changeError.message
          : t('passwordChangeFailed'),
      )
    } finally {
      setIsSubmitting(false)
    }
  }

  return (
    <Card>
      <CardHeader>
        <div className="flex items-center gap-2">
          <LockKeyhole className="w-5 h-5 text-fg-secondary" />
          <CardTitle>{t('changePassword')}</CardTitle>
        </div>
        <CardDescription>{t('changePasswordDescription')}</CardDescription>
      </CardHeader>
      <CardContent>
        <form onSubmit={handleSubmit} className="space-y-4 max-w-md">
          <div className="space-y-2">
            <Label htmlFor="current-password">{t('currentPassword')}</Label>
            <Input
              id="current-password"
              type="password"
              value={currentPassword}
              onChange={(event) => setCurrentPassword(event.target.value)}
              autoComplete="current-password"
              required
            />
          </div>

          <div className="space-y-2">
            <Label htmlFor="new-password">{t('newPassword')}</Label>
            <Input
              id="new-password"
              type="password"
              value={password}
              onChange={(event) => setPassword(event.target.value)}
              autoComplete="new-password"
              minLength={8}
              maxLength={128}
              required
            />
            <p className="text-xs text-fg-muted">{t('passwordLength')}</p>
          </div>

          <div className="space-y-2">
            <Label htmlFor="confirm-new-password">
              {t('confirmNewPassword')}
            </Label>
            <Input
              id="confirm-new-password"
              type="password"
              value={confirmPassword}
              onChange={(event) => setConfirmPassword(event.target.value)}
              autoComplete="new-password"
              minLength={8}
              maxLength={128}
              required
            />
          </div>

          {error && <p className="text-sm text-danger-fg">{error}</p>}
          {success && <p className="text-sm text-success-fg">{success}</p>}

          <Button type="submit" disabled={isSubmitting}>
            {isSubmitting ? t('changing') : t('changePassword')}
          </Button>
        </form>
      </CardContent>
    </Card>
  )
}
