// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Cascadia PLM LLC

import type {
  AdminConnectedApp,
  ConnectedApp,
} from '@cascadia/commons/auth/connected-app-types'
import { Badge, Button } from '@/components/ui'
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/Table'
import { useAlertDialog } from '@/hooks/useAlertDialog'
import { useResourceMutation } from '@/query'
import { apiFetch } from '@/api/client'

function formatDate(value: string | null, missing: string): string {
  if (!value) return missing
  return new Date(value).toLocaleDateString(undefined, {
    year: 'numeric',
    month: 'short',
    day: 'numeric',
  })
}

interface ConnectedAppsTableProps {
  apps: Array<ConnectedApp | AdminConnectedApp>
  /** '/api/v1/auth/connected-apps' or '/api/v1/admin/connected-apps'. */
  basePath: string
  /** Admin tables show who connected each app; self-service does not. */
  showOwner?: boolean
}

export function ConnectedAppsTable({
  apps,
  basePath,
  showOwner = false,
}: ConnectedAppsTableProps) {
  const { confirm } = useAlertDialog()
  const disconnect = useResourceMutation({
    mutationFn: (id: string) =>
      apiFetch(`${basePath}/${id}`, { method: 'DELETE' }),
    // The same row is in the owner's list and in the admin's.
    invalidates: ['auth', 'admin'],
  })

  return (
    <div className="space-y-3">
      {disconnect.error && (
        <div className="bg-danger-soft border border-danger-border text-danger-fg px-4 py-3 rounded">
          {disconnect.error.message}
        </div>
      )}
      <div className="overflow-x-auto">
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>App</TableHead>
              {showOwner && <TableHead>Connected by</TableHead>}
              <TableHead>Access</TableHead>
              <TableHead>Connected</TableHead>
              <TableHead>Last used</TableHead>
              <TableHead>Sign in again by</TableHead>
              <TableHead>Status</TableHead>
              <TableHead className="text-right">Actions</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {apps.map((app) => (
              <TableRow key={app.id}>
                <TableCell>
                  <div className="font-medium">{app.appName}</div>
                  <div className="text-xs text-fg-muted">{app.appHost}</div>
                </TableCell>
                {showOwner && 'userEmail' in app && (
                  <TableCell>
                    <div>{app.userName ?? '—'}</div>
                    <div className="text-xs text-fg-muted">{app.userEmail}</div>
                  </TableCell>
                )}
                <TableCell>
                  {app.access === 'write'
                    ? 'Read and make changes'
                    : 'Read only'}
                </TableCell>
                <TableCell>{formatDate(app.connectedAt, '—')}</TableCell>
                <TableCell>{formatDate(app.lastUsedAt, 'Never')}</TableCell>
                <TableCell>{formatDate(app.expiresAt, 'No limit')}</TableCell>
                <TableCell>
                  {app.status === 'active' ? (
                    <Badge variant="success">Active</Badge>
                  ) : (
                    <Badge variant="secondary">Needs sign-in</Badge>
                  )}
                </TableCell>
                <TableCell className="text-right">
                  <Button
                    variant="outline"
                    size="sm"
                    disabled={disconnect.isPending}
                    onClick={() =>
                      confirm({
                        title: `Disconnect ${app.appName}?`,
                        description:
                          'It loses access to Cascadia at once. Connecting it again means signing in again.',
                        actionLabel: 'Disconnect',
                        cancelLabel: 'Cancel',
                        variant: 'destructive',
                        onConfirm: () => disconnect.mutate(app.id),
                      })
                    }
                  >
                    Disconnect
                  </Button>
                </TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </div>
    </div>
  )
}
