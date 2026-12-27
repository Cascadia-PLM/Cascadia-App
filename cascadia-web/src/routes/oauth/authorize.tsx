// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Cascadia PLM LLC
import { common_i18n_namespace } from '@/i18n/common.i18n'


import { createFileRoute } from '@tanstack/react-router'
import { useQuery } from '@tanstack/react-query'
import { useState } from 'react'
import { useTranslation } from 'react-i18next'
import { z } from 'zod'
import { oauthAuthorize_i18n_namespace } from './authorize.i18n'
import type { ConnectedAppAccess } from '@cascadia/commons/auth/connected-app-types'
import { Button, Card } from '@/components/ui'
import { Label } from '@/components/ui/Label'
import { LoadingSpinner } from '@/components/ui/LoadingSpinner'
import { RadioGroup, RadioGroupItem } from '@/components/ui/RadioGroup'
import {
  authSessionQuery,
  connectionRequestQuery,
  useResourceMutation,
} from '@/query'
import { apiFetch } from '@/api/client'
import cascadiaLogo from '/cascadia-plm-logo-icon.svg'

/**
 * Where an app sends somebody to ask for access to Cascadia.
 *
 * Everything shown about the app comes from the server, which has checked the
 * request against what the app publishes about itself. The address of this
 * page is never the source of a name or a destination: anybody can write one.
 */
export const Route = createFileRoute('/oauth/authorize')({
  validateSearch: z.object({ request: z.string().optional().catch(undefined) }),
  component: AuthorizePage,
})

const ACCESS_OPTIONS: Array<{
  value: ConnectedAppAccess
}> = [{ value: 'read' }, { value: 'write' }]

function AuthorizePage() {
  const { t } = useTranslation(oauthAuthorize_i18n_namespace)
  const { request } = Route.useSearch()

  return (
    <div className="min-h-screen flex items-center justify-center px-4 bg-canvas">
      <Card className="w-full max-w-md p-6">
        <div className="flex justify-center mb-4">
          <img src={cascadiaLogo} alt={t('logoAlt')} className="h-12 w-12" />
        </div>
        {request ? (
          <Approval request={request} />
        ) : (
          <Problem message={t('missingRequest')} />
        )}
      </Card>
    </div>
  )
}

function Problem({ message }: { message: string }) {
  const { t } = useTranslation(oauthAuthorize_i18n_namespace)
  return (
    <div className="space-y-3 text-center" data-testid="connect-problem">
      <h1 className="text-xl font-semibold text-fg">{t('cannotConnect')}</h1>
      <p className="text-sm text-fg-secondary">{message}</p>
    </div>
  )
}

function Approval({ request }: { request: string }) {
  const { t } = useTranslation(oauthAuthorize_i18n_namespace)
  const { t: tc } = useTranslation(common_i18n_namespace)
  const { data: app, error } = useQuery(connectionRequestQuery(request))
  const { data: session } = useQuery(authSessionQuery())
  const [chosen, setChosen] = useState<ConnectedAppAccess | null>(null)

  const answer = useResourceMutation({
    mutationFn: async (access: ConnectedAppAccess | null) => {
      const result = await apiFetch<{ data: { redirectTo: string } }>(
        '/api/v1/auth/connected-apps/request',
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ request, access }),
          retry: false,
        },
      )
      return result.data.redirectTo
    },
    invalidates: ['auth', 'admin'],
    onSuccess: (redirectTo) => window.location.assign(redirectTo),
  })

  if (answer.isPending || answer.isSuccess) {
    return (
      <Waiting
        label={t('takingYouBack', {
          app: app?.appName ?? 'the app',
        })}
      />
    )
  }
  if (error) return <Problem message={error.message} />
  if (!app) return <Waiting label={t('checkingApp')} />

  const access = chosen ?? app.requestedAccess
  const options = ACCESS_OPTIONS.filter(
    (option) => option.value === 'read' || app.requestedAccess === 'write',
  )

  return (
    <div className="space-y-6">
      <div className="text-center">
        <h1 className="text-xl font-semibold text-fg mb-1">
          {t('connectQuestion', { app: app.appName })}
        </h1>
        <p className="text-sm text-fg-muted">
          {t('appDescription', {
            app: app.appName,
            host: app.appHost,
            user: session?.user?.name ?? session?.user?.email ?? '',
          })}
        </p>
      </div>

      <RadioGroup
        value={access}
        onValueChange={(value) => setChosen(value as ConnectedAppAccess)}
        aria-label={t('whatItMayDo')}
        className="gap-3"
      >
        {options.map((option) => (
          <Label
            key={option.value}
            htmlFor={`access-${option.value}`}
            className="flex items-start gap-3 rounded border border-border-strong p-3 cursor-pointer"
          >
            <RadioGroupItem
              id={`access-${option.value}`}
              value={option.value}
              className="mt-0.5 shrink-0"
            />
            <span className="space-y-1">
              <span className="block font-medium text-fg">
                {option.value === 'read' ? t('readOnly') : t('readWrite')}
              </span>
              <span className="block text-sm font-normal text-fg-muted">
                {option.value === 'read'
                  ? t('readOnlyDescription')
                  : t('readWriteDescription')}
              </span>
            </span>
          </Label>
        ))}
      </RadioGroup>

      {app.returnsToThisComputer ? (
        <p className="text-sm text-warning-fg bg-warning-soft border border-warning-border rounded px-4 py-3">
          {t('localWarning', {
            host: app.returnHost,
            app: app.appName,
          })}
        </p>
      ) : (
        <p className="text-sm text-fg-muted">
          {t('sentBackTo', { host: app.returnHost })}
        </p>
      )}

      {answer.error && (
        <div className="bg-danger-soft border border-danger-border text-danger-fg px-4 py-3 rounded text-sm">
          {answer.error.message}
        </div>
      )}

      <div className="flex gap-3">
        <Button
          variant="outline"
          className="flex-1"
          onClick={() => answer.mutate(null)}
          data-testid="connect-cancel"
        >
          {tc('cancel')}
        </Button>
        <Button
          className="flex-1"
          onClick={() => answer.mutate(access)}
          data-testid="connect-approve"
        >
          {t('connect')}
        </Button>
      </div>

      <p className="text-xs text-fg-muted text-center">{t('disconnectHint')}</p>
    </div>
  )
}

function Waiting({ label }: { label: string }) {
  return (
    <div className="flex items-center justify-center gap-3 py-6 text-sm text-fg-muted">
      <LoadingSpinner size="sm" />
      {label}
    </div>
  )
}
