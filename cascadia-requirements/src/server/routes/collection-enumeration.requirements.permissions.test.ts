// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Cascadia PLM LLC

/**
 * The module's collection surface, enumerated — an outsider is served none
 * of a member's requirements, test plans or test cases
 *
 * Security gate. The module-side twin of core's
 * `collection-enumeration.permissions.test.ts`, which covers core's routers
 * and the item types core has when it runs alone.
 *
 * The module's routers register almost no collection route of their own —
 * every typed list is core's `GET /api/v1/items?itemType=X` — so the surface
 * here is that route for the three types the module adds, the free-text
 * searches that can return them, and whatever parameterless GET the module's
 * own routers do register (enumerated from the routers, so one added later is
 * picked up the day it lands).
 *
 * Two legs, as in core. **Leak**: as an outsider — every RBAC verb, no
 * program — no 2xx response may contain a member fixture id. **Anti-vacancy**:
 * each mapped probe must serve the *member* the fixture it is supposed to,
 * or the outsider's empty answer is evidence of nothing.
 *
 * Run: npx vitest run cascadia-requirements/src/server/routes/collection-enumeration.requirements.permissions.test.ts
 */

import { randomUUID } from 'node:crypto'
import {
  afterAll,
  afterEach,
  beforeAll,
  beforeEach,
  describe,
  expect,
  it,
} from 'vitest'
import { Hono } from 'hono'
import { RESOURCE_TYPES } from '@cascadia/commons/auth/permissions'
import requirementsRoutes from './requirements'
import testPlansRoutes from './test-plans'
import testCasesRoutes from './test-cases'
import importRequirementsRoutes from './import-requirements'
import type { TestUser } from '@/__tests__/fixtures/users'
import type { BaseItem } from '@cascadia/commons/items/types/base'
import itemsRoutes from '@/server/routes/items'
import enterpriseSearchRoutes from '@/server/routes/enterprise-search'
import { TestDatabase } from '@/__tests__/helpers/db'
import {
  assignRoleToUser,
  createCustomTestRole,
  insertTestRole,
  insertTestUser,
} from '@/__tests__/fixtures/users'
import { ItemService } from '@/items/services/ItemService'
import { DesignService } from '@/services/DesignService'
import { ProgramService } from '@/services/ProgramService'
import { SessionManager } from '@/auth/session'
import { permissionService } from '@/auth/permission-service'

// Import to register item types
import '@/items/registerItemTypes.server'

const MODULE_TYPES = ['Requirement', 'TestPlan', 'TestCase']

/**
 * Hono publishes its registered routes. Not a contractual API, so the access
 * is pinned here: a Hono upgrade that changes the shape breaks one function.
 */
function registeredRoutes(
  router: Hono,
  mount: string,
): Array<{ method: string; path: string }> {
  const registered = (
    router as unknown as { routes: Array<{ method: string; path: string }> }
  ).routes

  const seen = new Set<string>()
  const out: Array<{ method: string; path: string }> = []
  for (const route of registered) {
    // Middleware registers itself as ALL; only real handlers are endpoints.
    if (route.method === 'ALL') continue
    const path = `${mount}${route.path === '/' ? '' : route.path}`
    const key = `${route.method} ${path}`
    if (seen.has(key)) continue
    seen.add(key)
    out.push({ method: route.method, path })
  }
  return out
}

describe('the module’s collection surface, enumerated — outsider enumeration', () => {
  const testDb = new TestDatabase()

  /** The module's own routers: enumerated for parameterless GETs. */
  const MODULE_MOUNTS: Array<{ mount: string; router: Hono }> = [
    { mount: '/api/v1/requirements', router: requirementsRoutes },
    { mount: '/api/v1/test-plans', router: testPlansRoutes },
    { mount: '/api/v1/test-cases', router: testCasesRoutes },
    { mount: '/api/v1/import', router: importRequirementsRoutes },
  ]

  /** Core's routers that list this module's items. */
  const app = MODULE_MOUNTS.reduce(
    (acc, { mount, router }) => acc.route(mount, router),
    new Hono()
      .route('/api/v1/items', itemsRoutes)
      .route('/api/v1/enterprise-search', enterpriseSearchRoutes),
  )

  type Probe = { label: string; url: string; serves?: string }

  let member: TestUser
  let outsider: TestUser
  const cookies = new Map<string, string>()

  /** Every fixture UUID an outsider must never be shown. */
  let leakIds: Array<string>
  let mappedProbes: Array<Probe>

  beforeAll(async () => {
    await testDb.setup()
  })

  afterAll(async () => {
    await testDb.teardown()
  })

  beforeEach(async () => {
    await testDb.beginTransaction()
    permissionService.clearCache()

    // Every verb on every resource except programs:manage — the cross-program
    // bypass. RBAC can therefore never be the reason an outsider sees less.
    const permissions: Record<string, Array<string>> = {}
    for (const resource of RESOURCE_TYPES) {
      permissions[resource] =
        resource === 'programs'
          ? ['read']
          : ['create', 'read', 'update', 'delete', 'manage']
    }
    const role = await insertTestRole(
      testDb.db,
      createCustomTestRole(
        `Everything But Programs ${randomUUID().slice(0, 8)}`,
        permissions,
      ),
    )

    member = await insertTestUser(testDb.db)
    outsider = await insertTestUser(testDb.db)
    for (const u of [member, outsider]) {
      await assignRoleToUser(testDb.db, u.id, role.id)
    }
    permissionService.clearCache()

    // A token unique to this run, planted in every fixture name so the
    // free-text search probes match this run's rows and nothing else's.
    const nonce = randomUUID().replace(/-/g, '').slice(0, 12)

    // ProgramService.create enrols its creator; a direct insert does not.
    const program = await ProgramService.create(
      {
        name: `Collection Program ${nonce}`,
        code: `COLL-${nonce.slice(0, 8).toUpperCase()}`,
      },
      member.id,
    )
    const design = await DesignService.create(
      {
        programId: program.id,
        name: `Collection Design ${nonce}`,
        code: `COLLD-${nonce.slice(0, 8).toUpperCase()}`,
        designType: 'Engineering',
      },
      member.id,
    )

    const byType: Record<string, string> = {}
    const masterIds: Array<string> = []
    for (const itemType of MODULE_TYPES) {
      const item = await ItemService.create<BaseItem>(
        itemType,
        {
          itemType,
          designId: design.id,
          revision: 'A',
          name: `Enumerated ${itemType} ${nonce}`,
        },
        member.id,
      )
      byType[itemType] = item.id!
      if (item.masterId) masterIds.push(item.masterId)
    }

    leakIds = [program.id, design.id, ...Object.values(byType), ...masterIds]

    mappedProbes = [
      ...MODULE_TYPES.map((type) => ({
        label: 'GET /api/v1/items',
        url: `/api/v1/items?limit=500&itemType=${type}`,
        serves: byType[type]!,
      })),
      ...MODULE_TYPES.map((type) => ({
        label: 'GET /api/v1/items/search',
        url: `/api/v1/items/search?limit=500&itemType=${type}`,
        serves: byType[type]!,
      })),
      {
        label: 'GET /api/v1/items/search',
        url: `/api/v1/items/search?limit=500&q=${nonce}`,
        serves: byType.Requirement!,
      },
      {
        label: 'GET /api/v1/enterprise-search',
        url: `/api/v1/enterprise-search?q=${nonce}`,
        serves: byType.Requirement!,
      },
      {
        // This one takes `globalSearch`, not `q`, and caps `limit` at 100.
        label: 'GET /api/v1/enterprise-search/results',
        url: `/api/v1/enterprise-search/results?limit=100&globalSearch=${nonce}`,
        serves: byType.Requirement!,
      },
    ]

    cookies.clear()
    for (const u of [member, outsider]) {
      const { sessionToken } = await SessionManager.createSession(u.id)
      cookies.set(u.id, `session=${sessionToken}`)
    }
  })

  afterEach(async () => {
    await testDb.rollback()
  })

  /** Every parameterless GET the module's own routers register. */
  function moduleCollectionRoutes(): Array<string> {
    const out: Array<string> = []
    for (const { mount, router } of MODULE_MOUNTS) {
      for (const { method, path } of registeredRoutes(router, mount)) {
        if (method !== 'GET') continue
        if (path.includes(':')) continue
        out.push(`GET ${path}`)
      }
    }
    return out
  }

  function outsiderProbes(): Array<Probe> {
    const bare = moduleCollectionRoutes().map((label) => ({
      label,
      url: label.slice('GET '.length),
    }))
    return [...bare, ...mappedProbes]
  }

  function send(user: TestUser, url: string) {
    return app.request(url, {
      method: 'GET',
      headers: {
        Cookie: cookies.get(user.id)!,
        Origin: 'http://localhost',
      },
    })
  }

  it('serves the member their own fixture on every mapped probe', async () => {
    const missing: Array<string> = []

    for (const { label, url, serves } of mappedProbes) {
      if (!serves) continue
      const response = await send(member, url)
      const body = response.ok ? await response.text() : ''
      if (!body.includes(serves)) {
        missing.push(`${label} (${url}) -> ${response.status}`)
      }
    }

    // A failure here means the leak leg below is testing a route that serves
    // nobody — a silent hole rather than a pass.
    expect(missing).toEqual([])
  }, 180_000)

  it('serves an outsider none of the member fixtures', async () => {
    const leaked = new Set<string>()

    for (const { label, url } of outsiderProbes()) {
      const response = await send(outsider, url)
      // A refusal or a validation error discloses nothing, including when it
      // echoes back an id the caller typed. Bodies are read on 2xx alone.
      if (!response.ok) continue

      const body = await response.text()
      const disclosed = leakIds.filter(
        (id) => !url.includes(id) && body.includes(id),
      )
      if (disclosed.length > 0) leaked.add(`${label} (${url})`)
    }

    expect([...leaked].sort()).toEqual([])
  }, 180_000)
})
