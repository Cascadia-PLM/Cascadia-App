// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Cascadia PLM LLC

import { Link, createFileRoute } from '@tanstack/react-router'
import { useQuery } from '@tanstack/react-query'
import { ArrowLeft, KeyRound } from 'lucide-react'
import { PageContainer } from '@/components/layout'
import {
  Badge,
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from '@/components/ui'
import { ApiKeyManager } from '@/components/api-keys'
import { MyConnectedAppsCard } from '@/components/connected-apps'
import { myApiKeysQuery, myConnectedAppsQuery } from '@/query'

export const Route = createFileRoute('/profile/api-keys')({
  component: MyApiKeysPage,
  loader: ({ context: { queryClient } }) =>
    Promise.all([
      queryClient.ensureQueryData(myApiKeysQuery()),
      queryClient.ensureQueryData(myConnectedAppsQuery()),
    ]),
})

/**
 * Self-service key management.
 *
 * Every read and write here is scoped server-side to the signed-in user, so
 * this page needs no permission beyond being authenticated — which is the
 * point: issuing a key for your own integrations should not require an admin.
 */
function MyApiKeysPage() {
  const { data, isPending, error } = useQuery(myApiKeysQuery())

  const keys = data?.apiKeys ?? []
  const activeCount = keys.filter((k) => k.status === 'active').length

  return (
    <PageContainer maxWidth="wide">
      <div>
        <Link
          to="/profile"
          className="inline-flex items-center gap-1 text-sm text-fg-secondary hover:underline"
        >
          <ArrowLeft className="w-4 h-4" />
          Back to profile
        </Link>
        <div className="flex items-center gap-3 mt-3">
          <KeyRound className="w-5 h-5 text-fg-secondary" />
          <div>
            <h1 className="text-xl font-semibold text-fg">API Keys</h1>
            <p className="text-sm text-fg-muted mt-0.5">
              Credentials for headless clients that act as you — CI jobs, CAD
              connectors, and MCP — and the apps you have signed in from.
            </p>
          </div>
        </div>
      </div>

      <Card>
        <CardHeader>
          <div className="flex items-center gap-2">
            <CardTitle>Your keys</CardTitle>
            <Badge variant="secondary">{activeCount} active</Badge>
          </div>
          <CardDescription>
            A key can only ever do less than you can, never more. Scope each one
            to what its client actually needs — if it leaks, the scope is the
            blast radius.
          </CardDescription>
        </CardHeader>
        <CardContent>
          {isPending && <p className="text-sm text-fg-muted">Loading keys…</p>}
          {error && (
            <div className="bg-danger-soft border border-danger-border text-danger-fg px-4 py-3 rounded">
              {error.message}
            </div>
          )}
          {!isPending && !error && (
            <ApiKeyManager
              keys={data.apiKeys}
              scopableRoles={data.scopableRoles}
              basePath="/api/v1/auth/api-keys"
              scope="self"
            />
          )}
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>Using a key</CardTitle>
          <CardDescription>
            Send it as a bearer token on any <code>/api/v1</code> request.
          </CardDescription>
        </CardHeader>
        <CardContent>
          <pre className="p-3 bg-surface-muted rounded text-xs overflow-x-auto">
            {`curl -H "Authorization: Bearer csc_..." \\
  ${typeof window === 'undefined' ? '' : window.location.origin}/api/v1/programs`}
          </pre>
          <p className="text-xs text-fg-muted mt-3">
            The same key authenticates the MCP endpoint at <code>/api/mcp</code>
            .
          </p>
        </CardContent>
      </Card>

      <MyConnectedAppsCard />
    </PageContainer>
  )
}
