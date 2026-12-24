// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Cascadia PLM LLC

/**
 * Changing a design's structure is an edit like any other
 *
 * Security and data-integrity gate. Adding a copy of a part to a design,
 * pulling a reference in, and putting a part on or off the design's top level
 * all write item rows and BOM lines. So each needs what the ordinary edit
 * needs: the role permission, a main that may be edited directly or a change
 * order's branch, and the edit lock on the row it writes.
 *
 * The claim the branch cases make is about *main*: until the change order is
 * released, not one column of main's content has moved, and if it is
 * cancelled, none ever does. `mainContent()` is therefore whole rows of
 * everything main tracks, plus the structure a reader of main is served.
 * `footprint()` is wider, every branch included, and is what a refusal is
 * held to: it leaves no trace.
 *
 * The fixture: `assembly`, in the home design, has one BOM line, to `source`,
 * an assembly of another design in the same program with one child. The home
 * design also references `source`. Pulling it in means copying `source` and
 * its child into the home design and pointing the assembly's line at the copy.
 *
 * Neighbours: `designs.cross-references.permissions.test.ts` holds which items
 * a request may bring in, `designs.structure-designation.test.ts` which parts
 * are top-level ones, `designs.ownership.permissions.test.ts` who may write on
 * the design at all.
 *
 * Run: npx vitest run cascadia-api/src/server/routes/designs.structure-writes.permissions.test.ts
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
import { and, asc, eq, inArray, isNull, ne, or } from 'drizzle-orm'
import { Hono } from 'hono'
import { LIFECYCLE_IDS } from '@cascadia/commons/items/lifecycle-ids'
import designsRoutes from './designs'
import type { Document } from '@cascadia/commons/items/types/document'
import type { Part } from '@cascadia/commons/items/types/part'
import type { BOMTreeNode } from '@cascadia/commons/types/bom'
import type { TestUser } from '@/__tests__/fixtures/users'
import { TestDatabase } from '@/__tests__/helpers/db'
import {
  assignRoleToUser,
  createCustomTestRole,
  insertTestRole,
  insertTestUser,
  insertTestUserWithRole,
} from '@/__tests__/fixtures/users'
import { seedStandardPartLifecycle } from '@/__tests__/fixtures/lifecycles'
import { ApiKeyService } from '@/auth/ApiKeyService'
import { SessionManager } from '@/auth/session'
import { permissionService } from '@/auth/permission-service'
import {
  branchItems,
  branches,
  changeOrderAffectedItems,
  changeOrderDesigns,
  designCrossReferences,
  domainEvents,
  itemRelationships,
  items,
  parts,
  programs,
} from '@/db/schema'
import { takeFirst } from '@/db/take-first'
import { BranchProtectionError, NotFoundError } from '@/errors'
import { ItemTypeRegistry } from '@/items/registry'
import { ChangeOrderService } from '@/items/services/ChangeOrderService'
import { ItemService } from '@/items/services/ItemService'
import { BranchService } from '@/services/BranchService'
import { CheckoutService } from '@/services/CheckoutService'
import { CrossDesignReferenceService } from '@/services/CrossDesignReferenceService'
import { DesignService } from '@/services/DesignService'
import { ProgramService } from '@/services/ProgramService'
import { UsageService } from '@/services/UsageService'

// Import to register item types
import '@/items/registerItemTypes.server'

const MOUNT = '/api/v1/designs'

/**
 * The routes that write a design's structure, as the router registered them.
 * Hono does not promise the shape of `routes`, so the access is pinned here.
 */
function structureWriteRoutes(router: Hono): Array<string> {
  const { routes } = router as unknown as {
    routes: Array<{ method: string; path: string }>
  }
  const writes = routes
    .filter((r) => r.method !== 'ALL' && r.method !== 'GET')
    .filter((r) => /^\/:id\/(items|cross-references)(\/|$)/.test(r.path))
    .map((r) => `${r.method} ${r.path}`)
  return [...new Set(writes)].sort()
}

const STRUCTURE_ROUTES = structureWriteRoutes(designsRoutes)

interface CreatedPart {
  id: string
  masterId: string
  itemNumber: string
}

interface OpenChangeOrder {
  id: string
  branchId: string
}

interface PullInBody {
  refId?: string
  itemIds?: Array<string>
  branchId?: string | null
  parentBomRelationshipId?: string | null
}

describe('writing a design’s structure', () => {
  const testDb = new TestDatabase()
  const app = new Hono().route(MOUNT, designsRoutes)

  let engineer: TestUser // a program member who may create and update parts
  let colleague: TestUser // … and another
  let reader: TestUser // a member with the View Only role

  let programId: string
  let homeId: string
  let mainBranchId: string

  let assembly: CreatedPart // home, top level; one line, to `source`
  let bracket: CreatedPart // home, under `frame`, so not a top-level part
  let frame: CreatedPart // home, top level
  let spare: CreatedPart // home, top level, in no BOM
  let source: CreatedPart // another design's assembly
  let sourceChild: CreatedPart // … and its child

  let lineId: string // assembly → source
  let referenceId: string // home → source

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

  async function memberWith(
    role: Parameters<typeof insertTestUserWithRole>[1],
    programRole: 'engineer' | 'viewer',
  ) {
    const { user } = await insertTestUserWithRole(testDb.db, role)
    await ProgramService.addMember(programId, user.id, programRole, engineer.id)
    return signIn(user)
  }

  async function createPart(
    designId: string,
    label: string,
    fields: Partial<Part> = {},
  ): Promise<CreatedPart> {
    const part = await ItemService.create<Part>(
      'Part',
      {
        itemType: 'Part',
        designId,
        itemNumber: `${label}-${unique}`,
        revision: 'A',
        name: `${label} ${unique}`,
        partType: 'Manufacture',
        ...fields,
      },
      engineer.id,
    )
    return {
      id: part.id!,
      masterId: part.masterId!,
      itemNumber: part.itemNumber!,
    }
  }

  /** A BOM line written directly; its values are what a copy has to carry. */
  async function bomLine(sourceId: string, targetId: string) {
    const line = takeFirst(
      await testDb.db
        .insert(itemRelationships)
        .values({
          sourceId,
          targetId,
          relationshipType: 'BOM',
          quantity: '3.000',
          findNumber: 10,
          referenceDesignator: 'R1',
          createdBy: engineer.id,
          modifiedBy: engineer.id,
        })
        .returning(),
    )
    await testDb.db
      .update(items)
      .set({ inDesignStructure: false })
      .where(eq(items.id, targetId))
    return line.id
  }

  async function markReleased(...released: Array<CreatedPart>) {
    await testDb.db
      .update(items)
      .set({ state: 'Released' })
      .where(
        inArray(
          items.id,
          released.map((part) => part.id),
        ),
      )
  }

  /** Everything in the home design released: main is protected. */
  const releaseHome = () =>
    markReleased(assembly, frame, bracket, spare, source, sourceChild)

  beforeEach(async () => {
    await testDb.beginTransaction()
    permissionService.clearCache()
    cookies.clear()
    unique = `${Date.now()}-${Math.random().toString(36).slice(2, 6).toUpperCase()}`

    engineer = await signIn(
      (await insertTestUserWithRole(testDb.db, 'User')).user,
    )
    programId = (
      await ProgramService.create(
        { name: 'Structure Program', code: `STW-${unique}` },
        engineer.id,
      )
    ).id
    colleague = await memberWith('User', 'engineer')
    reader = await memberWith('View Only', 'viewer')

    const createDesign = async (label: string) =>
      (
        await DesignService.create(
          {
            programId,
            name: `${label} Design`,
            code: `STW${label}-${unique}`,
            designType: 'Engineering',
            // Named, because other suites commit a default of their own while
            // they run, and the releases below depend on its states.
            workflowPolicies: { ECO: LIFECYCLE_IDS.changeOrder },
          },
          engineer.id,
        )
      ).id
    homeId = await createDesign('HOME')
    const sourceDesignId = await createDesign('SRC')
    mainBranchId = (await BranchService.getMainBranch(homeId))!.id

    assembly = await createPart(homeId, 'ASSEMBLY')
    frame = await createPart(homeId, 'FRAME')
    bracket = await createPart(homeId, 'BRACKET')
    spare = await createPart(homeId, 'SPARE')
    source = await createPart(sourceDesignId, 'SOURCE')
    sourceChild = await createPart(sourceDesignId, 'SRCCHILD')
    lineId = await bomLine(assembly.id, source.id)
    await bomLine(frame.id, bracket.id)
    await bomLine(source.id, sourceChild.id)
    referenceId = (
      await CrossDesignReferenceService.createReference(
        { referencingDesignId: homeId, referencedItemId: source.id },
        engineer.id,
      )
    ).id
  })

  afterEach(async () => {
    await testDb.rollback()
  })

  // --------------------------------------------------------------------------
  // Requests
  // --------------------------------------------------------------------------

  function send(
    credentials: TestUser | { apiKey: string },
    method: string,
    path: string,
    body?: unknown,
  ) {
    return app.request(`${MOUNT}/${homeId}${path}`, {
      method,
      headers: {
        ...('apiKey' in credentials
          ? { Authorization: `Bearer ${credentials.apiKey}` }
          : { Cookie: cookies.get(credentials.id)! }),
        ...(body === undefined ? {} : { 'Content-Type': 'application/json' }),
      },
      body: body === undefined ? undefined : JSON.stringify(body),
    })
  }

  const pullIn = (user: TestUser, body: PullInBody) =>
    send(user, 'POST', '/cross-references', body)
  const addCopy = (user: TestUser, itemId: string, branchId?: string) =>
    send(user, 'POST', '/items', { itemId, mode: 'usage_copy', branchId })
  /** "Add to structure". */
  const designate = (user: TestUser, itemId: string) =>
    send(user, 'PATCH', '/items', { itemId })
  /** "Remove from structure". */
  const undesignate = (user: TestUser, itemId: string) =>
    send(user, 'DELETE', `/items?itemId=${itemId}`)

  /** The whole chain, as the structure screen names it: topmost part first. */
  const sourceChain = () => [source.id, sourceChild.id]

  async function expectOk(res: Response) {
    const body = (await res.json()) as { data?: unknown; error?: unknown }
    expect(res.status, JSON.stringify(body.error)).toBe(200)
    return body.data
  }

  /**
   * The copies a request made: exactly one of each of these originals, in
   * their order. The response promises none.
   */
  async function expectCopies(res: Response, originals: Array<string>) {
    const { items: copies } = (await expectOk(res)) as {
      items: Array<CreatedPart & { usageOf: string | null }>
    }
    expect(copies.map((copy) => copy.usageOf).sort()).toEqual(
      [...originals].sort(),
    )
    return originals.map((id) => copies.find((copy) => copy.usageOf === id)!)
  }

  // --------------------------------------------------------------------------
  // What is stored
  // --------------------------------------------------------------------------

  async function rowsOf(itemIds: Array<string>) {
    return {
      items: await testDb.db
        .select()
        .from(items)
        .where(inArray(items.id, itemIds))
        .orderBy(asc(items.id)),
      parts: await testDb.db
        .select()
        .from(parts)
        .where(inArray(parts.itemId, itemIds))
        .orderBy(asc(parts.itemId)),
      lines: await testDb.db
        .select()
        .from(itemRelationships)
        .where(inArray(itemRelationships.sourceId, itemIds))
        .orderBy(asc(itemRelationships.id)),
    }
  }

  async function structure(branchId?: string) {
    const res = await send(
      engineer,
      'GET',
      `/structure${branchId ? `?branch=${branchId}` : ''}`,
    )
    return (await expectOk(res)) as { roots: Array<BOMTreeNode> }
  }

  /** Rows of the design that are only some other branch's: added or revised. */
  async function rowsOffMain() {
    const rows = await testDb.db
      .select({ itemId: branchItems.currentItemId })
      .from(branchItems)
      .innerJoin(branches, eq(branchItems.branchId, branches.id))
      .where(
        and(
          eq(branches.designId, homeId),
          ne(branches.id, mainBranchId),
          or(
            eq(branchItems.changeType, 'added'),
            ne(branchItems.currentItemId, branchItems.baseItemId),
          ),
        ),
      )
    return new Set(rows.map((row) => row.itemId))
  }

  /**
   * All of main's content, whole rows: the design's items but for those a
   * branch added or revised, their lines, what main tracks, the design's
   * references on main, and the structure main is read as.
   */
  async function mainContent() {
    const offMain = await rowsOffMain()
    const homeItems = await testDb.db
      .select({ id: items.id })
      .from(items)
      .where(eq(items.designId, homeId))
    return {
      ...(await rowsOf(
        homeItems.map((row) => row.id).filter((id) => !offMain.has(id)),
      )),
      tracked: await testDb.db
        .select()
        .from(branchItems)
        .where(eq(branchItems.branchId, mainBranchId))
        .orderBy(asc(branchItems.id)),
      references: await testDb.db
        .select()
        .from(designCrossReferences)
        .where(
          and(
            eq(designCrossReferences.referencingDesignId, homeId),
            isNull(designCrossReferences.branchId),
          ),
        )
        .orderBy(asc(designCrossReferences.id)),
      structure: await structure(),
    }
  }

  /** Whole rows of everything a structure write can leave behind, anywhere. */
  async function footprint() {
    const homeBranches = await testDb.db
      .select()
      .from(branches)
      .where(eq(branches.designId, homeId))
      .orderBy(asc(branches.id))
    const homeItems = await testDb.db
      .select({ id: items.id })
      .from(items)
      .where(eq(items.designId, homeId))
    return {
      branches: homeBranches,
      ...(await rowsOf(homeItems.map((row) => row.id))),
      branchItems: await testDb.db
        .select()
        .from(branchItems)
        .where(
          inArray(
            branchItems.branchId,
            homeBranches.map((branch) => branch.id),
          ),
        )
        .orderBy(asc(branchItems.id)),
      references: await testDb.db
        .select()
        .from(designCrossReferences)
        .where(eq(designCrossReferences.referencingDesignId, homeId))
        .orderBy(asc(designCrossReferences.id)),
      affectedItems: await testDb.db
        .select()
        .from(changeOrderAffectedItems)
        .innerJoin(
          changeOrderDesigns,
          eq(
            changeOrderDesigns.changeOrderId,
            changeOrderAffectedItems.changeOrderId,
          ),
        )
        .where(eq(changeOrderDesigns.designId, homeId))
        .orderBy(asc(changeOrderAffectedItems.id)),
      events: await testDb.db
        .select()
        .from(domainEvents)
        .where(eq(domainEvents.designId, homeId))
        .orderBy(asc(domainEvents.id)),
    }
  }

  /** The request is refused with this answer, and nothing anywhere changed. */
  async function expectRefused(
    expected: { status: number; code: string },
    request: () => Response | Promise<Response>,
  ) {
    const before = await footprint()
    const res = await request()
    const body = (await res.json()) as { error?: { code?: string } }
    expect({
      status: res.status,
      code: body.error?.code,
      after: await footprint(),
    }).toEqual({ ...expected, after: before })
  }

  const FORBIDDEN = { status: 403, code: 'PERMISSION_DENIED' }
  const PROTECTED = { status: 403, code: 'BRANCH_PROTECTED' }
  const CHECKOUT_REQUIRED = { status: 409, code: 'ITEM_CHECKOUT_REQUIRED' }
  const LOCKED = { status: 423, code: 'RESOURCE_LOCKED' }

  async function isTopLevel(itemId: string) {
    const row = takeFirst(
      await testDb.db
        .select({ inDesignStructure: items.inDesignStructure })
        .from(items)
        .where(eq(items.id, itemId)),
    )
    return row.inDesignStructure
  }

  async function linesFrom(itemId: string) {
    return (await rowsOf([itemId])).lines
  }

  async function trackingOn(branchId: string, masterId: string) {
    return testDb.db
      .select()
      .from(branchItems)
      .where(
        and(
          eq(branchItems.branchId, branchId),
          eq(branchItems.itemMasterId, masterId),
        ),
      )
      .then((r) => r.at(0))
  }

  // --------------------------------------------------------------------------
  // Change orders
  // --------------------------------------------------------------------------

  async function openChangeOrder(
    user: TestUser = engineer,
  ): Promise<OpenChangeOrder> {
    const changeOrder = await ChangeOrderService.create(
      { revision: 'A', changeType: 'ECO', name: 'Pull the source in' },
      [homeId],
      user.id,
    )
    const link = takeFirst(
      await testDb.db
        .select({ branchId: changeOrderDesigns.branchId })
        .from(changeOrderDesigns)
        .where(eq(changeOrderDesigns.changeOrderId, changeOrder.id!)),
    )
    return { id: changeOrder.id!, branchId: link.branchId! }
  }

  /** Revise a released part on the change order; the branch's own row. */
  async function checkOut(
    changeOrder: OpenChangeOrder,
    part: CreatedPart,
    user: TestUser = engineer,
  ) {
    const { branchItem } = await ChangeOrderService.checkoutItem(
      changeOrder.id,
      part.id,
      user.id,
    )
    // A copy really was made, or an edit on the branch would be one of main.
    expect(branchItem.currentItemId).not.toBe(part.id)
    return branchItem.currentItemId!
  }

  async function advance(changeOrder: OpenChangeOrder, toState: string) {
    await ChangeOrderService.executeWorkflowTransition(
      changeOrder.id,
      toState,
      engineer.id,
    )
  }

  async function release(changeOrder: OpenChangeOrder) {
    await advance(changeOrder, 'InReview')
    await advance(changeOrder, 'Approved')
  }

  /** The masters the change order lists, which is what its reviewers read. */
  async function listedOn(changeOrder: OpenChangeOrder) {
    const rows = await testDb.db
      .select({ masterId: changeOrderAffectedItems.affectedItemMasterId })
      .from(changeOrderAffectedItems)
      .where(eq(changeOrderAffectedItems.changeOrderId, changeOrder.id))
    return rows.map((row) => row.masterId)
  }

  // ==========================================================================
  // The role permission
  // ==========================================================================

  describe('every structure route', () => {
    /** One request per route that succeeds for a member who may edit parts. */
    const requests: Record<string, () => { path: string; body?: unknown }> = {
      'POST /:id/cross-references': () => ({
        path: '/cross-references',
        body: {
          refId: referenceId,
          itemIds: sourceChain(),
          parentBomRelationshipId: lineId,
        },
      }),
      'PUT /:id/cross-references': () => ({
        path: '/cross-references',
        body: { referencedItemId: sourceChild.id },
      }),
      'DELETE /:id/cross-references': () => ({
        path: `/cross-references?refId=${referenceId}`,
      }),
      'POST /:id/items': () => ({
        path: '/items',
        body: { itemId: source.id, mode: 'usage_copy' },
      }),
      'DELETE /:id/items': () => ({ path: `/items?itemId=${spare.id}` }),
      'PATCH /:id/items': () => ({
        path: '/items',
        body: { itemId: bracket.id },
      }),
    }

    function request(
      credentials: TestUser | { apiKey: string },
      route: string,
    ) {
      const { path, body } = requests[route]!()
      return send(credentials, route.split(' ')[0]!, path, body)
    }

    async function apiKey(user: TestUser, scope: Array<string>) {
      const { rawKey } = await ApiKeyService.create(user.id, {
        name: `parts ${scope.join(' ')}`,
        permissions: { parts: scope, designs: ['read'] },
      })
      return { apiKey: rawKey }
    }

    it('has a request here', () => {
      // A new structure route is one this suite has to be told how to drive.
      expect(Object.keys(requests).sort()).toEqual(STRUCTURE_ROUTES)
    })

    it.each(STRUCTURE_ROUTES)(
      '%s refuses a member whose role only reads parts',
      async (route) => {
        await expectRefused(FORBIDDEN, () => request(reader, route))
      },
    )

    it.each(STRUCTURE_ROUTES)(
      '%s refuses a read-only API key, whoever owns it',
      async (route) => {
        const key = await apiKey(engineer, ['read'])
        await expectRefused(FORBIDDEN, () => request(key, route))
      },
    )

    it.each(STRUCTURE_ROUTES)(
      '%s serves a member who may create and update parts',
      async (route) => {
        await expectOk(await request(engineer, route))
      },
    )

    it('needs parts:update even of someone who may create parts', async () => {
      const role = await insertTestRole(
        testDb.db,
        createCustomTestRole(`Part Author ${unique}`, {
          parts: ['create', 'read'],
          designs: ['read'],
        }),
      )
      const author = await insertTestUser(testDb.db)
      await assignRoleToUser(testDb.db, author.id, role.id)
      await ProgramService.addMember(
        programId,
        author.id,
        'engineer',
        engineer.id,
      )
      await signIn(author)

      for (const route of STRUCTURE_ROUTES) {
        await expectRefused(FORBIDDEN, () => request(author, route))
      }
    })

    it('needs parts:create to copy parts in, as creating a part does', async () => {
      // The Approver role updates parts and does not create them.
      const approver = await memberWith('Approver', 'engineer')

      for (const route of ['POST /:id/items', 'POST /:id/cross-references']) {
        await expectRefused(FORBIDDEN, () => request(approver, route))
      }

      await expectOk(await designate(approver, bracket.id))
      expect(await isTopLevel(bracket.id)).toBe(true)
    })

    it('needs the create permission of what is copied, which is not always a part', async () => {
      const role = await insertTestRole(
        testDb.db,
        createCustomTestRole(`Parts Only ${unique}`, {
          parts: ['create', 'read', 'update'],
          documents: ['read'],
          designs: ['read'],
        }),
      )
      const author = await insertTestUser(testDb.db)
      await assignRoleToUser(testDb.db, author.id, role.id)
      await ProgramService.addMember(
        programId,
        author.id,
        'engineer',
        engineer.id,
      )
      await signIn(author)
      const sourceDesignId = takeFirst(
        (await rowsOf([source.id])).items,
      ).designId!
      const manual = await ItemService.create<Document>(
        'Document',
        {
          itemType: 'Document',
          designId: sourceDesignId,
          itemNumber: `MANUAL-${unique}`,
          revision: '-',
          name: 'Manual',
        },
        engineer.id,
      )

      await expectRefused(FORBIDDEN, () => addCopy(author, manual.id!))
      await expectOk(await addCopy(engineer, manual.id!))
    })
  })

  // ==========================================================================
  // Main
  // ==========================================================================

  describe('on main, before anything is released', () => {
    it('pulls a reference in and points the assembly’s line at the copy', async () => {
      const [before] = await linesFrom(assembly.id)

      const [copy, childCopy] = await expectCopies(
        await pullIn(engineer, {
          refId: referenceId,
          itemIds: sourceChain(),
          parentBomRelationshipId: lineId,
          branchId: null,
        }),
        sourceChain(),
      )

      // The same line, of the same quantity, now of the copy.
      expect(await linesFrom(assembly.id)).toMatchObject([
        {
          id: before!.id,
          targetId: copy!.id,
          quantity: before!.quantity,
          findNumber: before!.findNumber,
          referenceDesignator: before!.referenceDesignator,
        },
      ])
      expect(await linesFrom(copy!.id)).toMatchObject([
        { targetId: childCopy!.id, quantity: '3.000', findNumber: 10 },
      ])

      const main = await mainContent()
      expect(main.references).toEqual([])
      expect(main.items.map((row) => row.id)).toEqual(
        expect.arrayContaining([copy!.id, childCopy!.id]),
      )
      const root = main.structure.roots.find((r) => r.itemId === assembly.id)!
      expect(root.children!.map((child) => child.itemId)).toEqual([copy!.id])
    })

    it('adds a copy as a top-level part', async () => {
      const [copy] = await expectCopies(
        await addCopy(engineer, source.id),
        sourceChain(),
      )
      expect((await structure()).roots.map((root) => root.itemId)).toContain(
        copy!.id,
      )
    })

    it('puts a part on the top level and takes it off again', async () => {
      await expectOk(await designate(engineer, bracket.id))
      expect(await isTopLevel(bracket.id)).toBe(true)
      await expectOk(await undesignate(engineer, bracket.id))
      expect(await isTopLevel(bracket.id)).toBe(false)
    })

    it('uses the copy main already has instead of making another', async () => {
      const [existing] = await expectCopies(
        await addCopy(engineer, sourceChild.id),
        [sourceChild.id],
      )
      expect(await isTopLevel(existing!.id)).toBe(true)

      const [copy] = await expectCopies(
        await pullIn(engineer, { itemIds: sourceChain() }),
        [source.id],
      )

      expect(await linesFrom(copy!.id)).toMatchObject([
        { targetId: existing!.id },
      ])
      // Under the new copy now, and so no top-level part any more
      expect(await isTopLevel(existing!.id)).toBe(false)
    })

    it('is main, whether it is named or not', async () => {
      const [copy] = await expectCopies(
        await pullIn(engineer, {
          refId: referenceId,
          itemIds: sourceChain(),
          parentBomRelationshipId: lineId,
          branchId: mainBranchId,
        }),
        sourceChain(),
      )

      const main = await mainContent()
      expect(main.references).toEqual([])
      expect(main.items.map((row) => row.id)).toContain(copy!.id)
      expect(await linesFrom(assembly.id)).toMatchObject([
        { targetId: copy!.id },
      ])
    })

    it('leaves the structure of a copy main already has as it stands', async () => {
      const [existing] = await expectCopies(
        await addCopy(engineer, source.id),
        sourceChain(),
      )
      const before = await rowsOf([existing!.id])

      // The assembly's line moves to that copy; nothing under it is copied
      // or lined up a second time.
      await expectCopies(
        await pullIn(engineer, {
          itemIds: sourceChain(),
          parentBomRelationshipId: lineId,
        }),
        [],
      )
      expect(await linesFrom(assembly.id)).toMatchObject([
        { targetId: existing!.id },
      ])
      expect((await rowsOf([existing!.id])).lines).toEqual(before.lines)
    })

    it('does not bring in a part that would hang only under a copy already here', async () => {
      const grandchild = await createPart(
        takeFirst((await rowsOf([source.id])).items).designId!,
        'GRANDCHILD',
      )
      await expectCopies(await addCopy(engineer, source.id), sourceChain())
      await bomLine(sourceChild.id, grandchild.id)

      await expectRefused({ status: 409, code: 'RESOURCE_CONFLICT' }, () =>
        pullIn(engineer, {
          itemIds: [...sourceChain(), grandchild.id],
          parentBomRelationshipId: lineId,
        }),
      )
    })

    it('writes to no part another user has checked out', async () => {
      for (const part of [assembly, spare, bracket]) {
        await CheckoutService.checkout(
          { branchId: mainBranchId, itemMasterId: part.masterId },
          colleague.id,
        )
      }

      await expectRefused(LOCKED, () => undesignate(engineer, spare.id))
      await expectRefused(LOCKED, () => designate(engineer, bracket.id))
      await expectRefused(LOCKED, () =>
        pullIn(engineer, {
          refId: referenceId,
          itemIds: sourceChain(),
          parentBomRelationshipId: lineId,
        }),
      )

      // Whoever holds the lock may.
      await expectOk(await undesignate(colleague, spare.id))
      expect(await isTopLevel(spare.id)).toBe(false)
    })

    it('leaves no trace of a pull-in that fails part-way', async () => {
      // The design already has a part under the number the second copy would
      // take, which is found out only once the first copy is written.
      await createPart(homeId, 'TAKEN', {
        itemNumber: sourceChild.itemNumber,
        revision: '-',
      })
      const before = await footprint()

      const res = await pullIn(engineer, {
        refId: referenceId,
        itemIds: sourceChain(),
        parentBomRelationshipId: lineId,
      })

      expect(res.status).toBeGreaterThanOrEqual(400)
      expect(await footprint()).toEqual(before)
    })
  })

  describe('on a main with released content', () => {
    beforeEach(releaseHome)

    it('takes no copy', async () => {
      await expectRefused(PROTECTED, () => addCopy(engineer, source.id))
    })

    it('takes no pull-in, with or without a line to re-point', async () => {
      await expectRefused(PROTECTED, () =>
        pullIn(engineer, { refId: referenceId, itemIds: sourceChain() }),
      )
      await expectRefused(PROTECTED, () =>
        pullIn(engineer, {
          refId: referenceId,
          itemIds: sourceChain(),
          parentBomRelationshipId: lineId,
        }),
      )
    })

    it('keeps its references, and gains none', async () => {
      await expectRefused(PROTECTED, () =>
        send(engineer, 'PUT', '/cross-references', {
          referencedItemId: sourceChild.id,
        }),
      )
      await expectRefused(PROTECTED, () =>
        send(engineer, 'DELETE', `/cross-references?refId=${referenceId}`),
      )
    })

    it('is protected from a caller below the routes as well', async () => {
      const before = await footprint()
      await expect(
        UsageService.createUsageSubtree(
          { rootItemId: source.id, targetDesignId: homeId },
          engineer.id,
        ),
      ).rejects.toThrow(BranchProtectionError)
      await expect(
        UsageService.pullInChain(
          { designId: homeId, itemIds: sourceChain() },
          engineer.id,
        ),
      ).rejects.toThrow(BranchProtectionError)
      await expect(
        CrossDesignReferenceService.createReference(
          { referencingDesignId: homeId, referencedItemId: sourceChild.id },
          engineer.id,
        ),
      ).rejects.toThrow(BranchProtectionError)
      expect(await footprint()).toEqual(before)
    })

    it('keeps its top-level parts, and gains none', async () => {
      await expectRefused(PROTECTED, () => undesignate(engineer, spare.id))
      await expectRefused(PROTECTED, () => designate(engineer, bracket.id))
    })
  })

  describe('on a main where only released items are protected', () => {
    let draftAssembly: CreatedPart // loose, with a line to `source`
    let draftLineId: string

    beforeEach(async () => {
      draftAssembly = await createPart(homeId, 'DRAFTASSY')
      draftLineId = await bomLine(draftAssembly.id, source.id)
      // `spare` and the draft assembly stay drafts, and so does `bracket`,
      // which hangs under the released `frame`.
      await markReleased(assembly, frame)
      await testDb.db
        .update(programs)
        .set({ settings: { branchProtectionScope: 'released-items' } })
        .where(eq(programs.id, programId))
    })

    it('changes neither a released part nor one beneath a released part', async () => {
      await expectRefused(PROTECTED, () => undesignate(engineer, frame.id))
      await expectRefused(PROTECTED, () => designate(engineer, bracket.id))
      await expectRefused(PROTECTED, () =>
        pullIn(engineer, {
          refId: referenceId,
          itemIds: sourceChain(),
          parentBomRelationshipId: lineId,
        }),
      )
    })

    it('still takes references', async () => {
      await expectOk(
        await send(engineer, 'PUT', '/cross-references', {
          referencedItemId: sourceChild.id,
        }),
      )
      await expectOk(
        await send(
          engineer,
          'DELETE',
          `/cross-references?refId=${referenceId}`,
        ),
      )
      expect((await mainContent()).references).toMatchObject([
        { referencedItemId: sourceChild.id },
      ])
    })

    it('still takes copies and changes to its other drafts', async () => {
      await expectOk(await undesignate(engineer, spare.id))
      expect(await isTopLevel(spare.id)).toBe(false)

      const [copy] = await expectCopies(
        await pullIn(engineer, {
          itemIds: sourceChain(),
          parentBomRelationshipId: draftLineId,
        }),
        sourceChain(),
      )
      expect(await linesFrom(draftAssembly.id)).toMatchObject([
        { id: draftLineId, targetId: copy!.id },
      ])
    })
  })

  // ==========================================================================
  // A change order's branch
  // ==========================================================================

  describe('on a change order', () => {
    let changeOrder: OpenChangeOrder

    beforeEach(async () => {
      await releaseHome()
      changeOrder = await openChangeOrder()
    })

    const pullInOnBranch = (overrides: PullInBody = {}) =>
      pullIn(engineer, {
        refId: referenceId,
        itemIds: sourceChain(),
        parentBomRelationshipId: lineId,
        branchId: changeOrder.branchId,
        ...overrides,
      })

    /** The branch working copy's own line, carried over from main's. */
    async function onlyLineOf(itemId: string) {
      const lines = await linesFrom(itemId)
      expect(lines).toHaveLength(1)
      return lines[0]!
    }

    it('pulls a reference in without touching main', async () => {
      await checkOut(changeOrder, assembly)
      const main = await mainContent()

      await expectOk(await pullInOnBranch())

      expect(await mainContent()).toEqual(main)
    })

    it('pulls a chain in as a top-level part without touching main', async () => {
      const main = await mainContent()

      const [copy] = await expectCopies(
        await pullInOnBranch({ parentBomRelationshipId: null }),
        sourceChain(),
      )

      expect(await mainContent()).toEqual(main)
      const onBranch = await structure(changeOrder.branchId)
      expect(onBranch.roots.map((root) => root.itemId)).toContain(copy!.id)
    })

    it.each(['main', 'the working copy'])(
      're-points the working copy’s line when the line named is that of %s',
      async (named) => {
        const workingCopyId = await checkOut(changeOrder, assembly)
        const mainLine = await onlyLineOf(assembly.id)
        const branchLine = await onlyLineOf(workingCopyId)
        expect(branchLine.id).not.toBe(mainLine.id)

        const [copy] = await expectCopies(
          await pullInOnBranch({
            parentBomRelationshipId:
              named === 'main' ? mainLine.id : branchLine.id,
          }),
          sourceChain(),
        )

        expect(await onlyLineOf(workingCopyId)).toMatchObject({
          targetId: copy!.id,
          quantity: mainLine.quantity,
          findNumber: mainLine.findNumber,
          referenceDesignator: mainLine.referenceDesignator,
        })
        expect(await onlyLineOf(assembly.id)).toEqual(mainLine)
      },
    )

    it('makes the pulled-in copies content of the branch, listed on the change order', async () => {
      await checkOut(changeOrder, assembly)

      const copies = await expectCopies(await pullInOnBranch(), sourceChain())

      for (const copy of copies) {
        expect(await trackingOn(mainBranchId, copy.masterId)).toBeUndefined()
        expect(
          await trackingOn(changeOrder.branchId, copy.masterId),
        ).toMatchObject({ currentItemId: copy.id, changeType: 'added' })
      }
      expect(await listedOn(changeOrder)).toEqual(
        expect.arrayContaining(copies.map((copy) => copy.masterId)),
      )
    })

    it('adds a copy to the branch without touching main', async () => {
      const main = await mainContent()

      const copies = await expectCopies(
        await addCopy(engineer, source.id, changeOrder.branchId),
        sourceChain(),
      )

      for (const copy of copies) {
        // Main has no version of it that it could be based on
        expect(
          await trackingOn(changeOrder.branchId, copy.masterId),
        ).toMatchObject({
          currentItemId: copy.id,
          baseItemId: null,
          changeType: 'added',
        })
      }
      expect(await mainContent()).toEqual(main)
    })

    it('lists an added copy, and everything under it, on the change order', async () => {
      const copies = await expectCopies(
        await addCopy(engineer, source.id, changeOrder.branchId),
        sourceChain(),
      )
      expect(await listedOn(changeOrder)).toEqual(
        expect.arrayContaining(copies.map((copy) => copy.masterId)),
      )
    })

    it('lists each copy with the reason given for adding it', async () => {
      await expectOk(
        await send(engineer, 'POST', '/items', {
          itemId: source.id,
          branchId: changeOrder.branchId,
          changeDescription: 'Bought in for the pilot run',
        }),
      )

      const listed = await testDb.db
        .select({ reason: changeOrderAffectedItems.changeDescription })
        .from(changeOrderAffectedItems)
        .where(eq(changeOrderAffectedItems.changeOrderId, changeOrder.id))
      expect(listed).toEqual(
        sourceChain().map(() => ({ reason: 'Bought in for the pilot run' })),
      )
    })

    it('adds and removes a reference without touching main', async () => {
      const main = await mainContent()

      await expectOk(
        await send(engineer, 'PUT', '/cross-references', {
          referencedItemId: sourceChild.id,
          branchId: changeOrder.branchId,
        }),
      )
      await expectOk(
        await send(
          engineer,
          'DELETE',
          `/cross-references?refId=${referenceId}&branch=${changeOrder.branchId}`,
        ),
      )

      expect(await mainContent()).toEqual(main)
    })

    it('puts the working copy on or off the top level, and main’s part stays where it is', async () => {
      const workingCopyId = await checkOut(changeOrder, assembly)
      const main = await mainContent()

      await expectOk(await undesignate(engineer, workingCopyId))
      expect(await isTopLevel(workingCopyId)).toBe(false)
      await expectOk(await designate(engineer, workingCopyId))
      expect(await isTopLevel(workingCopyId)).toBe(true)

      expect(await mainContent()).toEqual(main)
    })

    it('takes main’s part for the working copy of it, when the branch is named', async () => {
      const workingCopyId = await checkOut(changeOrder, assembly)
      const main = await mainContent()

      await expectOk(
        await send(
          engineer,
          'DELETE',
          `/items?itemId=${assembly.id}&branch=${changeOrder.branchId}`,
        ),
      )
      expect(await isTopLevel(workingCopyId)).toBe(false)
      await expectOk(
        await send(engineer, 'PATCH', '/items', {
          itemId: assembly.id,
          branchId: changeOrder.branchId,
        }),
      )
      expect(await isTopLevel(workingCopyId)).toBe(true)

      expect(await mainContent()).toEqual(main)
    })

    it('does not take a part off the top level that it has no copy of', async () => {
      await expectRefused(CHECKOUT_REQUIRED, () =>
        send(
          engineer,
          'DELETE',
          `/items?itemId=${spare.id}&branch=${changeOrder.branchId}`,
        ),
      )
    })

    it('removes no reference that is another branch’s', async () => {
      const other = await openChangeOrder(colleague)
      const { reference } = (await expectOk(
        await send(colleague, 'PUT', '/cross-references', {
          referencedItemId: sourceChild.id,
          branchId: other.branchId,
        }),
      )) as { reference: { id: string } }

      for (const onBranch of ['', `&branch=${changeOrder.branchId}`]) {
        await expectRefused({ status: 404, code: 'RESOURCE_NOT_FOUND' }, () =>
          send(
            engineer,
            'DELETE',
            `/cross-references?refId=${reference.id}${onBranch}`,
          ),
        )
      }
      await expectOk(
        await send(
          colleague,
          'DELETE',
          `/cross-references?refId=${reference.id}&branch=${other.branchId}`,
        ),
      )
    })

    it('takes no copy of a caller who names another design’s branch', async () => {
      const elsewhere = await DesignService.create(
        {
          programId,
          name: 'Elsewhere',
          code: `STWELSE-${unique}`,
          designType: 'Engineering',
        },
        engineer.id,
      )
      const before = await footprint()
      for (const write of [
        () =>
          UsageService.createUsageSubtree(
            {
              rootItemId: source.id,
              targetDesignId: elsewhere.id,
              branchId: changeOrder.branchId,
            },
            engineer.id,
          ),
        () =>
          UsageService.pullInChain(
            {
              designId: elsewhere.id,
              itemIds: sourceChain(),
              branchId: changeOrder.branchId,
            },
            engineer.id,
          ),
      ]) {
        await expect(write()).rejects.toThrow(NotFoundError)
      }
      expect(await footprint()).toEqual(before)
    })

    describe('needs the assembly checked out', () => {
      const checkIn = () =>
        CheckoutService.checkin(
          assembly.masterId,
          changeOrder.branchId,
          engineer.id,
        )

      it('to the change order at all', async () => {
        await expectRefused(CHECKOUT_REQUIRED, () => pullInOnBranch())
      })

      it('still, not checked in again', async () => {
        const workingCopyId = await checkOut(changeOrder, assembly)
        await checkIn()

        const branchLine = await onlyLineOf(workingCopyId)
        for (const parentBomRelationshipId of [lineId, branchLine.id]) {
          await expectRefused(CHECKOUT_REQUIRED, () =>
            pullInOnBranch({ parentBomRelationshipId }),
          )
        }
        await expectRefused(CHECKOUT_REQUIRED, () =>
          undesignate(engineer, workingCopyId),
        )
      })

      it('by the caller, not by somebody else', async () => {
        const workingCopyId = await checkOut(changeOrder, assembly)
        await checkIn()
        await checkOut(changeOrder, assembly, colleague)

        const branchLine = await onlyLineOf(workingCopyId)
        for (const parentBomRelationshipId of [lineId, branchLine.id]) {
          await expectRefused(LOCKED, () =>
            pullInOnBranch({ parentBomRelationshipId }),
          )
        }
        await expectRefused(LOCKED, () => undesignate(engineer, workingCopyId))
      })
    })

    it.each([
      // Submitting closes the scope: a new item on the branch would be scope
      // its reviewers never saw, which is why creating one there is refused too.
      [
        'the change order’s scope is closed',
        () => advance(changeOrder, 'InReview'),
      ],
      [
        'the branch is locked',
        () => BranchService.lockBranch(changeOrder.branchId),
      ],
    ] as const)(
      'takes no copy, and no change to its references, once %s',
      async (_label, close) => {
        await checkOut(changeOrder, assembly)
        const onBranch = `&branch=${changeOrder.branchId}`
        const own = (await expectOk(
          await send(engineer, 'PUT', '/cross-references', {
            referencedItemId: sourceChild.id,
            branchId: changeOrder.branchId,
          }),
        )) as { reference: { id: string } }
        await close()

        for (const request of [
          () => pullInOnBranch(),
          () => pullInOnBranch({ parentBomRelationshipId: null }),
          () => addCopy(engineer, source.id, changeOrder.branchId),
          () =>
            send(engineer, 'PUT', '/cross-references', {
              referencedItemId: source.id,
              branchId: changeOrder.branchId,
            }),
          () =>
            send(engineer, 'POST', '/items', {
              itemId: source.id,
              mode: 'cross_design_ref',
              branchId: changeOrder.branchId,
            }),
          // Main's, which the branch would mark removed, and its own addition
          () =>
            send(
              engineer,
              'DELETE',
              `/cross-references?refId=${referenceId}${onBranch}`,
            ),
          () =>
            send(
              engineer,
              'DELETE',
              `/cross-references?refId=${own.reference.id}${onBranch}`,
            ),
        ]) {
          const before = await footprint()
          const res = await request()
          const refused = res.status >= 400 && res.status < 500
          expect({ refused, after: await footprint() }).toEqual({
            refused: true,
            after: before,
          })
        }
      },
    )

    it('records the re-pointed line as one line removed and one added', async () => {
      const workingCopyId = await checkOut(changeOrder, assembly)
      const before = new Set((await footprint()).events.map((e) => e.id))

      const [copy] = await expectCopies(await pullInOnBranch(), sourceChain())

      const lines = (await footprint()).events
        .filter((event) => !before.has(event.id))
        .filter((event) => event.type.startsWith('relationship.'))
        .map((event) => ({
          type: event.type,
          actorId: event.actorId,
          sourceId: event.payload.sourceId,
          targetId: event.payload.targetId,
        }))
        // The copies' own lines are recorded too; this is the assembly's.
        .filter((event) => event.sourceId !== copy!.id)
      // Unordered: inside the test's one transaction events share a timestamp.
      expect(lines).toHaveLength(2)
      expect(lines).toEqual(
        expect.arrayContaining([
          {
            type: 'relationship.removed',
            actorId: engineer.id,
            sourceId: workingCopyId,
            targetId: source.id,
          },
          {
            type: 'relationship.added',
            actorId: engineer.id,
            sourceId: workingCopyId,
            targetId: copy!.id,
          },
        ]),
      )
    })

    it('publishes the pulled-in structure when it is released', async () => {
      await checkOut(changeOrder, assembly)
      const { lines: replacedLines } = await rowsOf([assembly.id])
      const copies = await expectCopies(await pullInOnBranch(), sourceChain())

      await release(changeOrder)

      const onMain = async (masterId: string) => {
        const row = await trackingOn(mainBranchId, masterId)
        return takeFirst((await rowsOf([row!.currentItemId!])).items)
      }
      const newAssembly = await onMain(assembly.masterId)
      const newCopy = await onMain(copies[0]!.masterId)
      const newChildCopy = await onMain(copies[1]!.masterId)

      // A new revision of the assembly holds the copy; the copies are
      // released with it, each under a revision of its own.
      expect(newAssembly.id).not.toBe(assembly.id)
      expect(newAssembly).toMatchObject({ state: 'Released', revision: 'B' })
      for (const copy of [newCopy, newChildCopy]) {
        expect(copy.state).toBe('Released')
        expect(copy.revision).not.toMatch(/^-/)
      }
      expect(await linesFrom(newAssembly.id)).toMatchObject([
        { targetId: newCopy.id, quantity: '3.000', findNumber: 10 },
      ])
      expect(await linesFrom(newCopy.id)).toMatchObject([
        { targetId: newChildCopy.id },
      ])
      const { references, structure: released } = await mainContent()
      expect(references).toEqual([])
      const root = released.roots.find((r) => r.itemId === newAssembly.id)
      expect(root?.children?.map((child) => child.itemId)).toEqual([newCopy.id])

      // The revision it replaces still says what it said when it was current.
      expect((await rowsOf([assembly.id])).lines).toEqual(replacedLines)
    })

    it('leaves main as it was when it is cancelled', async () => {
      const main = await mainContent()
      await checkOut(changeOrder, assembly)
      await expectOk(await pullInOnBranch())

      await advance(changeOrder, 'Cancelled')

      expect(await mainContent()).toEqual(main)
    })
  })

  /**
   * Before the first release a checkout to a change order leaves the branch
   * pointing at main's own draft, so there is no copy yet to re-point a line
   * of. Whether the pull-in makes one or asks for one is open; main's draft is
   * not the place to write either way.
   */
  it('on a change order, does not re-point the line of a draft that main also has', async () => {
    const changeOrder = await openChangeOrder()
    await ChangeOrderService.checkoutItem(
      changeOrder.id,
      assembly.id,
      engineer.id,
    )
    const main = await mainContent()

    const res = await pullIn(engineer, {
      refId: referenceId,
      itemIds: sourceChain(),
      parentBomRelationshipId: lineId,
      branchId: changeOrder.branchId,
    })

    expect([200, 409]).toContain(res.status)
    expect(await mainContent()).toEqual(main)
  })

  it('on a protected main, leaves a draft where it is that a change order has checked out without a copy of its own', async () => {
    await markReleased(assembly, frame, bracket, source, sourceChild)
    const changeOrder = await openChangeOrder()
    // As a checkout of a draft in an earlier version left it: the row the
    // branch holds is main's own
    await testDb.db.insert(branchItems).values({
      branchId: changeOrder.branchId,
      itemMasterId: spare.masterId,
      currentItemId: spare.id,
      baseItemId: spare.id,
      changeType: null,
      checkedOutBy: engineer.id,
      checkedOutAt: new Date(),
    })
    const main = await mainContent()

    const res = await undesignate(engineer, spare.id)

    expect(res.status).toBeLessThan(500)
    expect(await isTopLevel(spare.id)).toBe(true)
    expect(await mainContent()).toEqual(main)
  })

  it('on a workspace, pulls a chain in without touching main', async () => {
    await releaseHome()
    const workspace = await BranchService.createWorkspaceBranch(
      homeId,
      engineer.id,
      'scratch',
    )
    const main = await mainContent()

    const copies = await expectCopies(
      await pullIn(engineer, {
        refId: referenceId,
        itemIds: sourceChain(),
        branchId: workspace.id,
      }),
      sourceChain(),
    )

    for (const copy of copies) {
      expect(await trackingOn(workspace.id, copy.masterId)).toMatchObject({
        currentItemId: copy.id,
        changeType: 'added',
      })
    }
    expect(await mainContent()).toEqual(main)
  })

  // ==========================================================================
  // What counts as already used in the design
  // ==========================================================================

  describe('a part already copied into the design', () => {
    /** A change order of the colleague's that has copied `source` in. */
    async function copyOnAnotherBranch(fate: 'open' | 'cancelled') {
      const other = await openChangeOrder(colleague)
      const copies = await expectCopies(
        await addCopy(colleague, source.id, other.branchId),
        sourceChain(),
      )
      if (fate === 'cancelled') await advance(other, 'Cancelled')
      const ids = copies.map((copy) => copy.id)
      return { ids, before: await rowsOf(ids) }
    }

    describe.each([
      ['another branch', 'open'],
      ['a cancelled change order', 'cancelled'],
    ] as const)('on %s', (_where, fate) => {
      it.each([
        [
          'pull-in',
          (branchId: string) =>
            pullIn(engineer, { itemIds: sourceChain(), branchId }),
        ],
        ['copy', (branchId: string) => addCopy(engineer, source.id, branchId)],
      ] as const)(
        'is not seen by a %s on this one, which makes its own',
        async (_label, bringIn) => {
          await releaseHome()
          const other = await copyOnAnotherBranch(fate)
          const changeOrder = await openChangeOrder()

          const copies = await expectCopies(
            await bringIn(changeOrder.branchId),
            sourceChain(),
          )

          for (const copy of copies) {
            expect(other.ids).not.toContain(copy.id)
            expect(
              await trackingOn(changeOrder.branchId, copy.masterId),
            ).toMatchObject({ currentItemId: copy.id, changeType: 'added' })
          }
          expect(await rowsOf(other.ids)).toEqual(other.before)
        },
      )

      it.each([
        ['pull-in', () => pullIn(engineer, { itemIds: sourceChain() })],
        ['copy', () => addCopy(engineer, source.id)],
      ] as const)(
        'is not seen by a %s on main, which makes its own',
        async (_label, bringIn) => {
          const other = await copyOnAnotherBranch(fate)

          const copies = await expectCopies(await bringIn(), sourceChain())

          const onMain = (await mainContent()).items.map((row) => row.id)
          for (const copy of copies) {
            expect(other.ids).not.toContain(copy.id)
            expect(onMain).toContain(copy.id)
          }
          expect(await rowsOf(other.ids)).toEqual(other.before)
        },
      )
    })

    it('on another branch does not end up in main’s BOM', async () => {
      const other = await openChangeOrder(colleague)
      const [theirs] = await expectCopies(
        await addCopy(colleague, sourceChild.id, other.branchId),
        [sourceChild.id],
      )
      const mainLineId = await bomLine(spare.id, sourceChild.id)

      await expectOk(
        await pullIn(engineer, {
          itemIds: [sourceChild.id],
          parentBomRelationshipId: mainLineId,
        }),
      )

      const [line] = await linesFrom(spare.id)
      expect(line!.targetId).not.toBe(theirs!.id)
      expect(line!.targetId).not.toBe(sourceChild.id)
    })

    it('on this branch is used again', async () => {
      await releaseHome()
      const changeOrder = await openChangeOrder()
      const [existing] = await expectCopies(
        await addCopy(engineer, sourceChild.id, changeOrder.branchId),
        [sourceChild.id],
      )

      const [copy] = await expectCopies(
        await pullIn(engineer, {
          itemIds: sourceChain(),
          branchId: changeOrder.branchId,
        }),
        [source.id],
      )

      expect(await linesFrom(copy!.id)).toMatchObject([
        { targetId: existing!.id },
      ])
    })

    it('that this branch deletes is not in the way of another', async () => {
      const [deleted] = await expectCopies(
        await addCopy(engineer, sourceChild.id),
        [sourceChild.id],
      )
      await releaseHome()
      await markReleased(deleted!)
      const changeOrder = await openChangeOrder()
      await testDb.db.insert(branchItems).values({
        branchId: changeOrder.branchId,
        itemMasterId: deleted!.masterId,
        currentItemId: deleted!.id,
        baseItemId: deleted!.id,
        changeType: 'deleted',
      })

      const [copy] = await expectCopies(
        await send(engineer, 'POST', '/items', {
          itemId: sourceChild.id,
          branchId: changeOrder.branchId,
          // The number itself stays the deleted one's
          suffixItemNumber: true,
        }),
        [sourceChild.id],
      )

      expect(copy!.id).not.toBe(deleted!.id)
      expect(
        await trackingOn(changeOrder.branchId, copy!.masterId),
      ).toMatchObject({ currentItemId: copy!.id, changeType: 'added' })
    })

    it.each([
      [
        'pull-in',
        (branchId: string) =>
          pullIn(engineer, { itemIds: sourceChain(), branchId }),
      ],
      ['copy', (branchId: string) => addCopy(engineer, source.id, branchId)],
    ] as const)(
      'on main is used again by a %s on a branch, and main’s copy stays as it is',
      async (_label, bringIn) => {
        const [existing] = await expectCopies(
          await addCopy(engineer, sourceChild.id),
          [sourceChild.id],
        )
        await releaseHome()
        await markReleased(existing!)
        const changeOrder = await openChangeOrder()
        const main = await mainContent()

        const [copy] = await expectCopies(await bringIn(changeOrder.branchId), [
          source.id,
        ])

        expect(await linesFrom(copy!.id)).toHaveLength(1)
        expect(await mainContent()).toEqual(main)
      },
    )
  })
})
