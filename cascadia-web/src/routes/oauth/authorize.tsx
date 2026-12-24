// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Cascadia PLM LLC

import { createFileRoute } from '@tanstack/react-router'
import { useQuery } from '@tanstack/react-query'
import { useState } from 'react'
import { z } from 'zod'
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
  label: string
  description: string
}> = [
  {
    value: 'read',
    label: 'Read only',
    description: 'Search and look things up. It cannot change anything.',
  },
  {
    value: 'write',
    label: 'Read and make changes',
    description:
      'Also create and edit, within the permissions you already have.',
  },
]

function AuthorizePage() {
  const { request } = Route.useSearch()

  return (
    <div className="min-h-screen flex items-center justify-center px-4 bg-canvas">
      <Card className="w-full max-w-md p-6">
        <div className="flex justify-center mb-4">
          <img src={cascadiaLogo} alt="Cascadia PLM" className="h-12 w-12" />
        </div>
        {request ? (
          <Approval request={request} />
        ) : (
          <Problem message="This address is missing the request it belongs to. Start again from the app." />
        )}
      </Card>
    </div>
  )
}

function Problem({ message }: { message: string }) {
  return (
    <div className="space-y-3 text-center" data-testid="connect-problem">
      <h1 className="text-xl font-semibold text-fg">
        This app cannot be connected
      </h1>
      <p className="text-sm text-fg-secondary">{message}</p>
    </div>
  )
}

function Approval({ request }: { request: string }) {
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
      <Waiting label={`Taking you back to ${app?.appName ?? 'the app'}…`} />
    )
  }
  if (error) return <Problem message={error.message} />
  if (!app) return <Waiting label="Checking which app is asking…" />

  const access = chosen ?? app.requestedAccess
  const options = ACCESS_OPTIONS.filter(
    (option) => option.value === 'read' || app.requestedAccess === 'write',
  )

  return (
    <div className="space-y-6">
      <div className="text-center">
        <h1 className="text-xl font-semibold text-fg mb-1">
          Connect {app.appName} to Cascadia?
        </h1>
        <p className="text-sm text-fg-muted">
          {app.appName}, published by {app.appHost}, will act as you:{' '}
          <span className="font-medium text-fg">
            {session?.user?.name ?? session?.user?.email}
          </span>
        </p>
      </div>

      <RadioGroup
        value={access}
        onValueChange={(value) => setChosen(value as ConnectedAppAccess)}
        aria-label="What it may do"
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
              <span className="block font-medium text-fg">{option.label}</span>
              <span className="block text-sm font-normal text-fg-muted">
                {option.description}
              </span>
            </span>
          </Label>
        ))}
      </RadioGroup>

      {app.returnsToThisComputer ? (
        <p className="text-sm text-warning-fg bg-warning-soft border border-warning-border rounded px-4 py-3">
          This hands access to a program running on this computer (
          {app.returnHost}). Continue only if you just started connecting from{' '}
          {app.appName} yourself.
        </p>
      ) : (
        <p className="text-sm text-fg-muted">
          You will be sent back to {app.returnHost}.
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
          Cancel
        </Button>
        <Button
          className="flex-1"
          onClick={() => answer.mutate(access)}
          data-testid="connect-approve"
        >
          Connect
        </Button>
      </div>

      <p className="text-xs text-fg-muted text-center">
        You can disconnect it at any time from your profile, under API Keys.
      </p>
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
