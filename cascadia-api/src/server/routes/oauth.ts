// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Cascadia PLM LLC

/**
 * The protocol half of signing in from an app (see `@/auth/ConnectedAppService`).
 *
 * What an app talks to: the discovery documents, the authorization endpoint,
 * and the token and revocation endpoints. The half a person talks to, the
 * approval page and the list of connections, is ordinary `/api/v1/auth`.
 *
 * These speak OAuth's wire format, form bodies in and flat JSON out, rather
 * than the REST envelope, so like `/api/mcp` they sit outside `/api/v1`.
 * None of them reads a cookie, so none of them needs a CSRF check.
 */

import { Hono } from 'hono'
import { bodyLimit } from 'hono/body-limit'
import type { Context } from 'hono'
import { requestOrigin } from '@/api/cors'
import { isAppSignInEnabled } from '@/auth/app-documents'
import {
  ConnectedAppService,
  MCP_PATH,
  OAuthError,
  approvalPagePath,
} from '@/auth/ConnectedAppService'
import { authLogger } from '@/logging/logger'

const SCOPES = ['read', 'write']

const RESOURCE_METADATA_PATH = `/.well-known/oauth-protected-resource${MCP_PATH}`

/**
 * The `WWW-Authenticate` value that starts a sign-in: it tells an app that has
 * no token where to read how to get one. With sign-in switched off it only
 * names the scheme, which is what API-key clients have always been told.
 */
export function bearerChallenge(
  request: Request,
  options: { invalidToken?: boolean } = {},
): string {
  if (!isAppSignInEnabled()) return 'Bearer realm="Cascadia MCP"'
  return [
    'Bearer realm="Cascadia MCP"',
    ...(options.invalidToken ? ['error="invalid_token"'] : []),
    `resource_metadata="${requestOrigin(request)}${RESOURCE_METADATA_PATH}"`,
    `scope="${SCOPES.join(' ')}"`,
  ].join(', ')
}

/** `/.well-known`: how an app finds out where and how to sign in. */
export const wellKnown = new Hono()

function resourceMetadata(c: Context) {
  if (!isAppSignInEnabled()) return c.notFound()
  const origin = requestOrigin(c.req.raw)
  return c.json({
    resource: `${origin}${MCP_PATH}`,
    resource_name: 'Cascadia PLM',
    authorization_servers: [origin],
    scopes_supported: SCOPES,
    bearer_methods_supported: ['header'],
  })
}

// Apps look under the MCP endpoint's own path first, then at the root.
wellKnown.get(`/oauth-protected-resource${MCP_PATH}`, resourceMetadata)
wellKnown.get('/oauth-protected-resource', resourceMetadata)

wellKnown.get('/oauth-authorization-server', (c) => {
  if (!isAppSignInEnabled()) return c.notFound()
  const origin = requestOrigin(c.req.raw)
  return c.json({
    issuer: origin,
    authorization_endpoint: `${origin}/api/oauth/authorize`,
    token_endpoint: `${origin}/api/oauth/token`,
    revocation_endpoint: `${origin}/api/oauth/revoke`,
    scopes_supported: SCOPES,
    response_types_supported: ['code'],
    response_modes_supported: ['query'],
    grant_types_supported: ['authorization_code', 'refresh_token'],
    code_challenge_methods_supported: ['S256'],
    // Claude picks its published document over registering itself only when a
    // server offers both of these.
    client_id_metadata_document_supported: true,
    token_endpoint_auth_methods_supported: ['none'],
    revocation_endpoint_auth_methods_supported: ['none'],
    authorization_response_iss_parameter_supported: true,
  })
})

// Everything else here is a 404. Without this the production server answers
// an unknown path with the web app, and an app probing for a discovery
// document it might find would get a page of HTML and a 200.
wellKnown.all('/*', (c) => c.json({ error: 'not_found' }, 404))

const app = new Hono()

// Anyone may call these, and a real request is well under 4 KB.
app.use(bodyLimit({ maxSize: 64 * 1024 }))

// GET /api/oauth/authorize — where an app sends the person's browser
app.get('/authorize', (c) =>
  c.redirect(approvalPagePath(new URL(c.req.url).searchParams)),
)

/** One field of a form body; a missing or repeated one is the app's mistake. */
function field(
  form: Record<string, string | File>,
  name: string,
): string | undefined {
  const value = form[name]
  return typeof value === 'string' && value !== '' ? value : undefined
}

function required(form: Record<string, string | File>, name: string): string {
  const value = field(form, name)
  if (!value) throw new OAuthError('invalid_request', `${name} is required`)
  return value
}

// POST /api/oauth/token — a code or a refresh token, for the next tokens
app.post('/token', async (c) => {
  // A token answer must never be kept by anything between here and the app.
  c.header('Cache-Control', 'no-store')
  try {
    const form = await c.req.parseBody()
    const resource = field(form, 'resource')
    if (resource && resource !== `${requestOrigin(c.req.raw)}${MCP_PATH}`) {
      throw new OAuthError('invalid_target', `Unknown resource: ${resource}`)
    }

    const clientId = required(form, 'client_id')
    const grantType = required(form, 'grant_type')
    if (grantType === 'authorization_code') {
      return c.json(
        await ConnectedAppService.exchangeCode({
          clientId,
          code: required(form, 'code'),
          codeVerifier: required(form, 'code_verifier'),
          redirectUri: field(form, 'redirect_uri'),
        }),
      )
    }
    if (grantType === 'refresh_token') {
      return c.json(
        await ConnectedAppService.refresh({
          clientId,
          refreshToken: required(form, 'refresh_token'),
        }),
      )
    }
    throw new OAuthError(
      'unsupported_grant_type',
      `Unsupported grant_type: ${grantType}`,
    )
  } catch (error) {
    if (error instanceof OAuthError) {
      return c.json(
        { error: error.error, error_description: error.message },
        400,
      )
    }
    // Not an OAuth refusal: an app told `invalid_grant` would throw its
    // connection away over a database that was briefly unreachable.
    authLogger.error({ err: error }, 'Token request failed')
    return c.json({ error: 'server_error' }, 500)
  }
})

// POST /api/oauth/revoke — the app is letting go. Always 200: the answer for
// a token nobody holds is the one the app wanted (RFC 7009).
app.post('/revoke', async (c) => {
  const token = field(await c.req.parseBody(), 'token')
  if (token) {
    try {
      await ConnectedAppService.revokeToken(token)
    } catch (error) {
      authLogger.error({ err: error }, 'Token revocation failed')
      return c.json({ error: 'server_error' }, 500)
    }
  }
  return c.body(null, 200)
})

export default app
