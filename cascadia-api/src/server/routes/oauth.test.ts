// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Cascadia PLM LLC

/**
 * Signing in from an app — security-gate tests.
 *
 * These endpoints hand somebody's access to Cascadia to a program they do not
 * run, so what is pinned here is who gets in and how they are put out again:
 *
 *  - only an app on an allowed site, sent back only where it says it lives
 *  - a code or a token is good for one app, one person and one use, and a
 *    second use of either ends the connection for everybody holding it
 *  - a connection reaches the MCP endpoint and nothing else, never does more
 *    than its owner, and ends when the owner, an administrator or a setting
 *    says so
 *
 * Everything runs over HTTP against the real routes. Only the document the app
 * publishes about itself, which lives on somebody else's server, is made up.
 *
 * Run: npx vitest run cascadia-api/src/server/routes/oauth.test.ts
 */

import { createHash, randomBytes } from 'node:crypto'
import {
  afterAll,
  afterEach,
  beforeAll,
  beforeEach,
  describe,
  expect,
  it,
  vi,
} from 'vitest'
import { Hono } from 'hono'
import { eq } from 'drizzle-orm'
import adminRoutes from './admin'
import authRoutes from './auth'
import mcpRoutes from './mcp'
import oauthRoutes, { wellKnown } from './oauth'
import programRoutes from './programs'
import type { TestUser } from '@/__tests__/fixtures/users'
import { TestDatabase } from '@/__tests__/helpers/db'
import { insertTestUserWithRole } from '@/__tests__/fixtures/users'
import { generateApiKey, getKeyPrefix, hashApiKey } from '@/auth/api-key-utils'
import { permissionService } from '@/auth/permission-service'
import { SessionManager } from '@/auth/session'
import { apiKeys } from '@/db/schema/api-keys'
import { connectedAppTokens, connectedApps } from '@/db/schema/connected-apps'
import { users } from '@/db/schema/users'
import '@/items/registerItemTypes.server'

const ORIGIN = 'http://localhost'
const HOSTED = 'https://claude.ai/oauth/hosted'
const TERMINAL = 'https://claude.ai/oauth/terminal'
const HOSTED_RETURN = 'https://claude.ai/api/mcp/auth_callback'

interface Tokens {
  access_token: string
  refresh_token: string
  expires_in: number
  scope: string
}

describe('Signing in from an app', () => {
  const testDb = new TestDatabase()
  const app = new Hono()
    .route('/api/mcp', mcpRoutes)
    .route('/api/oauth', oauthRoutes)
    .route('/.well-known', wellKnown)
    .route('/api/v1/auth', authRoutes)
    .route('/api/v1/admin', adminRoutes)
    .route('/api/v1/programs', programRoutes)

  let documents: Record<string, unknown>
  let engineer: TestUser
  let cookie: string

  beforeAll(() => testDb.setup())
  afterAll(() => testDb.teardown())

  beforeEach(async () => {
    await testDb.beginTransaction()
    permissionService.clearCache()
    documents = {
      [HOSTED]: {
        client_id: HOSTED,
        client_name: 'Claude',
        redirect_uris: [HOSTED_RETURN],
        token_endpoint_auth_method: 'none',
      },
      [TERMINAL]: {
        client_id: TERMINAL,
        client_name: 'Claude Code',
        redirect_uris: [
          'http://localhost/callback',
          'http://127.0.0.1/callback',
        ],
      },
    }
    vi.stubGlobal('fetch', (url: string) =>
      Promise.resolve(
        url in documents
          ? Response.json(documents[url])
          : new Response('', { status: 404 }),
      ),
    )
    engineer = (await insertTestUserWithRole(testDb.db, 'Administrator')).user
    cookie = await sessionCookie(engineer.id)
  })

  afterEach(async () => {
    vi.unstubAllGlobals()
    vi.unstubAllEnvs()
    await testDb.rollback()
  })

  async function sessionCookie(userId: string): Promise<string> {
    const { sessionToken } = await SessionManager.createSession(userId)
    return `session=${sessionToken}`
  }

  /** A key with everything its owner may do, for comparison. */
  async function mintKey(): Promise<string> {
    const rawKey = generateApiKey()
    await testDb.db.insert(apiKeys).values({
      userId: engineer.id,
      name: 'key',
      keyHash: hashApiKey(rawKey),
      keyPrefix: getKeyPrefix(rawKey),
    })
    return rawKey
  }

  // ── The steps of a sign-in, as an app and a browser take them ──────────

  /** The app sends the browser here; the answer is the approval page. */
  async function askToConnect(overrides: Record<string, string> = {}) {
    const verifier = randomBytes(32).toString('base64url')
    const query = new URLSearchParams({
      client_id: HOSTED,
      redirect_uri: HOSTED_RETURN,
      response_type: 'code',
      code_challenge: createHash('sha256').update(verifier).digest('base64url'),
      code_challenge_method: 'S256',
      state: 'a+b/c=&d',
      resource: `${ORIGIN}/api/mcp`,
      ...overrides,
    })
    const res = await app.request(`/api/oauth/authorize?${query.toString()}`)
    const page = new URL(res.headers.get('location') ?? '', ORIGIN)
    return { verifier, request: page.searchParams.get('request') ?? '' }
  }

  function answer(
    request: string,
    access: 'read' | 'write' | null,
    headers: Record<string, string> = { Cookie: cookie },
  ) {
    return app.request('/api/v1/auth/connected-apps/request', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', ...headers },
      body: JSON.stringify({ request, access }),
    })
  }

  async function approve(
    overrides: Record<string, string> = {},
    access: 'read' | 'write' = 'write',
    headers?: Record<string, string>,
  ) {
    const { verifier, request } = await askToConnect(overrides)
    const res = await answer(request, access, headers)
    expect(res.status).toBe(200)
    const { data } = (await res.json()) as { data: { redirectTo: string } }
    const returned = new URL(data.redirectTo)
    return {
      verifier,
      returned,
      code: returned.searchParams.get('code') ?? '',
    }
  }

  function tokenRequest(form: Record<string, string>) {
    return app.request('/api/oauth/token', {
      method: 'POST',
      body: new URLSearchParams(form),
    })
  }

  function exchange(
    code: string,
    verifier: string,
    overrides: Record<string, string> = {},
  ) {
    return tokenRequest({
      grant_type: 'authorization_code',
      client_id: HOSTED,
      redirect_uri: HOSTED_RETURN,
      code,
      code_verifier: verifier,
      ...overrides,
    })
  }

  function refresh(token: string, clientId = HOSTED) {
    return tokenRequest({
      grant_type: 'refresh_token',
      client_id: clientId,
      refresh_token: token,
    })
  }

  async function connect(
    access: 'read' | 'write' = 'write',
    headers?: Record<string, string>,
  ): Promise<Tokens> {
    const { code, verifier } = await approve({}, access, headers)
    const res = await exchange(code, verifier)
    expect(res.status).toBe(200)
    return (await res.json()) as Tokens
  }

  function mcp(token: string | null, method = 'tools/list', params = {}) {
    return app.request('/api/mcp', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Accept: 'application/json, text/event-stream',
        ...(token ? { Authorization: `Bearer ${token}` } : {}),
      },
      body: JSON.stringify({ jsonrpc: '2.0', id: 1, method, params }),
    })
  }

  async function toolNames(token: string): Promise<Array<string>> {
    const res = await mcp(token)
    const body = (await res.json()) as {
      result: { tools: Array<{ name: string }> }
    }
    return body.result.tools.map((tool) => tool.name)
  }

  async function expectRefused(res: Response): Promise<void> {
    expect(res.status).toBe(400)
    expect(await res.json()).toMatchObject({ error: 'invalid_grant' })
  }

  async function connectionId(): Promise<string> {
    const [row] = await testDb.db.select().from(connectedApps)
    return row?.id ?? ''
  }

  // ── Getting in ─────────────────────────────────────────────────────────

  it('leads an app from a refused request to a working connection', async () => {
    const refused = await mcp(null)
    expect(refused.status).toBe(401)
    const metadataUrl = /resource_metadata="([^"]+)"/.exec(
      refused.headers.get('www-authenticate') ?? '',
    )?.[1]
    const resource = (await (await app.request(metadataUrl ?? '')).json()) as {
      resource: string
      authorization_servers: Array<string>
    }
    expect(resource.resource).toBe(`${ORIGIN}/api/mcp`)
    const server = (await (
      await app.request(
        `${resource.authorization_servers[0] ?? ''}/.well-known/oauth-authorization-server`,
      )
    ).json()) as Record<string, unknown>
    // Without this pair Claude would try to register itself instead.
    expect(server).toMatchObject({
      issuer: ORIGIN,
      client_id_metadata_document_supported: true,
      token_endpoint_auth_methods_supported: ['none'],
      code_challenge_methods_supported: ['S256'],
    })

    const { code, verifier, returned } = await approve()
    expect(`${returned.origin}${returned.pathname}`).toBe(HOSTED_RETURN)
    expect(returned.searchParams.get('state')).toBe('a+b/c=&d')
    expect(returned.searchParams.get('iss')).toBe(ORIGIN)

    const granted = await exchange(code, verifier)
    expect(granted.headers.get('cache-control')).toBe('no-store')
    const tokens = (await granted.json()) as Tokens
    expect(await toolNames(tokens.access_token)).toContain('search_items')
  })

  it('stores no code or token in a form that could be used', async () => {
    const { code, verifier } = await approve()
    const tokens = (await (await exchange(code, verifier)).json()) as Tokens
    const stored = JSON.stringify([
      await testDb.db.select().from(connectedApps),
      await testDb.db.select().from(connectedAppTokens),
    ])
    for (const secret of [code, tokens.access_token, tokens.refresh_token]) {
      expect(stored).not.toContain(secret)
    }
  })

  it('needs the person themselves: no session, no approval', async () => {
    const { request } = await askToConnect()
    expect((await answer(request, 'write', {})).status).toBe(401)

    const { access_token } = await connect()
    for (const token of [await mintKey(), access_token]) {
      const headers = { Authorization: `Bearer ${token}` }
      expect((await answer(request, 'write', headers)).status).toBe(401)
    }
  })

  it('sends a refusal back without a code', async () => {
    const { request } = await askToConnect()
    const res = await answer(request, null)
    const { data } = (await res.json()) as { data: { redirectTo: string } }
    const returned = new URL(data.redirectTo)
    expect(returned.searchParams.get('error')).toBe('access_denied')
    expect(returned.searchParams.has('code')).toBe(false)
    expect(await testDb.db.select().from(connectedApps)).toHaveLength(0)
  })

  it('accepts a program on this computer on any port', async () => {
    const { returned } = await approve({
      client_id: TERMINAL,
      redirect_uri: 'http://localhost:53682/callback',
    })
    expect(returned.host).toBe('localhost:53682')
  })

  it.each([
    ['another site', { redirect_uri: 'https://evil.example/callback' }],
    ['another page of the same site', { redirect_uri: `${HOSTED_RETURN}/x` }],
    ['an added query', { redirect_uri: `${HOSTED_RETURN}?next=evil` }],
    ['this computer, for a hosted app', { redirect_uri: 'http://localhost/' }],
    [
      'a name that only starts like this computer',
      {
        client_id: TERMINAL,
        redirect_uri: 'http://localhost.evil.example/callback',
      },
    ],
    [
      'a name hidden behind a login',
      {
        client_id: TERMINAL,
        redirect_uri: 'http://localhost:80@evil.example/callback',
      },
    ],
    [
      'another path on this computer',
      { client_id: TERMINAL, redirect_uri: 'http://localhost:1234/other' },
    ],
    ['a script', { redirect_uri: 'javascript:alert(1)' }],
    ['another server', { resource: 'https://other.example/api/mcp' }],
    ['an unprotected code', { code_challenge_method: 'plain' }],
    ['a site that is not allowed', { client_id: 'https://evil.example/app' }],
    ['an allowed site over http', { client_id: 'http://claude.ai/oauth/x' }],
    [
      'an allowed name hiding another site',
      { client_id: 'https://claude.ai@evil.example/app' },
    ],
    ['an app its site does not publish', { client_id: `${HOSTED}-unknown` }],
  ])('refuses a request naming %s', async (_name, overrides) => {
    const { request } = await askToConnect(overrides)
    for (const access of ['write', null] as const) {
      const res = await answer(request, access)
      expect(res.status).toBeGreaterThanOrEqual(400)
      expect(await res.text()).not.toContain('redirectTo')
    }
  })

  it.each([
    ['names another app', { client_id: TERMINAL }],
    ['holds a key it was not asked for', { token_endpoint_auth_method: 'x' }],
    ['lists nowhere to return to', { redirect_uris: [] }],
  ])('refuses an app whose document %s', async (_name, change) => {
    documents[HOSTED] = { ...(documents[HOSTED] as object), ...change }
    const { request } = await askToConnect()
    expect((await answer(request, 'write')).status).toBe(400)
  })

  // ── Codes and tokens ───────────────────────────────────────────────────

  it('gives nothing for a code without everything that belongs to it', async () => {
    const { code, verifier } = await approve()
    await expectRefused(await exchange(code, 'x'.repeat(43)))
    await expectRefused(await exchange(code, verifier, { client_id: TERMINAL }))
    await expectRefused(
      await exchange(code, verifier, { redirect_uri: `${HOSTED_RETURN}/x` }),
    )
    await testDb.db
      .update(connectedApps)
      .set({ codeExpiresAt: new Date(Date.now() - 1000) })
    await expectRefused(await exchange(code, verifier))
  })

  it('ends the connection when a code is used twice', async () => {
    const { code, verifier } = await approve()
    const tokens = (await (await exchange(code, verifier)).json()) as Tokens
    await expectRefused(await exchange(code, verifier))
    expect((await mcp(tokens.access_token)).status).toBe(401)
    await expectRefused(await refresh(tokens.refresh_token))
  })

  it('replaces the refresh token, forgiving a retry but not a copy', async () => {
    const first = await connect()
    const second = (await (await refresh(first.refresh_token)).json()) as Tokens
    expect(second.refresh_token).not.toBe(first.refresh_token)
    expect((await mcp(second.access_token)).status).toBe(200)

    // The answer was lost and the app asks again straight away.
    expect((await refresh(first.refresh_token)).status).toBe(200)

    // The same token turning up later is somebody else holding it.
    await testDb.db
      .update(connectedAppTokens)
      .set({ replacedAt: new Date(Date.now() - 10 * 60_000) })
      .where(eq(connectedAppTokens.tokenHash, hashApiKey(first.refresh_token)))
    await expectRefused(await refresh(first.refresh_token))
    await expectRefused(await refresh(second.refresh_token))
    expect((await mcp(second.access_token)).status).toBe(401)
  })

  it('does not read an endless request', async () => {
    const res = await tokenRequest({ client_id: 'x'.repeat(100_000) })
    expect(res.status).toBe(413)
  })

  it('keeps each token to its own app and its own purpose', async () => {
    const { access_token, refresh_token } = await connect()
    await expectRefused(await refresh(refresh_token, TERMINAL))
    await expectRefused(await refresh(access_token))
    expect((await mcp(refresh_token)).status).toBe(401)
  })

  it('refuses expired tokens', async () => {
    const { access_token, refresh_token } = await connect()
    await testDb.db
      .update(connectedAppTokens)
      .set({ expiresAt: new Date(Date.now() - 1000) })
    expect((await mcp(access_token)).status).toBe(401)
    await expectRefused(await refresh(refresh_token))
  })

  it('never issues a token that outlives the connection', async () => {
    const { refresh_token } = await connect()
    const end = new Date(Date.now() + 60_000)
    await testDb.db.update(connectedApps).set({ expiresAt: end })
    expect((await refresh(refresh_token)).status).toBe(200)
    const newest = await testDb.db.select().from(connectedAppTokens)
    const issued = newest.filter((token) => token.expiresAt <= end)
    expect(issued).toHaveLength(2)
  })

  // ── What a connection may do ───────────────────────────────────────────

  it('opens the MCP endpoint and not the REST API', async () => {
    const { access_token } = await connect()
    const rest = async (token: string) =>
      (
        await app.request('/api/v1/programs', {
          headers: { Authorization: `Bearer ${token}` },
        })
      ).status
    expect((await mcp(access_token)).status).toBe(200)
    expect(await rest(await mintKey())).toBe(200)
    expect(await rest(access_token)).toBe(401)
  })

  it('cannot write when only reading was approved', async () => {
    const { access_token } = await connect('read')
    const reading = await toolNames(access_token)
    const all = await toolNames((await connect('write')).access_token)
    const writeTools = all.filter((name) => !reading.includes(name))
    expect(reading).toContain('search_items')
    expect(writeTools).toContain('create_item')

    // Not listed is not the same as not callable, so call each one.
    for (const name of writeTools) {
      const res = await mcp(access_token, 'tools/call', { name, arguments: {} })
      const body = (await res.json()) as {
        error?: unknown
        result?: { isError?: boolean }
      }
      expect(body.error !== undefined || body.result?.isError).toBeTruthy()
    }
  })

  it('grants no more than the app asked for', async () => {
    const { code, verifier } = await approve({ scope: 'read' }, 'write')
    const res = await exchange(code, verifier)
    expect(await res.json()).toMatchObject({ scope: 'read' })
  })

  it('grants no more than its owner holds', async () => {
    const viewer = (await insertTestUserWithRole(testDb.db, 'View Only')).user
    const { access_token } = await connect('write', {
      Cookie: await sessionCookie(viewer.id),
    })
    const res = await mcp(access_token, 'tools/call', {
      name: 'create_item',
      arguments: { itemType: 'Part', name: 'Bracket' },
    })
    expect(await res.text()).toMatch(/permission/i)
  })

  // ── Getting out ────────────────────────────────────────────────────────

  it('ends when its owner disconnects it, and only its owner can', async () => {
    const { access_token, refresh_token } = await connect()
    const id = await connectionId()
    const other = (await insertTestUserWithRole(testDb.db, 'View Only')).user
    const otherCookie = await sessionCookie(other.id)

    const byOther = await app.request(`/api/v1/auth/connected-apps/${id}`, {
      method: 'DELETE',
      headers: { Cookie: otherCookie },
    })
    expect(byOther.status).toBe(404)
    const asAdmin = await app.request(`/api/v1/admin/connected-apps/${id}`, {
      method: 'DELETE',
      headers: { Cookie: otherCookie },
    })
    expect(asAdmin.status).toBe(403)
    const othersList = await app.request('/api/v1/auth/connected-apps', {
      headers: { Cookie: otherCookie },
    })
    expect(await othersList.text()).not.toContain(id)
    expect((await mcp(access_token)).status).toBe(200)

    const byOwner = await app.request(`/api/v1/auth/connected-apps/${id}`, {
      method: 'DELETE',
      headers: { Cookie: cookie },
    })
    expect(byOwner.status).toBe(200)
    expect((await mcp(access_token)).status).toBe(401)
    await expectRefused(await refresh(refresh_token))
  })

  it('ends when the app gives its token back', async () => {
    const { access_token, refresh_token } = await connect()
    const res = await app.request('/api/oauth/revoke', {
      method: 'POST',
      body: new URLSearchParams({ token: refresh_token }),
    })
    expect(res.status).toBe(200)
    expect((await mcp(access_token)).status).toBe(401)
  })

  it('stops working when its owner is deactivated', async () => {
    const { access_token, refresh_token } = await connect()
    await testDb.db
      .update(users)
      .set({ active: false })
      .where(eq(users.id, engineer.id))
    expect((await mcp(access_token)).status).toBe(401)
    await expectRefused(await refresh(refresh_token))
  })

  it.each(['off', 'other.example'])(
    'stops working when the allowed sites become "%s"',
    async (hosts) => {
      const { access_token, refresh_token } = await connect()
      vi.stubEnv('CONNECTED_APP_HOSTS', hosts)
      expect((await mcp(access_token)).status).toBe(401)
      await expectRefused(await refresh(refresh_token))
    },
  )

  it('says nothing about signing in when it is switched off', async () => {
    vi.stubEnv('CONNECTED_APP_HOSTS', 'off')
    const refused = await mcp(null)
    expect(refused.status).toBe(401)
    expect(refused.headers.get('www-authenticate')).not.toContain('metadata')
    for (const path of [
      'oauth-protected-resource/api/mcp',
      'oauth-protected-resource',
      'oauth-authorization-server',
    ]) {
      expect((await app.request(`/.well-known/${path}`)).status).toBe(404)
    }
  })
})
