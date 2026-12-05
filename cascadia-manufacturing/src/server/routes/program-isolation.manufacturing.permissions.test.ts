// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Cascadia PLM LLC

/**
 * Program isolation across the work-order and physical-part surface
 *
 * The module-side twin of core's `program-isolation.permissions.test.ts`.
 * RBAC says what a user may do to a *type* of thing; program membership says
 * which *instances* they may touch. A work order names its program on its own
 * row and a physical part reaches one through the part it instantiates, so
 * neither scopes through a design:
 *
 *  - the work-order list is bounded by the caller's programs
 *  - the part a work-order body names is an instance the caller reaches or
 *    does not, and where the body also names a program the two must agree
 *  - core's typed list (`GET /api/v1/items?itemType=X`) draws the same
 *    boundary for both types, and admits a Tool, which has no axis at all
 *
 * Run: npx vitest run cascadia-manufacturing/src/server/routes/program-isolation.manufacturing.permissions.test.ts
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
import workOrdersRoutes from './work-orders'
import physicalPartsRoutes from './physical-parts'
import type { TestUser } from '@/__tests__/fixtures/users'
import itemsRoutes from '@/server/routes/items'
import designsRoutes from '@/server/routes/designs'
import changeOrdersRoutes from '@/server/routes/change-orders'
import dashboardRoutes from '@/server/routes/dashboard'
import reportsRoutes from '@/server/routes/reports'
import { TestDatabase } from '@/__tests__/helpers/db'
import { insertTestUserWithRole } from '@/__tests__/fixtures/users'
import { ItemService } from '@/items/services/ItemService'
import { DesignService } from '@/services/DesignService'
import { ProgramService } from '@/services/ProgramService'
import { WorkOrderService } from '@/services/WorkOrderService'
import { PhysicalPartService } from '@/services/PhysicalPartService'
import { SessionManager } from '@/auth/session'
import { permissionService } from '@/auth/permission-service'
import { workOrders } from '@/db/schema/work-orders'

// Import to register item types
import '@/items/registerItemTypes.server'

describe('program isolation — work orders and physical parts', () => {
  const testDb = new TestDatabase()
  const app = new Hono()
    .route('/api/v1/items', itemsRoutes)
    .route('/api/v1/designs', designsRoutes)
    .route('/api/v1/change-orders', changeOrdersRoutes)
    .route('/api/v1/dashboard', dashboardRoutes)
    .route('/api/v1/work-orders', workOrdersRoutes)
    .route('/api/v1/physical-parts', physicalPartsRoutes)
    .route('/api/v1/reports', reportsRoutes)

  let sysAdmin: TestUser
  let progAdmin: TestUser
  let engineer: TestUser
  let viewer: TestUser
  let approverMember: TestUser // program member, RBAC Approver, canApproveEco on
  let approverNoFlag: TestUser // program member, RBAC Approver, canApproveEco off
  let approverOutsider: TestUser // RBAC Approver, not a member
  let outsider: TestUser

  let programId: string
  let designId: string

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

    sysAdmin = (await insertTestUserWithRole(testDb.db, 'Administrator')).user
    progAdmin = (await insertTestUserWithRole(testDb.db, 'User')).user
    engineer = (await insertTestUserWithRole(testDb.db, 'User')).user
    viewer = (await insertTestUserWithRole(testDb.db, 'User')).user
    approverMember = (await insertTestUserWithRole(testDb.db, 'Approver')).user
    approverNoFlag = (await insertTestUserWithRole(testDb.db, 'Approver')).user
    approverOutsider = (await insertTestUserWithRole(testDb.db, 'Approver'))
      .user
    outsider = (await insertTestUserWithRole(testDb.db, 'User')).user

    const program = await ProgramService.create(
      {
        name: 'Isolation Program',
        code: `ISO-${Date.now()}-${Math.random().toString(36).slice(2, 6).toUpperCase()}`,
      },
      progAdmin.id,
    )
    programId = program.id

    await ProgramService.addMember(
      programId,
      engineer.id,
      'engineer',
      progAdmin.id,
    )
    await ProgramService.addMember(programId, viewer.id, 'viewer', progAdmin.id)
    await ProgramService.addMember(
      programId,
      approverMember.id,
      'lead',
      progAdmin.id,
    )
    await ProgramService.addMember(
      programId,
      approverNoFlag.id,
      'engineer', // canApproveEco defaults to false for engineers
      progAdmin.id,
    )

    const design = await DesignService.create(
      {
        programId,
        name: 'Isolation Design',
        code: `ISOD-${Date.now()}`,
        designType: 'Engineering',
      },
      progAdmin.id,
    )
    designId = design.id

    cookies.clear()
    for (const u of [
      sysAdmin,
      progAdmin,
      engineer,
      viewer,
      approverMember,
      approverNoFlag,
      approverOutsider,
      outsider,
    ]) {
      const { sessionToken } = await SessionManager.createSession(u.id)
      cookies.set(u.id, `session=${sessionToken}`)
    }
  })

  afterEach(async () => {
    await testDb.rollback()
  })

  function as(user: TestUser) {
    const cookie = cookies.get(user.id)!
    return {
      get: (path: string) => app.request(path, { headers: { Cookie: cookie } }),
      post: (path: string, body: unknown) =>
        app.request(path, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', Cookie: cookie },
          body: JSON.stringify(body),
        }),
      put: (path: string, body: unknown) =>
        app.request(path, {
          method: 'PUT',
          headers: { 'Content-Type': 'application/json', Cookie: cookie },
          body: JSON.stringify(body),
        }),
      del: (path: string) =>
        app.request(path, { method: 'DELETE', headers: { Cookie: cookie } }),
    }
  }

  // ==========================================================================
  // Work orders
  //
  // A work order names its program on its own row rather than through a
  // design, so it scopes on that axis instead — same invariant, different
  // column.
  // ==========================================================================

  describe('GET /api/v1/work-orders', () => {
    let workOrderId: string

    beforeEach(async () => {
      const part = (await ItemService.create(
        'Part',
        {
          designId,
          revision: 'A',
          name: 'WO Part',
          itemNumber: `WOP-${Date.now()}`,
          partType: 'Manufacture',
        } as never,
        progAdmin.id,
      )) as { id: string }

      const wo = await WorkOrderService.create(
        {
          partId: part.id,
          programId,
          quantity: 1,
          priority: 'Normal',
          assignedTo: [],
          requiresSignOff: false,
        },
        progAdmin.id,
      )
      workOrderId = wo.id
    })

    const woIdsFor = async (user: TestUser) => {
      const res = await as(user).get('/api/v1/work-orders?limit=200')
      expect(res.status).toBe(200)
      const body = (await res.json()) as {
        data: { workOrders: Array<{ id: string }> }
      }
      return body.data.workOrders.map((w) => w.id)
    }

    it('hides another program’s work orders', async () => {
      expect(await woIdsFor(outsider)).not.toContain(workOrderId)
    })

    it('shows a member their own program’s work orders', async () => {
      expect(await woIdsFor(engineer)).toContain(workOrderId)
    })

    it('shows Administrator every program’s work orders', async () => {
      expect(await woIdsFor(sysAdmin)).toContain(workOrderId)
    })

    it('refuses a programId filter naming another program', async () => {
      const res = await as(outsider).get(
        `/api/v1/work-orders?programId=${programId}`,
      )
      expect(res.status).toBe(403)
    })

    describe('a work order with no program at all', () => {
      let unscopedId: string

      beforeEach(async () => {
        // Creation derives the program from the part being built, so a NULL
        // column can only be reached by writing it — which is what a
        // deployment predating that derivation is full of.
        const wo = await WorkOrderService.create(
          {
            quantity: 1,
            priority: 'Normal',
            assignedTo: [],
            requiresSignOff: false,
          },
          progAdmin.id,
        )
        unscopedId = wo.id
        await testDb.db
          .update(workOrders)
          .set({ programId: null })
          .where(eq(workOrders.itemId, unscopedId))
      })

      it('is hidden from everyone without cross-program authority', async () => {
        expect(await woIdsFor(engineer)).not.toContain(unscopedId)
        expect(await woIdsFor(outsider)).not.toContain(unscopedId)
      })

      it('is listed for Administrator, who is the one who can repair it', async () => {
        expect(await woIdsFor(sysAdmin)).toContain(unscopedId)
      })
    })
  })

  // ==========================================================================
  // The part a work-order body names
  //
  // `partId` is an instance the caller reaches or does not, and the create and
  // update responses echo that part's number, name and revision back. So the
  // body is a read of the part, and it is also a write of the program: the
  // program is derived from the part when the body omits one, and where the
  // body supplies one the two must agree — a work order pointing at one
  // program's part while filed in another is a standing bridge between them,
  // which the traveler then copies that part's BOM and instructions across.
  // ==========================================================================

  describe('POST / PUT /api/v1/work-orders — the part the body names', () => {
    let ownPartId: string
    let ownPartNumber: string
    let ownPartName: string
    let foreignProgramId: string
    let foreignPartId: string
    let foreignPartNumber: string
    let foreignPartName: string
    let libraryPartId: string
    let ownWorkOrderId: string

    const mkPart = async (dId: string, label: string) => {
      const itemNumber = `${label}-${Date.now()}-${Math.random().toString(36).slice(2, 8).toUpperCase()}`
      const name = `${label} Body Part`
      const part = (await ItemService.create(
        'Part',
        {
          designId: dId,
          revision: 'A',
          name,
          itemNumber,
          partType: 'Manufacture',
        } as never,
        progAdmin.id,
      )) as { id: string }
      return { id: part.id, itemNumber, name }
    }

    beforeEach(async () => {
      // progAdmin creates both programs, so they reach both; engineer is a
      // member of the first only and outsider of neither.
      const foreign = await ProgramService.create(
        {
          name: 'Foreign Program',
          code: `FGN-${Date.now()}-${Math.random().toString(36).slice(2, 6).toUpperCase()}`,
        },
        progAdmin.id,
      )
      foreignProgramId = foreign.id
      const foreignDesign = await DesignService.create(
        {
          programId: foreignProgramId,
          name: 'Foreign Design',
          code: `FGND-${Date.now()}`,
          designType: 'Engineering',
        },
        progAdmin.id,
      )
      const library = await DesignService.create(
        {
          programId: null,
          name: 'Body Standard Library',
          code: `BODY-LIB-${Date.now()}`,
          designType: 'Library',
        },
        progAdmin.id,
      )

      const own = await mkPart(designId, 'OWNBODY')
      ownPartId = own.id
      ownPartNumber = own.itemNumber
      ownPartName = own.name

      const foreignPart = await mkPart(foreignDesign.id, 'FGNBODY')
      foreignPartId = foreignPart.id
      foreignPartNumber = foreignPart.itemNumber
      foreignPartName = foreignPart.name

      libraryPartId = (await mkPart(library.id, 'LIBBODY')).id

      ownWorkOrderId = (
        await WorkOrderService.create(
          {
            partId: ownPartId,
            programId,
            quantity: 1,
            priority: 'Normal',
            assignedTo: [],
            requiresSignOff: false,
          },
          progAdmin.id,
        )
      ).id
    })

    const body = (extra: Record<string, unknown>) => ({
      quantity: 1,
      priority: 'Normal',
      assignedTo: [],
      requiresSignOff: false,
      ...extra,
    })

    it('refuses a create naming a part the caller cannot reach', async () => {
      const res = await as(outsider).post(
        '/api/v1/work-orders',
        body({ partId: ownPartId }),
      )
      expect(res.status).toBe(403)

      // The refusal is the point, but so is what it does not say: the whole
      // reason the gate exists is that the 201 would have echoed this part's
      // identity to someone who cannot open its program.
      const text = await res.text()
      expect(text).not.toContain(ownPartNumber)
      expect(text).not.toContain(ownPartName)
    })

    it('still lets that same caller create a work order naming no part', async () => {
      // Anti-vacancy: `outsider` holds work_orders:create, so the 403 above is
      // instance-level and not the verb being missing.
      const res = await as(outsider).post('/api/v1/work-orders', body({}))
      expect(res.status).toBe(201)
    })

    it('allows a create naming a part in the caller’s own program', async () => {
      const res = await as(engineer).post(
        '/api/v1/work-orders',
        body({ partId: ownPartId }),
      )
      expect(res.status).toBe(201)
    })

    it('refuses an update repointing a work order at an unreachable part', async () => {
      const res = await as(engineer).put(
        `/api/v1/work-orders/${ownWorkOrderId}`,
        { partId: foreignPartId },
      )
      expect(res.status).toBe(403)

      const text = await res.text()
      expect(text).not.toContain(foreignPartNumber)
      expect(text).not.toContain(foreignPartName)
    })

    it('allows an update repointing it at a part in the same program', async () => {
      const other = await mkPart(designId, 'OWNBODY2')
      const res = await as(engineer).put(
        `/api/v1/work-orders/${ownWorkOrderId}`,
        { partId: other.id },
      )
      expect(res.status).toBe(200)
    })

    describe('a part and a program that disagree', () => {
      // sysAdmin has cross-program authority, so neither instance gate refuses
      // these — what refuses them is the agreement rule itself, which is why
      // the assertion is a 400 rather than a 403.
      it('refuses a create pairing one program’s part with another program', async () => {
        const res = await as(sysAdmin).post(
          '/api/v1/work-orders',
          body({ partId: foreignPartId, programId }),
        )
        expect(res.status).toBe(400)
        const payload = (await res.json()) as { error: { code: string } }
        expect(payload.error.code).toBe('VALIDATION_FAILED')
      })

      it('refuses an update moving the program away from the part', async () => {
        const res = await as(sysAdmin).put(
          `/api/v1/work-orders/${ownWorkOrderId}`,
          { programId: foreignProgramId },
        )
        expect(res.status).toBe(400)
        const payload = (await res.json()) as { error: { code: string } }
        expect(payload.error.code).toBe('VALIDATION_FAILED')
      })

      it('refuses an update moving the part away from the program', async () => {
        const res = await as(sysAdmin).put(
          `/api/v1/work-orders/${ownWorkOrderId}`,
          { partId: foreignPartId },
        )
        expect(res.status).toBe(400)
      })

      it('leaves an edit that touches neither alone', async () => {
        const res = await as(sysAdmin).put(
          `/api/v1/work-orders/${ownWorkOrderId}`,
          { quantity: 7 },
        )
        expect(res.status).toBe(200)
      })

      it('exempts a part whose design has no program — any program may build a library part', async () => {
        const res = await as(engineer).post(
          '/api/v1/work-orders',
          body({ partId: libraryPartId, programId }),
        )
        expect(res.status).toBe(201)
      })
    })
  })

  // ==========================================================================
  // Design-less types on GET /api/v1/items
  //
  // The item list reaches every type through one shared predicate, and that
  // predicate used to admit any row with a NULL `items.designId` to everybody.
  // For a work order that contradicted the row's own by-id gate: /work-orders
  // hid it and `requireWorkOrderAccess` refused it, while /items handed it
  // over. The types that carry an axis of their own are now scoped on it, and
  // the types that carry none are still admitted — pinned below so that reads
  // as a ruling rather than as the same oversight.
  // ==========================================================================

  describe('design-less types on GET /api/v1/items', () => {
    const listedIds = async (user: TestUser, itemType: string) => {
      const res = await as(user).get(
        `/api/v1/items?itemType=${itemType}&limit=200`,
      )
      expect(res.status).toBe(200)
      const body = (await res.json()) as {
        data: { items: Array<{ id: string }> }
      }
      return body.data.items.map((i) => i.id)
    }

    const mkPart = async (
      dId: string,
      label: string,
      trackingMode: 'none' | 'lot' | 'serial' = 'none',
    ) =>
      (await ItemService.create(
        'Part',
        {
          designId: dId,
          revision: 'A',
          name: `${label} Part`,
          itemNumber: `${label}-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
          partType: 'Manufacture',
          trackingMode,
        } as never,
        progAdmin.id,
      )) as { id: string; masterId: string }

    describe('work orders', () => {
      let scopedId: string
      let orphanId: string

      beforeEach(async () => {
        const part = await mkPart(designId, 'WOSCOPE')
        scopedId = (
          await WorkOrderService.create(
            {
              partId: part.id,
              programId,
              quantity: 1,
              priority: 'Normal',
              assignedTo: [],
              requiresSignOff: false,
            },
            progAdmin.id,
          )
        ).id
        orphanId = (
          await WorkOrderService.create(
            {
              quantity: 1,
              priority: 'Normal',
              assignedTo: [],
              requiresSignOff: false,
            },
            progAdmin.id,
          )
        ).id
        await testDb.db
          .update(workOrders)
          .set({ programId: null })
          .where(eq(workOrders.itemId, orphanId))
      })

      const woListIds = async (user: TestUser) => {
        const res = await as(user).get('/api/v1/work-orders?limit=200')
        expect(res.status).toBe(200)
        const body = (await res.json()) as {
          data: { workOrders: Array<{ id: string }> }
        }
        return body.data.workOrders.map((w) => w.id)
      }

      // The defect stated as a property. Two endpoints read the same rows
      // through two predicates; asserting the sets are equal is what stops
      // them drifting apart again, whatever the rule later becomes.
      it('lists exactly what GET /api/v1/work-orders lists, for every caller', async () => {
        for (const user of [outsider, engineer, sysAdmin]) {
          const fromItems = new Set(await listedIds(user, 'WorkOrder'))
          const fromWorkOrders = new Set(await woListIds(user))
          expect(fromItems).toEqual(fromWorkOrders)
        }
      })

      it('hides another program from the item list too', async () => {
        expect(await listedIds(outsider, 'WorkOrder')).not.toContain(scopedId)
        expect(await listedIds(engineer, 'WorkOrder')).toContain(scopedId)
      })

      // Fails closed on the item list for the reason it does on the
      // work-order list: no program is a data gap, not a row sitting outside
      // every boundary. Administrator keeps reach so the row can be repaired.
      it('hides a program-less work order from everyone but cross-program authority', async () => {
        expect(await listedIds(engineer, 'WorkOrder')).not.toContain(orphanId)
        expect(await listedIds(outsider, 'WorkOrder')).not.toContain(orphanId)
        expect(await listedIds(sysAdmin, 'WorkOrder')).toContain(orphanId)
      })
    })

    describe('physical parts', () => {
      let scopedId: string
      let scopedMasterId: string
      let libraryId: string
      let libraryMasterId: string

      beforeEach(async () => {
        const part = await mkPart(designId, 'PPSCOPE', 'serial')
        scopedMasterId = part.masterId
        scopedId = (
          await PhysicalPartService.register(
            { partMasterId: part.masterId, serialNumber: `SN-${Date.now()}` },
            progAdmin.id,
          )
        ).physicalPart.id

        // A part in a program-less design: nothing gates its lineage, so its
        // units stay ungated too — the exception `requirePhysicalPartAccess`
        // states, kept identical here.
        const stdLib = await DesignService.create(
          {
            programId: null,
            name: 'PP Standard Library',
            code: `PPSTD-${Date.now()}`,
            designType: 'Library',
          },
          progAdmin.id,
        )
        const libraryPart = await mkPart(stdLib.id, 'PPLIB', 'serial')
        libraryMasterId = libraryPart.masterId
        libraryId = (
          await PhysicalPartService.register(
            {
              partMasterId: libraryPart.masterId,
              serialNumber: `SN-LIB-${Date.now()}`,
            },
            progAdmin.id,
          )
        ).physicalPart.id
      })

      const ppListIds = async (user: TestUser) => {
        const res = await as(user).get('/api/v1/physical-parts?limit=200')
        expect(res.status).toBe(200)
        const body = (await res.json()) as {
          data: { physicalParts: Array<{ id: string }> }
        }
        return body.data.physicalParts.map((p) => p.id)
      }

      const recalledIds = async (user: TestUser, partMasterId: string) => {
        const res = await as(user).get(
          `/api/v1/physical-parts/recall?partMasterId=${partMasterId}`,
        )
        expect(res.status).toBe(200)
        const body = (await res.json()) as {
          data: { results: Array<{ physicalPart: { itemId: string } }> }
        }
        return body.data.results.map((r) => r.physicalPart.itemId)
      }

      it('scopes a unit on the design its part lineage sits in', async () => {
        expect(await listedIds(outsider, 'PhysicalPart')).not.toContain(
          scopedId,
        )
        expect(await listedIds(engineer, 'PhysicalPart')).toContain(scopedId)
        expect(await listedIds(sysAdmin, 'PhysicalPart')).toContain(scopedId)
      })

      it('leaves a unit whose lineage sits in no program visible to everyone', async () => {
        expect(await listedIds(outsider, 'PhysicalPart')).toContain(libraryId)
        expect(await listedIds(engineer, 'PhysicalPart')).toContain(libraryId)
      })

      // The defect stated as a property, the shape the work-order pair above
      // uses. The type's own index ran with no scope at all while the item list
      // scoped it, so the two surfaces answered one question two ways; asserting
      // the sets are equal is what stops them separating again, whatever the
      // rule later becomes.
      it('lists exactly what GET /api/v1/physical-parts lists, for every caller', async () => {
        for (const user of [outsider, engineer, sysAdmin]) {
          const fromItems = new Set(await listedIds(user, 'PhysicalPart'))
          const fromIndex = new Set(await ppListIds(user))
          expect(fromIndex).toEqual(fromItems)
        }
      })

      it('hides another program from the index', async () => {
        expect(await ppListIds(outsider)).not.toContain(scopedId)
      })

      // The over-refusal guard. A boundary that hid the caller's own units
      // would satisfy every negative leg above and be useless, so the
      // admissions are pinned as hard as the refusals.
      it('still shows a member and an administrator their own units', async () => {
        expect(await ppListIds(engineer)).toContain(scopedId)
        expect(await ppListIds(sysAdmin)).toContain(scopedId)
      })

      it('keeps a program-less lineage on the index for everyone', async () => {
        expect(await ppListIds(outsider)).toContain(libraryId)
        expect(await ppListIds(engineer)).toContain(libraryId)
      })

      // /recall is the sibling list surface, and it took the same axis in the
      // same change: `partMasterId` enumerates a whole lineage, so closing the
      // index alone would have left the disclosure reachable one route over.
      it('scopes the recall seeds on the same boundary as the index', async () => {
        expect(await recalledIds(outsider, scopedMasterId)).toEqual([])
        expect(await recalledIds(engineer, scopedMasterId)).toContain(scopedId)
        expect(await recalledIds(sysAdmin, scopedMasterId)).toContain(scopedId)
        // Fail-open follows the predicate here too, rather than being restated.
        expect(await recalledIds(outsider, libraryMasterId)).toContain(
          libraryId,
        )
      })

      // Registering names a part master, and the route answers about it three
      // ways before writing: 404, a ValidationError naming the part's number
      // and trackingMode, or a 201 echoing its name. `physical_parts:create`
      // alone therefore read a lineage in a program the caller cannot reach.
      it('refuses to register an instance against an unreachable lineage', async () => {
        const res = await as(outsider).post('/api/v1/physical-parts/register', {
          partMasterId: scopedMasterId,
          serialNumber: `SN-OUT-${Date.now()}`,
        })
        expect(res.status).toBe(403)

        const allowed = await as(engineer).post(
          '/api/v1/physical-parts/register',
          {
            partMasterId: scopedMasterId,
            serialNumber: `SN-ENG-${Date.now()}`,
          },
        )
        expect(allowed.status).toBe(201)
      })
    })

    // `tools` carries neither a program nor a design column, so there is
    // nothing to scope on. Tightening it needs a schema change first; until
    // then the type stays admitted, and this pins that as a ruling.
    describe('types with no axis to scope on stay admitted', () => {
      it('lists a design-less Tool for a caller in no program', async () => {
        const tool = (await ItemService.create(
          'Tool',
          {
            revision: 'A',
            name: 'Shared Jig',
            toolType: 'manufacturing',
            toolSubtype: 'fixture',
          } as never,
          progAdmin.id,
        )) as { id: string }
        expect(await listedIds(outsider, 'Tool')).toContain(tool.id)
      })
    })
  })
})
