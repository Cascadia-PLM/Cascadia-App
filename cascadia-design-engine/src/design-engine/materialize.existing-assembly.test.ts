// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Cascadia PLM LLC

/**
 * Materialization — lines under assemblies that already exist
 *
 * Data integrity gate. A session may place its parts under an assembly it did
 * not create. That assembly is somebody's record, and the invariant is that
 * the session changes it only the way its user could:
 *
 *   - in a design under change control the line goes onto the working copy of
 *     the session's change order, and main holds exactly what it held until
 *     that change order is released
 *   - releasing publishes the line in a new revision; cancelling leaves main
 *     as if the session had never run
 *   - an assembly that cannot be checked out stops the run, which can be run
 *     again once it can
 *   - a run that follows a failed one adds nothing twice, and does not take an
 *     earlier run's record of main's assembly for leave to write on it
 *
 * Main is compared whole, before and after, rather than by the columns a write
 * is expected to touch. Everything goes through the routes a client uses.
 *
 * Run: npx vitest run cascadia-design-engine/src/design-engine/materialize.existing-assembly.test.ts
 */

import {
  afterAll,
  afterEach,
  beforeAll,
  beforeEach,
  describe,
  expect,
  it,
  vi,
} from 'vitest'
import { Hono } from 'hono'
import { and, eq } from 'drizzle-orm'
import { DesignSessionFileService } from './session-files'
import { DesignSessionService } from './session-service'
import {
  TEST_CHANGE_ORDER_WORKFLOW,
  bomOf,
  existingPart,
  newPart,
  readMain,
  rowChanges,
} from './testing/materialize-fixtures'
import type {
  BomNodeDraft,
  MaterializationJournal,
  MaterializationResult,
} from './types'
import type { TestUser } from '@/__tests__/fixtures/users'
import type {
  BaseItem,
  PersistedItem,
} from '@cascadia/commons/items/types/base'
import designEngineRoutes from '@/server/routes/design-engine'
import { TestDatabase } from '@/__tests__/helpers/db'
import {
  assignRoleToUser,
  insertTestUser,
  insertTestUserWithRole,
} from '@/__tests__/fixtures/users'
import {
  SYSTEM_USER_ID,
  overrideItemTypeConfig,
  seedStandardPartLifecycle,
} from '@/__tests__/fixtures/lifecycles'
import { SessionManager } from '@/auth/session'
import { permissionService } from '@/auth/permission-service'
import { ChangeOrderService } from '@/items/services/ChangeOrderService'
import { ItemService } from '@/items/services/ItemService'
import { BranchService } from '@/services/BranchService'
import { CheckoutService } from '@/services/CheckoutService'
import { DesignService } from '@/services/DesignService'
import { ProgramService } from '@/services/ProgramService'
import {
  branchItems,
  changeOrderAffectedItems,
  changeOrderDesigns,
  itemRelationships,
  items,
  programMembers,
} from '@/db/schema'
import { designSessions } from '@/db/schema/design-engine'
import { lifecycleDefinitions } from '@/db/schema/lifecycles'

// Import to register item types
import '@/items/registerItemTypes.server'

const WORKFLOW_ID = '00000000-0000-4000-8000-0000000004f2'

describe('materialization — assemblies that already exist', () => {
  const testDb = new TestDatabase()
  const app = new Hono().route('/api/v1/design-engine', designEngineRoutes)
  let restoreItemTypeConfig: (() => Promise<void>) | undefined

  let engineer: TestUser
  let colleague: TestUser
  let cookie: string
  let programId: string
  let designId: string
  let prefix: string
  let sequence = 0

  beforeAll(async () => {
    await testDb.setup()
    await seedStandardPartLifecycle(testDb.db)
    await testDb.db
      .insert(lifecycleDefinitions)
      .values({
        id: WORKFLOW_ID,
        name: 'Test ECO Workflow - MaterializeExistingAssembly',
        version: 1,
        workflowType: 'strict',
        definition: TEST_CHANGE_ORDER_WORKFLOW,
        isActive: true,
        lifecycleType: 'Driving',
      })
      .onConflictDoNothing()
    restoreItemTypeConfig = await overrideItemTypeConfig(
      testDb.db,
      'ChangeOrder',
      {
        lifecycleDefinitionId: WORKFLOW_ID,
        lifecyclesByChangeType: { ECO: WORKFLOW_ID },
      },
      SYSTEM_USER_ID,
    )
  })

  afterAll(async () => {
    // Shared row: put back what this suite found before it wrote.
    await restoreItemTypeConfig?.()
    await testDb.teardown()
  })

  beforeEach(async () => {
    await testDb.beginTransaction()
    permissionService.clearCache()
    prefix = `MEA${Date.now().toString(36)}${sequence++}`.toUpperCase()

    const { user, role } = await insertTestUserWithRole(testDb.db, 'Power User')
    engineer = user
    colleague = await insertTestUser(testDb.db)
    await assignRoleToUser(testDb.db, colleague.id, role.id)
    const { sessionToken } = await SessionManager.createSession(engineer.id)
    cookie = `session=${sessionToken}`

    programId = (
      await ProgramService.create(
        { name: 'Existing Assembly Program', code: `${prefix}-P` },
        engineer.id,
      )
    ).id
    await testDb.db.insert(programMembers).values({
      programId,
      userId: colleague.id,
      role: 'engineer',
      canCreateEco: true,
    })
    designId = await createDesign('D')
  })

  afterEach(async () => {
    vi.restoreAllMocks()
    await testDb.rollback()
  })

  // --- fixtures ------------------------------------------------------------

  async function createDesign(
    code: string,
    designType: 'Engineering' | 'Library' = 'Engineering',
  ): Promise<string> {
    const design = await DesignService.create(
      {
        programId,
        name: `${designType} ${code}`,
        code: `${prefix}-${code}`,
        designType,
      },
      engineer.id,
    )
    return design.id
  }

  const num = (name: string) => `${prefix}-${name}`

  /** A draft part on main, as it is while its design has released nothing. */
  async function draftPart(
    name: string,
    children: Array<PersistedItem> = [],
    inDesign = designId,
  ): Promise<PersistedItem> {
    const part = (await ItemService.create<BaseItem>(
      'Part',
      {
        itemType: 'Part',
        name,
        itemNumber: num(name),
        revision: '-',
        designId: inDesign,
      },
      engineer.id,
    )) as PersistedItem
    for (const child of children) {
      await ItemService.addRelationship(part.id, child.id, 'BOM', engineer.id, {
        quantity: '1',
      })
    }
    return part
  }

  async function setState(part: PersistedItem, state: string) {
    await testDb.db
      .update(items)
      .set({ state, revision: 'A' })
      .where(eq(items.id, part.id))
  }

  /**
   * A design under change control: a released assembly and a draft one, each
   * listing the same released part, and a released part nothing lists yet.
   */
  async function releasedDesign() {
    const old = await draftPart('OLD')
    const loose = await draftPart('LOOSE')
    const asm = await draftPart('ASM', [old])
    const sub = await draftPart('SUB', [old])
    for (const part of [asm, old, loose]) await setState(part, 'Released')
    return { asm, sub, old, loose }
  }

  async function raiseChangeOrder(owner = engineer) {
    const changeOrder = await ChangeOrderService.create(
      {
        itemType: 'ChangeOrder',
        name: 'Another change',
        changeType: 'ECO',
        priority: 'medium',
        reasonForChange: 'Test',
      },
      [designId],
      owner.id,
    )
    return {
      id: changeOrder.id!,
      itemNumber: changeOrder.itemNumber!,
      branchId: await branchOf(changeOrder.id!),
    }
  }

  async function branchOf(changeOrderId: string): Promise<string> {
    const links = await ChangeOrderService.getChangeOrderDesigns(changeOrderId)
    return links.find((link) => link.designId === designId)!.branchId!
  }

  async function transition(changeOrderId: string, toStateId: string) {
    const { result } = await ChangeOrderService.executeWorkflowTransition(
      changeOrderId,
      toStateId,
      engineer.id,
    )
    expect(result.success).toBe(true)
  }

  async function release(changeOrderId: string) {
    await transition(changeOrderId, 'InReview')
    await transition(changeOrderId, 'Approved')
  }

  /** The checkout route's two steps. */
  async function checkOut(
    part: PersistedItem,
    branchId: string,
    user: TestUser,
  ) {
    const [row] = await testDb.db
      .select()
      .from(items)
      .where(eq(items.id, part.id))
    await CheckoutService.ensureRevisionWorkingCopy(row!, branchId, user.id)
    await CheckoutService.checkout(
      { itemMasterId: part.masterId, branchId },
      user.id,
    )
  }

  // --- a session -------------------------------------------------------------

  async function request(method: string, path: string, body?: unknown) {
    return app.request(`/api/v1/design-engine/sessions${path}`, {
      method,
      headers: { Cookie: cookie, 'Content-Type': 'application/json' },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    })
  }

  /** A session of the engineer's, with this tree written on it by hand. */
  async function sessionWith(
    root: BomNodeDraft,
    inDesign: string | undefined = designId,
  ): Promise<string> {
    const response = await request('POST', '', {
      description: 'More of the assembly',
      programId,
      designId: inDesign,
    })
    expect(response.status).toBe(201)
    const { data } = (await response.json()) as {
      data: { session: { id: string } }
    }
    const patched = await request('PATCH', `/${data.session.id}`, {
      artifacts: { bom: bomOf(root) },
      stage: 'materialization',
    })
    expect(patched.status).toBe(200)
    return data.session.id
  }

  const materialize = (sessionId: string) =>
    request('POST', `/${sessionId}/materialize`)

  async function materialized(
    sessionId: string,
  ): Promise<MaterializationResult> {
    const response = await materialize(sessionId)
    const body = (await response.json()) as {
      data?: { result: MaterializationResult }
      error?: unknown
    }
    expect(body.error).toBeUndefined()
    expect(response.status).toBe(200)
    return body.data!.result
  }

  /** …into a change order, whose branch it gives back beside the result. */
  async function materializedOnChangeOrder(sessionId: string) {
    const result = await materialized(sessionId)
    expect(result.ecoId).toBeDefined()
    return {
      changeOrderId: result.ecoId!,
      branchId: await branchOf(result.ecoId!),
      numbers: numbersOf(result),
    }
  }

  /** The number each created part was given, by its place in the tree. */
  function numbersOf(result: MaterializationResult): Record<string, string> {
    return Object.fromEntries(
      result.createdItems.map((item) => [item.tempId, item.itemNumber]),
    )
  }

  /** What a run that stopped after raising its change order left behind. */
  async function setJournal(
    sessionId: string,
    changeOrder: Awaited<ReturnType<typeof raiseChangeOrder>>,
    extra: Partial<MaterializationJournal> = {},
  ) {
    await testDb.db
      .update(designSessions)
      .set({
        materializationJournal: {
          status: 'failed',
          startedAt: new Date().toISOString(),
          ecoId: changeOrder.id,
          ecoNumber: changeOrder.itemNumber,
          ecoBranchId: changeOrder.branchId,
          ecoWorkflowStarted: true,
          items: {},
          relationships: [],
          ...extra,
        },
      })
      .where(eq(designSessions.id, sessionId))
  }

  async function isFinished(sessionId: string): Promise<boolean> {
    const session = await DesignSessionService.getById(sessionId)
    return session?.materializedDesignId != null
  }

  function expectRefused(response: Response) {
    expect(response.status).toBeGreaterThanOrEqual(400)
    expect(response.status).toBeLessThan(500)
  }

  // --- what is stored ----------------------------------------------------------

  const main = (inDesign = designId) => readMain(testDb.db, inDesign)

  /** The numbers a row lists, sorted, one entry per line. */
  async function childrenOf(itemId: string): Promise<Array<string>> {
    const rows = await testDb.db
      .select({ itemNumber: items.itemNumber })
      .from(itemRelationships)
      .innerJoin(items, eq(items.id, itemRelationships.targetId))
      .where(
        and(
          eq(itemRelationships.sourceId, itemId),
          eq(itemRelationships.relationshipType, 'BOM'),
        ),
      )
    return rows.map((row) => row.itemNumber).sort()
  }

  async function trackingOf(branchId: string, part: PersistedItem) {
    const [row] = await testDb.db
      .select()
      .from(branchItems)
      .where(
        and(
          eq(branchItems.branchId, branchId),
          eq(branchItems.itemMasterId, part.masterId),
        ),
      )
    return row
  }

  /** What the branch's own copy of a part lists: a row of its own, not main's. */
  async function childrenOnBranch(
    branchId: string,
    part: PersistedItem,
  ): Promise<Array<string>> {
    const tracking = await trackingOf(branchId, part)
    expect(tracking).toBeDefined()
    expect(tracking!.currentItemId).not.toBe(part.id)
    return childrenOf(tracking!.currentItemId!)
  }

  /** The current version of a part on main. */
  async function onMain(part: PersistedItem) {
    const rows = await testDb.db
      .select()
      .from(items)
      .where(and(eq(items.masterId, part.masterId), eq(items.isCurrent, true)))
    expect(rows).toHaveLength(1)
    return rows[0]!
  }

  async function changeOrdersOnDesign(): Promise<Array<string>> {
    const rows = await testDb.db
      .select({ id: changeOrderDesigns.changeOrderId })
      .from(changeOrderDesigns)
      .where(eq(changeOrderDesigns.designId, designId))
    return rows.map((row) => row.id)
  }

  /** How many parts carry this name in the design: one per creation. */
  async function partsNamed(name: string): Promise<number> {
    const rows = await testDb.db
      .select({ id: items.id })
      .from(items)
      .where(and(eq(items.designId, designId), eq(items.name, name)))
    return rows.length
  }

  // --- under change control -------------------------------------------------------

  describe('in a design under change control', () => {
    /** The released assembly and the draft one: both are main's. */
    const EITHER = ['asm', 'sub'] as const

    it.each(EITHER)(
      "writes the lines on the change order's working copy and leaves main as it was (%s)",
      async (which) => {
        const design = await releasedDesign()
        const assembly = design[which]
        const before = await main()

        const { changeOrderId, branchId, numbers } =
          await materializedOnChangeOrder(
            await sessionWith(
              existingPart('root', assembly.id, [
                { ...newPart('new'), quantity: 4, findNumber: 30 },
                existingPart('loose', design.loose.id),
              ]),
            ),
          )

        expect(rowChanges(before, await main())).toEqual([])
        expect(await childrenOnBranch(branchId, assembly)).toEqual(
          [num('LOOSE'), num('OLD'), numbers.new].sort(),
        )
        const copy = (await trackingOf(branchId, assembly))!
        const [line] = await testDb.db
          .select({
            quantity: itemRelationships.quantity,
            findNumber: itemRelationships.findNumber,
          })
          .from(itemRelationships)
          .innerJoin(items, eq(items.id, itemRelationships.targetId))
          .where(
            and(
              eq(itemRelationships.sourceId, copy.currentItemId!),
              eq(items.itemNumber, numbers.new!),
            ),
          )
        expect(Number(line?.quantity)).toBe(4)
        expect(line?.findNumber).toBe(30)

        // What merges and what reviewers see are the same set.
        const affected = await testDb.db
          .select({ id: changeOrderAffectedItems.id })
          .from(changeOrderAffectedItems)
          .where(
            and(
              eq(changeOrderAffectedItems.changeOrderId, changeOrderId),
              eq(
                changeOrderAffectedItems.affectedItemMasterId,
                assembly.masterId,
              ),
            ),
          )
        expect(affected).toHaveLength(1)
        // Nobody is editing it: the lock was the run's, and the run is over.
        expect(copy.checkedOutBy).toBeNull()
      },
    )

    it('does so for an assembly further down the tree, and for one in another', async () => {
      const { asm, sub } = await releasedDesign()
      const before = await main()

      const { branchId, numbers } = await materializedOnChangeOrder(
        await sessionWith(
          newPart('top', [
            existingPart('asm', asm.id, [
              newPart('under-asm'),
              existingPart('sub', sub.id, [newPart('under-sub')]),
            ]),
          ]),
        ),
      )

      expect(rowChanges(before, await main())).toEqual([])
      expect(await childrenOnBranch(branchId, asm)).toEqual(
        [num('OLD'), num('SUB'), numbers['under-asm']].sort(),
      )
      expect(await childrenOnBranch(branchId, sub)).toEqual(
        [num('OLD'), numbers['under-sub']].sort(),
      )
    })

    it('gathers the lines of an assembly named twice on one working copy', async () => {
      const { asm } = await releasedDesign()
      const before = await main()

      const { branchId, numbers } = await materializedOnChangeOrder(
        await sessionWith(
          newPart('top', [
            existingPart('first', asm.id, [newPart('one')]),
            newPart('middle', [
              existingPart('second', asm.id, [newPart('two')]),
            ]),
          ]),
        ),
      )

      expect(rowChanges(before, await main())).toEqual([])
      expect(await childrenOnBranch(branchId, asm)).toEqual(
        [num('OLD'), numbers.one, numbers.two].sort(),
      )
    })

    it.each(EITHER)(
      'publishes the lines when the change order is released (%s)',
      async (which) => {
        const design = await releasedDesign()
        const assembly = design[which]
        const { changeOrderId, numbers } = await materializedOnChangeOrder(
          await sessionWith(
            existingPart('root', assembly.id, [newPart('new')]),
          ),
        )

        await release(changeOrderId)

        const released = await onMain(assembly)
        expect(released.state).toBe('Released')
        expect(await childrenOf(released.id)).toEqual(
          [num('OLD'), numbers.new].sort(),
        )
        if (which === 'asm') {
          // Revision A is history: it lists what it always listed.
          expect(released.revision).toBe('B')
          expect(released.id).not.toBe(assembly.id)
          expect(await childrenOf(assembly.id)).toEqual([num('OLD')])
        }
      },
    )

    it('leaves main untouched when the change order is cancelled', async () => {
      const { asm, sub } = await releasedDesign()
      const before = await main()
      const { changeOrderId } = await materializedOnChangeOrder(
        await sessionWith(
          existingPart('asm', asm.id, [
            newPart('new'),
            existingPart('sub', sub.id, [newPart('other')]),
          ]),
        ),
      )

      await transition(changeOrderId, 'Cancelled')

      expect(rowChanges(before, await main())).toEqual([])
    })

    it('does not repeat a line the assembly already has', async () => {
      const { asm, old } = await releasedDesign()
      const before = await main()

      const { branchId, numbers } = await materializedOnChangeOrder(
        await sessionWith(
          existingPart('asm', asm.id, [
            existingPart('old', old.id),
            newPart('new'),
          ]),
        ),
      )

      expect(rowChanges(before, await main())).toEqual([])
      expect(await childrenOnBranch(branchId, asm)).toEqual(
        [num('OLD'), numbers.new].sort(),
      )
    })

    it('changes nothing on main when it only restates an assembly', async () => {
      const { asm, old } = await releasedDesign()
      const before = await main()

      await materializedOnChangeOrder(
        await sessionWith(
          newPart('top', [
            existingPart('asm', asm.id, [existingPart('old', old.id)]),
          ]),
        ),
      )

      expect(rowChanges(before, await main())).toEqual([])
    })

    it('lists an existing part under a new one without touching it', async () => {
      const { asm, loose } = await releasedDesign()
      const before = await main()

      const result = await materialized(
        await sessionWith(
          newPart('top', [
            existingPart('asm', asm.id),
            existingPart('loose', loose.id),
          ]),
        ),
      )

      expect(rowChanges(before, await main())).toEqual([])
      const top = result.createdItems.find((item) => item.tempId === 'top')!
      expect(await childrenOf(top.itemId)).toEqual([num('ASM'), num('LOOSE')])
    })

    it('never writes to a revision that has been superseded', async () => {
      // The session names the revision it read; the design has moved on.
      const { asm } = await releasedDesign()
      const change = await raiseChangeOrder()
      await ChangeOrderService.addAffectedItem(
        change.id,
        { affectedItemId: asm.id, changeAction: 'revise' },
        engineer.id,
      )
      await release(change.id)
      expect((await onMain(asm)).revision).toBe('B')
      const before = await main()

      const response = await materialize(
        await sessionWith(existingPart('asm', asm.id, [newPart('new')])),
      )

      expect(rowChanges(before, await main())).toEqual([])
      expect(response.status).toBeLessThan(500)
    })

    it("never writes to another change order's working copy", async () => {
      const { asm } = await releasedDesign()
      const theirs = await raiseChangeOrder(colleague)
      await ChangeOrderService.addAffectedItem(
        theirs.id,
        { affectedItemId: asm.id, changeAction: 'revise' },
        colleague.id,
      )
      const tracking = (await trackingOf(theirs.branchId, asm))!
      const before = await main()

      const response = await materialize(
        await sessionWith(
          existingPart('asm', tracking.currentItemId!, [newPart('new')]),
        ),
      )

      expect(await childrenOf(tracking.currentItemId!)).toEqual([num('OLD')])
      expect(await trackingOf(theirs.branchId, asm)).toEqual(tracking)
      expect(rowChanges(before, await main())).toEqual([])
      expect(response.status).toBeLessThan(500)
    })
  })

  // --- a library's assembly ---------------------------------------------------------

  it.each(['a new design', 'a design under change control'] as const)(
    "never writes to a library's released assembly (%s)",
    async (target) => {
      // The library is under change control of its own, and no change order of
      // this session reaches it.
      const library = await createDesign('L', 'Library')
      const screw = await draftPart('SCREW', [], library)
      const washer = await draftPart('WASHER', [], library)
      const kit = await draftPart('KIT', [screw], library)
      await setState(screw, 'Released')
      await setState(washer, 'Released')
      await setState(kit, 'Released')
      if (target === 'a design under change control') await releasedDesign()
      const before = await main(library)
      const root = newPart('top', [
        existingPart('kit', kit.id, [existingPart('washer', washer.id)]),
      ])

      const response = await materialize(
        target === 'a new design'
          ? await sessionInNewDesign(root)
          : await sessionWith(root),
      )

      expect(rowChanges(before, await main(library))).toEqual([])
      expect(response.status).toBeLessThan(500)
    },
  )

  async function sessionInNewDesign(root: BomNodeDraft): Promise<string> {
    const sessionId = await sessionWith(root)
    await testDb.db
      .update(designSessions)
      .set({ designId: null })
      .where(eq(designSessions.id, sessionId))
    return sessionId
  }

  // --- an assembly that cannot be checked out ------------------------------------------

  describe('an assembly that cannot be checked out', () => {
    it.each(['asm', 'sub'] as const)(
      'stops the run while somebody else holds it, and lets it finish afterwards (%s)',
      async (which) => {
        const design = await releasedDesign()
        const assembly = design[which]
        const sessionId = await sessionWith(
          existingPart('root', assembly.id, [newPart('new')]),
        )
        const changeOrder = await raiseChangeOrder()
        await setJournal(sessionId, changeOrder)
        await checkOut(assembly, changeOrder.branchId, colleague)
        const held = (await trackingOf(changeOrder.branchId, assembly))!
        const before = await main()

        const refused = await materialize(sessionId)

        expect(rowChanges(before, await main())).toEqual([])
        expect(await trackingOf(changeOrder.branchId, assembly)).toEqual(held)
        expect(await childrenOf(held.currentItemId!)).toEqual([num('OLD')])
        expect(await isFinished(sessionId)).toBe(false)
        expectRefused(refused)

        await CheckoutService.checkin(
          assembly.masterId,
          changeOrder.branchId,
          colleague.id,
        )
        const { changeOrderId, branchId, numbers } =
          await materializedOnChangeOrder(sessionId)

        expect(rowChanges(before, await main())).toEqual([])
        expect(changeOrderId).toBe(changeOrder.id)
        expect(await changeOrdersOnDesign()).toEqual([changeOrder.id])
        expect(await partsNamed('New new')).toBe(1)
        expect(await childrenOnBranch(branchId, assembly)).toEqual(
          [num('OLD'), numbers.new].sort(),
        )
      },
    )

    it('stops the run while its change order is in review, and lets it finish afterwards', async () => {
      // Nothing new in the tree, so the assembly's line is all there is to do.
      const { asm, loose } = await releasedDesign()
      const sessionId = await sessionWith(
        existingPart('asm', asm.id, [existingPart('loose', loose.id)]),
      )
      const changeOrder = await raiseChangeOrder()
      await setJournal(sessionId, changeOrder)
      await transition(changeOrder.id, 'InReview')
      const before = await main()

      const refused = await materialize(sessionId)

      expect(rowChanges(before, await main())).toEqual([])
      expect(await trackingOf(changeOrder.branchId, asm)).toBeUndefined()
      expect(await isFinished(sessionId)).toBe(false)
      expectRefused(refused)

      await transition(changeOrder.id, 'Draft')
      const { branchId } = await materializedOnChangeOrder(sessionId)

      expect(rowChanges(before, await main())).toEqual([])
      expect(await childrenOnBranch(branchId, asm)).toEqual([
        num('LOOSE'),
        num('OLD'),
      ])
    })

    it('stops the run under a retired one', async () => {
      const { asm } = await releasedDesign()
      await setState(asm, 'Obsolete')
      const before = await main()
      const sessionId = await sessionWith(
        existingPart('asm', asm.id, [newPart('new')]),
      )

      const refused = await materialize(sessionId)

      expect(rowChanges(before, await main())).toEqual([])
      expect(await isFinished(sessionId)).toBe(false)
      expectRefused(refused)
    })

    it('leaves an assembly its user already holds checked out', async () => {
      const { asm } = await releasedDesign()
      const sessionId = await sessionWith(
        existingPart('asm', asm.id, [newPart('new')]),
      )
      const changeOrder = await raiseChangeOrder()
      await setJournal(sessionId, changeOrder)
      await checkOut(asm, changeOrder.branchId, engineer)
      const before = await main()

      const { branchId, numbers } = await materializedOnChangeOrder(sessionId)

      expect(rowChanges(before, await main())).toEqual([])
      expect(await childrenOnBranch(branchId, asm)).toEqual(
        [num('OLD'), numbers.new].sort(),
      )
      expect((await trackingOf(branchId, asm))?.checkedOutBy).toBe(engineer.id)
    })
  })

  // --- before anything is released ------------------------------------------------------

  describe('in a design that has released nothing', () => {
    let old: PersistedItem
    let asm: PersistedItem
    let mainBranchId: string

    beforeEach(async () => {
      old = await draftPart('OLD')
      asm = await draftPart('ASM', [old])
      mainBranchId = (await BranchService.getMainBranch(designId))!.id
    })

    it('writes the lines on main, with no change order', async () => {
      const result = await materialized(
        await sessionWith(
          existingPart('asm', asm.id, [
            existingPart('old', old.id),
            newPart('new'),
          ]),
        ),
      )

      expect(result.mode).toBe('add_to_design')
      expect(await changeOrdersOnDesign()).toEqual([])
      expect((await onMain(asm)).id).toBe(asm.id)
      expect(await childrenOf(asm.id)).toEqual(
        [num('OLD'), numbersOf(result).new].sort(),
      )
    })

    it('stops the run while somebody else holds the assembly, and lets it finish afterwards', async () => {
      await checkOut(asm, mainBranchId, colleague)
      const held = await trackingOf(mainBranchId, asm)
      const sessionId = await sessionWith(
        existingPart('asm', asm.id, [newPart('new')]),
      )

      const refused = await materialize(sessionId)

      expect(await childrenOf(asm.id)).toEqual([num('OLD')])
      expect(await trackingOf(mainBranchId, asm)).toEqual(held)
      expect(await isFinished(sessionId)).toBe(false)
      expectRefused(refused)

      await CheckoutService.cancelCheckout(
        asm.masterId,
        mainBranchId,
        colleague.id,
      )
      const result = await materialized(sessionId)

      expect(await partsNamed('New new')).toBe(1)
      expect(await childrenOf(asm.id)).toEqual(
        [num('OLD'), numbersOf(result).new].sort(),
      )
    })

    it('leaves an assembly its user already holds checked out', async () => {
      await checkOut(asm, mainBranchId, engineer)

      const result = await materialized(
        await sessionWith(existingPart('asm', asm.id, [newPart('new')])),
      )

      expect(await childrenOf(asm.id)).toEqual(
        [num('OLD'), numbersOf(result).new].sort(),
      )
      expect((await trackingOf(mainBranchId, asm))?.checkedOutBy).toBe(
        engineer.id,
      )
    })
  })

  // --- after a run that failed --------------------------------------------------------------

  describe('after a run that failed', () => {
    it("does not write to main's assembly because the earlier run recorded it", async () => {
      const { asm } = await releasedDesign()
      const sessionId = await sessionWith(
        existingPart('asm', asm.id, [newPart('new')]),
      )
      const changeOrder = await raiseChangeOrder()
      await setJournal(sessionId, changeOrder, {
        items: {
          asm: {
            itemId: asm.id,
            itemNumber: num('ASM'),
            itemType: 'Part',
            name: 'ASM',
          },
        },
      })
      const before = await main()

      const { branchId, numbers } = await materializedOnChangeOrder(sessionId)

      expect(rowChanges(before, await main())).toEqual([])
      expect(await changeOrdersOnDesign()).toEqual([changeOrder.id])
      expect(await childrenOnBranch(branchId, asm)).toEqual(
        [num('OLD'), numbers.new].sort(),
      )
    })

    it.each([
      ['recorded', false],
      ['not recorded', true],
    ])(
      'adds nothing twice when the lines had landed and were %s',
      async (_, forgetLines) => {
        const { asm, sub } = await releasedDesign()
        const before = await main()
        const sessionId = await sessionWith(
          existingPart('asm', asm.id, [
            newPart('new'),
            existingPart('sub', sub.id, [newPart('other')]),
          ]),
        )
        // Attaching the files is what follows the last line.
        vi.spyOn(
          DesignSessionFileService,
          'attachToItems',
        ).mockRejectedValueOnce(new Error('stopped by the test'))
        expect((await materialize(sessionId)).status).toBe(500)
        const [changeOrderId] = await changeOrdersOnDesign()
        const firstBranch = await branchOf(changeOrderId!)
        const copies = [
          (await trackingOf(firstBranch, asm))?.currentItemId,
          (await trackingOf(firstBranch, sub))?.currentItemId,
        ]
        expect(rowChanges(before, await main())).toEqual([])
        // A run that ended, however it ended, is not editing anything.
        for (const assembly of [asm, sub]) {
          expect(
            (await trackingOf(firstBranch, assembly))?.checkedOutBy,
          ).toBeNull()
        }
        if (forgetLines) {
          const { materializationJournal: journal } =
            (await DesignSessionService.getById(sessionId))!
          await DesignSessionService.saveMaterializationJournal(sessionId, {
            ...journal!,
            relationships: [],
          })
        }

        const { branchId, numbers } = await materializedOnChangeOrder(sessionId)

        expect(rowChanges(before, await main())).toEqual([])
        expect(await changeOrdersOnDesign()).toEqual([changeOrderId])
        expect([
          (await trackingOf(branchId, asm))?.currentItemId,
          (await trackingOf(branchId, sub))?.currentItemId,
        ]).toEqual(copies)
        expect(await partsNamed('New new')).toBe(1)
        expect(await partsNamed('New other')).toBe(1)
        expect(await childrenOnBranch(branchId, asm)).toEqual(
          [num('OLD'), num('SUB'), numbers.new].sort(),
        )
        expect(await childrenOnBranch(branchId, sub)).toEqual(
          [num('OLD'), numbers.other].sort(),
        )
      },
    )
  })
})
