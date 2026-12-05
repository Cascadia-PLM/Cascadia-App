// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Cascadia PLM LLC

/**
 * The by-id RBAC resource of each item type this module adds is its own
 *
 * Security gate. The module-side twin of core's
 * `resource-tuple.permissions.test.ts`, which is exhaustive over
 * `ITEM_TYPE_RESOURCES` as core sees it alone and so cannot cover
 * WorkInstruction, Tool, WorkOrder or PhysicalPart.
 *
 * For each of the four it builds two program members who differ only in RBAC:
 *
 *   ONLY-OWN     — every verb on that type's own resource, and nothing else.
 *   ALL-BUT-OWN  — every verb on every *other* resource, and none on its own.
 *
 * Over the type's core by-id verbs, ONLY-OWN must never see 403 and
 * ALL-BUT-OWN must always see 403. Both hold `programs:read` and neither holds
 * `programs:manage`, so that grant can never be why the two answers differ.
 * The permission check runs before `access` and before the body is parsed, so
 * an empty body cannot mask a deny; the ONLY-OWN leg asserts anything but 403.
 *
 * Scope is the core by-id verbs only. Sub-resource routes legitimately declare
 * a foreign resource (the traveler-execution routes under `/work-orders/:id`
 * charge `work_instructions:read`, by design and with a comment saying so).
 * The verb list per mount is read from what the router registered, so
 * `/physical-parts` (GET and PATCH, no DELETE) is covered for what it has.
 *
 * Run: npx vitest run cascadia-manufacturing/src/server/routes/resource-tuple.manufacturing.permissions.test.ts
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
import type { Part } from '@cascadia/commons/items/types/part'
import type { BaseItem } from '@cascadia/commons/items/types/base'
import type { ResourceType } from '@cascadia/commons/auth/permissions'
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
import { ITEM_TYPE_RESOURCES } from '@/items/item-type-resources'
import { programMembers } from '@/db/schema'

// Import to register item types
import '@/items/registerItemTypes.server'

const ALL_VERBS = ['create', 'read', 'update', 'delete']

/**
 * Hono publishes its registered routes. Not a contractual API, so the access
 * is pinned here: a Hono upgrade that changes the shape breaks one function.
 */
function coreByIdVerbs(router: Hono): Array<string> {
  const registered = (
    router as unknown as { routes: Array<{ method: string; path: string }> }
  ).routes

  const verbs = new Set<string>()
  for (const route of registered) {
    // Middleware registers itself as ALL; only real handlers are endpoints.
    if (route.method === 'ALL') continue
    if (route.path !== '/:id') continue
    verbs.add(route.method)
  }
  return [...verbs]
}

describe('the module’s typed by-id routes declare their own RBAC resource', () => {
  const testDb = new TestDatabase()

  /** One mount per item type this module adds. */
  const MOUNTS_BY_TYPE: Record<string, { mount: string; router: Hono }> = {
    WorkInstruction: {
      mount: '/api/v1/work-instructions',
      router: workInstructionsRoutes,
    },
    Tool: { mount: '/api/v1/tools', router: toolsRoutes },
    WorkOrder: { mount: '/api/v1/work-orders', router: workOrdersRoutes },
    PhysicalPart: {
      mount: '/api/v1/physical-parts',
      router: physicalPartsRoutes,
    },
  }

  const TYPES = Object.keys(MOUNTS_BY_TYPE)

  const ITEMS_MOUNT = '/api/v1/items'

  const app = Object.values(MOUNTS_BY_TYPE).reduce(
    (acc, { mount, router }) => acc.route(mount, router),
    new Hono().route(ITEMS_MOUNT, itemsRoutes),
  )

  /** The by-id surface each type actually has, resolved from the routers. */
  const SURFACES: Record<string, { mount: string; verbs: Array<string> }> =
    Object.fromEntries(
      Object.entries(MOUNTS_BY_TYPE).map(([itemType, { mount, router }]) => {
        const verbs = coreByIdVerbs(router)
        // A mount that registers only sub-resources: the generic item route
        // is the by-id surface such a type has, and it dispatches on
        // `getResourceType`.
        return verbs.length > 0
          ? [itemType, { mount, verbs }]
          : [
              itemType,
              { mount: ITEMS_MOUNT, verbs: coreByIdVerbs(itemsRoutes) },
            ]
      }),
    )

  /** itemType -> the fixture id its by-id routes should resolve to. */
  let idForType: Record<string, string>
  /** itemType -> { onlyOwn, allButOwn } session cookies. */
  let cookieForType: Record<string, { onlyOwn: string; allButOwn: string }>

  beforeAll(async () => {
    await testDb.setup()
  })

  afterAll(async () => {
    await testDb.teardown()
  })

  beforeEach(async () => {
    await testDb.beginTransaction()
    permissionService.clearCache()

    // The fixture author. Holds everything so item creation is never the thing
    // under test; the probe users below hold far less.
    const ownerPermissions: Record<string, Array<string>> = {}
    for (const resource of RESOURCE_TYPES) {
      ownerPermissions[resource] = [...ALL_VERBS, 'manage']
    }
    const ownerRole = await insertTestRole(
      testDb.db,
      createCustomTestRole(
        `Tuple Owner ${randomUUID().slice(0, 8)}`,
        ownerPermissions,
      ),
    )
    const owner = await insertTestUser(testDb.db)
    await assignRoleToUser(testDb.db, owner.id, ownerRole.id)
    permissionService.clearCache()

    // ProgramService.create enrols its creator; a direct insert does not.
    const program = await ProgramService.create(
      {
        name: 'Resource Tuple Program',
        code: `RTUP-${Date.now()}-${randomUUID().slice(0, 4).toUpperCase()}`,
      },
      owner.id,
    )
    const design = await DesignService.create(
      {
        programId: program.id,
        name: 'Resource Tuple Design',
        code: `RTUPD-${Date.now()}`,
        designType: 'Engineering',
      },
      owner.id,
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
          name: `Tuple ${itemType}`,
          ...extra,
        } as unknown as T,
        owner.id,
      )
      return item.id!
    }

    const partId = await make<Part>('Part', {
      partType: 'Manufacture',
      trackingMode: 'serial',
    })
    const part = await ItemService.findById(partId)
    if (!part?.masterId) throw new Error('part fixture has no masterId')

    idForType = {
      Tool: await make('Tool', {
        toolType: 'manufacturing',
        toolSubtype: 'fixture',
      }),
      WorkInstruction: await make('WorkInstruction', { outputPartId: partId }),
      WorkOrder: (
        await WorkOrderService.create(
          {
            partId,
            quantity: 1,
            programId: program.id,
            assignedTo: [],
          } as never,
          owner.id,
        )
      ).id,
      PhysicalPart: (
        await PhysicalPartService.register(
          {
            partMasterId: part.masterId,
            serialNumber: `SN-${Date.now()}`,
          },
          owner.id,
        )
      ).physicalPart.id,
    }

    cookieForType = {}
    for (const [itemType, resource] of Object.entries(ITEM_TYPE_RESOURCES)) {
      const onlyOwn: Record<string, Array<string>> = {
        [resource]: [...ALL_VERBS],
        // Held by both legs, so it can never be why their answers differ.
        programs: ['read'],
      }
      const allButOwn: Record<string, Array<string>> = { programs: ['read'] }
      for (const other of RESOURCE_TYPES) {
        if (other === resource || other === 'programs') continue
        allButOwn[other] = [...ALL_VERBS, 'manage']
      }

      const pair: Record<string, string> = {}
      for (const [leg, permissions] of [
        ['onlyOwn', onlyOwn],
        ['allButOwn', allButOwn],
      ] as const) {
        const role = await insertTestRole(
          testDb.db,
          createCustomTestRole(
            `${leg} ${resource} ${randomUUID().slice(0, 8)}`,
            permissions,
          ),
        )
        const user = await insertTestUser(testDb.db)
        await assignRoleToUser(testDb.db, user.id, role.id)
        await testDb.db.insert(programMembers).values({
          programId: program.id,
          userId: user.id,
          role: 'engineer',
        })
        const { sessionToken } = await SessionManager.createSession(user.id)
        pair[leg] = `session=${sessionToken}`
      }
      cookieForType[itemType] = {
        onlyOwn: pair.onlyOwn!,
        allButOwn: pair.allButOwn!,
      }
    }
    permissionService.clearCache()
  }, 120_000)

  afterEach(async () => {
    await testDb.rollback()
  })

  /** Every core by-id probe, with real ids substituted. */
  function probes(): Array<{
    itemType: string
    resource: ResourceType
    label: string
    method: string
    url: string
  }> {
    const out: Array<{
      itemType: string
      resource: ResourceType
      label: string
      method: string
      url: string
    }> = []
    for (const itemType of TYPES) {
      const resource = ITEM_TYPE_RESOURCES[itemType]!
      const surface = SURFACES[itemType]!
      for (const method of surface.verbs) {
        out.push({
          itemType,
          resource,
          label: `${method} ${surface.mount}/:id (${itemType} -> ${resource})`,
          method,
          url: `${surface.mount}/${idForType[itemType]!}`,
        })
      }
    }
    return out
  }

  function send(cookie: string, method: string, url: string) {
    const sendsBody = !['GET', 'HEAD', 'DELETE'].includes(method)
    return app.request(url, {
      method,
      headers: {
        Cookie: cookie,
        Origin: 'http://localhost',
        ...(sendsBody ? { 'Content-Type': 'application/json' } : {}),
      },
      ...(sendsBody ? { body: '{}' } : {}),
    })
  }

  it('finds a core by-id surface for every item type', () => {
    // A guard on the guard: were the Hono property to stop yielding routes,
    // both legs below would pass vacuously against an empty probe list.
    const found = probes()
    expect(
      found.length,
      `enumerated ${found.length} core by-id routes`,
    ).toBeGreaterThan(8)
    for (const itemType of TYPES) {
      expect(
        found.filter((p) => p.itemType === itemType).length,
        `no core by-id route found for ${itemType}`,
      ).toBeGreaterThan(0)
    }
  })

  it('refuses a caller holding every resource except the type’s own', async () => {
    const served: Array<string> = []

    for (const { itemType, label, method, url } of probes()) {
      const response = await send(
        cookieForType[itemType]!.allButOwn,
        method,
        url,
      )
      // Nothing this caller sends may get past the tuple. The permission check
      // runs before `access` and before the body is parsed, so a 400 here would
      // mean the route never charged for the resource it operates on.
      if (response.status !== 403) served.push(`${label} -> ${response.status}`)
    }

    // Named in full rather than counted: a failure should say which route is
    // gated on the wrong resource, not how many are.
    expect(served).toEqual([])
  }, 180_000)

  it('refuses none of them to a caller holding only the type’s own resource', async () => {
    const refused: Array<string> = []

    // Deletes land, so they go last.
    const all = probes()
    const ordered = [
      ...all.filter((p) => p.method !== 'DELETE'),
      ...all.filter((p) => p.method === 'DELETE'),
    ]

    for (const { itemType, label, method, url } of ordered) {
      const response = await send(cookieForType[itemType]!.onlyOwn, method, url)
      // Anything but 403. A 400 for the empty body or a 409 for a protected
      // branch is fine — what matters is that the tuple named the resource
      // this caller actually holds.
      if (response.status === 403) refused.push(label)
    }

    expect(refused).toEqual([])
  }, 180_000)
})
