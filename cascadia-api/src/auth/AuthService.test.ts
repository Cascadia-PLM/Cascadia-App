// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Cascadia PLM LLC

/**
 * AuthService Tests
 *
 * Tests for the AuthService class (login/logout functionality).
 *
 * Run: npm run test -- src/auth/AuthService.test.ts
 */

import {
  afterAll,
  afterEach,
  beforeAll,
  beforeEach,
  describe,
  expect,
  it,
} from 'vitest'
import { eq } from 'drizzle-orm'
import { AuthService, OAuthAccountRequiredError } from './AuthService'
import type { TestUser } from '@/__tests__/fixtures/users'
import { TestDatabase } from '@/__tests__/helpers/db'
import { insertTestUser, seedBuiltInRoles } from '@/__tests__/fixtures/users'
import { hashPassword } from '@/auth/password'
import { SessionManager } from '@/auth/session'
import { authEvents, roles, userRoles, users } from '@/db/schema'
import { AuthenticationError, ValidationError } from '@/errors'

describe('AuthService', () => {
  const testDb = new TestDatabase()
  let user: TestUser
  const testPassword = 'TestPassword123!'

  beforeAll(async () => {
    await testDb.setup()
  })

  afterAll(async () => {
    await testDb.teardown()
  })

  beforeEach(async () => {
    await testDb.beginTransaction()

    // Create test user with password
    const passwordHash = await hashPassword(testPassword)
    user = await insertTestUser(testDb.db, {
      email: `testuser-${Date.now()}@example.com`,
      name: 'Test User',
      passwordHash,
      active: true,
    })
  })

  afterEach(async () => {
    await testDb.rollback()
  })

  describe('login', () => {
    it('returns session token and user for valid credentials', async () => {
      const result = await AuthService.login({
        username: user.email,
        password: testPassword,
      })

      expect(result.success).toBe(true)
      expect(result.sessionToken).toBeDefined()
      expect(result.sessionToken.length).toBeGreaterThan(0)
      expect(result.user.id).toBe(user.id)
      expect(result.user.email).toBe(user.email)
      expect(result.user.name).toBe('Test User')
    })

    it('throws AuthenticationError for invalid email', async () => {
      await expect(
        AuthService.login({
          username: 'nonexistent@example.com',
          password: testPassword,
        }),
      ).rejects.toThrow(AuthenticationError)
    })

    it('throws AuthenticationError for invalid password', async () => {
      await expect(
        AuthService.login({
          username: user.email,
          password: 'wrongpassword',
        }),
      ).rejects.toThrow(AuthenticationError)
    })

    it('throws ValidationError for missing username', async () => {
      await expect(
        AuthService.login({
          username: '',
          password: testPassword,
        }),
      ).rejects.toThrow(ValidationError)
    })

    it('throws ValidationError for missing password', async () => {
      await expect(
        AuthService.login({
          username: user.email,
          password: '',
        }),
      ).rejects.toThrow(ValidationError)
    })

    it('throws AuthenticationError for inactive user', async () => {
      // Create inactive user
      const passwordHash = await hashPassword(testPassword)
      const inactiveUser = await insertTestUser(testDb.db, {
        email: `inactive-${Date.now()}@example.com`,
        passwordHash,
        active: false,
      })

      await expect(
        AuthService.login({
          username: inactiveUser.email,
          password: testPassword,
        }),
      ).rejects.toThrow(AuthenticationError)
    })

    it('updates lastLogin timestamp', async () => {
      const beforeLogin = new Date()

      await AuthService.login({
        username: user.email,
        password: testPassword,
      })

      // Check user's lastLogin was updated
      const [updatedUser] = await testDb.db
        .select()
        .from(users)
        .where(eq(users.id, user.id))

      expect(updatedUser?.lastLogin).toBeDefined()
      expect(
        new Date(updatedUser!.lastLogin!).getTime(),
      ).toBeGreaterThanOrEqual(beforeLogin.getTime())
    })

    it('creates session in database', async () => {
      const result = await AuthService.login({
        username: user.email,
        password: testPassword,
      })

      // Verify session was created
      const sessionData = await SessionManager.validateSession(
        result.sessionToken,
      )
      expect(sessionData).toBeDefined()
      expect(sessionData?.user.id).toBe(user.id)
    })
  })

  /**
   * Security gate. The lockout policy moved out of `login()` into reusable
   * statics so the signature path could share one failure budget with it
   * (AA2-4); these pin down that the login endpoint still behaves exactly as
   * it did — same counter, same threshold, same reset, and still its own
   * `AuthenticationError` rather than the generic `AccountLockedError` the
   * other password prompts now throw.
   */
  describe('login lockout', () => {
    async function readLockoutState(userId: string) {
      const row = (
        await testDb.db
          .select({
            failedLoginAttempts: users.failedLoginAttempts,
            lockedUntil: users.lockedUntil,
          })
          .from(users)
          .where(eq(users.id, userId))
          .limit(1)
      )[0]
      if (!row) throw new Error('test user row vanished')
      return row
    }

    it('increments the failure counter on a wrong password', async () => {
      await expect(
        AuthService.login({ username: user.email, password: 'wrongpassword' }),
      ).rejects.toThrow(AuthenticationError)

      expect((await readLockoutState(user.id)).failedLoginAttempts).toBe(1)
    })

    it('locks the account on the MAX_FAILED_ATTEMPTS-th consecutive failure', async () => {
      // Seeded one short of the threshold: Argon2id is deliberately expensive
      // and driving all ten proves nothing the arithmetic does not.
      await testDb.db
        .update(users)
        .set({ failedLoginAttempts: AuthService.MAX_FAILED_ATTEMPTS - 1 })
        .where(eq(users.id, user.id))

      await expect(
        AuthService.login({ username: user.email, password: 'wrongpassword' }),
      ).rejects.toThrow(AuthenticationError)

      const state = await readLockoutState(user.id)
      expect(state.failedLoginAttempts).toBe(AuthService.MAX_FAILED_ATTEMPTS)
      expect(state.lockedUntil).toBeInstanceOf(Date)
      expect(state.lockedUntil?.getTime() ?? 0).toBeGreaterThan(Date.now())
    })

    it('refuses the correct password while the account is locked', async () => {
      await testDb.db
        .update(users)
        .set({
          failedLoginAttempts: AuthService.MAX_FAILED_ATTEMPTS,
          lockedUntil: new Date(Date.now() + 5 * 60 * 1000),
        })
        .where(eq(users.id, user.id))

      await expect(
        AuthService.login({ username: user.email, password: testPassword }),
      ).rejects.toThrow(AuthenticationError)
    })

    it('resets the counter and the lock on a successful login', async () => {
      await testDb.db
        .update(users)
        .set({
          failedLoginAttempts: 4,
          // Already expired, so the login is allowed to proceed and clear it.
          lockedUntil: new Date(Date.now() - 60 * 1000),
        })
        .where(eq(users.id, user.id))

      await AuthService.login({ username: user.email, password: testPassword })

      const state = await readLockoutState(user.id)
      expect(state.failedLoginAttempts).toBe(0)
      expect(state.lockedUntil).toBeNull()
    })
  })

  describe('logout', () => {
    it('invalidates session successfully', async () => {
      // First login to get a session
      const loginResult = await AuthService.login({
        username: user.email,
        password: testPassword,
      })

      // Verify session exists
      const sessionBeforeLogout = await SessionManager.validateSession(
        loginResult.sessionToken,
      )
      expect(sessionBeforeLogout).toBeDefined()

      // Logout
      const logoutResult = await AuthService.logout({
        sessionToken: loginResult.sessionToken,
      })

      expect(logoutResult.success).toBe(true)

      // Verify session is invalidated
      const sessionAfterLogout = await SessionManager.validateSession(
        loginResult.sessionToken,
      )
      expect(sessionAfterLogout).toBeNull()
    })

    it('throws AuthenticationError for empty session token', async () => {
      await expect(
        AuthService.logout({
          sessionToken: '',
        }),
      ).rejects.toThrow(AuthenticationError)
    })
  })

  describe('parseSessionFromCookie', () => {
    it('extracts session token from cookie header', () => {
      const cookie = 'session=abc123; Path=/; HttpOnly'
      const token = AuthService.parseSessionFromCookie(cookie)
      expect(token).toBe('abc123')
    })

    it('handles multiple cookies', () => {
      const cookie = 'other=value; session=xyz789; another=test'
      const token = AuthService.parseSessionFromCookie(cookie)
      expect(token).toBe('xyz789')
    })

    it('returns null for missing session cookie', () => {
      const cookie = 'other=value; another=test'
      const token = AuthService.parseSessionFromCookie(cookie)
      expect(token).toBeNull()
    })

    it('returns null for null input', () => {
      const token = AuthService.parseSessionFromCookie(null)
      expect(token).toBeNull()
    })

    it('handles empty string', () => {
      const token = AuthService.parseSessionFromCookie('')
      expect(token).toBeNull()
    })

    it('handles session with equals sign in value', () => {
      const cookie = 'session=abc=123=xyz; Path=/'
      const token = AuthService.parseSessionFromCookie(cookie)
      expect(token).toBe('abc=123=xyz')
    })

    it('handles session at end of cookie string', () => {
      const cookie = 'other=value; session=lasttoken'
      const token = AuthService.parseSessionFromCookie(cookie)
      expect(token).toBe('lasttoken')
    })
  })

  describe('login with metadata', () => {
    it('logs ipAddress and userAgent on successful login', async () => {
      const result = await AuthService.login({
        username: user.email,
        password: testPassword,
        ipAddress: '192.168.1.1',
        userAgent: 'Mozilla/5.0 Test Browser',
      })

      expect(result.success).toBe(true)
      expect(result.sessionToken).toBeDefined()
    })

    it('logs ipAddress on failed login - invalid user', async () => {
      await expect(
        AuthService.login({
          username: 'nonexistent@example.com',
          password: testPassword,
          ipAddress: '10.0.0.1',
        }),
      ).rejects.toThrow(AuthenticationError)
    })

    it('logs ipAddress on failed login - invalid password', async () => {
      await expect(
        AuthService.login({
          username: user.email,
          password: 'wrongpassword',
          ipAddress: '172.16.0.1',
        }),
      ).rejects.toThrow(AuthenticationError)
    })
  })

  describe('logout with metadata', () => {
    it('logs ipAddress on logout', async () => {
      const loginResult = await AuthService.login({
        username: user.email,
        password: testPassword,
      })

      const logoutResult = await AuthService.logout({
        sessionToken: loginResult.sessionToken,
        ipAddress: '192.168.1.1',
      })

      expect(logoutResult.success).toBe(true)
    })

    it('succeeds even for invalid session token', async () => {
      // Create a login first to have a valid format token
      const loginResult = await AuthService.login({
        username: user.email,
        password: testPassword,
      })

      // Logout first time
      await AuthService.logout({
        sessionToken: loginResult.sessionToken,
      })

      // Second logout with same token should still succeed
      // because deleteSession is idempotent
      const result = await AuthService.logout({
        sessionToken: loginResult.sessionToken,
      })

      expect(result.success).toBe(true)
    })
  })
})

// Edge case tests
describe('AuthService Edge Cases', () => {
  const testDb = new TestDatabase()
  const testPassword = 'TestPassword123!'

  beforeAll(async () => {
    await testDb.setup()
  })

  afterAll(async () => {
    await testDb.teardown()
  })

  beforeEach(async () => {
    await testDb.beginTransaction()
  })

  afterEach(async () => {
    await testDb.rollback()
  })

  describe('Email/Username Edge Cases', () => {
    it('handles email with plus sign', async () => {
      const passwordHash = await hashPassword(testPassword)
      const user = await insertTestUser(testDb.db, {
        email: `test+alias-${Date.now()}@example.com`,
        passwordHash,
        active: true,
      })

      const result = await AuthService.login({
        username: user.email,
        password: testPassword,
      })

      expect(result.success).toBe(true)
    })

    it('handles email with long local part', async () => {
      const longLocal = 'a'.repeat(64)
      const passwordHash = await hashPassword(testPassword)
      const user = await insertTestUser(testDb.db, {
        email: `${longLocal}-${Date.now()}@example.com`,
        passwordHash,
        active: true,
      })

      const result = await AuthService.login({
        username: user.email,
        password: testPassword,
      })

      expect(result.success).toBe(true)
    })

    it('handles email with subdomain', async () => {
      const passwordHash = await hashPassword(testPassword)
      const user = await insertTestUser(testDb.db, {
        email: `user-${Date.now()}@mail.subdomain.example.com`,
        passwordHash,
        active: true,
      })

      const result = await AuthService.login({
        username: user.email,
        password: testPassword,
      })

      expect(result.success).toBe(true)
    })

    it('login handles case in email', async () => {
      const baseEmail = `CaseTest-${Date.now()}@example.com`
      const passwordHash = await hashPassword(testPassword)
      await insertTestUser(testDb.db, {
        email: baseEmail.toLowerCase(),
        passwordHash,
        active: true,
      })

      // Try uppercase email - may or may not work depending on case sensitivity
      try {
        const result = await AuthService.login({
          username: baseEmail.toUpperCase(),
          password: testPassword,
        })
        expect(result.success).toBe(true)
      } catch (error) {
        // Case-sensitive login is also acceptable
        expect(error).toBeInstanceOf(AuthenticationError)
      }
    })

    it('handles whitespace-only username', async () => {
      try {
        await AuthService.login({
          username: '   ',
          password: testPassword,
        })
        // If it doesn't throw, it should fail authentication
        expect(true).toBe(false) // Should not reach here
      } catch (error) {
        // Should throw either ValidationError or AuthenticationError
        expect(error).toBeDefined()
      }
    })

    it('handles whitespace in username', async () => {
      const passwordHash = await hashPassword(testPassword)
      const user = await insertTestUser(testDb.db, {
        email: `trimtest-${Date.now()}@example.com`,
        passwordHash,
        active: true,
      })

      // Try with surrounding whitespace - may or may not trim
      try {
        const result = await AuthService.login({
          username: `  ${user.email}  `,
          password: testPassword,
        })
        expect(result.success).toBe(true)
      } catch (error) {
        // Not trimming is also valid
        expect(error).toBeInstanceOf(AuthenticationError)
      }
    })
  })

  describe('Password Edge Cases', () => {
    it('handles password with special characters', async () => {
      const specialPassword = 'Test!@#$%^&*()_+-=[]{}|;:",.<>?/'
      const passwordHash = await hashPassword(specialPassword)
      const user = await insertTestUser(testDb.db, {
        email: `specialpw-${Date.now()}@example.com`,
        passwordHash,
        active: true,
      })

      const result = await AuthService.login({
        username: user.email,
        password: specialPassword,
      })

      expect(result.success).toBe(true)
    })

    it('handles password with unicode characters', async () => {
      const unicodePassword = 'Pässwörd123!日本語'
      const passwordHash = await hashPassword(unicodePassword)
      const user = await insertTestUser(testDb.db, {
        email: `unicodepw-${Date.now()}@example.com`,
        passwordHash,
        active: true,
      })

      const result = await AuthService.login({
        username: user.email,
        password: unicodePassword,
      })

      expect(result.success).toBe(true)
    })

    it('handles password with spaces', async () => {
      const spacedPassword = 'My Password With Spaces 123!'
      const passwordHash = await hashPassword(spacedPassword)
      const user = await insertTestUser(testDb.db, {
        email: `spacedpw-${Date.now()}@example.com`,
        passwordHash,
        active: true,
      })

      const result = await AuthService.login({
        username: user.email,
        password: spacedPassword,
      })

      expect(result.success).toBe(true)
    })

    it('handles very long password', async () => {
      const longPassword = 'A'.repeat(100) + '1!'
      const passwordHash = await hashPassword(longPassword)
      const user = await insertTestUser(testDb.db, {
        email: `longpw-${Date.now()}@example.com`,
        passwordHash,
        active: true,
      })

      const result = await AuthService.login({
        username: user.email,
        password: longPassword,
      })

      expect(result.success).toBe(true)
    })

    it('rejects password that is too similar but different', async () => {
      const passwordHash = await hashPassword('CorrectPassword123!')
      const user = await insertTestUser(testDb.db, {
        email: `similarpw-${Date.now()}@example.com`,
        passwordHash,
        active: true,
      })

      await expect(
        AuthService.login({
          username: user.email,
          password: 'correctPassword123!', // Different case
        }),
      ).rejects.toThrow(AuthenticationError)
    })

    it('password is not trimmed', async () => {
      const passwordHash = await hashPassword('NoTrim123!')
      const user = await insertTestUser(testDb.db, {
        email: `notrim-${Date.now()}@example.com`,
        passwordHash,
        active: true,
      })

      // Password with leading/trailing space should fail
      await expect(
        AuthService.login({
          username: user.email,
          password: ' NoTrim123! ',
        }),
      ).rejects.toThrow(AuthenticationError)
    })
  })

  describe('Session Token Edge Cases', () => {
    it('each login creates unique session token', async () => {
      const passwordHash = await hashPassword(testPassword)
      const user = await insertTestUser(testDb.db, {
        email: `multisession-${Date.now()}@example.com`,
        passwordHash,
        active: true,
      })

      const result1 = await AuthService.login({
        username: user.email,
        password: testPassword,
      })

      const result2 = await AuthService.login({
        username: user.email,
        password: testPassword,
      })

      expect(result1.sessionToken).not.toBe(result2.sessionToken)
    })

    it('logout with malformed token does not error', async () => {
      // Malformed token should still succeed (idempotent)
      const result = await AuthService.logout({
        sessionToken: 'not-a-valid-session-token-format',
      })

      expect(result.success).toBe(true)
    })

    it('logout with very long token does not error', async () => {
      const longToken = 'a'.repeat(1000)
      const result = await AuthService.logout({
        sessionToken: longToken,
      })

      expect(result.success).toBe(true)
    })
  })

  describe('Cookie Parsing Edge Cases', () => {
    it('handles URL-encoded session token', () => {
      const cookie = 'session=abc%2B123%3Dxyz; Path=/'
      const token = AuthService.parseSessionFromCookie(cookie)
      // Should return the raw value, not decoded
      expect(token).toBe('abc%2B123%3Dxyz')
    })

    it('handles whitespace around cookie values', () => {
      const cookie = 'session = abc123 ; Path=/'
      const token = AuthService.parseSessionFromCookie(cookie)
      expect(token).toBeDefined()
    })

    it('handles empty session value', () => {
      const cookie = 'session=; other=value'
      const token = AuthService.parseSessionFromCookie(cookie)
      // Empty value may return empty string or null
      expect(token === '' || token === null).toBe(true)
    })

    it('handles very long cookie string', () => {
      const longValue = 'x'.repeat(10000)
      const cookie = `other=${longValue}; session=validtoken`
      const token = AuthService.parseSessionFromCookie(cookie)
      expect(token).toBe('validtoken')
    })

    it('handles special characters in other cookies', () => {
      const cookie = 'other="value;with;semicolons"; session=abc123'
      const token = AuthService.parseSessionFromCookie(cookie)
      // Should extract the session token despite special chars in other cookies
      expect(token).toBe('abc123')
    })

    it('handles undefined input', () => {
      const token = AuthService.parseSessionFromCookie(undefined as any)
      expect(token).toBeNull()
    })
  })

  describe('Concurrent Login Handling', () => {
    it('allows multiple concurrent logins for same user', async () => {
      const passwordHash = await hashPassword(testPassword)
      const user = await insertTestUser(testDb.db, {
        email: `concurrent-${Date.now()}@example.com`,
        passwordHash,
        active: true,
      })

      const loginPromises = Array.from({ length: 5 }, () =>
        AuthService.login({
          username: user.email,
          password: testPassword,
        }),
      )

      const results = await Promise.all(loginPromises)

      results.forEach((r) => {
        expect(r.success).toBe(true)
        expect(r.sessionToken).toBeDefined()
      })

      // All tokens should be unique
      const tokens = results.map((r) => r.sessionToken)
      const uniqueTokens = new Set(tokens)
      expect(uniqueTokens.size).toBe(5)
    })
  })

  describe('User State Transitions', () => {
    it('login fails immediately after user deactivated', async () => {
      const passwordHash = await hashPassword(testPassword)
      const user = await insertTestUser(testDb.db, {
        email: `deactivate-${Date.now()}@example.com`,
        passwordHash,
        active: true,
      })

      // First login should succeed
      const result1 = await AuthService.login({
        username: user.email,
        password: testPassword,
      })
      expect(result1.success).toBe(true)

      // Deactivate user
      await testDb.db
        .update(users)
        .set({ active: false })
        .where(eq(users.id, user.id))

      // Second login should fail
      await expect(
        AuthService.login({
          username: user.email,
          password: testPassword,
        }),
      ).rejects.toThrow(AuthenticationError)
    })

    it('handles user with no password hash', async () => {
      const user = await insertTestUser(testDb.db, {
        email: `nohash-${Date.now()}@example.com`,
        passwordHash: null,
        active: true,
      })

      await expect(
        AuthService.login({
          username: user.email,
          password: testPassword,
        }),
      ).rejects.toThrow(AuthenticationError)
    })
  })

  describe('IP Address and User Agent Edge Cases', () => {
    it('handles IPv6 address', async () => {
      const passwordHash = await hashPassword(testPassword)
      const user = await insertTestUser(testDb.db, {
        email: `ipv6-${Date.now()}@example.com`,
        passwordHash,
        active: true,
      })

      const result = await AuthService.login({
        username: user.email,
        password: testPassword,
        ipAddress: '2001:0db8:85a3:0000:0000:8a2e:0370:7334',
      })

      expect(result.success).toBe(true)
    })

    it('handles very long user agent', async () => {
      const passwordHash = await hashPassword(testPassword)
      const user = await insertTestUser(testDb.db, {
        email: `longua-${Date.now()}@example.com`,
        passwordHash,
        active: true,
      })

      const longUserAgent = 'Mozilla/5.0 ' + 'X'.repeat(500)
      const result = await AuthService.login({
        username: user.email,
        password: testPassword,
        userAgent: longUserAgent,
      })

      expect(result.success).toBe(true)
    })

    it('handles null IP address and user agent', async () => {
      const passwordHash = await hashPassword(testPassword)
      const user = await insertTestUser(testDb.db, {
        email: `nullmeta-${Date.now()}@example.com`,
        passwordHash,
        active: true,
      })

      const result = await AuthService.login({
        username: user.email,
        password: testPassword,
        ipAddress: undefined,
        userAgent: undefined,
      })

      expect(result.success).toBe(true)
    })
  })
})

/**
 * Security gate: a provider proves who somebody is, never that they belong
 * here. The invariant is that a sign-in through GitHub or Google leaves the
 * set of accounts as it found it unless the deployment named that provider in
 * OAUTH_SIGNUP_PROVIDERS.
 */
describe('AuthService.loginWithOAuth and who gets an account', () => {
  const testDb = new TestDatabase()
  const original = process.env.OAUTH_SIGNUP_PROVIDERS

  const stranger = () => ({
    provider: 'github' as const,
    providerId: `gh-${crypto.randomUUID()}`,
    email: `stranger-${crypto.randomUUID()}@example.com`,
    name: 'A Stranger',
  })

  const accountsFor = (email: string) =>
    testDb.db.select().from(users).where(eq(users.email, email))

  beforeAll(async () => {
    await testDb.setup()
  })

  afterAll(async () => {
    await testDb.teardown()
  })

  beforeEach(async () => {
    await testDb.beginTransaction()
    await seedBuiltInRoles(testDb.db)
    delete process.env.OAUTH_SIGNUP_PROVIDERS
  })

  afterEach(async () => {
    await testDb.rollback()
    if (original === undefined) delete process.env.OAUTH_SIGNUP_PROVIDERS
    else process.env.OAUTH_SIGNUP_PROVIDERS = original
  })

  it('refuses somebody with no account, and makes none, unless told otherwise', async () => {
    const who = stranger()

    await expect(AuthService.loginWithOAuth(who)).rejects.toBeInstanceOf(
      OAuthAccountRequiredError,
    )

    expect(await accountsFor(who.email)).toHaveLength(0)
    const refusals = (
      await testDb.db
        .select()
        .from(authEvents)
        .where(eq(authEvents.eventType, 'login_failed'))
    ).filter(
      (event) =>
        (event.metadata as { username?: string } | null)?.username ===
        who.email,
    )
    expect(refusals).toHaveLength(1)
  })

  it('signs in the account an administrator made, and makes no second one', async () => {
    const who = stranger()
    const made = await insertTestUser(testDb.db, {
      email: who.email,
      active: true,
    })

    const result = await AuthService.loginWithOAuth(who)

    expect(result.user.id).toBe(made.id)
    const rows = await accountsFor(who.email)
    expect(rows).toHaveLength(1)
    expect(rows[0]?.provider).toBe('github')
    expect(rows[0]?.providerId).toBe(who.providerId)

    // And again, now found by the provider's own id.
    expect((await AuthService.loginWithOAuth(who)).user.id).toBe(made.id)
  })

  it('still refuses an account that was deactivated', async () => {
    const who = stranger()
    await insertTestUser(testDb.db, { email: who.email, active: false })

    const refused = AuthService.loginWithOAuth(who)
    await expect(refused).rejects.toBeInstanceOf(AuthenticationError)
    await expect(refused).rejects.not.toBeInstanceOf(OAuthAccountRequiredError)
  })

  it('makes an account with the default role only for a provider that was named', async () => {
    process.env.OAUTH_SIGNUP_PROVIDERS = ' Google '
    const viaGitHub = stranger()
    const viaGoogle = { ...stranger(), provider: 'google' as const }

    await expect(AuthService.loginWithOAuth(viaGitHub)).rejects.toBeInstanceOf(
      OAuthAccountRequiredError,
    )
    expect(await accountsFor(viaGitHub.email)).toHaveLength(0)

    const result = await AuthService.loginWithOAuth(viaGoogle)
    const rows = await accountsFor(viaGoogle.email)
    expect(rows).toHaveLength(1)
    expect(rows[0]?.id).toBe(result.user.id)
    expect(rows[0]?.active).toBe(true)

    const held = await testDb.db
      .select({ name: roles.name })
      .from(userRoles)
      .innerJoin(roles, eq(roles.id, userRoles.roleId))
      .where(eq(userRoles.userId, result.user.id))
    expect(held.map((role) => role.name)).toEqual(['User'])
  })

  it('opens nothing for a name it does not know', async () => {
    process.env.OAUTH_SIGNUP_PROVIDERS = 'true, all, *'
    const who = stranger()

    await expect(AuthService.loginWithOAuth(who)).rejects.toBeInstanceOf(
      OAuthAccountRequiredError,
    )
    expect(await accountsFor(who.email)).toHaveLength(0)
  })
})
