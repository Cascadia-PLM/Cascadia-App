// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Cascadia PLM LLC

/**
 * Every by-id route this module mounts, enumerated — a non-member is refused,
 * a member is not
 *
 * Security gate. The module-side twin of core's
 * `by-id-enumeration.permissions.test.ts`, which asks core's routers what they
 * registered and so cannot see the work-instruction, tool, work-order and
 * physical-part routers.
 *
 * Two legs over the same list. As an **outsider** — a user holding every RBAC
 * verb but belonging to no program — every by-id route must answer 403. As a
 * **member**, the same request must answer anything *but* 403. Both hold one
 * role granting every resource except `programs:manage`, so RBAC can never be
 * the reason for a 403 and program membership is the only difference.
 *
 * A route declaring `body:` validates in the wrapper, before the handler's
 * access check; an empty request to one is a 400 a member gets too, and the
 * outsider leg accepts that pair and nothing else.
 *
 * Run: npx vitest run cascadia-manufacturing/src/server/routes/by-id-enumeration.manufacturing.permissions.test.ts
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
import workInstructionsRoutes from './work-instructions'
import toolsRoutes from './tools'
import workOrdersRoutes from './work-orders'
import physicalPartsRoutes from './physical-parts'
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
import { WorkOrderService } from '@/services/WorkOrderService'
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

/**
 * Routes whose refusal is shaped by something other than the id in the path.
 *
 * Each needs a reason, and the list may only shrink. These are not exemptions
 * from being gated — they are routes this *enumeration* cannot drive, because
 * the thing being authorized is named in the body.
 */
const ALLOWLIST = new Map<string, string>([])

/**
 * Secondary path params.
 *
 * Most are sub-resource ids whose row need not exist: the access gate runs on
 * the item in the path, so a synthetic id proves the gate fired *before* the
 * lookup. `:designId` is the exception — it names a design with a gate of its
 * own, so a random one is legitimately refused, and the fixture's real design
 * has to be substituted or the member leg reads its own gate as a bug.
 */
function fillSecondaryParams(path: string, designId: string): string {
  return path
    .replace(':designId', designId)
    .replace(':hash', 'a'.repeat(64))
    .replace(':version', '1')
    .replace(/:[A-Za-z]+/g, randomUUID())
}

describe('the module’s by-id routes, enumerated — program isolation', () => {
  const testDb = new TestDatabase()

  const MOUNTS: Array<{ mount: string; router: Hono }> = [
    { mount: '/api/v1/work-instructions', router: workInstructionsRoutes },
    { mount: '/api/v1/tools', router: toolsRoutes },
    { mount: '/api/v1/work-orders', router: workOrdersRoutes },
    { mount: '/api/v1/physical-parts', router: physicalPartsRoutes },
  ]

  const app = MOUNTS.reduce(
    (acc, { mount, router }) => acc.route(mount, router),
    new Hono(),
  )

  let member: TestUser
  let outsider: TestUser
  const cookies = new Map<string, string>()

  /** The id each mount's `:id` should resolve to. */
  let idForMount: Record<string, string>
  let designId: string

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

    const byType: Record<string, string> = {
      Tool: await make('Tool', {
        toolType: 'manufacturing',
        toolSubtype: 'fixture',
      }),
      WorkInstruction: await make('WorkInstruction', { outputPartId: partId }),
      // The two physical-lane types carry no designId at all.
      WorkOrder: (
        await WorkOrderService.create(
          {
            partId,
            quantity: 1,
            programId: program.id,
            assignedTo: [],
          } as never,
          member.id,
        )
      ).id,
      PhysicalPart: (
        await PhysicalPartService.register(
          {
            partMasterId: part.masterId,
            serialNumber: `SN-${Date.now()}`,
          },
          member.id,
        )
      ).physicalPart.id,
    }

    designId = design.id
    idForMount = {
      '/api/v1/work-instructions': byType.WorkInstruction!,
      '/api/v1/tools': byType.Tool!,
      '/api/v1/work-orders': byType.WorkOrder!,
      '/api/v1/physical-parts': byType.PhysicalPart!,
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
    for (const { mount, router } of MOUNTS) {
      for (const { method, path } of registeredRoutes(router, mount)) {
        if (!/:(id|itemId|fileId)\b/.test(path)) continue
        const label = `${method} ${path}`
        if (ALLOWLIST.has(label)) continue

        const primary = idForMount[mount] ?? ''
        const url = fillSecondaryParams(
          path
            .replace(':fileId', primary)
            .replace(':itemId', primary)
            .replace(':id', primary),
          designId,
        )
        out.push({ label, method, url })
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
    expect(found, `enumerated ${found} by-id routes`).toBeGreaterThan(50)
  })

  it('refuses every by-id route to a non-member', async () => {
    const served: Array<string> = []

    for (const { label, method, url } of targets()) {
      const response = await send(outsider, method, url)
      if (response.status === 403) continue

      // A route that declares `body:` validates in the wrapper, before the
      // handler's access check runs — so an empty request body is a 400 that
      // never reached the gate. That is not a leak: the rejection is decided
      // by the body alone, and a member sending the same request gets the
      // same 400, so it says nothing about the item or who may reach it.
      // Anything else — a 200, a 404, a 409 — means the request did reach the
      // resource, and should have been refused.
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

    // The member's requests land, so this leg consumes its own fixtures.
    // Deletes go last, deepest path first, so a root delete cannot strand its
    // own sub-resources.
    const ordered = [
      ...targets().filter((t) => t.method !== 'DELETE'),
      ...targets()
        .filter((t) => t.method === 'DELETE')
        .sort((a, b) => b.url.split('/').length - a.url.split('/').length),
    ]

    for (const { label, method, url } of ordered) {
      const response = await send(member, method, url)
      // Anything but 403. A member may well get 400 for an empty body or 404
      // for a synthetic sub-id — what matters is that the instance gate let
      // them through, which is what makes the outsider's 403 meaningful.
      if (response.status === 403) refused.push(label)
    }

    expect(refused).toEqual([])
  }, 120_000)
})
