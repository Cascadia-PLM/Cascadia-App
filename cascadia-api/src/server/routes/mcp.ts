// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Cascadia PLM LLC

/**
 * MCP (Model Context Protocol) endpoint — Streamable HTTP transport.
 *
 * External agents connect here to use the Cascadia PLM tools (see
 * `@/mcp/plm-server`), with one of two bearer tokens:
 *
 *   csc_...   an API key, created under Settings → API Keys (or with
 *             POST /api/v1/auth/api-keys) and pasted into the client
 *   cat_...   an access token, which an app such as Claude gets by sending a
 *             person here to sign in and approve it — see `./oauth`
 *
 * Either acts as its owner and may be narrowed; tool execution intersects the
 * scope with the user's role permissions, exactly like REST routes do.
 * Session cookies are deliberately rejected: MCP clients are non-browser
 * processes, and refusing ambient cookie credentials removes the endpoint's
 * CSRF surface entirely.
 *
 * The transport is stateless: each request builds a fresh server bound to
 * the caller's identity, so the endpoint scales horizontally with no
 * session affinity. This endpoint speaks JSON-RPC per the MCP spec, not the
 * REST envelope — it is intentionally outside the frozen /api/v1 contract.
 */

import { Hono } from 'hono'
import { StreamableHTTPTransport } from '@hono/mcp'
import { bearerChallenge } from './oauth'
import type { ToolContext } from '@/ai/tools'
import {
  ACCESS_TOKEN_PREFIX,
  ConnectedAppService,
} from '@/auth/ConnectedAppService'
import { resolveCredentials } from '@/auth/credentials'
import { createPlmMcpServer } from '@/mcp/plm-server'

const app = new Hono()

function unauthorized(message: string, challenge: string): Response {
  return new Response(
    JSON.stringify({
      jsonrpc: '2.0',
      error: { code: -32001, message },
      id: null,
    }),
    {
      status: 401,
      headers: {
        'Content-Type': 'application/json',
        // What sends an app without a token off to sign in.
        'WWW-Authenticate': challenge,
      },
    },
  )
}

/** Who is calling and what they may do, or the 401 that says how to get in. */
async function authenticate(
  request: Request,
): Promise<{ context: ToolContext; readOnly: boolean } | Response> {
  const [scheme, token] = (request.headers.get('authorization') ?? '').split(
    ' ',
  )
  if (scheme === 'Bearer' && token?.startsWith(ACCESS_TOKEN_PREFIX)) {
    const connection = await ConnectedAppService.resolveAccessToken(token)
    if (!connection) {
      return unauthorized(
        'This sign-in has expired or was disconnected. Refresh it, or connect to Cascadia again.',
        bearerChallenge(request, { invalidToken: true }),
      )
    }
    return {
      context: {
        userId: connection.userId,
        keyScope: connection.scope,
        surface: 'mcp',
      },
      readOnly: connection.access === 'read',
    }
  }

  const credentials = await resolveCredentials(request)
  if (!credentials) {
    return unauthorized(
      'Authentication required. Sign in from the app, or send an API key as "Authorization: Bearer csc_..." (create one under Settings → API Keys).',
      bearerChallenge(request),
    )
  }
  if (credentials.authMethod !== 'api_key') {
    return unauthorized(
      'The MCP endpoint does not accept browser sessions. Sign in from the app, or send an API key as "Authorization: Bearer csc_..." (create one under Settings → API Keys).',
      bearerChallenge(request),
    )
  }
  return {
    context: {
      userId: credentials.user.id,
      keyScope: credentials.scope,
      surface: 'mcp',
    },
    readOnly: false,
  }
}

app.all('/', async (c) => {
  const caller = await authenticate(c.req.raw)
  if (caller instanceof Response) return caller

  const server = createPlmMcpServer(caller.context, {
    readOnly: caller.readOnly,
  })

  // Stateless mode: no session id, one transport per request.
  const transport = new StreamableHTTPTransport({
    sessionIdGenerator: undefined,
    enableJsonResponse: true,
  })
  await server.connect(transport)

  const response = await transport.handleRequest(c)
  return response ?? c.body(null, 202)
})

export default app
