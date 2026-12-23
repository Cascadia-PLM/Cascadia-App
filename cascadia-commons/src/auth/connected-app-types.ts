// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Cascadia PLM LLC

/**
 * Connected-app wire types, shared by the web and `ConnectedAppService`.
 *
 * A connected app is one that reached Cascadia by a person signing in and
 * approving it (Claude, over the MCP endpoint), as opposed to an API key
 * somebody created and pasted.
 */

/** What a connection may do. `write` includes everything `read` allows. */
export type ConnectedAppAccess = 'read' | 'write'

/**
 * `expired` means the person has to sign in again: the connection sat unused
 * too long, or reached the longest lifetime this Cascadia allows.
 */
export type ConnectedAppStatus = 'active' | 'expired'

/** The app asking for access, as the approval page shows it. */
export interface ConnectionRequest {
  /** The name the app publishes for itself. */
  appName: string
  /** The site that vouches for that name: the host of its client id. */
  appHost: string
  /** Where the browser goes once the person has answered. */
  returnHost: string
  /** True when that is a program on the person's own computer. */
  returnsToThisComputer: boolean
  /** The most the app asked for; the person may grant less. */
  requestedAccess: ConnectedAppAccess
}

export interface ConnectedApp {
  id: string
  appName: string
  appHost: string
  access: ConnectedAppAccess
  connectedAt: string
  lastUsedAt: string | null
  expiresAt: string | null
  status: ConnectedAppStatus
}

/** The admin list additionally resolves the owner. */
export interface AdminConnectedApp extends ConnectedApp {
  userName: string | null
  userEmail: string
}
