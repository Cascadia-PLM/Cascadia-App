// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Cascadia PLM LLC

/**
 * Who may change a design, and who may move it to another program
 *
 * Security gate. A program is the permission boundary and a design belongs to
 * one, so two questions decide every write on a design. Can the caller open
 * it: a global `designs:update` says what kind of thing someone may edit, not
 * which programs they reach. And, when the write changes which program the
 * design is in, does the caller manage designs at both ends: a move takes the
 * design, and everything in it, from one program's readers and gives it to
 * another's.
 *
 * Refusals are compared as whole rows, not by the one field a request named:
 * `footprint()` is every column of everything a write under `/designs/:id`
 * can leave behind. The write routes themselves are read from the router, so
 * a new one has to be given a request here before this suite passes.
 *
 * `GET /items/:id/where-used` is here because it is the same boundary seen
 * from the other side: the parents it lists are items of designs, and one in
 * a design the caller cannot open is withheld.
 *
 * Run: npx vitest run cascadia-api/src/server/routes/designs.ownership.permissions.test.ts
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
import { and, asc, eq, inArray, or } from 'drizzle-orm'
import { Hono } from 'hono'
import { RESOURCE_TYPES } from '@cascadia/commons/auth/permissions'
import { LIFECYCLE_IDS } from '@cascadia/commons/items/lifecycle-ids'
import designsRoutes from './designs'
import itemsRoutes from './items'
import programsRoutes from './programs'
import type { Part } from '@cascadia/commons/items/types/part'
import type { TestUser } from '@/__tests__/fixtures/users'
import type { ProgramRole } from '@/services/ProgramService'
import { TestDatabase } from '@/__tests__/helpers/db'
import {
  assignRoleToUser,
  createCustomTestRole,
  insertTestRole,
  insertTestUser,
  insertTestUserWithRole,
} from '@/__tests__/fixtures/users'
import { seedStandardPartLifecycle } from '@/__tests__/fixtures/lifecycles'
import {
  analyzeChangeImpactHandler,
  getWhereUsedHandler,
} from '@/ai/tools/handlers'
import { ApiKeyService } from '@/auth/ApiKeyService'
import { SessionManager } from '@/auth/session'
import { permissionService } from '@/auth/permission-service'
import {
  branchItems,
  branches,
  changeOrderDesigns,
  designCrossReferences,
  designs,
  domainEvents,
  itemRelationships,
  items,
  jobs,
  programMembers,
  tags,
} from '@/db/schema'
import { takeFirst } from '@/db/take-first'
import { NotFoundError } from '@/errors'
import { EventTypeRegistry } from '@/events'
import { ItemTypeRegistry } from '@/items/registry'
import { ChangeOrderService } from '@/items/services/ChangeOrderService'
import { ImpactAssessmentService } from '@/items/services/ImpactAssessmentService'
import { ItemService } from '@/items/services/ItemService'
import { BranchService } from '@/services/BranchService'
import { DesignService } from '@/services/DesignService'
import { ProgramService } from '@/services/ProgramService'

// Import to register item types
import '@/items/registerItemTypes.server'

const MOUNT = '/api/v1/designs'

/**
 * The write routes under one design, as the router registered them. Hono does
 * not promise the shape of `routes`, so the access is pinned in one place.
 */
function designWriteRoutes(router: Hono): Array<string> {
  const { routes } = router as unknown as {
    routes: Array<{ method: string; path: string }>
  }
  const writes = routes
    // Middleware registers itself as ALL; only real handlers are endpoints.
    .filter((r) => r.method !== 'ALL' && r.method !== 'GET')
    .filter((r) => r.path === '/:id' || r.path.startsWith('/:id/'))
    .map((r) => `${r.method} ${r.path}`)
  return [...new Set(writes)].sort()
}

const WRITE_ROUTES = designWriteRoutes(designsRoutes)

interface ProgramFixture {
  id: string
  /** The design the fixture puts in it. */
  designId: string
  designCode: string
}

describe('changing a design, and moving it between programs', () => {
  const testDb = new TestDatabase()
  const app = new Hono()
    .route(MOUNT, designsRoutes)
    .route('/api/v1/items', itemsRoutes)
    .route('/api/v1/programs', programsRoutes)

  let sysAdmin: TestUser // Administrator: cross-program authority, system:manage
  let crossProgram: TestUser // cross-program authority, without system:manage
  let owner: TestUser // manages designs in home and in target
  let homeManager: TestUser // manages designs in home; a plain member of target
  let targetManager: TestUser // manages designs in target; a plain member of home
  let engineer: TestUser // a plain member of home and target, with designs:update
  let outsider: TestUser // a member of neither, holding every other permission

  let home: ProgramFixture
  let target: ProgramFixture
  let foreign: ProgramFixture // the outsider's own

  let familyId: string // a family in home
  let familyMemberId: string // … and the design in it
  let targetFamilyId: string // a family in target, with no members

  let homePartId: string
  let homeReferenceId: string
  let libraryDesignId: string // no program: everyone reads it
  let libraryPartId: string

  let unique: string
  const cookies = new Map<string, string>()

  beforeAll(async () => {
    await testDb.setup()
    await seedStandardPartLifecycle(testDb.db)
    await ItemTypeRegistry.reload()
  })

  afterAll(async () => {
    await testDb.teardown()
  })

  async function signIn(user: TestUser) {
    permissionService.clearCache()
    const { sessionToken } = await SessionManager.createSession(user.id)
    cookies.set(user.id, `session=${sessionToken}`)
    return user
  }

  async function userWith(role: Parameters<typeof insertTestUserWithRole>[1]) {
    return signIn((await insertTestUserWithRole(testDb.db, role)).user)
  }

  async function userWithPermissions(
    permissions: Record<string, Array<string>>,
  ) {
    const role = await insertTestRole(
      testDb.db,
      createCustomTestRole(`Designs ${randomUUID().slice(0, 8)}`, permissions),
    )
    const user = await insertTestUser(testDb.db)
    await assignRoleToUser(testDb.db, user.id, role.id)
    return signIn(user)
  }

  let sequence = 0
  async function createDesign(
    creator: TestUser,
    programId: string | null,
    overrides: {
      designType?: 'Engineering' | 'Family' | 'Library'
      parentDesignId?: string
    } = {},
  ) {
    const code = `OWN${++sequence}-${unique}`
    const design = await DesignService.create(
      { programId, name: code, code, designType: 'Engineering', ...overrides },
      creator.id,
    )
    return design.id
  }

  async function createPart(designId: string, label: string) {
    const part = await ItemService.create<Part>(
      'Part',
      {
        itemType: 'Part',
        designId,
        itemNumber: `${label}-${unique}`,
        name: `${label} ${unique}`,
        partType: 'Manufacture',
      },
      owner.id,
    )
    return {
      id: part.id!,
      masterId: part.masterId!,
      itemNumber: part.itemNumber!,
      name: part.name!,
    }
  }

  /**
   * A BOM line, written directly: what matters is that it exists, not who
   * could have written it.
   */
  async function bomLine(sourceId: string, targetId: string) {
    const line = takeFirst(
      await testDb.db
        .insert(itemRelationships)
        .values({
          sourceId,
          targetId,
          relationshipType: 'BOM',
          quantity: '1',
          createdBy: owner.id,
          modifiedBy: owner.id,
        })
        .returning(),
    )
    return line.id
  }

  beforeEach(async () => {
    await testDb.beginTransaction()
    permissionService.clearCache()
    cookies.clear()
    unique = `${Date.now()}-${Math.random().toString(36).slice(2, 6).toUpperCase()}`

    sysAdmin = await userWith('Administrator')
    crossProgram = await userWithPermissions({
      designs: ['create', 'read', 'update', 'delete'],
      parts: ['read'],
      programs: ['read', 'manage'],
    })
    owner = await userWith('User')
    homeManager = await userWith('User')
    targetManager = await userWith('User')
    engineer = await userWith('User')

    // Every verb on every resource except programs:manage, the cross-program
    // bypass. A role can then never be the reason the outsider is refused.
    const everything: Record<string, Array<string>> = {}
    for (const resource of RESOURCE_TYPES) {
      everything[resource] =
        resource === 'programs'
          ? ['read']
          : ['create', 'read', 'update', 'delete', 'manage']
    }
    outsider = await userWithPermissions(everything)

    const createProgram = async (creator: TestUser, label: string) => {
      const program = await ProgramService.create(
        { name: `${label} Program`, code: `OWN${label}-${unique}` },
        creator.id,
      )
      const designId = await createDesign(creator, program.id)
      return {
        id: program.id,
        designId,
        designCode: (await designRow(designId)).code,
      }
    }
    home = await createProgram(owner, 'HOME')
    target = await createProgram(owner, 'TARGET')
    foreign = await createProgram(outsider, 'FOREIGN')

    // Creating a program makes its creator an admin there, which is what
    // manages designs; an engineer's membership does not.
    const join = async (programId: string, user: TestUser, role: ProgramRole) =>
      ProgramService.addMember(programId, user.id, role, owner.id)
    await join(home.id, homeManager, 'admin')
    await join(target.id, homeManager, 'engineer')
    await join(home.id, targetManager, 'engineer')
    await join(target.id, targetManager, 'admin')
    await join(home.id, engineer, 'engineer')
    await join(target.id, engineer, 'engineer')

    familyId = await createDesign(owner, home.id, { designType: 'Family' })
    familyMemberId = await createDesign(owner, home.id, {
      parentDesignId: familyId,
    })
    targetFamilyId = await createDesign(owner, target.id, {
      designType: 'Family',
    })

    libraryDesignId = await createDesign(owner, null, { designType: 'Library' })
    libraryPartId = (await createPart(libraryDesignId, 'LIB')).id
    const homePart = await createPart(home.designId, 'HOME')
    const homeChild = await createPart(home.designId, 'CHILD')
    homePartId = homePart.id
    await bomLine(homePart.id, homeChild.id)
    homeReferenceId = takeFirst(
      await testDb.db
        .insert(designCrossReferences)
        .values({
          referencingDesignId: home.designId,
          referencedItemId: libraryPartId,
          sourceDesignId: libraryDesignId,
          createdBy: owner.id,
          modifiedBy: owner.id,
        })
        .returning(),
    ).id
  })

  afterEach(async () => {
    await testDb.rollback()
  })

  function send(
    user: TestUser,
    method: string,
    path: string,
    body?: Record<string, unknown>,
  ) {
    return app.request(path, {
      method,
      headers: {
        Cookie: cookies.get(user.id)!,
        ...(body ? { 'Content-Type': 'application/json' } : {}),
      },
      body: body ? JSON.stringify(body) : undefined,
    })
  }

  const update = (
    user: TestUser,
    designId: string,
    body: Record<string, unknown>,
  ) => send(user, 'PUT', `${MOUNT}/${designId}`, body)

  async function errorCode(res: Response) {
    const body = (await res.json()) as { error?: { code?: string } }
    return body.error?.code
  }

  async function designRow(designId: string) {
    return takeFirst(
      await testDb.db.select().from(designs).where(eq(designs.id, designId)),
    )
  }

  const programOf = async (designId: string) =>
    (await designRow(designId)).programId
  const familyOf = async (designId: string) =>
    (await designRow(designId)).parentDesignId

  /** Events about one design, whichever of the two columns names it. */
  async function eventsAbout(designId: string) {
    return testDb.db
      .select()
      .from(domainEvents)
      .where(
        or(
          eq(domainEvents.subjectId, designId),
          eq(domainEvents.designId, designId),
        ),
      )
  }

  /**
   * Every column of everything a write under `/designs/:id` can leave behind:
   * the fixture's designs and what hangs off them, and the jobs and events its
   * users caused. Other suites run beside this one, so nothing is counted
   * across a whole table.
   */
  async function footprint() {
    const designRows = await testDb.db
      .select()
      .from(designs)
      .where(eq(designs.createdBy, owner.id))
      .orderBy(asc(designs.id))
    const designIds = designRows.map((row) => row.id)
    const branchRows = await testDb.db
      .select()
      .from(branches)
      .where(inArray(branches.designId, designIds))
      .orderBy(asc(branches.id))
    const itemRows = await testDb.db
      .select()
      .from(items)
      .where(inArray(items.designId, designIds))
      .orderBy(asc(items.id))
    return {
      designs: designRows,
      branches: branchRows,
      items: itemRows,
      branchItems: await testDb.db
        .select()
        .from(branchItems)
        .where(
          inArray(
            branchItems.branchId,
            branchRows.map((row) => row.id),
          ),
        )
        .orderBy(asc(branchItems.id)),
      lines: await testDb.db
        .select()
        .from(itemRelationships)
        .where(
          inArray(
            itemRelationships.sourceId,
            itemRows.map((row) => row.id),
          ),
        )
        .orderBy(asc(itemRelationships.id)),
      references: await testDb.db
        .select()
        .from(designCrossReferences)
        .where(inArray(designCrossReferences.referencingDesignId, designIds))
        .orderBy(asc(designCrossReferences.id)),
      tags: await testDb.db
        .select()
        .from(tags)
        .where(inArray(tags.designId, designIds))
        .orderBy(asc(tags.id)),
      jobs: await testDb.db
        .select()
        .from(jobs)
        .where(inArray(jobs.createdBy, [...cookies.keys()]))
        .orderBy(asc(jobs.id)),
      events: await testDb.db
        .select()
        .from(domainEvents)
        .where(inArray(domainEvents.actorId, [...cookies.keys()]))
        .orderBy(asc(domainEvents.id)),
    }
  }

  // ==========================================================================
  // Only someone who may open a design may change it
  // ==========================================================================

  describe('every write route under a design', () => {
    /**
     * A well-formed request per route, so a refusal is about the design in the
     * path and never about the body. Every id but that design names something
     * the outsider could otherwise use: the item is a library part, which
     * everyone reads.
     */
    const requests: Record<
      string,
      () => { path: string; body?: Record<string, unknown> }
    > = {
      'PUT /:id': () => ({
        path: home.designId,
        body: { name: 'Renamed' },
      }),
      'DELETE /:id': () => ({ path: home.designId }),
      'POST /:id/branches': () => ({
        path: `${home.designId}/branches`,
        body: { branchType: 'workspace', name: 'scratch' },
      }),
      // A code already in use, so the member's request is a refusal of its
      // own kind and nobody's test needs a message broker.
      'POST /:id/clone': () => ({
        path: `${home.designId}/clone`,
        body: { code: home.designCode, name: 'Clone' },
      }),
      'POST /:id/cross-references': () => ({
        path: `${home.designId}/cross-references`,
        body: { itemIds: [libraryPartId] },
      }),
      'PUT /:id/cross-references': () => ({
        path: `${home.designId}/cross-references`,
        body: { referencedItemId: libraryPartId },
      }),
      'DELETE /:id/cross-references': () => ({
        path: `${home.designId}/cross-references?refId=${homeReferenceId}`,
      }),
      'POST /:id/items': () => ({
        path: `${home.designId}/items`,
        body: { itemId: libraryPartId, mode: 'usage_copy' },
      }),
      'DELETE /:id/items': () => ({
        path: `${home.designId}/items?itemId=${homePartId}`,
      }),
      'PATCH /:id/items': () => ({
        path: `${home.designId}/items`,
        body: { itemId: homePartId },
      }),
      'POST /:id/members': () => ({
        path: `${familyId}/members`,
        body: { designId: home.designId },
      }),
      'DELETE /:id/members': () => ({
        path: `${familyId}/members?designId=${familyMemberId}`,
      }),
      'POST /:id/tags': () => ({
        path: `${home.designId}/tags`,
        body: { name: 'v1', tagType: 'milestone' },
      }),
    }

    it('has a request here', () => {
      // A write route this suite cannot drive is one nobody has shown to be
      // gated. An empty list would mean the router was not read at all.
      expect(WRITE_ROUTES.length).toBeGreaterThan(0)
      expect(Object.keys(requests).sort()).toEqual(WRITE_ROUTES)
    })

    it.each(WRITE_ROUTES)(
      '%s refuses someone who cannot open the design, whatever their role, and writes nothing',
      async (route) => {
        const { path, body } = requests[route]!()
        const before = await footprint()

        const res = await send(
          outsider,
          route.split(' ')[0]!,
          `${MOUNT}/${path}`,
          body,
        )

        expect({ status: res.status, after: await footprint() }).toEqual({
          status: 403,
          after: before,
        })
      },
    )

    it.each(WRITE_ROUTES)(
      '%s does not refuse the program member who manages its designs',
      async (route) => {
        const { path, body } = requests[route]!()
        const res = await send(
          owner,
          route.split(' ')[0]!,
          `${MOUNT}/${path}`,
          body,
        )
        expect(res.status).not.toBe(403)
        expect(res.status).toBeLessThan(500)
      },
    )

    /**
     * Managing a program's designs is the owner's own standing; what a key of
     * theirs may do with it is what the key was given. The structure routes
     * write parts, and `designs.structure-writes.permissions.test.ts` holds
     * them to the key's `parts` scope.
     */
    const DESIGN_ROUTES = WRITE_ROUTES.filter(
      (route) => !/\/(items|cross-references)$/.test(route),
    )

    async function sendWithKey(scope: Array<string>, route: string) {
      const { path, body } = requests[route]!()
      const { rawKey } = await ApiKeyService.create(owner.id, {
        name: `designs ${scope.join(' ')}`,
        permissions: { designs: scope, parts: ['create', 'read', 'update'] },
      })
      return app.request(`${MOUNT}/${path}`, {
        method: route.split(' ')[0]!,
        headers: {
          Authorization: `Bearer ${rawKey}`,
          ...(body ? { 'Content-Type': 'application/json' } : {}),
        },
        body: body ? JSON.stringify(body) : undefined,
      })
    }

    it.each(DESIGN_ROUTES)(
      '%s refuses a read-only API key of that member, and writes nothing',
      async (route) => {
        const before = await footprint()
        const res = await sendWithKey(['read'], route)
        expect({ status: res.status, after: await footprint() }).toEqual({
          status: 403,
          after: before,
        })
      },
    )

    it.each(DESIGN_ROUTES)(
      '%s does not refuse a key of theirs that writes designs',
      async (route) => {
        const res = await sendWithKey(
          ['create', 'read', 'update', 'delete'],
          route,
        )
        expect(res.status).not.toBe(403)
        expect(res.status).toBeLessThan(500)
      },
    )
  })

  describe('starting a branch of a design', () => {
    const startBranch = (
      user: TestUser,
      designId: string,
      body: Record<string, unknown>,
    ) => send(user, 'POST', `${MOUNT}/${designId}/branches`, body)

    const startTag = (user: TestUser, designId: string) =>
      send(user, 'POST', `${MOUNT}/${designId}/tags`, {
        name: 'v1',
        tagType: 'milestone',
      })

    // Named, because other suites commit a default of their own
    const workflowPolicies = { ECO: LIFECYCLE_IDS.changeOrder }

    /** A change order on a design of its own, as its owner opens one. */
    async function changeOrderOn(programId: string, creator: TestUser) {
      const code = `CO${++sequence}-${unique}`
      const design = await DesignService.create(
        {
          programId,
          name: code,
          code,
          designType: 'Engineering',
          workflowPolicies,
        },
        creator.id,
      )
      const changeOrder = await ChangeOrderService.create(
        { revision: 'A', changeType: 'ECO', name: code },
        [design.id],
        creator.id,
      )
      return changeOrder.id!
    }

    const linksOf = (changeOrderId: string) =>
      testDb.db
        .select()
        .from(changeOrderDesigns)
        .where(eq(changeOrderDesigns.changeOrderId, changeOrderId))
        .orderBy(asc(changeOrderDesigns.id))

    /** Refused with this status, and neither side of the request changed. */
    async function expectNothingStarted(
      status: number,
      request: () => Response | Promise<Response>,
      changeOrderId?: string,
    ) {
      const state = async () => ({
        design: await footprint(),
        links: changeOrderId ? await linksOf(changeOrderId) : [],
      })
      const before = await state()
      const res = await request()
      expect({ status: res.status, after: await state() }).toEqual({
        status,
        after: before,
      })
    }

    it('takes what changing it takes, whichever kind it is', async () => {
      const reader = await userWith('View Only')
      await ProgramService.addMember(home.id, reader.id, 'viewer', owner.id)
      const changeOrderId = await changeOrderOn(home.id, owner)
      const { id: sourceTagId } = await DesignService.createTag(
        home.designId,
        { name: 'baseline', tagType: 'baseline' },
        owner.id,
      )

      for (const designId of [home.designId, libraryDesignId]) {
        for (const body of [
          { branchType: 'workspace', name: 'mine' },
          { branchType: 'release', name: 'r1', sourceTagId },
          { branchType: 'eco', changeOrderItemId: changeOrderId },
        ]) {
          await expectNothingStarted(
            403,
            () => startBranch(reader, designId, body),
            changeOrderId,
          )
        }
      }

      // `designs:update` is enough: a workspace is an engineer's to open
      expect(
        (
          await startBranch(engineer, home.designId, {
            branchType: 'workspace',
            name: 'mine',
          })
        ).status,
      ).toBe(201)
    })

    it('from a release takes a tag of the same design', async () => {
      const { id: sourceTagId } = await DesignService.createTag(
        target.designId,
        { name: 'baseline', tagType: 'baseline' },
        owner.id,
      )
      await expectNothingStarted(404, () =>
        startBranch(owner, home.designId, {
          branchType: 'release',
          name: 'r1',
          sourceTagId,
        }),
      )
    })

    it('on a tag takes designs:update, in no program too', async () => {
      const reader = await userWith('View Only')
      await expectNothingStarted(403, () => startTag(reader, libraryDesignId))
      expect((await startTag(engineer, libraryDesignId)).status).toBe(201)
    })

    describe('for a change order', () => {
      const forChangeOrder = (
        user: TestUser,
        changeOrderId: string,
        designId = home.designId,
      ) =>
        startBranch(user, designId, {
          branchType: 'eco',
          changeOrderItemId: changeOrderId,
        })

      let changeAdmin: TestUser // edits designs and change orders in home

      beforeEach(async () => {
        await DesignService.update(
          home.designId,
          { workflowPolicies },
          owner.id,
        )
        changeAdmin = await userWith('Power User')
        await ProgramService.addMember(
          home.id,
          changeAdmin.id,
          'engineer',
          owner.id,
        )
      })

      it('puts the design on it', async () => {
        const changeOrderId = await changeOrderOn(home.id, owner)

        const res = await forChangeOrder(changeAdmin, changeOrderId)

        expect(res.status).toBe(201)
        const { data } = (await res.json()) as {
          data: { branch: typeof branches.$inferSelect }
        }
        expect(data.branch).toMatchObject({
          designId: home.designId,
          branchType: 'eco',
          changeOrderItemId: changeOrderId,
        })
        expect(await linksOf(changeOrderId)).toContainEqual(
          expect.objectContaining({
            designId: home.designId,
            branchId: data.branch.id,
          }),
        )
      })

      it('takes a change order the caller may open', async () => {
        const theirs = await changeOrderOn(foreign.id, outsider)
        await expectNothingStarted(
          403,
          () => forChangeOrder(changeAdmin, theirs),
          theirs,
        )
      })

      it('takes change_orders:update, of a key as well', async () => {
        const changeOrderId = await changeOrderOn(home.id, owner)
        // The owner's role creates change orders and does not edit them
        await expectNothingStarted(
          403,
          () => forChangeOrder(owner, changeOrderId),
          changeOrderId,
        )

        const { rawKey } = await ApiKeyService.create(changeAdmin.id, {
          name: 'designs only',
          permissions: { designs: ['read', 'update'] },
        })
        await expectNothingStarted(
          403,
          () =>
            app.request(`${MOUNT}/${home.designId}/branches`, {
              method: 'POST',
              headers: {
                Authorization: `Bearer ${rawKey}`,
                'Content-Type': 'application/json',
              },
              body: JSON.stringify({
                branchType: 'eco',
                changeOrderItemId: changeOrderId,
              }),
            }),
          changeOrderId,
        )
      })

      it.each(['InReview', 'Cancelled'])(
        'takes one whose scope is still open, and %s is not',
        async (state) => {
          const changeOrderId = await changeOrderOn(home.id, owner)
          await ChangeOrderService.executeWorkflowTransition(
            changeOrderId,
            state,
            owner.id,
          )
          await expectNothingStarted(
            400,
            () => forChangeOrder(changeAdmin, changeOrderId),
            changeOrderId,
          )
        },
      )

      it('takes a change order, not any item', async () => {
        for (const user of [changeAdmin, sysAdmin]) {
          const before = await footprint()
          const res = await forChangeOrder(user, homePartId)
          expect(res.status).toBeGreaterThanOrEqual(400)
          expect(res.status).toBeLessThan(500)
          expect(await footprint()).toEqual(before)
        }
        // Below the route too: every branch of a change order is made there
        for (const start of [
          () =>
            BranchService.createChangeOrderBranch(
              target.designId,
              homePartId,
              owner.id,
            ),
          () =>
            BranchService.getOrCreateChangeOrderBranch(
              target.designId,
              homePartId,
              owner.id,
            ),
        ]) {
          await expect(start()).rejects.toThrow(NotFoundError)
        }
      })
    })
  })

  describe('making a design', () => {
    const create = (headers: Record<string, string>, programId: string) =>
      app.request(MOUNT, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', ...headers },
        body: JSON.stringify({
          programId,
          name: 'New',
          code: `NEW${++sequence}-${unique}`,
        }),
      })

    it('takes a key that creates designs', async () => {
      const withScope = async (scope: Array<string>) => {
        const { rawKey } = await ApiKeyService.create(owner.id, {
          name: `designs ${scope.join(' ')}`,
          permissions: { designs: scope },
        })
        return create({ Authorization: `Bearer ${rawKey}` }, home.id)
      }
      const before = await footprint()
      expect((await withScope(['read', 'update'])).status).toBe(403)
      expect(await footprint()).toEqual(before)
      expect((await withScope(['read', 'create'])).status).toBe(201)
    })

    it('in a program takes managing its designs, whatever the role allows', async () => {
      const as = (user: TestUser) =>
        create({ Cookie: cookies.get(user.id)! }, home.id)
      const before = await footprint()
      for (const user of [engineer, targetManager, outsider]) {
        expect((await as(user)).status).toBe(403)
      }
      expect(await footprint()).toEqual(before)
      for (const user of [homeManager, crossProgram]) {
        expect((await as(user)).status).toBe(201)
      }
    })

    it('by cloning takes what creating one there takes', async () => {
      const reader = await userWith('View Only')
      const unassigned = await createDesign(owner, null)
      // A code already in use, so whoever is let through needs no broker.
      const clone = (user: TestUser) =>
        send(user, 'POST', `${MOUNT}/${unassigned}/clone`, {
          code: home.designCode,
          name: 'Clone',
        })

      // Everyone opens a design in no program, and its clone would be in
      // none either.
      expect((await clone(reader)).status).toBe(403)
      expect(await errorCode(await clone(engineer))).toBe('VALIDATION_FAILED')
    })
  })

  describe('a program member', () => {
    it('who manages its designs edits and archives them, without a global designs permission', async () => {
      const manager = await userWith('View Only')
      await ProgramService.addMember(home.id, manager.id, 'admin', owner.id)

      const edited = await update(manager, home.designId, { name: 'Renamed' })
      expect(edited.status).toBe(200)
      expect((await designRow(home.designId)).name).toBe('Renamed')

      const archived = await send(
        manager,
        'DELETE',
        `${MOUNT}/${home.designId}`,
      )
      expect(archived.status).toBe(200)
      expect((await designRow(home.designId)).isArchived).toBe(true)
    })

    it('who does not manage designs still edits with designs:update and archives with designs:delete', async () => {
      const edited = await update(engineer, home.designId, { name: 'Renamed' })
      expect(edited.status).toBe(200)
      expect((await designRow(home.designId)).name).toBe('Renamed')

      // The User role stops at update; the Power User role reaches delete.
      const refused = await send(
        engineer,
        'DELETE',
        `${MOUNT}/${home.designId}`,
      )
      expect(refused.status).toBe(403)
      expect((await designRow(home.designId)).isArchived).toBe(false)

      const powerUser = await userWith('Power User')
      await ProgramService.addMember(
        home.id,
        powerUser.id,
        'engineer',
        owner.id,
      )
      const archived = await send(
        powerUser,
        'DELETE',
        `${MOUNT}/${home.designId}`,
      )
      expect(archived.status).toBe(200)
      expect((await designRow(home.designId)).isArchived).toBe(true)
    })

    it('with neither changes nothing', async () => {
      const reader = await userWith('View Only')
      await ProgramService.addMember(home.id, reader.id, 'viewer', owner.id)
      const before = await footprint()

      const edited = await update(reader, home.designId, { name: 'Renamed' })
      const archived = await send(reader, 'DELETE', `${MOUNT}/${home.designId}`)

      expect([edited.status, archived.status]).toEqual([403, 403])
      expect(await footprint()).toEqual(before)
    })
  })

  // ==========================================================================
  // Moving a design to another program
  // ==========================================================================

  describe('moving a design to another program', () => {
    async function expectRefused(
      user: TestUser,
      designId: string,
      body: Record<string, unknown>,
    ) {
      const before = await footprint()
      const res = await update(user, designId, body)
      expect({ status: res.status, after: await footprint() }).toEqual({
        status: 403,
        after: before,
      })
    }

    it('is refused to a member of both programs who manages designs in neither', async () => {
      await expectRefused(engineer, home.designId, { programId: target.id })
    })

    it('is refused to someone who manages designs only where it is now', async () => {
      await expectRefused(homeManager, home.designId, { programId: target.id })
    })

    it('is refused to someone who manages designs only where it would go', async () => {
      await expectRefused(targetManager, home.designId, {
        programId: target.id,
      })
    })

    it('is refused into a program the caller is not a member of', async () => {
      await expectRefused(owner, home.designId, { programId: foreign.id })
    })

    it('is refused out of a program the caller is not a member of', async () => {
      // Every role permission there is, and the managed program at the other
      // end is the caller's own.
      await expectRefused(outsider, home.designId, { programId: foreign.id })
    })

    it('is open to whoever manages designs in both, and that is enough', async () => {
      const moved = await update(owner, home.designId, { programId: target.id })
      expect(moved.status).toBe(200)
      expect(await programOf(home.designId)).toBe(target.id)

      // No global designs permission is needed on top of the two programs'.
      const manager = await userWith('View Only')
      for (const programId of [home.id, target.id]) {
        await ProgramService.addMember(programId, manager.id, 'admin', owner.id)
      }
      const back = await update(manager, home.designId, { programId: home.id })
      expect(back.status).toBe(200)
      expect(await programOf(home.designId)).toBe(home.id)
    })

    it('is open to cross-program authority', async () => {
      const res = await update(crossProgram, home.designId, {
        programId: target.id,
      })
      expect(res.status).toBe(200)
      expect(await programOf(home.designId)).toBe(target.id)
    })

    it('is not what an edit that repeats the current program does', async () => {
      // The detail form submits the program and the family with every edit.
      const standalone = await update(engineer, home.designId, {
        name: 'Renamed',
        programId: home.id,
        parentDesignId: null,
      })
      expect(standalone.status).toBe(200)

      const inFamily = await update(engineer, familyMemberId, {
        name: 'Renamed too',
        programId: home.id,
        parentDesignId: familyId,
      })
      expect(inFamily.status).toBe(200)

      expect(await designRow(home.designId)).toMatchObject({
        name: 'Renamed',
        programId: home.id,
        parentDesignId: null,
      })
      expect(await designRow(familyMemberId)).toMatchObject({
        name: 'Renamed too',
        programId: home.id,
        parentDesignId: familyId,
      })
    })

    describe('to no program', () => {
      it('is refused without system:manage, to whoever manages it and to cross-program authority alike', async () => {
        await expectRefused(homeManager, home.designId, { programId: null })
        await expectRefused(crossProgram, home.designId, { programId: null })
      })

      it('is open to system:manage', async () => {
        const res = await update(sysAdmin, home.designId, { programId: null })
        expect(res.status).toBe(200)
        expect(await programOf(home.designId)).toBeNull()
      })

      it('takes system:manage of a key as well, whoever holds it', async () => {
        const withScope = async (scope: Record<string, Array<string>>) => {
          const { rawKey } = await ApiKeyService.create(sysAdmin.id, {
            name: `designs ${randomUUID()}`,
            permissions: { designs: ['read', 'update'], ...scope },
          })
          return app.request(`${MOUNT}/${home.designId}`, {
            method: 'PUT',
            headers: {
              Authorization: `Bearer ${rawKey}`,
              'Content-Type': 'application/json',
            },
            body: JSON.stringify({ programId: null }),
          })
        }
        const before = await footprint()
        expect((await withScope({})).status).toBe(403)
        expect(await footprint()).toEqual(before)

        expect((await withScope({ system: ['manage'] })).status).toBe(200)
        expect(await programOf(home.designId)).toBeNull()
      })
    })

    describe('from no program', () => {
      let unassigned: string // the owner's, with no program

      beforeEach(async () => {
        unassigned = await createDesign(owner, null)
      })

      it('is open to its creator, into a program where they manage designs', async () => {
        const res = await update(owner, unassigned, { programId: target.id })
        expect(res.status).toBe(200)
        expect(await programOf(unassigned)).toBe(target.id)
      })

      it('is refused to its creator into a program where they do not', async () => {
        await testDb.db
          .update(programMembers)
          .set({ canManageDesigns: false })
          .where(
            and(
              eq(programMembers.programId, target.id),
              eq(programMembers.userId, owner.id),
            ),
          )
        await expectRefused(owner, unassigned, { programId: target.id })
      })

      it('is refused to anyone else who manages designs where it would go', async () => {
        await expectRefused(targetManager, unassigned, { programId: target.id })
      })

      it('is open to cross-program authority', async () => {
        const res = await update(crossProgram, unassigned, {
          programId: target.id,
        })
        expect(res.status).toBe(200)
        expect(await programOf(unassigned)).toBe(target.id)
      })

      it('is not what an edit that repeats having no program does', async () => {
        const res = await update(owner, unassigned, {
          name: 'Renamed',
          programId: null,
        })
        expect(res.status).toBe(200)
        expect(await designRow(unassigned)).toMatchObject({
          name: 'Renamed',
          programId: null,
        })
      })

      it('is refused to a library’s own creator, and open to cross-program authority', async () => {
        await expectRefused(owner, libraryDesignId, { programId: target.id })

        const res = await update(crossProgram, libraryDesignId, {
          programId: target.id,
        })
        expect(res.status).toBe(200)
        expect(await programOf(libraryDesignId)).toBe(target.id)
      })
    })

    /**
     * The authority belongs to the move, not to one route: a caller that
     * reaches the service directly — a tool, a job, a module — moves nothing
     * its user could not move. How the service says no is left open.
     */
    it('is bound by the same authority below the route', async () => {
      const move = (user: TestUser, programId: string | null) =>
        DesignService.update(home.designId, { programId }, user.id).then(
          () => 'moved',
          () => 'refused',
        )

      expect(await move(homeManager, target.id)).toBe('refused')
      expect(await move(homeManager, null)).toBe('refused')
      expect(await programOf(home.designId)).toBe(home.id)

      expect(await move(owner, target.id)).toBe('moved')
      expect(await programOf(home.designId)).toBe(target.id)
    })
  })

  // ==========================================================================
  // The move on the event log
  // ==========================================================================

  describe('the record of a move', () => {
    /** Runs `act`, and answers the events about the design it published. */
    async function eventsFrom(designId: string, act: () => Promise<void>) {
      const before = new Set((await eventsAbout(designId)).map((e) => e.id))
      await act()
      return (await eventsAbout(designId)).filter((e) => !before.has(e.id))
    }

    it('says who moved which design, from where and to where', async () => {
      const moves: Array<[TestUser, string | null, string | null]> = [
        [owner, home.id, target.id],
        [sysAdmin, target.id, null],
        [crossProgram, null, home.id],
      ]

      for (const [user, from, to] of moves) {
        const published = await eventsFrom(home.designId, async () => {
          const res = await update(user, home.designId, { programId: to })
          expect(res.status).toBe(200)
        })

        // Not bound to a type name or to field names: a fact about this
        // design, by this person, whose payload names both programs.
        const programsNamed = [from, to].filter((id) => id !== null)
        const facts = published.filter((event) => {
          const payload = JSON.stringify(event.payload)
          return programsNamed.every((id) => payload.includes(id))
        })
        expect(facts).toHaveLength(1)
        expect(facts[0]!.actorId).toBe(user.id)
        // In the catalog, which is what a webhook can subscribe to.
        expect(EventTypeRegistry.hasType(facts[0]!.type)).toBe(true)
      }
    })

    it('exists only when the design did move', async () => {
      const published = await eventsFrom(home.designId, async () => {
        // An ordinary edit repeating the program, a refused move, and a move
        // that fails on something else in the same request.
        const edit = await update(owner, home.designId, {
          description: 'Edited',
          programId: home.id,
        })
        const refused = await update(owner, home.designId, {
          programId: foreign.id,
        })
        const failed = await update(owner, home.designId, {
          programId: target.id,
          code: target.designCode,
        })
        expect([edit.status, refused.status, failed.status]).toEqual([
          200, 403, 400,
        ])
      })

      expect(await programOf(home.designId)).toBe(home.id)
      const named = published.filter((event) =>
        [foreign.id, target.id].some((id) =>
          JSON.stringify(event.payload).includes(id),
        ),
      )
      expect(named).toEqual([])
    })
  })

  // ==========================================================================
  // Families
  // ==========================================================================

  describe('deleting a program that holds designs', () => {
    /** The designs outlive it, in no program: open to every user. */
    const deleteProgram = (user: TestUser) =>
      send(user, 'DELETE', `/api/v1/programs/${home.id}`)

    it('is refused without system:manage, even to its admin', async () => {
      const before = await footprint()
      const res = await deleteProgram(homeManager)
      expect({ status: res.status, after: await footprint() }).toEqual({
        status: 403,
        after: before,
      })
    })

    it('is refused in words about the designs, as a move out of a program is', async () => {
      // "You do not have permission to manage system" tells the program's own
      // admin neither what stands in the way nor what to do about it.
      const refusals = [
        await deleteProgram(homeManager),
        await update(homeManager, home.designId, { programId: null }),
        await update(homeManager, home.designId, { programId: target.id }),
      ]
      for (const res of refusals) {
        expect(res.status).toBe(403)
        const { error } = (await res.json()) as {
          error: { code: string; message: string }
        }
        expect(error.code).toBe('PERMISSION_DENIED')
        expect(error.message).not.toMatch(/permission to \w+ \w+$/)
        expect(error.message).toMatch(/design/)
      }
    })

    it('records each of them as moved out of it', async () => {
      const held = [home.designId, familyId, familyMemberId]
      expect((await deleteProgram(sysAdmin)).status).toBe(200)

      for (const designId of held) {
        expect(await programOf(designId)).toBeNull()
        expect(
          (await eventsAbout(designId)).filter(
            (event) => event.type === 'design.program_changed',
          ),
        ).toMatchObject([
          {
            actorId: sysAdmin.id,
            payload: { designId, previousProgramId: home.id, programId: null },
          },
        ])
      }
    })
  })

  describe('the family a design is in', () => {
    async function expectInvalid(
      user: TestUser,
      designId: string,
      body: Record<string, unknown>,
    ) {
      const before = await footprint()
      const res = await update(user, designId, body)
      expect({
        status: res.status,
        code: await errorCode(res),
        after: await footprint(),
      }).toEqual({
        status: 400,
        code: 'VALIDATION_FAILED',
        after: before,
      })
    }

    it('can be set by an update to a family of the same program, and cleared', async () => {
      const joined = await update(engineer, home.designId, {
        parentDesignId: familyId,
      })
      expect(joined.status).toBe(200)
      expect(await familyOf(home.designId)).toBe(familyId)

      const left = await update(engineer, home.designId, {
        parentDesignId: null,
      })
      expect(left.status).toBe(200)
      expect(await familyOf(home.designId)).toBeNull()
    })

    it('cannot be one the caller may not open', async () => {
      const foreignFamily = await createDesign(outsider, foreign.id, {
        designType: 'Family',
      })
      const before = await footprint()

      const res = await update(owner, home.designId, {
        parentDesignId: foreignFamily,
      })
      const created = await send(owner, 'POST', MOUNT, {
        programId: home.id,
        name: 'New',
        code: `NEW${++sequence}-${unique}`,
        parentDesignId: foreignFamily,
      })

      expect({
        statuses: [res.status, created.status],
        after: await footprint(),
      }).toEqual({ statuses: [403, 403], after: before })
    })

    it('cannot be one of another program, even to someone who manages both', async () => {
      await expectInvalid(owner, home.designId, {
        parentDesignId: targetFamilyId,
      })
    })

    it('cannot be a design that is not a family, nor hold a family', async () => {
      await expectInvalid(owner, home.designId, {
        parentDesignId: familyMemberId,
      })
      const otherFamily = await createDesign(owner, home.id, {
        designType: 'Family',
      })
      await expectInvalid(owner, otherFamily, { parentDesignId: familyId })
      await expectInvalid(owner, familyId, { parentDesignId: familyId })
    })

    it('is not left behind by a move', async () => {
      await expectInvalid(owner, familyMemberId, { programId: target.id })
      // Repeating the old family with the move, as the detail form does, is
      // the same mistake spelled out.
      await expectInvalid(owner, familyMemberId, {
        programId: target.id,
        parentDesignId: familyId,
      })
    })

    it('can be left, or exchanged for one of the target program, by the move itself', async () => {
      const left = await update(owner, familyMemberId, {
        programId: target.id,
        parentDesignId: null,
      })
      expect(left.status).toBe(200)
      expect(await designRow(familyMemberId)).toMatchObject({
        programId: target.id,
        parentDesignId: null,
      })

      const second = await createDesign(owner, home.id, {
        parentDesignId: familyId,
      })
      const exchanged = await update(owner, second, {
        programId: target.id,
        parentDesignId: targetFamilyId,
      })
      expect(exchanged.status).toBe(200)
      expect(await designRow(second)).toMatchObject({
        programId: target.id,
        parentDesignId: targetFamilyId,
      })
    })

    it('does not move away from its members', async () => {
      await expectInvalid(owner, familyId, { programId: target.id })
      // Unreadable by nobody and in no program is still another program than
      // its members'.
      await expectInvalid(sysAdmin, familyId, { programId: null })

      const empty = await createDesign(owner, home.id, { designType: 'Family' })
      const res = await update(owner, empty, { programId: target.id })
      expect(res.status).toBe(200)
      expect(await programOf(empty)).toBe(target.id)
    })

    it('holds the same rule below the route', async () => {
      await expect(
        DesignService.update(
          familyMemberId,
          { programId: target.id },
          owner.id,
        ),
      ).rejects.toMatchObject({ code: 'VALIDATION_FAILED' })
      expect(await designRow(familyMemberId)).toMatchObject({
        programId: home.id,
        parentDesignId: familyId,
      })
    })

    it('gains and loses members through its own routes', async () => {
      const added = await send(
        engineer,
        'POST',
        `${MOUNT}/${familyId}/members`,
        { designId: home.designId },
      )
      expect(added.status).toBe(200)
      expect(await familyOf(home.designId)).toBe(familyId)

      const removed = await send(
        engineer,
        'DELETE',
        `${MOUNT}/${familyId}/members?designId=${home.designId}`,
      )
      expect(removed.status).toBe(204)
      expect(await familyOf(home.designId)).toBeNull()
    })

    it('gives up no member the caller may not open', async () => {
      // A member in another program is a state older data can hold.
      const strayId = await createDesign(outsider, foreign.id)
      await testDb.db
        .update(designs)
        .set({ parentDesignId: familyId })
        .where(eq(designs.id, strayId))
      const strayBefore = await designRow(strayId)

      const removed = await send(
        owner,
        'DELETE',
        `${MOUNT}/${familyId}/members?designId=${strayId}`,
      )
      expect({
        status: removed.status,
        stray: await designRow(strayId),
      }).toEqual({ status: 403, stray: strayBefore })
    })

    it('takes no design the caller may not open', async () => {
      const before = await footprint()
      const added = await send(owner, 'POST', `${MOUNT}/${familyId}/members`, {
        designId: foreign.designId,
      })
      expect({ status: added.status, after: await footprint() }).toEqual({
        status: 403,
        after: before,
      })
      expect(await familyOf(foreign.designId)).toBeNull()
    })

    it.each(['POST', 'DELETE'])(
      'answers %s of a member alike for a design out of reach and an id that names none',
      async (method) => {
        const statuses = []
        for (const designId of [foreign.designId, randomUUID()]) {
          const path = `${MOUNT}/${familyId}/members`
          const res =
            method === 'POST'
              ? await send(owner, method, path, { designId })
              : await send(owner, method, `${path}?designId=${designId}`)
          statuses.push(res.status)
        }
        expect(statuses).toEqual([403, 403])
      },
    )
  })

  // ==========================================================================
  // Where an item is used
  // ==========================================================================

  describe('where an item is used', () => {
    type CreatedPart = Awaited<ReturnType<typeof createPart>>
    let used: CreatedPart
    let homeParent: CreatedPart
    let foreignParent: CreatedPart

    beforeEach(async () => {
      used = await createPart(home.designId, 'USED')
      homeParent = await createPart(home.designId, 'HOMEPARENT')
      foreignParent = await createPart(foreign.designId, 'FOREIGNPARENT')
      await bomLine(homeParent.id, used.id)
      await bomLine(foreignParent.id, used.id)
    })

    interface WhereUsedBody {
      data: {
        whereUsed: Array<{ itemId: string }>
        totalUsages: number
        hasRestricted?: unknown
      }
    }

    async function whereUsed(user: TestUser, itemId: string) {
      const res = await send(user, 'GET', `/api/v1/items/${itemId}/where-used`)
      expect(res.status).toBe(200)
      const text = await res.text()
      return { text, ...(JSON.parse(text) as WhereUsedBody).data }
    }

    /** Everything that names the withheld assembly or its design. */
    const withheldNames = () => [
      foreignParent.id,
      foreignParent.masterId,
      foreignParent.itemNumber,
      foreignParent.name,
      foreign.designId,
      foreign.designCode,
    ]

    it('lists only parents in designs the reader may open, and says that others exist', async () => {
      const seen = await whereUsed(engineer, used.id)

      expect(seen.whereUsed.map((node) => node.itemId)).toEqual([homeParent.id])
      expect(seen.totalUsages).toBe(1)
      // That something is withheld, never how much.
      expect(seen.hasRestricted).toBe(true)
      for (const name of withheldNames()) {
        expect(seen.text).not.toContain(name)
      }
    })

    it('names nothing of a withheld assembly on the way to one the reader may open', async () => {
      const top = await createPart(home.designId, 'TOP')
      await bomLine(top.id, foreignParent.id)

      const seen = await whereUsed(engineer, used.id)

      expect(seen.hasRestricted).toBe(true)
      expect(seen.totalUsages).toBe(seen.whereUsed.length)
      for (const name of withheldNames()) {
        expect(seen.text).not.toContain(name)
      }
    })

    it('says so too when nothing is withheld', async () => {
      expect((await whereUsed(engineer, homeParent.id)).hasRestricted).toBe(
        false,
      )
      expect((await whereUsed(sysAdmin, used.id)).hasRestricted).toBe(false)
    })

    it('is complete for cross-program authority', async () => {
      const seen = await whereUsed(sysAdmin, used.id)
      expect(seen.whereUsed.map((node) => node.itemId).sort()).toEqual(
        [homeParent.id, foreignParent.id].sort(),
      )
      expect(seen.totalUsages).toBe(2)
    })

    it('is answered to an assistant or an MCP client as it is to its user', async () => {
      const answer = JSON.stringify(
        await getWhereUsedHandler({ itemId: used.id }, { userId: engineer.id }),
      )
      expect(answer).toContain(homeParent.itemNumber)
      for (const name of withheldNames()) {
        expect(answer).not.toContain(name)
      }
    })

    it('names no more than that when an assistant assesses a change to the item', async () => {
      const assess = async (user: TestUser) =>
        JSON.stringify(
          await analyzeChangeImpactHandler(
            { itemId: used.id },
            { userId: user.id },
          ),
        )

      const answer = await assess(engineer)
      expect(answer).toContain(homeParent.itemNumber)
      expect(answer).toContain('"hasRestricted":true')
      for (const name of withheldNames()) {
        expect(answer).not.toContain(name)
      }
      expect(await assess(sysAdmin)).toContain(foreignParent.itemNumber)
    })

    it('stays complete for the services that judge a change by it', async () => {
      const nodes = await ImpactAssessmentService.findWhereUsed(used.id)
      expect(nodes.map((node) => node.itemId).sort()).toEqual(
        [homeParent.id, foreignParent.id].sort(),
      )
    })
  })
})
