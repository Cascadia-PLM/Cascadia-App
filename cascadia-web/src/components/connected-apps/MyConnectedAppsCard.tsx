// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Cascadia PLM LLC

import { useQuery } from '@tanstack/react-query'
import { useTranslation } from 'react-i18next'
import { ConnectedAppsTable } from './ConnectedAppsTable'
import { myConnectedAppsCard_i18n_namespace } from './MyConnectedAppsCard.i18n'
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
  const { t } = useTranslation(myConnectedAppsCard_i18n_namespace)
  const { data, error } = useQuery(myConnectedAppsQuery())
  const apps = data?.connectedApps ?? []
  const serverUrl = data?.serverUrl ?? null

  // Sign-in is switched off here and nothing is left over from before.
  if (data && !serverUrl && apps.length === 0) return null

  return (
    <Card>
      <CardHeader>
        <CardTitle>{t('title')}</CardTitle>
        <CardDescription>{t('description')}</CardDescription>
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
            <p>{t('claudeInstruction')}</p>
            <pre className="p-3 bg-surface-muted rounded text-xs overflow-x-auto">
              {serverUrl}
            </pre>
            <p>{t('claudeCodeInstruction')}</p>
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
