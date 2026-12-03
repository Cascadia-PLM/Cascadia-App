// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Cascadia PLM LLC

/**
 * Every by-id route this module registers, enumerated — a non-member is
 * refused, a member is not
 *
 * Security gate. The module-side twin of core's
 * `by-id-enumeration.permissions.test.ts`, which enumerates core's routers and
 * cannot name these: the three routers the module mounts at the API root
 * (`/requirements`, `/test-plans`, `/test-cases`) and the ones it adds beneath
 * core's — part validation, an item's satisfied requirements, a physical
 * part's evidence, a design's traceability reads and a program's rollup.
 *
 * Same two legs over the same list. As an **outsider** — every RBAC verb, no
 * program — every by-id route must answer 403. As a **member**, the same
 * request must answer anything *but* 403. Both hold one role granting every
 * resource except `programs:manage`, the cross-program bypass, so program
 * membership is the only difference between them.
 *
 * The wrinkle is core's too: a route declaring `body:` validates in the
 * wrapper, before the handler's access check, so an empty request is a 400
 * that never reached the gate. The outsider leg accepts that only when the
 * member gets the same 400.
 *
 * The routers are mounted directly rather than through `registerRoutes`:
 * what is under test is each handler's own gate, which does not depend on
 * which router it hangs from.
 *
 * Run: npx vitest run cascadia-requirements/src/server/routes/by-id-enumeration.requirements.permissions.test.ts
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
import designRequirementsRoutes from './design-requirements'
import programRequirementsRoutes from './program-requirements'
import partValidationRoutes from './part-validation'
import itemRequirementsRoutes from './item-requirements'
import physicalPartEvidenceRoutes from './physical-part-evidence'
import type { TestUser } from '@/__tests__/fixtures/users'
import type { Part } from '@cascadia/commons/items/types/part'
import type { BaseItem } from '@cascadia/commons/items/types/base'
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
import { PhysicalPartService } from '@/services/PhysicalPartService'
import { SessionManager } from '@/auth/session'
import { permissionService } from '@/auth/permission-service'

// Import to register item types
import '@/items/registerItemTypes.server'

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

/** Secondary path params: sub-resource ids whose row need not exist. */
function fillSecondaryParams(path: string): string {
  return path.replace(/:[A-Za-z]+/g, randomUUID())
}

describe('the module’s by-id routes, enumerated — program isolation', () => {
  const testDb = new TestDatabase()

  /** `primary` is the path parameter that names what the gate authorizes. */
  const MOUNTS: Array<{ mount: string; router: Hono; primary: string }> = [
    {
      mount: '/api/v1/requirements',
      router: requirementsRoutes,
      primary: ':id',
    },
    { mount: '/api/v1/test-plans', router: testPlansRoutes, primary: ':id' },
    { mount: '/api/v1/test-cases', router: testCasesRoutes, primary: ':id' },
    { mount: '/api/v1/parts', router: partValidationRoutes, primary: ':id' },
    { mount: '/api/v1/items', router: itemRequirementsRoutes, primary: ':id' },
    {
      mount: '/api/v1/physical-parts',
      router: physicalPartEvidenceRoutes,
      primary: ':id',
    },
    {
      mount: '/api/v1/designs',
      router: designRequirementsRoutes,
      primary: ':designId',
    },
    {
      mount: '/api/v1/programs',
      router: programRequirementsRoutes,
      primary: ':id',
    },
  ]

  const app = MOUNTS.reduce(
    (acc, { mount, router }) => acc.route(mount, router),
    new Hono(),
  )

  let member: TestUser
  let outsider: TestUser
  const cookies = new Map<string, string>()

  /** The id each mount's primary parameter should resolve to. */
  let idForMount: Record<string, string>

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
    // bypass. RBAC can therefore never be the source of a 403 here.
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

    // ProgramService.create enrols its creator; a direct insert does not.
    const program = await ProgramService.create(
      {
        name: 'Enumeration Program',
        code: `ENUM-${Date.now()}-${randomUUID().slice(0, 4).toUpperCase()}`,
      },
      member.id,
    )
    const design = await DesignService.create(
      {
        programId: program.id,
        name: 'Enumeration Design',
        code: `ENUMD-${Date.now()}`,
        designType: 'Engineering',
      },
      member.id,
    )

    const make = async <T extends BaseItem>(
      itemType: string,
      extra: Record<string, unknown> = {},
    ): Promise<string> => {
      const item = await ItemService.create<T>(
        itemType,
        {
          itemType,
          designId: design.id,
          revision: 'A',
          name: `Enumerated ${itemType}`,
          ...extra,
        } as unknown as T,
        member.id,
      )
      return item.id!
    }

    const partId = await make<Part>('Part', {
      partType: 'Manufacture',
      trackingMode: 'serial',
    })
    // Re-read for its masterId, which the physical-part fixture is keyed on.
    const part = await ItemService.findById(partId)
    if (!part?.masterId) throw new Error('part fixture has no masterId')

    idForMount = {
      '/api/v1/requirements': await make('Requirement'),
      '/api/v1/test-plans': await make('TestPlan'),
      '/api/v1/test-cases': await make('TestCase'),
      '/api/v1/parts': partId,
      '/api/v1/items': partId,
      '/api/v1/physical-parts': (
        await PhysicalPartService.register(
          {
            partMasterId: part.masterId,
            serialNumber: `SN-${Date.now()}`,
          },
          member.id,
        )
      ).physicalPart.id,
      '/api/v1/designs': design.id,
      '/api/v1/programs': program.id,
    }

    cookies.clear()
    for (const u of [member, outsider]) {
      const { sessionToken } = await SessionManager.createSession(u.id)
      cookies.set(u.id, `session=${sessionToken}`)
    }
  })

  afterEach(async () => {
    await testDb.rollback()
  })

  /** Every by-id route across the mounted routers, with real ids substituted. */
  function targets(): Array<{ label: string; method: string; url: string }> {
    const out: Array<{ label: string; method: string; url: string }> = []
    for (const { mount, router, primary } of MOUNTS) {
      for (const { method, path } of registeredRoutes(router, mount)) {
        if (!path.includes(primary)) continue
        const url = fillSecondaryParams(
          path.replace(primary, idForMount[mount] ?? ''),
        )
        out.push({ label: `${method} ${path}`, method, url })
      }
    }
    return out
  }

  function send(user: TestUser, method: string, url: string) {
    const sendsBody = !['GET', 'HEAD', 'DELETE'].includes(method)
    return app.request(url, {
      method,
      headers: {
        Cookie: cookies.get(user.id)!,
        Origin: 'http://localhost',
        ...(sendsBody ? { 'Content-Type': 'application/json' } : {}),
      },
      ...(sendsBody ? { body: '{}' } : {}),
    })
  }

  it('enumerates a meaningful number of by-id routes', () => {
    // A guard on the guard: if the Hono property ever stops yielding routes,
    // both legs below would pass vacuously against an empty list.
    const found = targets().length
    expect(found, `enumerated ${found} by-id routes`).toBeGreaterThan(30)
  })

  it('refuses every by-id route to a non-member', async () => {
    const served: Array<string> = []

    for (const { label, method, url } of targets()) {
      const response = await send(outsider, method, url)
      if (response.status === 403) continue

      // A 400 from the wrapper's body validation never reached the gate, and
      // is not a leak provided a member sending the same request gets the
      // same 400. Anything else means the request reached the resource.
      const asMember = await send(member, method, url)
      if (response.status === 400 && asMember.status === 400) continue

      served.push(`${label} -> ${response.status}`)
    }

    // Named in full rather than counted: a failure here should say which route
    // is open, not how many are.
    expect(served).toEqual([])
  }, 180_000)

  it('refuses none of them to a member', async () => {
    const refused: Array<string> = []

    // The member's requests land, so deletes go last, deepest path first, so
    // a root delete cannot strand its own sub-resources.
    const ordered = [
      ...targets().filter((t) => t.method !== 'DELETE'),
      ...targets()
        .filter((t) => t.method === 'DELETE')
        .sort((a, b) => b.url.split('/').length - a.url.split('/').length),
    ]

    for (const { label, method, url } of ordered) {
      const response = await send(member, method, url)
      // Anything but 403: what matters is that the instance gate let them
      // through, which is what makes the outsider's 403 meaningful.
      if (response.status === 403) refused.push(label)
    }

    expect(refused).toEqual([])
  }, 120_000)
})
