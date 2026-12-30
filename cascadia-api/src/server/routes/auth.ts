// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Cascadia PLM LLC

import { Hono } from 'hono'
import { decodeIdToken, generateCodeVerifier, generateState } from 'arctic'
import { z } from 'zod'
import { SettingKeys } from '@cascadia/commons/config/SettingKeys'
import { safeReturnPath } from '@cascadia/commons/auth/return-path'
import { tagged } from '../adapter'
import { enabledModules } from '@/modules/enablement'
import { apiHandler } from '@/api/handler'
import { AuthService, OAuthAccountRequiredError } from '@/auth/AuthService'
import { UserService } from '@/auth/UserService'
import { hashSessionToken } from '@/auth/password'
import { SessionManager } from '@/auth/session'
import { AccessControlService } from '@/auth/AccessControlService'
import { permissionService } from '@/auth/permission-service'
import {
  buildClearSessionCookie,
  buildSessionCookie,
  secureCookies,
} from '@/auth/cookie'
import { getSessionTokenFromRequest } from '@/auth/server'
import {
  getAllowedGoogleDomains,
  getGitHubProvider,
  getGoogleProvider,
  isGitHubOAuthConfigured,
  isGoogleAccountPermitted,
  isGoogleOAuthConfigured,
} from '@/auth/oauth'
import { SettingsService } from '@/config/SettingsService'
import { ApiKeyService } from '@/auth/ApiKeyService'
import { ConnectedAppService, MCP_PATH } from '@/auth/ConnectedAppService'
import { isAppSignInEnabled } from '@/auth/app-documents'
import { requestOrigin } from '@/api/cors'
import { AuthenticationError } from '@/errors'
import { db } from '@/db'
import { authEvents } from '@/db/schema/users'
import { resolveClientIp } from '@/api/client-ip'

const adapt = tagged('Auth')

/**
 * Credential bodies.
 *
 * These are the API's login and password-change doors, so the schemas do the
 * least that is honest: require the fields, and cap their length so an
 * unbounded string never reaches the hasher or the user lookup. Minimum
 * password length stays with `UserService`, which is what stores it — a second
 * opinion here would be a second place to change.
 *
 * They deliberately do **not** narrow further. A login schema that rejected,
 * say, an over-long username with a distinct 400 would be a way to probe what
 * the server considers well-formed; every rejection here is the same shape.
 */
const MAX_CREDENTIAL = 512

const loginSchema = z.object({
  username: z.string().min(1).max(MAX_CREDENTIAL),
  password: z.string().min(1).max(MAX_CREDENTIAL),
})

const changePasswordSchema = z.object({
  password: z.string().min(1, 'Password is required').max(MAX_CREDENTIAL),
  currentPassword: z
    .string()
    .min(1, 'Current password is required')
    .max(MAX_CREDENTIAL),
})

/** A permission grant map: resource → actions. */
const permissionMapSchema = z.record(
  z.string().max(100),
  z.array(z.string().max(100)).max(100),
)

const createApiKeySchema = z.object({
  name: z.string().min(1).max(200),
  permissions: permissionMapSchema.nullish(),
  roles: z.array(z.string().uuid()).max(100).optional(),
  expiresAt: z.string().datetime().optional(),
})

const updateApiKeySchema = z.object({
  name: z.string().min(1).max(200).optional(),
  permissions: permissionMapSchema.nullish(),
  roles: z.array(z.string().uuid()).max(100).nullish(),
})

const app = new Hono()

/** Parse a request's Cookie header into a plain object. */
function readCookies(request: Request): Record<string, string> {
  return Object.fromEntries(
    (request.headers.get('cookie') || '')
      .split('; ')
      .filter(Boolean)
      .map((c) => {
        const [key, ...v] = c.split('=')
        return [key, v.join('=')]
      }),
  )
}

/**
 * Redirect back to the login page with an error code.
 *
 * The codes are matched against OAUTH_ERROR_MESSAGES in
 * cascadia-web/src/routes/login.tsx, so a new code needs a message there or
 * the page shows a generic fallback. The page the person was on their way to
 * goes along, so trying again still ends up there.
 */
function loginRedirect(request: Request, error: string): Response {
  const search = new URLSearchParams({ error })
  const returnPath = readReturnPath(request)
  if (returnPath !== '/') search.set('redirect', returnPath)
  return new Response(null, {
    status: 302,
    headers: { Location: `/login?${search.toString()}` },
  })
}

/**
 * OAuth state and PKCE verifier cookies. Short-lived and single-purpose: they
 * exist only between the redirect out to the provider and the callback coming
 * back, and are cleared on the way through.
 */
function buildOAuthCookie(name: string, value: string, maxAge = 600): string {
  const parts = [
    `${name}=${value}`,
    'HttpOnly',
    'Path=/',
    `Max-Age=${maxAge}`,
    // Lax, not Strict: the callback arrives as a cross-site top-level
    // navigation from the provider, and Strict would withhold the cookie.
    'SameSite=Lax',
  ]
  if (secureCookies()) parts.push('Secure')
  return parts.join('; ')
}

const RETURN_PATH_COOKIE = 'oauth_return_path'

/**
 * Keep the page a person was on their way to across the trip to a provider,
 * which sends them back to one fixed address. Checked on the way in and again
 * on the way out, since a cookie is a value the browser holds.
 */
function buildReturnPathCookie(request: Request): string {
  const wanted = new URL(request.url, 'http://localhost').searchParams.get(
    'redirect',
  )
  return buildOAuthCookie(
    RETURN_PATH_COOKIE,
    new URLSearchParams({ to: safeReturnPath(wanted) }).toString(),
  )
}

function readReturnPath(request: Request): string {
  const stored = readCookies(request)[RETURN_PATH_COOKIE]
  return safeReturnPath(new URLSearchParams(stored).get('to'))
}

// POST /api/auth/login
app.post(
  '/login',
  adapt(
    apiHandler(
      { public: true, rateLimit: 'login', body: loginSchema },
      async ({ request, body: { username, password } }) => {
        const result = await AuthService.login({
          username,
          password,
          ipAddress: resolveClientIp(request),
          userAgent: request.headers.get('user-agent') || 'unknown',
        })

        return new Response(
          JSON.stringify({
            data: { success: result.success, user: result.user },
          }),
          {
            status: 200,
            headers: {
              'Content-Type': 'application/json',
              'Set-Cookie': buildSessionCookie(result.sessionToken),
            },
          },
        )
      },
    ),
  ),
)

// POST /api/auth/logout
app.post(
  '/logout',
  adapt(
    apiHandler({ public: true }, async ({ request }) => {
      const cookieHeader = request.headers.get('cookie')
      const sessionToken = AuthService.parseSessionFromCookie(cookieHeader)

      if (!sessionToken) {
        throw new AuthenticationError('No session found')
      }

      await AuthService.logout({
        sessionToken,
        ipAddress: resolveClientIp(request),
      })

      return new Response(JSON.stringify({ data: { success: true } }), {
        status: 200,
        headers: {
          'Content-Type': 'application/json',
          'Set-Cookie': buildClearSessionCookie(),
        },
      })
    }),
  ),
)

// GET /api/auth/session
app.get(
  '/session',
  adapt(
    apiHandler({ public: true }, async ({ request }) => {
      try {
        const sessionToken = getSessionTokenFromRequest(request)
        if (!sessionToken) {
          return { authenticated: false }
        }

        const sessionData = await SessionManager.validateSession(sessionToken)
        if (!sessionData) {
          return { authenticated: false }
        }

        // Surface first-time-setup state alongside the session so the
        // root route can decide whether to redirect to /setup without a
        // second per-navigation fetch. Wrapped so a settings/role-check
        // failure can't break login.
        let setupStatus: {
          completed: boolean
          isAdmin: boolean
        } = {
          completed: true,
          isAdmin: false,
        }
        try {
          const [completedRaw, isAdmin] = await Promise.all([
            SettingsService.getValue(SettingKeys.SETUP_COMPLETED),
            AccessControlService.hasCrossProgramAccess(sessionData.user.id),
          ])
          setupStatus = {
            completed: completedRaw === 'true',
            isAdmin,
          }
        } catch {
          // Default to "completed" so a transient failure doesn't lock
          // an admin out into the wizard. The wizard is also reachable
          // manually from the admin index.
        }

        return {
          authenticated: true,
          user: {
            id: sessionData.user.id,
            email: sessionData.user.email,
            name: sessionData.user.name,
          },
          setupStatus,
          // Which feature modules this deployment runs, so the client can
          // decide what to offer without a request of its own. Presentation
          // only: the API gate answers for itself.
          modules: enabledModules(),
        }
      } catch {
        return { authenticated: false }
      }
    }),
  ),
)

// PUT /api/auth/password — change the signed-in user's local password
app.put(
  '/password',
  adapt(
    apiHandler(
      {
        // Deliberately session-only: an API key must not be able to replace
        // the interactive credentials of its owner. This was a hand-rolled
        // `authorization` header check, which the option now states.
        authMethod: 'session',
        rateLimit: 'login',
        body: changePasswordSchema,
      },
      async ({ request, body, user }) => {
        // Reached only with a session, so a token is present — but it is read
        // again here because the *current* session is the one kept alive when
        // the change revokes the others.
        const sessionToken = getSessionTokenFromRequest(request)
        if (!sessionToken) {
          throw new AuthenticationError('Session authentication required')
        }

        const { password, currentPassword } = body

        const currentSessionId = await hashSessionToken(sessionToken)
        await db.transaction(async (tx) => {
          await UserService.changePassword(
            user.id,
            password,
            currentPassword,
            currentSessionId,
            tx,
          )

          await tx.insert(authEvents).values({
            userId: user.id,
            eventType: 'password_changed',
            ipAddress: resolveClientIp(request),
            metadata: { method: 'self_service' },
          })
        })

        return { success: true }
      },
    ),
  ),
)

// GET /api/auth/permissions
app.get(
  '/permissions',
  adapt(
    apiHandler({}, async ({ user }) => {
      const [userRoles, userPermissions] = await Promise.all([
        permissionService.getUserRoles(user.id),
        permissionService.getUserPermissions(user.id),
      ])

      return {
        user: {
          id: user.id,
          email: user.email,
          name: user.name,
        },
        roles: userRoles,
        permissions: userPermissions,
      }
    }),
  ),
)

// GET /api/auth/providers — which OAuth buttons the login page should offer
app.get(
  '/providers',
  adapt(
    apiHandler(
      {
        public: true,
        openapi: {
          summary: 'Which OAuth providers are configured',
          description:
            'Drives which sign-in buttons the login page offers. Fixed at process start from the environment.',
          responses: {
            200: {
              schema: z.object({
                github: z.boolean(),
                google: z.boolean(),
              }),
            },
          },
        },
      },
      // eslint-disable-next-line @typescript-eslint/require-await -- apiHandler signature requires async
      async () => {
        return {
          github: isGitHubOAuthConfigured(),
          google: isGoogleOAuthConfigured(),
        }
      },
    ),
  ),
)

// GET /api/auth/github
app.get(
  '/github',
  adapt(
    // eslint-disable-next-line @typescript-eslint/require-await -- apiHandler signature requires async
    apiHandler({ public: true }, async ({ request }) => {
      const github = getGitHubProvider()
      const state = generateState()
      const url = github.createAuthorizationURL(state, ['user:email'])

      const headers = new Headers({ Location: url.toString() })
      headers.append(
        'Set-Cookie',
        buildOAuthCookie('github_oauth_state', state),
      )
      headers.append('Set-Cookie', buildReturnPathCookie(request))

      return new Response(null, { status: 302, headers })
    }),
  ),
)

// GET /api/auth/callback/github
app.get(
  '/callback/github',
  adapt(
    apiHandler({ public: true }, async ({ request }) => {
      const url = new URL(request.url, 'http://localhost')
      const code = url.searchParams.get('code')
      const state = url.searchParams.get('state')

      if (!code || !state) {
        return loginRedirect(request, 'missing_params')
      }

      // Validate state against cookie
      const cookies = readCookies(request)

      const storedState = cookies['github_oauth_state']
      if (!storedState || storedState !== state) {
        return loginRedirect(request, 'invalid_state')
      }

      try {
        const github = getGitHubProvider()
        const tokens = await github.validateAuthorizationCode(code)
        const accessToken = tokens.accessToken()

        const [userResponse, emailsResponse] = await Promise.all([
          fetch('https://api.github.com/user', {
            headers: { Authorization: `Bearer ${accessToken}` },
          }),
          fetch('https://api.github.com/user/emails', {
            headers: { Authorization: `Bearer ${accessToken}` },
          }),
        ])

        if (!userResponse.ok) {
          return loginRedirect(request, 'github_api_error')
        }

        const githubUser = (await userResponse.json()) as {
          id: number
          login: string
          name: string | null
          email: string | null
        }

        let email = githubUser.email
        if (!email && emailsResponse.ok) {
          const emails = (await emailsResponse.json()) as Array<{
            email: string
            primary: boolean
            verified: boolean
          }>
          const primary = emails.find((e) => e.primary && e.verified)
          email =
            primary?.email || emails.find((e) => e.verified)?.email || null
        }

        if (!email) {
          return loginRedirect(request, 'no_email')
        }

        const result = await AuthService.loginWithOAuth({
          provider: 'github',
          providerId: String(githubUser.id),
          email,
          name: githubUser.name || githubUser.login,
          ipAddress: resolveClientIp(request),
          userAgent: request.headers.get('user-agent') || 'unknown',
        })

        // One header per cookie. Joined into one, the browser reads a single
        // cookie whose last `Max-Age=0` applies to the session itself.
        const headers = new Headers({ Location: readReturnPath(request) })
        headers.append('Set-Cookie', buildSessionCookie(result.sessionToken))
        headers.append(
          'Set-Cookie',
          buildOAuthCookie('github_oauth_state', '', 0),
        )
        headers.append(
          'Set-Cookie',
          buildOAuthCookie(RETURN_PATH_COOKIE, '', 0),
        )

        return new Response(null, { status: 302, headers })
      } catch (error) {
        // Expected, and worth its own sentence: nothing failed, the person
        // has no account and this deployment does not make one for them.
        if (error instanceof OAuthAccountRequiredError) {
          return loginRedirect(request, 'no_account')
        }
        console.error('GitHub OAuth error:', error)
        return loginRedirect(request, 'oauth_failed')
      }
    }),
  ),
)

// GET /api/auth/google
app.get(
  '/google',
  adapt(
    // eslint-disable-next-line @typescript-eslint/require-await -- apiHandler signature requires async
    apiHandler({ public: true }, async ({ request }) => {
      const google = getGoogleProvider()
      const state = generateState()
      const codeVerifier = generateCodeVerifier()

      // openid and email are what the id token claims below are read from;
      // profile supplies the display name.
      const url = google.createAuthorizationURL(state, codeVerifier, [
        'openid',
        'email',
        'profile',
      ])

      // A hint to Google's account chooser so people with several accounts
      // signed in land on the right one. Purely cosmetic — it is a request
      // parameter the user can edit, so the callback still verifies `hd`
      // itself and does not trust this having been honoured.
      const [onlyDomain, ...otherDomains] = getAllowedGoogleDomains()
      if (onlyDomain && otherDomains.length === 0) {
        url.searchParams.set('hd', onlyDomain)
      }

      const headers = new Headers({ Location: url.toString() })
      headers.append(
        'Set-Cookie',
        buildOAuthCookie('google_oauth_state', state),
      )
      headers.append(
        'Set-Cookie',
        buildOAuthCookie('google_oauth_verifier', codeVerifier),
      )
      headers.append('Set-Cookie', buildReturnPathCookie(request))

      return new Response(null, { status: 302, headers })
    }),
  ),
)

// GET /api/auth/callback/google
app.get(
  '/callback/google',
  adapt(
    apiHandler({ public: true }, async ({ request }) => {
      const url = new URL(request.url, 'http://localhost')
      const code = url.searchParams.get('code')
      const state = url.searchParams.get('state')

      if (!code || !state) {
        return loginRedirect(request, 'missing_params')
      }

      const cookies = readCookies(request)
      const storedState = cookies['google_oauth_state']
      const codeVerifier = cookies['google_oauth_verifier']

      if (!storedState || storedState !== state || !codeVerifier) {
        return loginRedirect(request, 'invalid_state')
      }

      try {
        const google = getGoogleProvider()
        const tokens = await google.validateAuthorizationCode(
          code,
          codeVerifier,
        )

        // Decoded, not signature-verified — and that is correct here. This
        // token came straight back from Google's token endpoint over TLS in
        // the exchange above, rather than being presented by the browser, so
        // there is no untrusted party between Google and this line.
        const claims = decodeIdToken(tokens.idToken()) as {
          sub?: string
          email?: string
          email_verified?: boolean
          name?: string
          hd?: string
        }

        if (!claims.sub || !claims.email) {
          return loginRedirect(request, 'google_api_error')
        }

        if (claims.email_verified !== true) {
          return loginRedirect(request, 'email_unverified')
        }

        // The organisation restriction, when one is configured: the only thing
        // standing between a successful Google sign-in and an auto-provisioned
        // account. Checked before loginWithOAuth so a rejected account is
        // neither created nor linked. The refusal is still recorded, since an
        // operator wants to see who is knocking. See isGoogleAccountPermitted
        // for why `hd` and not the email's domain.
        if (!isGoogleAccountPermitted(claims.hd)) {
          await db.insert(authEvents).values({
            eventType: 'login_failed',
            ipAddress: resolveClientIp(request),
            metadata: {
              username: claims.email,
              provider: 'google',
              reason: 'domain_not_allowed',
              hd: claims.hd ?? null,
            },
          })
          return loginRedirect(request, 'wrong_domain')
        }

        const result = await AuthService.loginWithOAuth({
          provider: 'google',
          providerId: claims.sub,
          email: claims.email,
          name: claims.name || null,
          ipAddress: resolveClientIp(request),
          userAgent: request.headers.get('user-agent') || 'unknown',
        })

        const headers = new Headers({ Location: readReturnPath(request) })
        headers.append('Set-Cookie', buildSessionCookie(result.sessionToken))
        headers.append(
          'Set-Cookie',
          buildOAuthCookie('google_oauth_state', '', 0),
        )
        headers.append(
          'Set-Cookie',
          buildOAuthCookie('google_oauth_verifier', '', 0),
        )
        headers.append(
          'Set-Cookie',
          buildOAuthCookie(RETURN_PATH_COOKIE, '', 0),
        )

        return new Response(null, { status: 302, headers })
      } catch (error) {
        if (error instanceof OAuthAccountRequiredError) {
          return loginRedirect(request, 'no_account')
        }
        // A deactivated account is a normal outcome worth naming, rather than
        // sending someone to the generic "try again" message forever.
        if (error instanceof AuthenticationError) {
          return loginRedirect(request, 'account_inactive')
        }
        console.error('Google OAuth error:', error)
        return loginRedirect(request, 'oauth_failed')
      }
    }),
  ),
)

// ============ API Keys ============
//
// Self-service is deliberately session-only: allowing an API key to create or
// re-scope another key would let a narrowed credential recover its owner's full
// permissions. Every handler is also scoped to `user.id`, so a caller can only
// ever see or change their own keys. The admin equivalents live under
// /api/v1/admin/api-keys and require a session too.

// GET /api/auth/api-keys — the caller's keys, plus what they may scope to
app.get(
  '/api-keys',
  adapt(
    apiHandler({ authMethod: 'session' }, async ({ user }) => {
      const [keys, scopableRoles] = await Promise.all([
        ApiKeyService.listForUser(user.id),
        // A key can only ever narrow, so the roles a caller may scope to are
        // exactly the roles they hold.
        permissionService.getUserRoles(user.id),
      ])

      return { apiKeys: keys, scopableRoles }
    }),
  ),
)

// POST /api/auth/api-keys — create a key
app.post(
  '/api-keys',
  adapt(
    apiHandler(
      { authMethod: 'session', body: createApiKeySchema },
      async ({ body, user }) => {
        const { key, rawKey } = await ApiKeyService.create(user.id, body)

        // The raw key is returned ONCE — only its hash is stored.
        return new Response(JSON.stringify({ data: { ...key, key: rawKey } }), {
          status: 201,
          headers: { 'Content-Type': 'application/json' },
        })
      },
    ),
  ),
)

// PATCH /api/auth/api-keys/:keyId — rename or re-scope
app.patch(
  '/api-keys/:keyId',
  adapt(
    apiHandler<{ keyId: string }, z.infer<typeof updateApiKeySchema>>(
      { authMethod: 'session', body: updateApiKeySchema },
      async ({ params, body, user }) => {
        const key = await ApiKeyService.update(params.keyId, user.id, body)
        return { apiKey: key }
      },
    ),
  ),
)

// POST /api/auth/api-keys/:keyId/rotate — new secret, same key
app.post(
  '/api-keys/:keyId/rotate',
  adapt(
    apiHandler<{ keyId: string }>(
      { authMethod: 'session' },
      async ({ params, user }) => {
        const { key, rawKey } = await ApiKeyService.rotate(
          params.keyId,
          user.id,
        )
        return { apiKey: key, key: rawKey }
      },
    ),
  ),
)

// POST /api/auth/api-keys/:keyId/disable — reversible pause
app.post(
  '/api-keys/:keyId/disable',
  adapt(
    apiHandler<{ keyId: string }>(
      { authMethod: 'session' },
      async ({ params, user }) => {
        const key = await ApiKeyService.setDisabled(params.keyId, user.id, true)
        return { apiKey: key }
      },
    ),
  ),
)

// POST /api/auth/api-keys/:keyId/enable — undo a disable
app.post(
  '/api-keys/:keyId/enable',
  adapt(
    apiHandler<{ keyId: string }>(
      { authMethod: 'session' },
      async ({ params, user }) => {
        const key = await ApiKeyService.setDisabled(
          params.keyId,
          user.id,
          false,
        )
        return { apiKey: key }
      },
    ),
  ),
)

// GET /api/auth/api-keys/:keyId/activity — recent authentication activity
app.get(
  '/api-keys/:keyId/activity',
  adapt(
    apiHandler<{ keyId: string }>(
      { authMethod: 'session' },
      async ({ params, user }) => {
        const events = await ApiKeyService.activity(params.keyId, user.id)
        return { events }
      },
    ),
  ),
)

// DELETE /api/auth/api-keys/:keyId — permanent revocation
app.delete(
  '/api-keys/:keyId',
  adapt(
    apiHandler<{ keyId: string }>(
      { authMethod: 'session' },
      async ({ params, user }) => {
        const key = await ApiKeyService.revoke(params.keyId, user.id)
        return { success: true, apiKey: key }
      },
    ),
  ),
)

// ============ Connected apps ============
//
// The half of signing in from an app that a person sees: the approval page's
// two calls, and the list of what they have connected. Session-only for the
// reason the key routes are — a token that could approve an app could hand its
// owner's full access to somebody else. The protocol half is in `./oauth`.

const connectionRequestSchema = z.string().min(1).max(20_000)

const connectionAnswerSchema = z.object({
  request: connectionRequestSchema,
  /** What the person grants; null refuses. */
  access: z.enum(['read', 'write']).nullable(),
})

const connectedAppSchema = z.object({
  id: z.string(),
  appName: z.string(),
  appHost: z.string(),
  access: z.enum(['read', 'write']),
  connectedAt: z.string(),
  lastUsedAt: z.string().nullable(),
  expiresAt: z.string().nullable(),
  status: z.enum(['active', 'expired']),
})

// GET /api/auth/connected-apps/request — which app is asking, and for what
app.get(
  '/connected-apps/request',
  adapt(
    apiHandler(
      {
        authMethod: 'session',
        query: z.object({ request: connectionRequestSchema }),
        openapi: {
          summary: 'Describe an app that is asking to connect',
          responses: {
            200: {
              schema: z.object({
                app: z.object({
                  appName: z.string(),
                  appHost: z.string(),
                  returnHost: z.string(),
                  returnsToThisComputer: z.boolean(),
                  requestedAccess: z.enum(['read', 'write']),
                }),
              }),
            },
          },
        },
      },
      async ({ request, query }) => ({
        app: await ConnectedAppService.describeRequest(
          query.request,
          requestOrigin(request),
        ),
      }),
    ),
  ),
)

// POST /api/auth/connected-apps/request — the person's answer
app.post(
  '/connected-apps/request',
  adapt(
    apiHandler(
      {
        authMethod: 'session',
        body: connectionAnswerSchema,
        openapi: {
          summary: 'Approve or refuse an app that is asking to connect',
          description:
            'Returns the address to send the browser to, which is the app’s own.',
          responses: {
            200: { schema: z.object({ redirectTo: z.string() }) },
          },
        },
      },
      async ({ request, body, user }) => {
        const origin = requestOrigin(request)
        return {
          redirectTo: body.access
            ? await ConnectedAppService.approve({
                userId: user.id,
                request: body.request,
                access: body.access,
                origin,
                ipAddress: resolveClientIp(request),
              })
            : await ConnectedAppService.refuse(body.request, origin),
        }
      },
    ),
  ),
)

// GET /api/auth/connected-apps — what the caller has connected
app.get(
  '/connected-apps',
  adapt(
    apiHandler(
      {
        authMethod: 'session',
        openapi: {
          summary: 'List the apps you have connected',
          responses: {
            200: {
              schema: z.object({
                connectedApps: z.array(connectedAppSchema),
                /** The address to give an app; null when sign-in is off. */
                serverUrl: z.string().nullable(),
              }),
            },
          },
        },
      },
      async ({ request, user }) => ({
        connectedApps: await ConnectedAppService.list(user.id),
        serverUrl: isAppSignInEnabled()
          ? `${requestOrigin(request)}${MCP_PATH}`
          : null,
      }),
    ),
  ),
)

// DELETE /api/auth/connected-apps/:appId — disconnect one of the caller's apps
app.delete(
  '/connected-apps/:appId',
  adapt(
    apiHandler<{ appId: string }>(
      {
        authMethod: 'session',
        openapi: {
          summary: 'Disconnect an app',
          request: { params: z.object({ appId: z.string().uuid() }) },
          responses: { 200: { schema: z.object({ success: z.boolean() }) } },
        },
      },
      async ({ params, user }) => {
        await ConnectedAppService.disconnect(params.appId, user.id, user.id)
        return { success: true }
      },
    ),
  ),
)

export default app
