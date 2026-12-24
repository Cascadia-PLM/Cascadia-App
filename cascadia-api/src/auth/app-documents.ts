// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Cascadia PLM LLC

/**
 * Who is asking to connect.
 *
 * An app that wants a person to sign in names itself with an https address,
 * and that address serves a small JSON document: its name, and the addresses
 * it may be sent back to. This is an OAuth Client ID Metadata Document, the
 * way claude.ai and Claude Code identify themselves. Nothing is registered
 * here beforehand, so there is no open registration endpoint and no table an
 * anonymous caller can write to.
 *
 * Any site could publish such a document, under any name it likes, so only the
 * sites this deployment allows are read at all: `CONNECTED_APP_HOSTS`, which
 * is `claude.ai` unless it says otherwise. The same list is what keeps the
 * read itself safe — the server only ever fetches from a host its operator
 * named, over https, without following a redirect.
 */

import { z } from 'zod'
import { AppError, ErrorCode, ValidationError } from '@/errors'

const DEFAULT_HOSTS = 'claude.ai'
const FETCH_TIMEOUT_MS = 5_000
/** Claude's own documents are under 400 bytes. */
const MAX_DOCUMENT_CHARS = 64 * 1024

const LOOPBACK_HOSTS = new Set(['localhost', '127.0.0.1', '[::1]'])

/**
 * The hosts whose apps may ask to connect; empty when sign-in is switched off.
 *
 * An empty variable means the default rather than "off", because compose files
 * pass an unset variable through as an empty string. Read per call, so a test
 * or a restarted process sees the current value.
 */
export function allowedAppHosts(): Set<string> {
  const raw = process.env.CONNECTED_APP_HOSTS?.trim() || DEFAULT_HOSTS
  if (raw.toLowerCase() === 'off') return new Set()
  return new Set(
    raw
      .split(',')
      .map((host) => host.trim().toLowerCase())
      .filter(Boolean),
  )
}

export function isAppSignInEnabled(): boolean {
  return allowedAppHosts().size > 0
}

/** The host vouching for an app, or null when the id is not an allowed one. */
export function allowedAppHost(clientId: string): string | null {
  let url: URL
  try {
    url = new URL(clientId)
  } catch {
    return null
  }
  // The id is compared as text against the document's own `client_id`, so only
  // the spelling a URL parser would write is accepted: one app, one id.
  if (url.href !== clientId || url.protocol !== 'https:') return null
  if (url.username || url.password || url.hash || url.pathname === '/') {
    return null
  }
  return allowedAppHosts().has(url.host) ? url.host : null
}

const appDocumentSchema = z.object({
  client_id: z.string(),
  client_name: z.string().trim().min(1).max(255),
  redirect_uris: z.array(z.string().max(2048)).min(1).max(50),
  token_endpoint_auth_method: z.string().optional(),
})

export interface AppDocument {
  clientId: string
  name: string
  host: string
  redirectUris: Array<string>
}

/** Read the document an app publishes about itself, and check it is its own. */
export async function loadAppDocument(clientId: string): Promise<AppDocument> {
  const host = allowedAppHost(clientId)
  if (!host) {
    throw new ValidationError(
      'This app is not one that may connect to this Cascadia. An administrator can allow its site with CONNECTED_APP_HOSTS.',
    )
  }

  let raw: string
  try {
    const response = await fetch(clientId, {
      headers: { Accept: 'application/json' },
      redirect: 'error',
      signal: AbortSignal.timeout(FETCH_TIMEOUT_MS),
    })
    if (!response.ok) throw new Error(`HTTP ${response.status}`)
    raw = await response.text()
  } catch (error) {
    throw new AppError(
      ErrorCode.EXTERNAL_SERVICE_UNAVAILABLE,
      `Cascadia could not reach ${host} to check which app is asking. The Cascadia server needs outbound https access to it.`,
      { cause: error instanceof Error ? error : undefined },
    )
  }

  const document = parseAppDocument(raw)
  if (!document || document.client_id !== clientId) {
    throw new ValidationError(
      `What ${host} publishes about this app is not valid, so it cannot be connected.`,
    )
  }
  // Without a secret or a key of its own an app is proved by where it can be
  // sent back to. One that says it holds a key would be taken at less than its
  // word if it were let in without showing it.
  if ((document.token_endpoint_auth_method ?? 'none') !== 'none') {
    throw new ValidationError(
      'This app signs in with a method Cascadia does not support.',
    )
  }

  return {
    clientId,
    name: document.client_name,
    host,
    redirectUris: document.redirect_uris,
  }
}

function parseAppDocument(
  raw: string,
): z.infer<typeof appDocumentSchema> | null {
  if (raw.length > MAX_DOCUMENT_CHARS) return null
  try {
    return appDocumentSchema.parse(JSON.parse(raw))
  } catch {
    return null
  }
}

/** Whether an address is a program listening on the person's own computer. */
export function isLoopbackAddress(address: string): boolean {
  const url = new URL(address)
  return url.protocol === 'http:' && LOOPBACK_HOSTS.has(url.hostname)
}

/**
 * Whether an app may be sent back to `requested`.
 *
 * The match is exact, with the one exception the standard makes (RFC 8252): a
 * program on the person's own computer listens on whatever port it was given
 * that time, so the port of a loopback address is not compared. Everything
 * else about it is.
 */
export function isPublishedReturnAddress(
  document: AppDocument,
  requested: string,
): boolean {
  let url: URL
  try {
    url = new URL(requested)
  } catch {
    return false
  }
  if (url.username || url.password || url.hash) return false
  if (url.protocol === 'https:') {
    return document.redirectUris.includes(requested)
  }
  if (!isLoopbackAddress(requested)) return false

  return document.redirectUris.some((published) => {
    if (!URL.canParse(published)) return false
    const candidate = new URL(published)
    return (
      isLoopbackAddress(published) &&
      candidate.hostname === url.hostname &&
      candidate.pathname === url.pathname &&
      candidate.search === url.search
    )
  })
}
