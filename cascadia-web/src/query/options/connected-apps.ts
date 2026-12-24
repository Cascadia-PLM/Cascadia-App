// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Cascadia PLM LLC

import { queryOptions } from '@tanstack/react-query'
import { qk } from '../keys'
import type {
  AdminConnectedApp,
  ConnectedApp,
  ConnectionRequest,
} from '@cascadia/commons/auth/connected-app-types'
import { apiFetch } from '@/api/client'

/** The app behind an approval page's address. */
export function connectionRequestQuery(request: string) {
  return queryOptions({
    queryKey: qk.sub('auth', request, 'connection-request'),
    queryFn: async (): Promise<ConnectionRequest> => {
      const result = await apiFetch<{ data: { app: ConnectionRequest } }>(
        `/api/v1/auth/connected-apps/request?${new URLSearchParams({ request }).toString()}`,
      )
      return result.data.app
    },
  })
}

/** What the caller has connected, and the address to give another app. */
export function myConnectedAppsQuery() {
  return queryOptions({
    queryKey: qk.collection('auth', 'connected-apps'),
    queryFn: async (): Promise<{
      connectedApps: Array<ConnectedApp>
      serverUrl: string | null
    }> => {
      const result = await apiFetch<{
        data: { connectedApps: Array<ConnectedApp>; serverUrl: string | null }
      }>('/api/v1/auth/connected-apps')
      return result.data
    },
  })
}

/** Every connected app on the instance, with its owner. */
export function adminConnectedAppsQuery() {
  return queryOptions({
    queryKey: qk.collection('admin', 'connected-apps'),
    queryFn: async (): Promise<Array<AdminConnectedApp>> => {
      const result = await apiFetch<{
        data: { connectedApps: Array<AdminConnectedApp> }
      }>('/api/v1/admin/connected-apps')
      return result.data.connectedApps
    },
  })
}
