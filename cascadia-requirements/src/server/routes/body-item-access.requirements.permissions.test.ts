// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Cascadia PLM LLC

/**
 * Items named in a request *body* are program-scoped too — this module's routes
 *
 * The module-side half of core's `body-item-access.permissions.test.ts`, which
 * explains the hole: `apiHandler`'s `access:` gate runs before the body is
 * read, so it can only charge path parameters, and a route that links one item
 * to another names the far end in its body. The service layer verifies the
 * referenced item *exists*, never that the caller may reach it.
 *
 * So a caller holding the RBAC verb in their own program could name any item
 * id on the instance as the other end of a trace write: link a foreign part as
 * satisfying their requirement, allocate to it, attach a foreign test case to
 * their requirement or their part. Each wrote a real edge across a program
 * boundary, and the response distinguished a real id from a fabricated one.
 *
 * Pinned here, per route: an outsider naming an in-program item in the body is
 * refused, and the edge is not written. The in-program caller doing the same
 * thing is not refused, so the gates bound reach rather than the feature.
 *
 * Run: npx vitest run cascadia-requirements/src/server/routes/body-item-access.requirements.permissions.test.ts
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
import { Hono } from 'hono'
import requirementsRoutes from './requirements'
import partValidationRoutes from './part-validation'
import type { TestUser } from '@/__tests__/fixtures/users'
import { TestDatabase } from '@/__tests__/helpers/db'
import { insertTestUserWithRole } from '@/__tests__/fixtures/users'
import { ItemService } from '@/items/services/ItemService'
import { DesignService } from '@/services/DesignService'
import { ProgramService } from '@/services/ProgramService'
import { SessionManager } from '@/auth/session'
import { permissionService } from '@/auth/permission-service'
import { itemRelationships } from '@/db/schema'

// Import to register item types
import '@/items/registerItemTypes.server'

describe('program isolation — items named in trace request bodies', () => {
  const testDb = new TestDatabase()
  const app = new Hono()
    .route('/api/v1/parts', partValidationRoutes)
    .route('/api/v1/requirements', requirementsRoutes)

  /** Owns "home": a program the outsider is not a member of. */
  let owner: TestUser
  /** Holds the same RBAC verbs, in their own program only. */
  let outsider: TestUser

  let homeDesignId: string
  let awayDesignId: string

  /** Items in the owner's program — the ones an outsider must not reach. */
  let homePartId: string
  let homeTestCaseId: string

  /** An item in the outsider's own program, to name as the near end. */
  let awayRequirementId: string
  let awayPartId: string

  const cookies = new Map<string, string>()

  beforeAll(async () => {
    await testDb.setup()
  })

  afterAll(async () => {
    await testDb.teardown()
  })

  async function makeProgramWithDesign(user: TestUser, label: string) {
    const program = await ProgramService.create(
      {
        name: `${label} Program`,
        code: `${label.toUpperCase()}-${Date.now()}-${Math.random()
          .toString(36)
          .slice(2, 6)
          .toUpperCase()}`,
      },
      user.id,
    )
    const design = await DesignService.create(
      {
        programId: program.id,
        name: `${label} Design`,
        code: `${label.toUpperCase()}D-${Date.now()}-${Math.random()
          .toString(36)
          .slice(2, 6)
          .toUpperCase()}`,
        designType: 'Engineering',
      },
      user.id,
    )
    return design.id
  }

  async function makeItem(
    designId: string,
    itemType: string,
    name: string,
    userId: string,
  ): Promise<string> {
    const extra =
      itemType === 'Part' ? { partType: 'Manufacture' as const } : {}
    const item = (await ItemService.create(
      itemType,
      { designId, revision: 'A', name, ...extra } as never,
      userId,
    )) as { id: string }
    return item.id
  }

  beforeEach(async () => {
    await testDb.beginTransaction()
    permissionService.clearCache()

    // Power User rather than Administrator: an Administrator holds the
    // cross-program bypass, which would make every case below pass for the
    // wrong reason.
    owner = (await insertTestUserWithRole(testDb.db, 'Power User')).user
    outsider = (await insertTestUserWithRole(testDb.db, 'Power User')).user

    homeDesignId = await makeProgramWithDesign(owner, 'home')
    awayDesignId = await makeProgramWithDesign(outsider, 'away')

    homePartId = await makeItem(homeDesignId, 'Part', 'Home Part', owner.id)
    homeTestCaseId = await makeItem(
      homeDesignId,
      'TestCase',
      'Home Test Case',
      owner.id,
    )

    awayRequirementId = await makeItem(
      awayDesignId,
      'Requirement',
      'Away Requirement',
      outsider.id,
    )
    awayPartId = await makeItem(awayDesignId, 'Part', 'Away Part', outsider.id)

    cookies.clear()
    for (const u of [owner, outsider]) {
      const { sessionToken } = await SessionManager.createSession(u.id)
      cookies.set(u.id, `session=${sessionToken}`)
    }
  })

  afterEach(async () => {
    await testDb.rollback()
  })

  function as(user: TestUser) {
    const cookie = cookies.get(user.id)!
    const send = (method: string) => (path: string, body?: unknown) =>
      app.request(path, {
        method,
        headers: { 'Content-Type': 'application/json', Cookie: cookie },
        body: body === undefined ? undefined : JSON.stringify(body),
      })
    return {
      post: send('POST'),
      put: send('PUT'),
      del: send('DELETE'),
    }
  }

  /** Is there any stored edge touching this item? */
  async function edgeCount(itemId: string): Promise<number> {
    const asSource = await testDb.db
      .select()
      .from(itemRelationships)
      .where(eq(itemRelationships.sourceId, itemId))
    const asTarget = await testDb.db
      .select()
      .from(itemRelationships)
      .where(eq(itemRelationships.targetId, itemId))
    return asSource.length + asTarget.length
  }

  const denied = (status: number) => status === 403 || status === 404

  describe('a foreign item named in the body is refused', () => {
    it('POST /requirements/:id/satisfy', async () => {
      const before = await edgeCount(homePartId)

      const res = await as(outsider).post(
        `/api/v1/requirements/${awayRequirementId}/satisfy`,
        { itemIds: [homePartId] },
      )

      expect(denied(res.status)).toBe(true)
      expect(await edgeCount(homePartId)).toBe(before)
    })

    it('POST /requirements/:id/allocate', async () => {
      const before = await edgeCount(homePartId)

      const res = await as(outsider).post(
        `/api/v1/requirements/${awayRequirementId}/allocate`,
        { itemIds: [homePartId] },
      )

      expect(denied(res.status)).toBe(true)
      expect(await edgeCount(homePartId)).toBe(before)
    })

    it('POST /requirements/:id/verify', async () => {
      const before = await edgeCount(homeTestCaseId)

      const res = await as(outsider).post(
        `/api/v1/requirements/${awayRequirementId}/verify`,
        { testCaseIds: [homeTestCaseId] },
      )

      expect(denied(res.status)).toBe(true)
      expect(await edgeCount(homeTestCaseId)).toBe(before)
    })

    it('POST /parts/:id/validate', async () => {
      const before = await edgeCount(homeTestCaseId)

      const res = await as(outsider).post(
        `/api/v1/parts/${awayPartId}/validate`,
        { testCaseIds: [homeTestCaseId] },
      )

      expect(denied(res.status)).toBe(true)
      expect(await edgeCount(homeTestCaseId)).toBe(before)
    })
  })

  describe('the same writes inside the caller’s own program', () => {
    it('are not refused for reach', async () => {
      const res = await as(outsider).post(
        `/api/v1/requirements/${awayRequirementId}/satisfy`,
        { itemIds: [awayPartId] },
      )

      // The point is the *absence* of a reach refusal — the route may still
      // answer for its own reasons, but never 403/404.
      expect(denied(res.status)).toBe(false)
    })
  })
})
