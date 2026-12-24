// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Cascadia PLM LLC

/**
 * Connected apps: letting somebody use Cascadia from Claude by signing in.
 *
 * Cascadia is its own authorization server (OAuth 2.1, as the MCP
 * specification profiles it). In order:
 *
 *   1. The app sends the browser to the approval page, naming itself.
 *   2. The person, signed in to Cascadia as usual, approves or refuses.
 *   3. The browser carries a one-time code back to the app.
 *   4. The app trades the code for an access token and a refresh token.
 *
 * A connection acts as the person who approved it, through the MCP endpoint
 * and nowhere else. Its access token is not a REST credential:
 * `resolveCredentials` does not know the prefix, so `/api/v1` answers 401. The
 * MCP tools preview a write before making it, and a token that also opened the
 * REST API would be a way around that.
 *
 * Every secret here is 256 random bits stored as a hash, so a copy of the
 * database holds nothing that signs in.
 */

import { sha256 } from '@oslojs/crypto/sha2'
import { encodeBase64urlNoPadding, encodeHexLowerCase } from '@oslojs/encoding'
import { and, desc, eq, gt, isNotNull, isNull, lt, sql } from 'drizzle-orm'
import { z } from 'zod'
import { RESOURCE_TYPES } from '@cascadia/commons/auth/permissions'
import { hashApiKey } from './api-key-utils'
import { loadApiKeyPolicy } from './api-key-policy'
import {
  allowedAppHost,
  isLoopbackAddress,
  isPublishedReturnAddress,
  loadAppDocument,
} from './app-documents'
import type { AppDocument } from './app-documents'
import type {
  AdminConnectedApp,
  ConnectedAppAccess,
  ConnectionRequest,
} from '@cascadia/commons/auth/connected-app-types'
import type { TransactionClient } from '@/db'
import { db } from '@/db'
import { connectedAppTokens, connectedApps } from '@/db/schema/connected-apps'
import { authEvents, users } from '@/db/schema/users'
import { takeFirst } from '@/db/take-first'
import { NotFoundError, ValidationError } from '@/errors'
import { authLogger } from '@/logging/logger'

export const MCP_PATH = '/api/mcp'
export const ACCESS_TOKEN_PREFIX = 'cat_'
const REFRESH_TOKEN_PREFIX = 'crt_'
const CODE_PREFIX = 'cco_'

const MINUTE = 60_000
const DAY = 24 * 60 * MINUTE

const CODE_LIFETIME_MS = MINUTE
const ACCESS_TOKEN_LIFETIME_MS = 60 * MINUTE
/** Counted from the last refresh, so it is how long a connection may sit idle. */
const REFRESH_TOKEN_LIFETIME_MS = 30 * DAY
/**
 * How long a refresh token still works after it has been traded in.
 *
 * Each refresh replaces the token, so an old one coming back means either that
 * the answer carrying the new one was lost on the way, or that somebody else
 * has a copy. The first happens straight away and must not cost the person
 * their connection; anything later is treated as the second.
 */
const REPLAY_GRACE_MS = MINUTE
const LAST_USED_RESOLUTION_MS = MINUTE

/** A refusal the token endpoint reports in OAuth's own vocabulary. */
export class OAuthError extends Error {
  constructor(
    readonly error:
      | 'invalid_request'
      | 'invalid_grant'
      | 'invalid_target'
      | 'unsupported_grant_type',
    message: string,
  ) {
    super(message)
    this.name = 'OAuthError'
  }
}

export interface TokenGrant {
  access_token: string
  token_type: 'Bearer'
  expires_in: number
  refresh_token: string
  scope: string
}

/** Who a request bearing an access token acts as, and what it may do. */
export interface AppCredentials {
  userId: string
  access: ConnectedAppAccess
  /** The same shape as an API key's scope: null is everything the user may do. */
  scope: Record<string, Array<string>> | null
}

type ConnectedAppRow = typeof connectedApps.$inferSelect

const authorizationParamsSchema = z.object({
  client_id: z.string().max(2048),
  redirect_uri: z.string().max(2048),
  response_type: z.literal('code'),
  // SHA-256 in base64url without padding, the one form S256 has.
  code_challenge: z.string().regex(/^[\w-]{43}$/),
  code_challenge_method: z.literal('S256'),
  state: z.string().max(2048).optional(),
  scope: z.string().max(1000).optional(),
  resource: z.string().max(2048).optional(),
})

type AuthorizationParams = z.infer<typeof authorizationParamsSchema>

function newSecret(prefix: string): string {
  const bytes = crypto.getRandomValues(new Uint8Array(32))
  return `${prefix}${encodeHexLowerCase(bytes)}`
}

/**
 * The person's approval page for a request, with the request packed into one
 * opaque value. The page's router reads and rewrites a query string as it
 * sees fit, and what the app sent has to come back to it byte for byte.
 */
export function approvalPagePath(search: URLSearchParams): string {
  const json = JSON.stringify(Object.fromEntries(search))
  const request = encodeBase64urlNoPadding(new TextEncoder().encode(json))
  return `/oauth/authorize?request=${request}`
}

/** Check a request end to end. Nothing is sent back to an app before this. */
async function readRequest(
  packed: string,
  origin: string,
): Promise<{ params: AuthorizationParams; app: AppDocument }> {
  let params: AuthorizationParams
  try {
    params = authorizationParamsSchema.parse(
      JSON.parse(Buffer.from(packed, 'base64url').toString('utf8')),
    )
  } catch {
    throw new ValidationError(
      'This connection request is incomplete or damaged. Start again from the app.',
    )
  }

  const app = await loadAppDocument(params.client_id)
  if (!isPublishedReturnAddress(app, params.redirect_uri)) {
    throw new ValidationError(
      `This request would send you to an address ${app.host} does not list for ${app.name}, so it was stopped.`,
    )
  }
  if (params.resource && params.resource !== `${origin}${MCP_PATH}`) {
    throw new ValidationError(
      `This request is for ${params.resource}, not for this Cascadia (${origin}${MCP_PATH}).`,
    )
  }
  return { params, app }
}

/** The most an app asked for. Naming no scope leaves the choice to the person. */
function requestedAccess(params: AuthorizationParams): ConnectedAppAccess {
  const scopes = params.scope?.split(' ') ?? []
  return scopes.includes('read') && !scopes.includes('write') ? 'read' : 'write'
}

function returnTo(
  params: AuthorizationParams,
  origin: string,
  answer: Record<string, string>,
): string {
  const url = new URL(params.redirect_uri)
  for (const [key, value] of Object.entries(answer)) {
    url.searchParams.set(key, value)
  }
  if (params.state !== undefined) url.searchParams.set('state', params.state)
  // Says which server answered, so an app juggling several cannot be handed
  // one server's code and made to spend it at another (RFC 9207).
  url.searchParams.set('iss', origin)
  return url.href
}

function earliest(at: number, ceiling: Date | null): Date {
  return new Date(ceiling ? Math.min(at, ceiling.getTime()) : at)
}

async function issueTokens(
  tx: TransactionClient,
  app: ConnectedAppRow,
): Promise<TokenGrant> {
  const now = Date.now()
  const accessToken = newSecret(ACCESS_TOKEN_PREFIX)
  const refreshToken = newSecret(REFRESH_TOKEN_PREFIX)
  const accessExpiresAt = earliest(
    now + ACCESS_TOKEN_LIFETIME_MS,
    app.expiresAt,
  )

  // Nothing else clears these out, and nothing else needs to: a connection
  // that stops refreshing stops adding rows.
  await tx
    .delete(connectedAppTokens)
    .where(
      and(
        eq(connectedAppTokens.connectedAppId, app.id),
        lt(connectedAppTokens.expiresAt, new Date(now)),
      ),
    )
  await tx.insert(connectedAppTokens).values([
    {
      tokenHash: hashApiKey(accessToken),
      connectedAppId: app.id,
      kind: 'access',
      expiresAt: accessExpiresAt,
    },
    {
      tokenHash: hashApiKey(refreshToken),
      connectedAppId: app.id,
      kind: 'refresh',
      expiresAt: earliest(now + REFRESH_TOKEN_LIFETIME_MS, app.expiresAt),
    },
  ])

  return {
    access_token: accessToken,
    token_type: 'Bearer',
    expires_in: Math.floor((accessExpiresAt.getTime() - now) / 1000),
    refresh_token: refreshToken,
    scope: app.access === 'write' ? 'read write' : 'read',
  }
}

/**
 * End a connection whose code or refresh token was presented a second time.
 * Two parties hold it and nothing tells them apart, so neither keeps it.
 */
async function endReplayedConnection(
  tx: TransactionClient,
  app: ConnectedAppRow,
  what: 'code' | 'refresh_token',
): Promise<void> {
  await tx.delete(connectedApps).where(eq(connectedApps.id, app.id))
  await tx.insert(authEvents).values({
    userId: app.userId,
    eventType: 'app_disconnected',
    metadata: { clientId: app.clientId, reason: `${what}_reused` },
  })
  authLogger.warn(
    { userId: app.userId, clientId: app.clientId, what },
    'Connected app ended: a one-time credential was presented twice',
  )
}

const CONNECTION_OVER =
  'This connection is no longer valid. Connect to Cascadia again.'

export class ConnectedAppService {
  /** What the approval page shows. */
  static async describeRequest(
    packed: string,
    origin: string,
  ): Promise<ConnectionRequest> {
    const { params, app } = await readRequest(packed, origin)
    return {
      appName: app.name,
      appHost: app.host,
      returnHost: new URL(params.redirect_uri).host,
      returnsToThisComputer: isLoopbackAddress(params.redirect_uri),
      requestedAccess: requestedAccess(params),
    }
  }

  /** Record a person's approval. Returns where to send their browser. */
  static async approve(input: {
    userId: string
    request: string
    access: ConnectedAppAccess
    origin: string
    ipAddress: string
  }): Promise<string> {
    const { params, app } = await readRequest(input.request, input.origin)
    // A person may grant less than an app asked for, never more.
    const access = requestedAccess(params) === 'read' ? 'read' : input.access
    const { maxExpirationDays } = await loadApiKeyPolicy()
    const now = Date.now()
    const code = newSecret(CODE_PREFIX)

    await db.transaction(async (tx) => {
      // Approvals whose app never came back for its tokens.
      await tx
        .delete(connectedApps)
        .where(
          and(
            isNull(connectedApps.connectedAt),
            lt(connectedApps.codeExpiresAt, new Date(now)),
          ),
        )
      await tx.insert(connectedApps).values({
        userId: input.userId,
        clientId: app.clientId,
        clientName: app.name,
        access,
        codeHash: hashApiKey(code),
        codeExpiresAt: new Date(now + CODE_LIFETIME_MS),
        codeChallenge: params.code_challenge,
        redirectUri: params.redirect_uri,
        // The longest an administrator lets an API key live is also the
        // longest an app may stay connected without its owner signing in.
        expiresAt:
          maxExpirationDays === null
            ? null
            : new Date(now + maxExpirationDays * DAY),
      })
      await tx.insert(authEvents).values({
        userId: input.userId,
        eventType: 'app_connected',
        ipAddress: input.ipAddress,
        metadata: { clientId: app.clientId, access },
      })
    })

    return returnTo(params, input.origin, { code })
  }

  /** Where to send the browser of a person who said no. */
  static async refuse(packed: string, origin: string): Promise<string> {
    const { params } = await readRequest(packed, origin)
    return returnTo(params, origin, { error: 'access_denied' })
  }

  /** Trade a one-time code for the connection's first tokens. */
  static async exchangeCode(input: {
    code: string
    clientId: string
    codeVerifier: string
    redirectUri?: string
  }): Promise<TokenGrant> {
    // The refusal is thrown after the transaction, not inside it: ending a
    // replayed connection has to survive the error that reports it.
    const grant = await db.transaction(async (tx) => {
      const [row] = await tx
        .select({ app: connectedApps, active: users.active })
        .from(connectedApps)
        .innerJoin(users, eq(connectedApps.userId, users.id))
        .where(eq(connectedApps.codeHash, hashApiKey(input.code)))
        .for('update', { of: connectedApps })
      if (!row?.active) return null
      const { app } = row

      const challenge = encodeBase64urlNoPadding(
        sha256(new TextEncoder().encode(input.codeVerifier)),
      )
      if (
        app.clientId !== input.clientId ||
        app.codeChallenge !== challenge ||
        // OAuth 2.1 no longer sends it here; when it is sent it must agree.
        (input.redirectUri !== undefined &&
          app.redirectUri !== input.redirectUri) ||
        !allowedAppHost(app.clientId)
      ) {
        return null
      }
      if (app.connectedAt) {
        await endReplayedConnection(tx, app, 'code')
        return null
      }
      if (app.codeExpiresAt <= new Date()) return null

      const connected = takeFirst(
        await tx
          .update(connectedApps)
          .set({ connectedAt: new Date() })
          .where(eq(connectedApps.id, app.id))
          .returning(),
      )
      return issueTokens(tx, connected)
    })

    if (!grant) throw new OAuthError('invalid_grant', CONNECTION_OVER)
    return grant
  }

  /** Trade a refresh token for the next pair. */
  static async refresh(input: {
    refreshToken: string
    clientId: string
  }): Promise<TokenGrant> {
    const tokenHash = hashApiKey(input.refreshToken)

    const grant = await db.transaction(async (tx) => {
      // The connection's row is the lock, so two refreshes racing each other
      // are judged one after the other.
      const [row] = await tx
        .select({ app: connectedApps, active: users.active })
        .from(connectedAppTokens)
        .innerJoin(
          connectedApps,
          eq(connectedAppTokens.connectedAppId, connectedApps.id),
        )
        .innerJoin(users, eq(connectedApps.userId, users.id))
        .where(eq(connectedAppTokens.tokenHash, tokenHash))
        .for('update', { of: connectedApps })
      if (
        !row?.active ||
        row.app.clientId !== input.clientId ||
        !allowedAppHost(row.app.clientId)
      ) {
        return null
      }

      // Read after the lock: the token may have been traded in while waiting.
      const [token] = await tx
        .select()
        .from(connectedAppTokens)
        .where(
          and(
            eq(connectedAppTokens.tokenHash, tokenHash),
            eq(connectedAppTokens.kind, 'refresh'),
            gt(connectedAppTokens.expiresAt, new Date()),
          ),
        )
      if (!token) return null

      if (!token.replacedAt) {
        await tx
          .update(connectedAppTokens)
          .set({ replacedAt: new Date() })
          .where(eq(connectedAppTokens.tokenHash, tokenHash))
      } else if (Date.now() - token.replacedAt.getTime() > REPLAY_GRACE_MS) {
        await endReplayedConnection(tx, row.app, 'refresh_token')
        return null
      }
      return issueTokens(tx, row.app)
    })

    if (!grant) throw new OAuthError('invalid_grant', CONNECTION_OVER)
    return grant
  }

  /** Who an access token acts as, or null when it is not good any more. */
  static async resolveAccessToken(
    accessToken: string,
  ): Promise<AppCredentials | null> {
    const now = new Date()
    const [app] = await db
      .select({
        id: connectedApps.id,
        userId: connectedApps.userId,
        clientId: connectedApps.clientId,
        access: connectedApps.access,
        lastUsedAt: connectedApps.lastUsedAt,
      })
      .from(connectedAppTokens)
      .innerJoin(
        connectedApps,
        eq(connectedAppTokens.connectedAppId, connectedApps.id),
      )
      .innerJoin(users, eq(connectedApps.userId, users.id))
      .where(
        and(
          eq(connectedAppTokens.tokenHash, hashApiKey(accessToken)),
          eq(connectedAppTokens.kind, 'access'),
          gt(connectedAppTokens.expiresAt, now),
          eq(users.active, true),
        ),
      )
    // Asked on every request, so taking a site off the list disconnects it.
    if (!app || !allowedAppHost(app.clientId)) return null

    if (
      !app.lastUsedAt ||
      now.getTime() - app.lastUsedAt.getTime() > LAST_USED_RESOLUTION_MS
    ) {
      void db
        .update(connectedApps)
        .set({ lastUsedAt: now })
        .where(eq(connectedApps.id, app.id))
        .catch((err: unknown) =>
          authLogger.error(
            { err },
            'Failed to update connected app lastUsedAt',
          ),
        )
    }

    return {
      userId: app.userId,
      access: app.access,
      scope:
        app.access === 'write'
          ? null
          : Object.fromEntries(
              RESOURCE_TYPES.map((resource) => [resource, ['read']]),
            ),
    }
  }

  /** The app is letting go of its connection (RFC 7009). */
  static async revokeToken(token: string): Promise<void> {
    const [app] = await db
      .select({ id: connectedApps.id, userId: connectedApps.userId })
      .from(connectedAppTokens)
      .innerJoin(
        connectedApps,
        eq(connectedAppTokens.connectedAppId, connectedApps.id),
      )
      .where(eq(connectedAppTokens.tokenHash, hashApiKey(token)))
    if (app) await this.disconnect(app.id, null, app.userId)
  }

  /** One person's connections, or everybody's when `userId` is null. */
  static async list(userId: string | null): Promise<Array<AdminConnectedApp>> {
    const rows = await db
      .select({
        app: connectedApps,
        userName: users.name,
        userEmail: users.email,
        live: sql<boolean>`exists (
          select 1 from ${connectedAppTokens}
          where ${connectedAppTokens.connectedAppId} = ${connectedApps.id}
            and ${connectedAppTokens.expiresAt} > now()
        )`,
      })
      .from(connectedApps)
      .innerJoin(users, eq(connectedApps.userId, users.id))
      .where(
        and(
          isNotNull(connectedApps.connectedAt),
          userId ? eq(connectedApps.userId, userId) : undefined,
        ),
      )
      .orderBy(desc(connectedApps.connectedAt))

    return rows.map(({ app, userName, userEmail, live }) => ({
      id: app.id,
      appName: app.clientName,
      appHost: new URL(app.clientId).host,
      access: app.access,
      connectedAt: (app.connectedAt ?? app.createdAt).toISOString(),
      lastUsedAt: app.lastUsedAt?.toISOString() ?? null,
      expiresAt: app.expiresAt?.toISOString() ?? null,
      status: live ? 'active' : 'expired',
      userName,
      userEmail,
    }))
  }

  /**
   * End a connection at once. `ownerId` limits it to that person's own; the
   * answer is the same for "no such connection" and "not yours".
   */
  static async disconnect(
    connectedAppId: string,
    ownerId: string | null,
    actorId: string,
  ): Promise<void> {
    await db.transaction(async (tx) => {
      const [removed] = await tx
        .delete(connectedApps)
        .where(
          and(
            eq(connectedApps.id, connectedAppId),
            ownerId ? eq(connectedApps.userId, ownerId) : undefined,
          ),
        )
        .returning()
      if (!removed) throw new NotFoundError('Connected app', connectedAppId)
      await tx.insert(authEvents).values({
        userId: removed.userId,
        eventType: 'app_disconnected',
        metadata: { clientId: removed.clientId, disconnectedBy: actorId },
      })
    })
  }
}
