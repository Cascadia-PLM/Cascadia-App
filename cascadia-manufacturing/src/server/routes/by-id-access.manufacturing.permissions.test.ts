// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Cascadia PLM LLC

/**
 * The physical lane's by-id surfaces — program isolation
 *
 * Security gate. The module-side twin of core's
 * `by-id-access.permissions.test.ts`: the two types whose rows carry no
 * `designId` at all and so need their own derivation.
 *
 *  - a physical instance, scoped through the part it instantiates
 *  - a work order, scoped through the program it names, or its part's
 *  - both of those again on core's *generic* `/items/:id/*` router, which for
 *    a long time was the one surface that answered a third way
 *
 * Every user holds the same RBAC role, so a 403 can only come from the
 * instance-level gate.
 *
 * Run: npx vitest run cascadia-manufacturing/src/server/routes/by-id-access.manufacturing.permissions.test.ts
 */

import { randomUUID } from 'node:crypto'
import { eq } from 'drizzle-orm'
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
import { ErrorCode } from '@cascadia/commons/errors/codes'
import physicalPartsRoutes from './physical-parts'
import workOrdersRoutes from './work-orders'
import type { TestUser } from '@/__tests__/fixtures/users'
import type { Part } from '@cascadia/commons/items/types/part'
import itemsRoutes from '@/server/routes/items'
import { TestDatabase } from '@/__tests__/helpers/db'
import { insertTestUserWithRole } from '@/__tests__/fixtures/users'
import { ItemService } from '@/items/services/ItemService'
import { DesignService } from '@/services/DesignService'
import { ProgramService } from '@/services/ProgramService'
import { PhysicalPartService } from '@/services/PhysicalPartService'
import { WorkOrderService } from '@/services/WorkOrderService'
import { SessionManager } from '@/auth/session'
import { permissionService } from '@/auth/permission-service'
import { items } from '@/db/schema'
import { workOrders } from '@/db/schema/work-orders'

// Import to register item types
import '@/items/registerItemTypes.server'

interface ErrorEnvelope {
  error: { code: string }
}

describe('the physical lane’s by-id surfaces — program isolation', () => {
  const testDb = new TestDatabase()
  const app = new Hono()
    .route('/api/v1/items', itemsRoutes)
    .route('/api/v1/physical-parts', physicalPartsRoutes)
    .route('/api/v1/work-orders', workOrdersRoutes)

  let member: TestUser
  let outsider: TestUser
  let crossProgramAdmin: TestUser
  let partId: string
  let partMasterId: string
  let physicalPartId: string
  let workOrderId: string

  const cookies = new Map<string, string>()

  beforeAll(async () => {
    await testDb.setup()
  })

  afterAll(async () => {
    await testDb.teardown()
  })

  beforeEach(async () => {
    await testDb.beginTransaction()
    permissionService.clearCache()

    // Same role for both — 'User' carries every read/update verb these routes
    // ask for, and no programs:manage, so neither has the cross-program bypass.
    member = (await insertTestUserWithRole(testDb.db, 'User')).user
    outsider = (await insertTestUserWithRole(testDb.db, 'User')).user
    // The exception, and only for the program-less cases below: an
    // Administrator carries programs:manage, which is the cross-program
    // authority a row with no program now answers to.
    crossProgramAdmin = (
      await insertTestUserWithRole(testDb.db, 'Administrator')
    ).user

    const program = await ProgramService.create(
      {
        name: 'By-id Access Program',
        code: `BAP-${Date.now()}-${randomUUID().slice(0, 4).toUpperCase()}`,
      },
      member.id,
    )
    const design = await DesignService.create(
      {
        programId: program.id,
        name: 'By-id Access Design',
        code: `BAD-${Date.now()}`,
        designType: 'Engineering',
      },
      member.id,
    )

    const part = await ItemService.create<Part>(
      'Part',
      {
        itemType: 'Part',
        designId: design.id,
        revision: 'A',
        name: 'Gated Assembly',
        partType: 'Manufacture',
        trackingMode: 'serial',
      },
      member.id,
    )
    partId = part.id!
    partMasterId = part.masterId!

    // A physical instance carries no designId — it is scoped through the part
    // whose lineage it names.
    physicalPartId = (
      await PhysicalPartService.register(
        { partMasterId, serialNumber: `SN-${Date.now()}` },
        member.id,
      )
    ).physicalPart.id

    // A work order carries no designId either — it names its program directly.
    workOrderId = (
      await WorkOrderService.create(
        {
          partId,
          quantity: 1,
          programId: program.id,
          assignedTo: [],
        } as never,
        member.id,
      )
    ).id

    cookies.clear()
    for (const u of [member, outsider, crossProgramAdmin]) {
      const { sessionToken } = await SessionManager.createSession(u.id)
      cookies.set(u.id, `session=${sessionToken}`)
    }
  })

  afterEach(async () => {
    await testDb.rollback()
  })

  function request(
    user: TestUser,
    path: string,
    method = 'GET',
    body?: object,
  ) {
    return app.request(path, {
      method,
      headers: {
        Cookie: cookies.get(user.id)!,
        Origin: 'http://localhost',
        ...(body ? { 'Content-Type': 'application/json' } : {}),
      },
      ...(body ? { body: JSON.stringify(body) } : {}),
    })
  }

  async function expectDenied(response: Response, label?: string) {
    expect(response.status, label).toBe(403)
    const payload = (await response.json()) as ErrorEnvelope
    expect(payload.error.code, label).toBe(ErrorCode.PERMISSION_DENIED)
  }

  // ==========================================================================
  // The three version-context reads
  //
  // `at-context`, `available-contexts` and `history` hand-rolled
  // `if (designId) requireDesignAccess(...)` instead of calling
  // `requireItemAccess`. An ECO's `items.design_id` is always NULL and an
  // issue's may be too, so on those two types the branch never ran and
  // authentication was the whole gate — while `at-context` ships the row
  // merged with its type-specific table.
  // ==========================================================================

  it('scopes a physical instance through the part it instantiates', async () => {
    // physical_parts rows carry no designId, so requireItemAccess would have
    // passed this vacuously — the gate walks partMasterId to the part's design.
    await expectDenied(
      await request(
        outsider,
        `/api/v1/physical-parts/${physicalPartId}/genealogy`,
      ),
    )

    expect(
      (
        await request(
          member,
          `/api/v1/physical-parts/${physicalPartId}/genealogy`,
        )
      ).status,
    ).toBe(200)
  })

  it('scopes a work order through the program it names', async () => {
    await expectDenied(
      await request(outsider, `/api/v1/work-orders/${workOrderId}`),
    )

    expect(
      (await request(member, `/api/v1/work-orders/${workOrderId}`)).status,
    ).toBe(200)
  })

  /**
   * A work order whose program column really is NULL.
   *
   * Creation derives the program from the part now, so this shape can only be
   * reached by writing the column — which is exactly what a deployment that
   * predates the derivation is full of.
   */
  async function programLessWorkOrder(): Promise<string> {
    const created = await WorkOrderService.create(
      { partId, quantity: 1, assignedTo: [] } as never,
      member.id,
    )
    await testDb.db
      .update(workOrders)
      .set({ programId: null })
      .where(eq(workOrders.itemId, created.id))
    return created.id
  }

  it('refuses a program-less work order to a caller without cross-program authority', async () => {
    // No program is a data gap, not a row outside every boundary. This gate is
    // the only instance-level check the work-order routes have — it covers the
    // traveler, sign-off and production — so it fails closed, the same rule
    // requireChangeOrderAccess applies to a link-less ECO.
    await expectDenied(
      await request(
        outsider,
        `/api/v1/work-orders/${await programLessWorkOrder()}`,
      ),
    )
  })

  it('leaves a program-less work order reachable by cross-program authority', async () => {
    // The repair path, and the reason the column stays nullable rather than
    // becoming NOT NULL: someone has to be able to open the row and set a
    // program on it.
    expect(
      (
        await request(
          crossProgramAdmin,
          `/api/v1/work-orders/${await programLessWorkOrder()}`,
        )
      ).status,
    ).toBe(200)
  })

  it('scopes a work order created with no program through its part', async () => {
    // What keeps the fail-closed rule from hiding ordinary work: the create
    // form does not require a program, so the service derives it from the
    // design the part sits in.
    const derived = await WorkOrderService.create(
      { partId, quantity: 1, assignedTo: [] } as never,
      member.id,
    )

    expect(
      (await request(member, `/api/v1/work-orders/${derived.id}`)).status,
    ).toBe(200)
    await expectDenied(
      await request(outsider, `/api/v1/work-orders/${derived.id}`),
    )
  })

  // ==========================================================================
  // The same two types on the generic /items/:id router
  //
  // The typed routers above have gated WorkOrder and PhysicalPart for two
  // releases, and `accessScopeCondition` has excluded them from every list for
  // one. The generic router did neither: `requireItemAccess` ended in
  // `if (item.designId) requireDesignAccess(...)`, and neither type's `items`
  // row carries a design, so 31 sub-routes plus the AI/MCP tool handlers were
  // gated by authentication and a read verb alone.
  //
  // Every user here holds `User`, which carries `work_orders:read` and
  // `physical_parts:read`, so the RBAC tuple these routes charge passes for
  // all of them. The refusal can therefore only be the instance gate — and the
  // member's exact 200 on the same URL is what proves it, since only the
  // admission is unambiguous.
  // ==========================================================================

  it('scopes a work order on the generic item router', async () => {
    await expectDenied(
      await request(outsider, `/api/v1/items/${workOrderId}/relationships`),
    )

    expect(
      (await request(member, `/api/v1/items/${workOrderId}/relationships`))
        .status,
    ).toBe(200)
  })

  it('scopes a physical instance on the generic item router', async () => {
    await expectDenied(
      await request(outsider, `/api/v1/items/${physicalPartId}/relationships`),
    )

    expect(
      (await request(member, `/api/v1/items/${physicalPartId}/relationships`))
        .status,
    ).toBe(200)
  })

  it('refuses a program-less work order on the generic router too', async () => {
    // The leg that proves the by-id gate and `workOrderAccessScopeCondition`
    // now answer the NULL axis the same way: fail closed, with cross-program
    // authority keeping the repair path open.
    const dark = await programLessWorkOrder()

    await expectDenied(
      await request(outsider, `/api/v1/items/${dark}/relationships`),
    )
    await expectDenied(
      await request(member, `/api/v1/items/${dark}/relationships`),
    )

    expect(
      (await request(crossProgramAdmin, `/api/v1/items/${dark}/relationships`))
        .status,
    ).toBe(200)
  })

  it('leaves a design-less part lineage ungated by id', async () => {
    // A ruling, not an oversight, and inherited rather than introduced:
    // `requirePhysicalPartAccess` gates only `if (partVersion?.designId)`, so
    // an instance whose lineage carries no design is admitted to any
    // authenticated caller — the same admission
    // `physicalPartAccessScopeCondition`'s second NOT EXISTS makes on the list.
    // Pinned here so a later "tighten it" edit cannot flip it silently.
    await testDb.db
      .update(items)
      .set({ designId: null })
      .where(eq(items.masterId, partMasterId))

    expect(
      (await request(outsider, `/api/v1/items/${physicalPartId}/relationships`))
        .status,
    ).toBe(200)
  })

  it('gates GET /api/v1/items/:id on the dispatched helper', async () => {
    // The route hand-rolled the design check, so it was vacuous on the types
    // whose `items.design_id` is NULL.
    for (const id of [workOrderId, physicalPartId]) {
      await expectDenied(await request(outsider, `/api/v1/items/${id}`), id)
      expect((await request(member, `/api/v1/items/${id}`)).status, id).toBe(
        200,
      )
    }
  })

  // ==========================================================================
  // Issues
  //
  // The by-id half of the disjunctive arm in `accessScopeCondition`. Both
  // surfaces moved in one change on purpose: closing only the list, or only
  // this, manufactures exactly the disagreement the work-order gate spent two
  // changes undoing.
  // ==========================================================================
})
