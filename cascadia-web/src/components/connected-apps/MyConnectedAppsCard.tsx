// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Cascadia PLM LLC

import { useQuery } from '@tanstack/react-query'
import { ConnectedAppsTable } from './ConnectedAppsTable'
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from '@/components/ui'
import { myConnectedAppsQuery } from '@/query'

/** The apps the signed-in person has connected, and how to connect one. */
export function MyConnectedAppsCard() {
  const { data, error } = useQuery(myConnectedAppsQuery())
  const apps = data?.connectedApps ?? []
  const serverUrl = data?.serverUrl ?? null

  // Sign-in is switched off here and nothing is left over from before.
  if (data && !serverUrl && apps.length === 0) return null

  return (
    <Card>
      <CardHeader>
        <CardTitle>Connected apps</CardTitle>
        <CardDescription>
          Apps that signed in as you, with no key to copy. They reach Cascadia
          through its MCP endpoint and can never do more than you can.
        </CardDescription>
      </CardHeader>
      <CardContent className="space-y-4">
        {error && (
          <div className="bg-danger-soft border border-danger-border text-danger-fg px-4 py-3 rounded">
            {error.message}
          </div>
        )}
        {apps.length > 0 && (
          <ConnectedAppsTable
            apps={apps}
            basePath="/api/v1/auth/connected-apps"
          />
        )}
        {serverUrl && (
          <div className="space-y-2 text-sm text-fg-secondary">
            <p>
              In Claude, add a custom connector with this address, then sign in
              when it asks:
            </p>
            <pre className="p-3 bg-surface-muted rounded text-xs overflow-x-auto">
              {serverUrl}
            </pre>
            <p>In Claude Code, run these two commands:</p>
            <pre className="p-3 bg-surface-muted rounded text-xs overflow-x-auto">
              {`claude mcp add --transport http cascadia ${serverUrl}
claude mcp login cascadia`}
            </pre>
          </div>
        )}
      </CardContent>
    </Card>
  )
}
