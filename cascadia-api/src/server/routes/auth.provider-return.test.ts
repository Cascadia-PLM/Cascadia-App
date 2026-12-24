// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Cascadia PLM LLC

/**
 * Coming back from GitHub — security-gate tests.
 *
 * The callback turns a provider's answer into a signed-in browser, so what is
 * pinned is what the browser is left holding: a session that is kept, and a
 * destination on this site. Both travel in cookies, and both are read here the
 * way a browser reads them rather than as the strings the route builds.
 */

import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest'
import { Hono } from 'hono'
import authRoutes from './auth'
import { TestDatabase } from '@/__tests__/helpers/db'
import { SessionManager } from '@/auth/session'

/** One `Set-Cookie` header as a browser reads it: the last Max-Age wins. */
function readSetCookie(header: string) {
  const [pair = '', ...attributes] = header.split(';')
  const maxAge = attributes
    .map((attribute) => /^\s*max-age=(\d+)\s*$/i.exec(attribute)?.[1])
    .filter((value) => value !== undefined)
    .at(-1)
  const at = pair.indexOf('=')
  return {
    name: pair.slice(0, at),
    value: pair.slice(at + 1),
    maxAge: maxAge === undefined ? null : Number(maxAge),
  }
}

describe('Coming back from GitHub', () => {
  const testDb = new TestDatabase()
  const app = new Hono().route('/api/v1/auth', authRoutes)

  beforeAll(async () => {
    vi.stubEnv('GITHUB_CLIENT_ID', 'id')
    vi.stubEnv('GITHUB_CLIENT_SECRET', 'secret')
    vi.stubGlobal('fetch', (input: string | URL | Request) => {
      const url = input instanceof Request ? input.url : String(input)
      if (url.startsWith('https://github.com/')) {
        return Promise.resolve(
          Response.json({ access_token: 'token', token_type: 'bearer' }),
        )
      }
      return Promise.resolve(
        url.endsWith('/emails')
          ? Response.json([
              { email: 'dev@example.com', primary: true, verified: true },
            ])
          : Response.json({ id: 42, login: 'dev', name: 'Dev', email: null }),
      )
    })
    await testDb.setup()
    await testDb.beginTransaction()
  })

  afterAll(async () => {
    vi.unstubAllGlobals()
    vi.unstubAllEnvs()
    await testDb.rollback()
    await testDb.teardown()
  })

  /** Out to GitHub and back, carrying the cookies a browser would. */
  async function signIn(redirect: string) {
    const out = await app.request(
      `/api/v1/auth/github?${new URLSearchParams({ redirect }).toString()}`,
    )
    const jar = out.headers.getSetCookie().map(readSetCookie)
    const state = new URL(out.headers.get('location') ?? '').searchParams.get(
      'state',
    )
    const back = await app.request(
      `/api/v1/auth/callback/github?code=c&state=${state}`,
      {
        headers: {
          Cookie: jar.map(({ name, value }) => `${name}=${value}`).join('; '),
        },
      },
    )
    return {
      location: back.headers.get('location') ?? '',
      cookies: back.headers.getSetCookie().map(readSetCookie),
    }
  }

  it('leaves the browser holding a working session', async () => {
    const { cookies } = await signIn('/parts')
    const session = cookies.find(({ name }) => name === 'session')
    expect(session?.maxAge).toBeGreaterThan(0)
    expect(
      await SessionManager.validateSession(session?.value ?? ''),
    ).toBeTruthy()
  })

  it('goes on to the page asked for, and only on this site', async () => {
    const wanted = '/oauth/authorize?request=abc'
    expect((await signIn(wanted)).location).toBe(wanted)
    for (const elsewhere of ['https://evil.example', '//evil.example']) {
      expect((await signIn(elsewhere)).location).toBe('/')
    }
  })
})
