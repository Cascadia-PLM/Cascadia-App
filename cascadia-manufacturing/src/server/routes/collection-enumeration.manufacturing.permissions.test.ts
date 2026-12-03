// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Cascadia PLM LLC

/**
 * Every collection route this module mounts, enumerated — an outsider is
 * served none of a member's data
 *
 * Security gate. The module-side twin of core's
 * `collection-enumeration.permissions.test.ts`, which enumerates core's
 * routers alone and so cannot reach the work-instruction, work-order,
 * physical-part, tool and MBOM routers, or prove that core's typed list
 * (`GET /api/v1/items?itemType=X`) scopes the four item types added here.
 *
 * **Leak leg.** As an *outsider* — every RBAC verb, no program — no 2xx
 * response may contain any of the member's fixture UUIDs.
 *
 * **Anti-vacancy leg.** Each mapped collection root must serve the *member*
 * the fixture it is supposed to serve; only then is the outsider's empty
 * answer evidence of anything.
 *
 * Run: npx vitest run cascadia-manufacturing/src/server/routes/collection-enumeration.manufacturing.permissions.test.ts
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
import mbomRoutes from './mbom'
import physicalPartsRoutes from './physical-parts'
import toolsRoutes from './tools'
import workInstructionsRoutes from './work-instructions'
import workOrdersRoutes from './work-orders'
import type { TestUser } from '@/__tests__/fixtures/users'
import type { Part } from '@cascadia/commons/items/types/part'
import type { BaseItem } from '@cascadia/commons/items/types/base'
import itemsRoutes from '@/server/routes/items'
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

const MODULE_TYPES = ['WorkInstruction', 'Tool', 'WorkOrder', 'PhysicalPart']

describe('the module’s collection surface, enumerated — outsider enumeration', () => {
  const testDb = new TestDatabase()

  /** The module's own routers: enumerated for parameterless GETs. */
  const MOUNTS: Array<{ mount: string; router: Hono }> = [
    { mount: '/api/v1/work-instructions', router: workInstructionsRoutes },
    { mount: '/api/v1/work-orders', router: workOrdersRoutes },
    { mount: '/api/v1/physical-parts', router: physicalPartsRoutes },
    { mount: '/api/v1/tools', router: toolsRoutes },
    { mount: '/api/v1/mbom', router: mbomRoutes },
  ]

  /** Plus core's typed list, which is how this module's items are listed. */
  const app = MOUNTS.reduce(
    (acc, { mount, router }) => acc.route(mount, router),
    new Hono().route('/api/v1/items', itemsRoutes),
  )

  /** A probe of one enumerated collection route. */
  type Probe = {
    /** The enumerated route it drives — the key both maps are written in. */
    label: string
    /** Full request URL, query string included. */
    url: string
    /** Fixture id the member's answer must contain, on a mapped root. */
    serves?: string
  }

  let member: TestUser
  let outsider: TestUser
  const cookies = new Map<string, string>()

  /** Every fixture UUID an outsider must never be shown. */
  let leakIds: Array<string>
  /** Mapped collection roots, with the fixture each must serve the member. */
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
    const nonce = `ENUMTOK${randomUUID().replace(/-/g, '').slice(0, 10).toUpperCase()}`

    // ProgramService.create enrols its creator; a direct insert does not.
    const program = await ProgramService.create(
      {
        name: `Collection Program ${nonce}`,
        code: `COLL-${Date.now()}-${randomUUID().slice(0, 4).toUpperCase()}`,
      },
      member.id,
    )
    const design = await DesignService.create(
      {
        programId: program.id,
        name: `Collection Design ${nonce}`,
        code: `COLLD-${Date.now()}`,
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
          name: `Enumerated ${itemType} ${nonce}`,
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
            serialNumber: `SN-${nonce}`,
          },
          member.id,
        )
      ).physicalPart.id,
    }

    expect(Object.keys(byType).sort()).toEqual([...MODULE_TYPES].sort())

    // Every id that belongs to the member's program and to nobody else.
    // Master ids are in as well as version ids: several list surfaces key on
    // the lineage rather than the row, and a leak of either is a leak.
    const masterIds = (
      await Promise.all(
        Object.values(byType).map(
          async (id) => (await ItemService.findById(id))?.masterId,
        ),
      )
    ).filter((id): id is string => Boolean(id))

    leakIds = [
      program.id,
      design.id,
      partId,
      ...Object.values(byType),
      ...masterIds,
    ]

    mappedProbes = [
      // Every typed list is core's one route under a query parameter.
      ...MODULE_TYPES.map((type) => ({
        label: 'GET /api/v1/items',
        url: `/api/v1/items?limit=500&itemType=${type}`,
        serves: byType[type]!,
      })),
      {
        label: 'GET /api/v1/work-orders',
        url: '/api/v1/work-orders?limit=500',
        serves: byType.WorkOrder,
      },
      {
        label: 'GET /api/v1/physical-parts',
        url: '/api/v1/physical-parts?limit=500',
        serves: byType.PhysicalPart,
      },
      {
        label: 'GET /api/v1/physical-parts/recall',
        url: `/api/v1/physical-parts/recall?serialNumber=SN-${nonce}`,
        serves: byType.PhysicalPart,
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

  /**
   * Every GET whose composed path carries no `:` parameter: the collection
   * roots and their static sub-paths.
   */
  function collectionRoutes(): Array<string> {
    const out: Array<string> = []
    for (const { mount, router } of [
      ...MOUNTS,
      { mount: '/api/v1/items', router: itemsRoutes },
    ]) {
      for (const { method, path } of registeredRoutes(router, mount)) {
        if (method !== 'GET') continue
        if (path.includes(':')) continue
        out.push(`GET ${path}`)
      }
    }
    return out
  }

  /**
   * What the outsider is driven with: every enumerated route bare, plus every
   * mapped probe with the member's own ids in the query string. The second
   * half is the sharper probe — a route that scopes only when told to would
   * pass the bare form and fail this one.
   */
  function outsiderProbes(): Array<Probe> {
    const bare = collectionRoutes().map((label) => ({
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

  /** Route labels whose 2xx answer to the outsider named a member fixture. */
  async function leakingRoutes(): Promise<Array<string>> {
    const leaked = new Set<string>()

    for (const { label, url } of outsiderProbes()) {
      const response = await send(outsider, url)
      // A refusal, or a 400 for a missing required parameter, discloses
      // nothing — including when its message echoes the id back, which is
      // only what the caller typed. Bodies are read on 2xx alone.
      if (!response.ok) continue

      const body = await response.text()
      const disclosed = leakIds.filter(
        (id) => !url.includes(id) && body.includes(id),
      )
      if (disclosed.length > 0) leaked.add(label)
    }

    return [...leaked].sort()
  }

  it('enumerates a meaningful number of collection routes', () => {
    // A guard on the guard: if the Hono property ever stops yielding routes,
    // both legs below would pass vacuously against an empty list.
    const found = collectionRoutes().length
    expect(found, `enumerated ${found} collection routes`).toBeGreaterThan(3)
  })

  it('keeps every mapped probe pinned to a route that exists', () => {
    const enumerated = new Set(collectionRoutes())
    const unmapped = [...new Set(mappedProbes.map((p) => p.label))].filter(
      (label) => !enumerated.has(label),
    )
    expect(unmapped).toEqual([])
  })

  it('serves the member their own fixture on every mapped collection root', async () => {
    const missing: Array<string> = []

    for (const { label, url, serves } of mappedProbes) {
      if (!serves) continue
      const response = await send(member, url)
      const body = response.ok ? await response.text() : ''
      if (!body.includes(serves)) {
        missing.push(`${label} (${url}) -> ${response.status}`)
      }
    }

    // Named in full rather than counted: a failure here means the leak leg
    // below is testing a route that serves nobody, which is worse than a
    // failure — it is a silent hole.
    expect(missing).toEqual([])
  }, 180_000)

  it('serves an outsider none of the member fixtures', async () => {
    expect(await leakingRoutes()).toEqual([])
  }, 180_000)
})
