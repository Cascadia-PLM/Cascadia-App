// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Cascadia PLM LLC

/**
 * Part import — BOM lines under parts that already exist
 *
 * A sheet may hang its lines under an assembly the design already holds. That
 * line is an edit of the assembly, so it answers to the same rules a hand edit
 * does. Invariants:
 *
 *   - an import onto a change order leaves every row and line of main exactly
 *     as it was, until the change order is released; cancelled, it leaves main
 *     untouched for good
 *   - the line is on the change order's own working copy of the parent, the
 *     parent is on the change order, and the released revision carries it
 *   - an item number means what the branch sees: its own working copy or
 *     addition, else main's current version — never another branch's draft, and
 *     never an item this branch deleted
 *   - a parent that may not be edited fails its line by name, with a reason,
 *     and costs the rest of the sheet nothing
 *   - a lock the import took is given back; one its user held is still held
 *   - restating what is already there adds nothing: a number the branch or
 *     main shows is given to no second item, and a line that names it means
 *     the item that has it
 *   - without the right to update parts, only parts the sheet itself creates
 *     get lines
 *   - an administrator's bypass opens a protected main, and nobody's lock
 *
 * The import runs on the jobs worker, so these call `ImportService` the way
 * the worker's handler does; the route's own gates are in
 * `server/routes/import.permissions.test.ts`.
 *
 * Run: npx vitest run cascadia-api/src/import/ImportService.branch-parents.test.ts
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
import { and, asc, eq, inArray } from 'drizzle-orm'
import {
  importDocumentsRequestSchema,
  importPartsWithBomRequestSchema,
} from '@cascadia/commons/import'
import { ImportService } from './ImportService'
import type {
  BaseItem,
  PersistedItem,
} from '@cascadia/commons/items/types/base'
import type { TestUser } from '@/__tests__/fixtures/users'
import { TestDatabase } from '@/__tests__/helpers/db'
import {
  assignRoleToUser,
  createCustomTestRole,
  insertTestRole,
  insertTestUser,
  insertTestUserWithRole,
} from '@/__tests__/fixtures/users'
import {
  overrideItemTypeConfig,
  seedStandardPartLifecycle,
} from '@/__tests__/fixtures/lifecycles'
import { AlreadyExistsError } from '@/errors'
import { ChangeOrderService } from '@/items/services/ChangeOrderService'
import { ItemService } from '@/items/services/ItemService'
import { BranchService } from '@/services/BranchService'
import { CheckoutService } from '@/services/CheckoutService'
import { DesignService } from '@/services/DesignService'
import { RevisionService } from '@/services/RevisionService'
import {
  branchItems,
  changeOrderAffectedItems,
  commits,
  itemRelationships,
  items,
  parts,
  programMembers,
  programs,
} from '@/db/schema'
import { lifecycleDefinitions } from '@/db/schema/lifecycles'
import { takeFirst } from '@/db/take-first'

// Import to register item types
import '@/items/registerItemTypes.server'

// Unique to this file, so a concurrently running suite that seeds its own
// change-order workflow cannot replace this one.
const WORKFLOW_ID = '00000000-0000-4000-8000-0000000007f1'

const workflowDefinition = {
  states: [
    { id: 'Draft', name: 'Draft', isInitial: true, isFinal: false },
    { id: 'InReview', name: 'In review', isInitial: false, isFinal: false },
    {
      id: 'Approved',
      name: 'Approved',
      isInitial: false,
      isFinal: true,
      finalKind: 'release',
    },
    {
      id: 'Cancelled',
      name: 'Cancelled',
      isInitial: false,
      isFinal: true,
      finalKind: 'cancel',
    },
  ],
  transitions: [
    { id: 't1', name: 'Submit', fromStateId: 'Draft', toStateId: 'InReview' },
    {
      id: 't2',
      name: 'Approve',
      fromStateId: 'InReview',
      toStateId: 'Approved',
    },
    { id: 't3', name: 'Cancel', fromStateId: 'Draft', toStateId: 'Cancelled' },
  ],
  applicableItemTypes: ['ChangeOrder'],
}

type Line = typeof itemRelationships.$inferSelect

describe('part import — lines under existing parts', () => {
  const testDb = new TestDatabase()

  /** Runs every import: may create and edit parts, administers nothing. */
  let author: TestUser
  let colleague: TestUser
  let designId: string
  let mainBranchId: string
  let programId: string
  let prefix: string
  let sequence = 0

  beforeAll(async () => {
    await testDb.setup()
    await seedStandardPartLifecycle(testDb.db)
    await testDb.db
      .insert(lifecycleDefinitions)
      .values({
        id: WORKFLOW_ID,
        name: 'Test ECO Workflow - ImportBranchParents',
        version: 1,
        workflowType: 'strict',
        definition: workflowDefinition,
        isActive: true,
        lifecycleType: 'Driving',
      })
      .onConflictDoNothing()
  })

  afterAll(async () => {
    await testDb.teardown()
  })

  beforeEach(async () => {
    await testDb.beginTransaction()
    // In the test's own transaction: the row is shared with every other suite,
    // and suites that commit to it and put it back undo each other
    await overrideItemTypeConfig(testDb.db, 'ChangeOrder', {
      lifecycleDefinitionId: WORKFLOW_ID,
      lifecyclesByChangeType: { ECO: WORKFLOW_ID },
    })
    prefix = `IBP${Date.now().toString(36)}${sequence++}`.toUpperCase()

    const { user, role } = await insertTestUserWithRole(testDb.db, 'Power User')
    author = user
    colleague = await insertTestUser(testDb.db)
    await assignRoleToUser(testDb.db, colleague.id, role.id)

    const program = takeFirst(
      await testDb.db
        .insert(programs)
        .values({
          name: 'Branch Parents Program',
          code: `${prefix}-P`,
          createdBy: author.id,
        })
        .returning(),
    )
    programId = program.id
    await testDb.db.insert(programMembers).values(
      [author, colleague].map((member) => ({
        programId: program.id,
        userId: member.id,
        role: 'engineer',
      })),
    )

    const design = await DesignService.create(
      {
        programId: program.id,
        name: 'Branch Parents Design',
        code: `${prefix}-D`,
        designType: 'Engineering',
      },
      author.id,
    )
    designId = design.id
    mainBranchId = (await BranchService.getMainBranch(designId))!.id
  })

  afterEach(async () => {
    await testDb.rollback()
  })

  // --- fixtures ------------------------------------------------------------

  const num = (name: string) => `${prefix}-${name}`

  /** A draft part on main, as it is while the design has released nothing. */
  async function draftPart(name: string): Promise<PersistedItem> {
    const part = await ItemService.create<BaseItem>(
      'Part',
      {
        itemType: 'Part',
        name,
        itemNumber: num(name),
        revision: '-',
        designId,
      },
      author.id,
    )
    return part as PersistedItem
  }

  async function setState(item: PersistedItem, state: string, revision = 'A') {
    await testDb.db
      .update(items)
      .set({ state, revision })
      .where(eq(items.id, item.id))
  }

  /**
   * A design under change control: a released assembly that lists one released
   * part, a draft assembly that lists the same one, and two released parts
   * nothing lists yet.
   */
  async function releasedDesign() {
    const asm = await draftPart('ASM')
    const sub = await draftPart('SUB')
    const old = await draftPart('OLD')
    const loose = await draftPart('LOOSE')
    const spare = await draftPart('SPARE')
    for (const parent of [asm, sub]) {
      await ItemService.addRelationship(parent.id, old.id, 'BOM', author.id, {
        quantity: '1',
      })
    }
    for (const part of [asm, old, loose, spare]) {
      await setState(part, 'Released')
    }
    return { asm, sub, old, loose, spare }
  }

  async function raiseChangeOrder(
    owner = author,
  ): Promise<{ id: string; branchId: string }> {
    const changeOrder = await ChangeOrderService.create(
      {
        itemType: 'ChangeOrder',
        name: 'Import change',
        changeType: 'ECO',
        priority: 'medium',
        reasonForChange: 'Import',
      },
      [designId],
      owner.id,
    )
    const [link] = await ChangeOrderService.getChangeOrderDesigns(
      changeOrder.id!,
    )
    return { id: changeOrder.id!, branchId: link!.branchId! }
  }

  async function transition(changeOrderId: string, toStateId: string) {
    const { result } = await ChangeOrderService.executeWorkflowTransition(
      changeOrderId,
      toStateId,
      author.id,
    )
    expect(result.success).toBe(true)
  }

  async function release(changeOrderId: string) {
    await transition(changeOrderId, 'InReview')
    await transition(changeOrderId, 'Approved')
  }

  /** The request exactly as the route would have parsed it, defaults applied. */
  function importParts(
    body: {
      rows: Array<string>
      lines?: Array<[parent: string, child: string, quantity?: number]>
      branchId?: string
      bypassBranchProtection?: boolean
      importAsReleased?: boolean
      revision?: string
    },
    options?: Parameters<typeof ImportService.importParts>[2],
  ) {
    const { rows, lines = [], revision, ...rest } = body
    return ImportService.importParts(
      importPartsWithBomRequestSchema.parse({
        designId,
        ...rest,
        rows: rows.map((name) => ({
          name,
          itemNumber: num(name),
          partType: 'Manufacture',
          ...(revision && { revision }),
        })),
        bomRelationships: lines.map(([parent, child, quantity = 1]) => ({
          parentItemNumber: num(parent),
          childItemNumber: num(child),
          quantity,
        })),
      }),
      author.id,
      options,
    )
  }

  // --- what is stored ------------------------------------------------------

  async function rowOf(id: string) {
    const [row] = await testDb.db.select().from(items).where(eq(items.id, id))
    return row!
  }

  function linesOf(itemId: string): Promise<Array<Line>> {
    return testDb.db
      .select()
      .from(itemRelationships)
      .where(eq(itemRelationships.sourceId, itemId))
      .orderBy(asc(itemRelationships.id))
  }

  /** The item numbers a row lists, sorted, one entry per line. */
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

  async function trackingOf(branchId: string, masterId: string) {
    const [row] = await testDb.db
      .select()
      .from(branchItems)
      .where(
        and(
          eq(branchItems.branchId, branchId),
          eq(branchItems.itemMasterId, masterId),
        ),
      )
    return row
  }

  function affectedRowsOf(changeOrderId: string, masterId: string) {
    return testDb.db
      .select()
      .from(changeOrderAffectedItems)
      .where(
        and(
          eq(changeOrderAffectedItems.changeOrderId, changeOrderId),
          eq(changeOrderAffectedItems.affectedItemMasterId, masterId),
        ),
      )
  }

  /**
   * Everything main holds: every version of the design's items that no branch
   * is still drafting, their part data and lines, main's tracking rows and
   * main's history. Compared whole, so a write to any column of any of them
   * shows.
   */
  async function readMain() {
    const rows = (
      await testDb.db
        .select()
        .from(items)
        .where(eq(items.designId, designId))
        .orderBy(asc(items.id))
    ).filter(
      // A draft on main is a working revision too; a branch's names its branch.
      (row) =>
        row.revision === RevisionService.getUnreleasedRevision() ||
        !RevisionService.isWorkingRevision(row.revision),
    )
    const ids = rows.map((row) => row.id)
    expect(ids.length).toBeGreaterThan(0)
    return {
      items: rows,
      parts: await testDb.db
        .select()
        .from(parts)
        .where(inArray(parts.itemId, ids))
        .orderBy(asc(parts.itemId)),
      lines: await testDb.db
        .select()
        .from(itemRelationships)
        .where(inArray(itemRelationships.sourceId, ids))
        .orderBy(asc(itemRelationships.id)),
      tracking: await testDb.db
        .select()
        .from(branchItems)
        .where(eq(branchItems.branchId, mainBranchId))
        .orderBy(asc(branchItems.itemMasterId)),
      commits: await testDb.db
        .select({ id: commits.id })
        .from(commits)
        .where(eq(commits.branchId, mainBranchId))
        .orderBy(asc(commits.id)),
    }
  }

  /** The branch's own copy of an item: a row of its own, not main's. */
  async function workingCopyOf(branchId: string, original: PersistedItem) {
    const tracking = await trackingOf(branchId, original.masterId)
    expect(tracking).toBeDefined()
    expect(tracking!.currentItemId).not.toBe(original.id)
    return rowOf(tracking!.currentItemId!)
  }

  /** The current version of a master on main. */
  async function onMain(masterId: string) {
    const rows = await testDb.db
      .select()
      .from(items)
      .where(and(eq(items.masterId, masterId), eq(items.isCurrent, true)))
    expect(rows).toHaveLength(1)
    return rows[0]!
  }

  // --- a parent the change order may edit ----------------------------------

  describe('onto a change order', () => {
    it("writes a released parent's line on the change order's working copy and leaves main as it was", async () => {
      const { asm } = await releasedDesign()
      const co = await raiseChangeOrder()
      const before = await readMain()

      const result = await importParts({
        branchId: co.branchId,
        rows: ['NEW'],
        lines: [
          ['ASM', 'NEW', 4],
          ['ASM', 'LOOSE', 2],
        ],
      })

      expect(result.failedRelationships).toEqual([])
      expect(result.relationshipsCreated).toBe(2)
      expect(await readMain()).toEqual(before)

      const copy = await workingCopyOf(co.branchId, asm)
      expect(await childrenOf(copy.id)).toEqual(
        [num('LOOSE'), num('NEW'), num('OLD')].sort(),
      )
      // What merges and what reviewers see are the same set.
      expect(await affectedRowsOf(co.id, asm.masterId)).toHaveLength(1)
    })

    it('publishes the line in the new revision when the change order is released', async () => {
      const { asm } = await releasedDesign()
      const co = await raiseChangeOrder()
      await importParts({
        branchId: co.branchId,
        rows: ['NEW'],
        lines: [['ASM', 'NEW', 4]],
      })

      await release(co.id)

      const released = await onMain(asm.masterId)
      expect(released.id).not.toBe(asm.id)
      expect(released.revision).toBe('B')
      expect(await childrenOf(released.id)).toEqual(
        [num('NEW'), num('OLD')].sort(),
      )
      // Revision A is history: it lists what it always listed.
      expect(await childrenOf(asm.id)).toEqual([num('OLD')])
    })

    it('leaves main untouched when the change order is cancelled', async () => {
      await releasedDesign()
      const co = await raiseChangeOrder()
      const before = await readMain()
      await importParts({
        branchId: co.branchId,
        rows: ['NEW'],
        lines: [
          ['ASM', 'NEW'],
          ['SUB', 'NEW'],
        ],
      })

      await transition(co.id, 'Cancelled')

      expect(await readMain()).toEqual(before)
    })

    it("writes a draft parent's line on a working copy too, and releases it", async () => {
      // A draft is under change control here as well: the design has released
      // items, so main is protected. A checkout alone does not copy a draft,
      // it only tracks the row main still shows.
      const { sub } = await releasedDesign()
      const co = await raiseChangeOrder()
      const before = await readMain()

      const result = await importParts({
        branchId: co.branchId,
        rows: ['NEW'],
        lines: [['SUB', 'NEW', 3]],
      })

      expect(result.relationshipsCreated).toBe(1)
      expect(await readMain()).toEqual(before)
      const copy = await workingCopyOf(co.branchId, sub)
      expect(await childrenOf(copy.id)).toEqual([num('NEW'), num('OLD')].sort())
      expect(await affectedRowsOf(co.id, sub.masterId)).toHaveLength(1)

      await release(co.id)
      const released = await onMain(sub.masterId)
      expect(await childrenOf(released.id)).toEqual(
        [num('NEW'), num('OLD')].sort(),
      )
    })

    it('uses the working copy the change order already has', async () => {
      const { asm } = await releasedDesign()
      const co = await raiseChangeOrder()
      await ChangeOrderService.addAffectedItem(
        co.id,
        { affectedItemId: asm.id, changeAction: 'revise' },
        author.id,
      )
      const existing = await workingCopyOf(co.branchId, asm)
      const before = await readMain()

      const result = await importParts({
        branchId: co.branchId,
        rows: ['NEW'],
        lines: [['ASM', 'NEW']],
      })

      expect(result.relationshipsCreated).toBe(1)
      expect(await readMain()).toEqual(before)
      const copy = await workingCopyOf(co.branchId, asm)
      expect(copy.id).toBe(existing.id)
      expect(await childrenOf(copy.id)).toEqual([num('NEW'), num('OLD')].sort())
      expect(await affectedRowsOf(co.id, asm.masterId)).toHaveLength(1)
    })

    it('leaves the working copy another change order has of the same parent alone', async () => {
      const { asm } = await releasedDesign()
      const other = await raiseChangeOrder(colleague)
      await ChangeOrderService.addAffectedItem(
        other.id,
        { affectedItemId: asm.id, changeAction: 'revise' },
        colleague.id,
      )
      const theirs = await workingCopyOf(other.branchId, asm)
      const theirLines = await linesOf(theirs.id)
      const co = await raiseChangeOrder()
      const before = await readMain()

      await importParts({
        branchId: co.branchId,
        rows: ['NEW'],
        lines: [['ASM', 'NEW']],
      })

      expect(await readMain()).toEqual(before)
      expect(await rowOf(theirs.id)).toEqual(theirs)
      expect(await linesOf(theirs.id)).toEqual(theirLines)
      const ours = await workingCopyOf(co.branchId, asm)
      expect(ours.id).not.toBe(theirs.id)
      expect(await childrenOf(ours.id)).toEqual([num('NEW'), num('OLD')].sort())
    })
  })

  // --- locks ---------------------------------------------------------------

  describe('locks', () => {
    it('gives back the lock it took on a parent', async () => {
      const { asm, sub } = await releasedDesign()
      const co = await raiseChangeOrder()

      const result = await importParts({
        branchId: co.branchId,
        rows: ['NEW'],
        lines: [
          ['ASM', 'NEW'],
          ['SUB', 'NEW'],
        ],
      })

      expect(result.relationshipsCreated).toBe(2)
      for (const parent of [asm, sub]) {
        await workingCopyOf(co.branchId, parent)
        const tracking = await trackingOf(co.branchId, parent.masterId)
        expect(tracking!.checkedOutBy).toBeNull()
      }
    })

    it.each(['ASM', 'SUB'] as const)(
      'writes under a parent its user has checked out, and leaves it checked out (%s)',
      async (name) => {
        const design = await releasedDesign()
        const parent = name === 'ASM' ? design.asm : design.sub
        const co = await raiseChangeOrder()
        // The checkout route's two steps: a copy for a released item, then
        // the lock. A draft gets the lock on main's shared row.
        await CheckoutService.ensureRevisionWorkingCopy(
          await rowOf(parent.id),
          co.branchId,
          author.id,
        )
        await CheckoutService.checkout(
          { itemMasterId: parent.masterId, branchId: co.branchId },
          author.id,
        )
        const before = await readMain()

        const result = await importParts({
          branchId: co.branchId,
          rows: ['NEW'],
          lines: [[name, 'NEW']],
        })

        expect(result.relationshipsCreated).toBe(1)
        expect(await readMain()).toEqual(before)
        const copy = await workingCopyOf(co.branchId, parent)
        expect(await childrenOf(copy.id)).toEqual(
          [num('NEW'), num('OLD')].sort(),
        )
        const tracking = await trackingOf(co.branchId, parent.masterId)
        expect(tracking!.checkedOutBy).toBe(author.id)
      },
    )

    it('leaves no lock behind when the run is stopped between lines', async () => {
      const { asm, sub } = await releasedDesign()
      const co = await raiseChangeOrder()
      const controller = new AbortController()

      const run = importParts(
        {
          branchId: co.branchId,
          rows: ['NEW'],
          lines: [
            ['ASM', 'NEW'],
            ['SUB', 'NEW'],
            ['ASM', 'LOOSE'],
          ],
        },
        {
          signal: controller.signal,
          // One row, then the first line: stopped with two lines to go.
          onProgress: ({ done }) => {
            if (done === 2) controller.abort(new Error('stopped by the test'))
            return Promise.resolve()
          },
        },
      )

      await expect(run).rejects.toThrow('stopped by the test')
      for (const parent of [asm, sub]) {
        const tracking = await trackingOf(co.branchId, parent.masterId)
        expect(tracking?.checkedOutBy ?? null).toBeNull()
      }
    })
  })

  // --- a parent it may not edit --------------------------------------------

  describe('a parent that cannot be edited', () => {
    /** The line is reported by both numbers, with something to act on. */
    function expectNamed(
      failure: {
        parentItemNumber: string
        childItemNumber: string
        error: string
      },
      parent: string,
      child: string,
    ) {
      expect(failure.parentItemNumber).toBe(num(parent))
      expect(failure.childItemNumber).toBe(num(child))
      expect(failure.error.trim()).not.toBe('')
      // An item id means nothing to somebody reading their spreadsheet.
      expect(failure.error).not.toMatch(/[0-9a-f]{8}-[0-9a-f]{4}-/)
    }

    it.each(['ASM', 'SUB'] as const)(
      'fails the line under a parent somebody else has checked out, and writes the others (%s)',
      async (name) => {
        const design = await releasedDesign()
        const [held, free] =
          name === 'ASM' ? [design.asm, design.sub] : [design.sub, design.asm]
        const other = name === 'ASM' ? 'SUB' : 'ASM'
        const co = await raiseChangeOrder()
        await CheckoutService.ensureRevisionWorkingCopy(
          await rowOf(held.id),
          co.branchId,
          colleague.id,
        )
        await CheckoutService.checkout(
          { itemMasterId: held.masterId, branchId: co.branchId },
          colleague.id,
        )
        const heldTracking = await trackingOf(co.branchId, held.masterId)
        const before = await readMain()

        const result = await importParts({
          branchId: co.branchId,
          rows: ['NEW'],
          lines: [
            [name, 'NEW'],
            [other, 'NEW'],
          ],
        })

        expect(await readMain()).toEqual(before)
        expect(result.successCount).toBe(1)
        expect(result.relationshipsCreated).toBe(1)
        expect(result.relationshipsFailed).toBe(1)
        expect(result.failedRelationships).toHaveLength(1)
        expectNamed(result.failedRelationships[0]!, name, 'NEW')

        // The holder's checkout and content are as they left them.
        expect(await trackingOf(co.branchId, held.masterId)).toEqual(
          heldTracking,
        )
        expect(await childrenOf(heldTracking!.currentItemId!)).toEqual([
          num('OLD'),
        ])
        const written = await workingCopyOf(co.branchId, free)
        expect(await childrenOf(written.id)).toContain(num('NEW'))
      },
    )

    it('fails the line under a retired parent, and writes the others', async () => {
      const { spare } = await releasedDesign()
      await setState(spare, 'Obsolete')
      const co = await raiseChangeOrder()
      const before = await readMain()

      const result = await importParts({
        branchId: co.branchId,
        rows: ['NEW', 'NEW2'],
        lines: [
          ['SPARE', 'NEW'],
          ['NEW', 'NEW2'],
        ],
      })

      expect(await readMain()).toEqual(before)
      expect(result.relationshipsCreated).toBe(1)
      expect(result.failedRelationships).toHaveLength(1)
      expectNamed(result.failedRelationships[0]!, 'SPARE', 'NEW')
    })

    it.each([
      ['has been submitted', 'InReview'],
      ['has been cancelled', 'Cancelled'],
    ])(
      'fails every line, by name, when the change order %s',
      async (_, state) => {
        const { asm } = await releasedDesign()
        const co = await raiseChangeOrder()
        await transition(co.id, state)
        const before = await readMain()

        const result = await importParts({
          branchId: co.branchId,
          rows: ['NEW'],
          lines: [
            ['ASM', 'NEW'],
            ['ASM', 'LOOSE'],
          ],
        })

        expect(await readMain()).toEqual(before)
        expect(await trackingOf(co.branchId, asm.masterId)).toBeUndefined()
        expect(result.successCount).toBe(0)
        expect(result.relationshipsCreated).toBe(0)
        // The sheet asked for two lines and got neither; it has to say so.
        expect(result.relationshipsFailed).toBe(2)
        expect(result.failedRelationships).toHaveLength(2)
        expectNamed(result.failedRelationships[0]!, 'ASM', 'NEW')
        expectNamed(result.failedRelationships[1]!, 'ASM', 'LOOSE')
      },
    )
  })

  // --- what an item number means on a branch -------------------------------

  describe('what an item number resolves to', () => {
    it("does not find a parent that only another change order's branch holds", async () => {
      await releasedDesign()
      const other = await raiseChangeOrder(colleague)
      const draft = (
        await importParts({ branchId: other.branchId, rows: ['THEIRS'] })
      ).createdItems[0]!
      const co = await raiseChangeOrder()

      const result = await importParts({
        branchId: co.branchId,
        rows: ['NEW'],
        lines: [['THEIRS', 'NEW']],
      })

      expect(await linesOf(draft.itemId)).toEqual([])
      expect(result.relationshipsCreated).toBe(0)
      expect(result.failedRelationships).toHaveLength(1)
      expect(result.failedRelationships[0]?.parentItemNumber).toBe(
        num('THEIRS'),
      )
    })

    it("does not find a child that only another change order's branch holds", async () => {
      await releasedDesign()
      const other = await raiseChangeOrder(colleague)
      await importParts({ branchId: other.branchId, rows: ['THEIRS'] })
      const co = await raiseChangeOrder()

      const result = await importParts({
        branchId: co.branchId,
        rows: ['NEW'],
        lines: [['NEW', 'THEIRS']],
      })

      expect(await linesOf(result.createdItems[0]!.itemId)).toEqual([])
      expect(result.relationshipsCreated).toBe(0)
      expect(result.failedRelationships).toHaveLength(1)
      expect(result.failedRelationships[0]?.childItemNumber).toBe(num('THEIRS'))
    })

    it('finds the draft of its own branch when two change orders use one number', async () => {
      await releasedDesign()
      const first = await raiseChangeOrder()
      const second = await raiseChangeOrder(colleague)

      for (const [co, row] of [
        [first, 'ROW1'],
        [second, 'ROW2'],
      ] as const) {
        await importParts({ branchId: co.branchId, rows: ['TWICE'] })
        await importParts({
          branchId: co.branchId,
          rows: [row],
          lines: [['TWICE', row]],
        })
      }
      // And again, now that both drafts exist.
      for (const [co, row] of [
        [first, 'ROW3'],
        [second, 'ROW4'],
      ] as const) {
        await importParts({
          branchId: co.branchId,
          rows: [row],
          lines: [['TWICE', row]],
        })
      }

      const drafts = await testDb.db
        .select({ id: items.id, branchId: branchItems.branchId })
        .from(items)
        .innerJoin(branchItems, eq(branchItems.currentItemId, items.id))
        .where(
          and(eq(items.designId, designId), eq(items.itemNumber, num('TWICE'))),
        )
      const draftOn = (branchId: string) =>
        drafts.find((draft) => draft.branchId === branchId)!.id
      expect(await childrenOf(draftOn(first.branchId))).toEqual([
        num('ROW1'),
        num('ROW3'),
      ])
      expect(await childrenOf(draftOn(second.branchId))).toEqual([
        num('ROW2'),
        num('ROW4'),
      ])
    })

    it('finds parts an earlier import added to the same change order, as parent and as child', async () => {
      await releasedDesign()
      const co = await raiseChangeOrder()
      const earlier = await importParts({
        branchId: co.branchId,
        rows: ['EARLY-ASM', 'EARLY-PART'],
      })
      const before = await readMain()

      const result = await importParts({
        branchId: co.branchId,
        rows: ['NEW'],
        lines: [
          ['EARLY-ASM', 'NEW'],
          ['EARLY-ASM', 'EARLY-PART'],
          ['NEW', 'EARLY-PART'],
        ],
      })

      expect(result.failedRelationships).toEqual([])
      expect(result.relationshipsCreated).toBe(3)
      expect(await readMain()).toEqual(before)
      const parent = earlier.createdItems.find(
        (item) => item.itemNumber === num('EARLY-ASM'),
      )!
      expect(await childrenOf(parent.itemId)).toEqual(
        [num('EARLY-PART'), num('NEW')].sort(),
      )
      const row = await rowOf(parent.itemId)
      const tracking = await trackingOf(co.branchId, row.masterId)
      expect(tracking!.checkedOutBy).toBeNull()
    })

    it("names main's current version of a child the change order does not touch", async () => {
      const { loose } = await releasedDesign()
      const co = await raiseChangeOrder()

      const result = await importParts({
        branchId: co.branchId,
        rows: ['NEW'],
        lines: [['NEW', 'LOOSE']],
      })

      const [line, ...rest] = await linesOf(result.createdItems[0]!.itemId)
      expect(rest).toEqual([])
      expect(line?.targetId).toBe(loose.id)
      // Listing a part is not an edit of it.
      expect(await trackingOf(co.branchId, loose.masterId)).toBeUndefined()
    })

    it('names the working copy of a child the change order has revised', async () => {
      const { loose } = await releasedDesign()
      const co = await raiseChangeOrder()
      await ChangeOrderService.addAffectedItem(
        co.id,
        { affectedItemId: loose.id, changeAction: 'revise' },
        author.id,
      )
      const copy = await workingCopyOf(co.branchId, loose)

      const result = await importParts({
        branchId: co.branchId,
        rows: ['NEW'],
        lines: [['NEW', 'LOOSE']],
      })

      expect(result.relationshipsCreated).toBe(1)
      const [line] = await linesOf(result.createdItems[0]!.itemId)
      expect(line?.targetId).toBe(copy.id)
    })

    it('does not find an item this change order has deleted', async () => {
      const { asm, loose } = await releasedDesign()
      const co = await raiseChangeOrder()
      const added = (
        await importParts({ branchId: co.branchId, rows: ['ADDED'] })
      ).createdItems[0]!
      const addedRow = await rowOf(added.itemId)
      for (const masterId of [
        asm.masterId,
        loose.masterId,
        addedRow.masterId,
      ]) {
        await CheckoutService.deleteOnBranch(
          masterId,
          co.branchId,
          'Removed',
          author.id,
        )
      }
      const before = await readMain()

      const result = await importParts({
        branchId: co.branchId,
        rows: ['NEW'],
        lines: [
          ['ASM', 'NEW'],
          ['NEW', 'LOOSE'],
          ['ADDED', 'NEW'],
        ],
      })

      expect(await readMain()).toEqual(before)
      expect(result.relationshipsCreated).toBe(0)
      expect(
        result.failedRelationships.map((failure) => [
          failure.parentItemNumber,
          failure.childItemNumber,
        ]),
      ).toEqual([
        [num('ASM'), num('NEW')],
        [num('NEW'), num('LOOSE')],
        [num('ADDED'), num('NEW')],
      ])
    })
  })

  // --- restating what is there ---------------------------------------------

  describe('importing the same thing again', () => {
    it('adds nothing when a sheet is imported twice onto one change order', async () => {
      const { asm } = await releasedDesign()
      const co = await raiseChangeOrder()
      const before = await readMain()
      const sheet = {
        branchId: co.branchId,
        rows: ['NEW'],
        lines: [['ASM', 'NEW', 4]] as Array<[string, string, number]>,
      }

      await importParts(sheet)
      const copy = await workingCopyOf(co.branchId, asm)
      const lines = await linesOf(copy.id)
      const second = await importParts(sheet)

      expect(second.successCount).toBe(0)
      expect(second.failedRows).toHaveLength(1)
      expect(second.relationshipsCreated).toBe(0)
      expect((await workingCopyOf(co.branchId, asm)).id).toBe(copy.id)
      expect(await linesOf(copy.id)).toEqual(lines)
      expect(lines).toHaveLength(2)
      expect(await readMain()).toEqual(before)
    })

    it.each([
      ['as it stands on main', false],
      ['when the change order has revised the child', true],
    ])(
      'reports a line the parent already lists, %s, and adds none',
      async (_, childRevised) => {
        const { asm, old } = await releasedDesign()
        const co = await raiseChangeOrder()
        if (childRevised) {
          await ChangeOrderService.addAffectedItem(
            co.id,
            { affectedItemId: old.id, changeAction: 'revise' },
            author.id,
          )
        }
        const before = await readMain()

        const result = await importParts({
          branchId: co.branchId,
          rows: ['NEW'],
          lines: [
            ['ASM', 'NEW'],
            ['ASM', 'OLD'],
          ],
        })

        expect(await readMain()).toEqual(before)
        expect(result.relationshipsCreated).toBe(1)
        expect(result.failedRelationships).toHaveLength(1)
        expect(result.failedRelationships[0]?.childItemNumber).toBe(num('OLD'))
        // One line per child, whichever version of the child it names.
        const copy = await workingCopyOf(co.branchId, asm)
        expect(await childrenOf(copy.id)).toEqual(
          [num('NEW'), num('OLD')].sort(),
        )
      },
    )
  })

  // --- numbers that are given out ------------------------------------------

  describe('a row whose number is given out already', () => {
    /** The masters that carry a number, whatever version or branch they are on. */
    async function mastersOf(name: string, itemType = 'Part') {
      const rows = await testDb.db
        .selectDistinct({ masterId: items.masterId })
        .from(items)
        .where(
          and(
            eq(items.designId, designId),
            eq(items.itemType, itemType),
            inArray(items.itemNumber, [num(name), num(name).toLowerCase()]),
          ),
        )
      return rows.map((row) => row.masterId)
    }

    it('adds nothing when a released sheet comes again on the next change order', async () => {
      await releasedDesign()
      const sheet = {
        rows: ['KIT', 'PIECE'],
        lines: [['KIT', 'PIECE', 2]] as Array<[string, string, number]>,
      }
      const first = await raiseChangeOrder()
      const created = await importParts({ ...sheet, branchId: first.branchId })
      expect(created.successCount).toBe(2)
      await release(first.id)
      const before = await readMain()
      const next = await raiseChangeOrder()

      const again = await importParts({ ...sheet, branchId: next.branchId })

      expect(again.createdItems).toEqual([])
      expect(again.failedRows.map((row) => row.rowNumber)).toEqual([2, 3])
      expect(again.failedRows[0]!.errors[0]).toContain(
        `'${num('KIT')}' already exists`,
      )
      expect(again.relationshipsCreated).toBe(0)
      expect(await mastersOf('KIT')).toHaveLength(1)
      expect(await mastersOf('PIECE')).toHaveLength(1)
      expect(await readMain()).toEqual(before)
      const onBranch = await testDb.db
        .select()
        .from(branchItems)
        .where(eq(branchItems.branchId, next.branchId))
      expect(onBranch).toEqual([])
    })

    it.each([
      ['a released part of main', 'ASM', false],
      ['a draft of main', 'SUB', false],
      ['a part the change order has revised', 'ASM', true],
    ] as const)(
      'is refused for %s, and its lines go to the part that is there',
      async (_, name, revised) => {
        const design = await releasedDesign()
        const parent = name === 'ASM' ? design.asm : design.sub
        const co = await raiseChangeOrder()
        if (revised) {
          await ChangeOrderService.addAffectedItem(
            co.id,
            { affectedItemId: parent.id, changeAction: 'revise' },
            author.id,
          )
        }
        const before = await readMain()

        const result = await importParts({
          branchId: co.branchId,
          rows: [name, 'NEW'],
          lines: [[name, 'NEW']],
        })

        expect(result.createdItems.map((item) => item.itemNumber)).toEqual([
          num('NEW'),
        ])
        expect(result.failedRows.map((row) => row.rowNumber)).toEqual([2])
        expect(await mastersOf(name)).toEqual([parent.masterId])
        expect(result.failedRelationships).toEqual([])
        const copy = await workingCopyOf(co.branchId, parent)
        expect(await childrenOf(copy.id)).toEqual(
          [num('NEW'), num('OLD')].sort(),
        )
        expect(await readMain()).toEqual(before)

        await release(co.id)
        const released = await onMain(parent.masterId)
        expect(await childrenOf(released.id)).toEqual(
          [num('NEW'), num('OLD')].sort(),
        )
      },
    )

    it('is refused while main still shows the part, though this change order deletes it', async () => {
      const { asm } = await releasedDesign()
      const co = await raiseChangeOrder()
      await CheckoutService.deleteOnBranch(
        asm.masterId,
        co.branchId,
        'Removed',
        author.id,
      )

      const result = await importParts({
        branchId: co.branchId,
        rows: ['ASM', 'NEW'],
        lines: [['ASM', 'NEW']],
      })
      await release(co.id)

      expect(result.failedRows.map((row) => row.rowNumber)).toEqual([2])
      expect(result.relationshipsCreated).toBe(0)
      expect(await mastersOf('ASM')).toEqual([asm.masterId])
    })

    it('is refused in whatever case the sheet writes it, on main and within the sheet', async () => {
      const { asm } = await releasedDesign()
      const co = await raiseChangeOrder()
      const row = (itemNumber: string) => ({
        name: itemNumber,
        itemNumber,
        partType: 'Manufacture',
      })

      const result = await ImportService.importParts(
        importPartsWithBomRequestSchema.parse({
          designId,
          branchId: co.branchId,
          rows: [
            row(num('ASM').toLowerCase()),
            row(num('TWIN')),
            row(num('TWIN').toLowerCase()),
          ],
        }),
        author.id,
      )

      expect(result.failedRows.map((failed) => failed.rowNumber)).toEqual([
        2, 4,
      ])
      expect(await mastersOf('ASM')).toEqual([asm.masterId])
      expect(await mastersOf('TWIN')).toHaveLength(1)
    })

    it("is refused on main too, at whatever revision main's part stands", async () => {
      const { asm } = await releasedDesign()
      const before = await readMain()

      const bypassed = await importParts({
        rows: ['ASM'],
        bypassBranchProtection: true,
      })
      const baseline = await importParts({
        rows: ['ASM'],
        revision: 'C',
        importAsReleased: true,
      })

      expect([bypassed.successCount, baseline.successCount]).toEqual([0, 0])
      expect(await mastersOf('ASM')).toEqual([asm.masterId])
      expect(await readMain()).toEqual(before)
    })

    it('is refused by name when another import took it a moment ago', async () => {
      // Two runs that both looked before either wrote meet at the insert
      await releasedDesign()
      const co = await raiseChangeOrder()
      const create = () =>
        ItemService.createOnBranch(
          'Part',
          { itemType: 'Part', name: 'NEW', itemNumber: num('NEW'), designId },
          co.branchId,
          'Imported',
          author.id,
        )
      await create()

      await expect(create()).rejects.toThrow(AlreadyExistsError)
      expect(await mastersOf('NEW')).toHaveLength(1)
    })

    it('is refused in a document sheet as well', async () => {
      await releasedDesign()
      const importDocuments = (branchId: string) =>
        ImportService.importDocuments(
          importDocumentsRequestSchema.parse({
            designId,
            branchId,
            rows: [{ name: 'Drawing', itemNumber: num('DRAWING') }],
          }),
          author.id,
        )
      const first = await raiseChangeOrder()
      expect((await importDocuments(first.branchId)).successCount).toBe(1)
      await release(first.id)
      const next = await raiseChangeOrder()

      const again = await importDocuments(next.branchId)

      expect(again.successCount).toBe(0)
      expect(again.failedRows[0]!.errors[0]).toContain(
        `'${num('DRAWING')}' already exists`,
      )
      expect(await mastersOf('DRAWING', 'Document')).toHaveLength(1)
    })
  })

  // --- what the author may change ------------------------------------------

  describe('without the right to update parts', () => {
    it.each(['onto a change order', 'onto main'])(
      'leaves every part that was there alone, and imports the rest, %s',
      async (where) => {
        const onBranch = where === 'onto a change order'
        const asm = onBranch
          ? (await releasedDesign()).asm
          : await draftPart('ASM')
        const co = onBranch ? await raiseChangeOrder() : undefined
        const linesBefore = await linesOf(asm.id)

        const result = await importParts(
          {
            branchId: co?.branchId,
            rows: ['KIT', 'PIECE', 'ASM'],
            lines: [
              ['ASM', 'PIECE'],
              ['KIT', 'PIECE'],
              ['KIT', 'ASM'],
            ],
          },
          { mayUpdateParts: false },
        )

        expect(result.successCount).toBe(2)
        expect(
          result.failedRelationships.map((line) => [
            line.parentItemNumber,
            line.childItemNumber,
          ]),
        ).toEqual([[num('ASM'), num('PIECE')]])
        const kit = result.createdItems.find(
          (item) => item.itemNumber === num('KIT'),
        )!
        expect(await childrenOf(kit.itemId)).toEqual(
          [num('ASM'), num('PIECE')].sort(),
        )
        expect(await linesOf(asm.id)).toEqual(linesBefore)
        if (co) {
          // Not checked out for nothing, and not on the change order
          expect(await trackingOf(co.branchId, asm.masterId)).toBeUndefined()
          expect(await affectedRowsOf(co.id, asm.masterId)).toEqual([])
        }
      },
    )

    it("asks the author's own roles when nobody has answered for them", async () => {
      const asm = await draftPart('ASM')
      const creator = await insertTestUser(testDb.db)
      const role = await insertTestRole(
        testDb.db,
        createCustomTestRole(`${prefix} Importer`, {
          parts: ['read', 'create'],
        }),
      )
      await assignRoleToUser(testDb.db, creator.id, role.id)

      const result = await ImportService.importParts(
        importPartsWithBomRequestSchema.parse({
          designId,
          rows: [
            { name: 'NEW', itemNumber: num('NEW'), partType: 'Manufacture' },
          ],
          bomRelationships: [
            {
              parentItemNumber: num('ASM'),
              childItemNumber: num('NEW'),
              quantity: 1,
            },
          ],
        }),
        creator.id,
      )

      expect(result.successCount).toBe(1)
      expect(result.failedRelationships).toHaveLength(1)
      expect(await linesOf(asm.id)).toEqual([])
    })
  })

  // --- without a branch ----------------------------------------------------

  describe('without a branch', () => {
    it('writes under an existing draft parent while the design has released nothing', async () => {
      const asm = await draftPart('ASM')

      const result = await importParts({
        rows: ['NEW'],
        lines: [['ASM', 'NEW']],
      })

      expect(result.failedRelationships).toEqual([])
      expect(result.relationshipsCreated).toBe(1)
      expect(await childrenOf(asm.id)).toEqual([num('NEW')])
    })

    it('fails the line under a parent somebody else has checked out, and writes the others', async () => {
      const held = await draftPart('HELD')
      const free = await draftPart('FREE')
      await CheckoutService.checkout(
        { itemMasterId: held.masterId, branchId: mainBranchId },
        colleague.id,
      )

      const result = await importParts({
        rows: ['NEW'],
        lines: [
          ['HELD', 'NEW'],
          ['FREE', 'NEW'],
        ],
      })

      expect(await linesOf(held.id)).toEqual([])
      expect(await childrenOf(free.id)).toEqual([num('NEW')])
      expect(result.relationshipsCreated).toBe(1)
      expect(result.failedRelationships).toHaveLength(1)
      expect(result.failedRelationships[0]?.parentItemNumber).toBe(num('HELD'))
      const tracking = await trackingOf(mainBranchId, held.masterId)
      expect(tracking!.checkedOutBy).toBe(colleague.id)
    })

    it('fails the line under a released parent where only released items are protected', async () => {
      // Under this scope a new part may still go straight onto main, so the
      // rows succeed and only the released parent refuses its line.
      await testDb.db
        .update(programs)
        .set({ settings: { branchProtectionScope: 'released-items' } })
        .where(eq(programs.id, programId))
      const { asm } = await releasedDesign()
      const own = await draftPart('DRAFT-ASM')
      const lines = await linesOf(asm.id)

      const result = await importParts({
        rows: ['NEW'],
        lines: [
          ['ASM', 'NEW'],
          ['DRAFT-ASM', 'NEW'],
        ],
      })

      expect(await linesOf(asm.id)).toEqual(lines)
      expect(await childrenOf(own.id)).toEqual([num('NEW')])
      expect(result.successCount).toBe(1)
      expect(result.relationshipsCreated).toBe(1)
      expect(result.failedRelationships).toHaveLength(1)
      expect(result.failedRelationships[0]?.parentItemNumber).toBe(num('ASM'))
    })

    it("writes on main under a released parent when an administrator's import bypasses protection", async () => {
      const { asm } = await releasedDesign()

      const result = await importParts({
        rows: ['NEW'],
        lines: [['ASM', 'NEW']],
        bypassBranchProtection: true,
      })

      expect(result.failedRelationships).toEqual([])
      expect(await childrenOf(asm.id)).toEqual([num('NEW'), num('OLD')].sort())
    })

    it("leaves a parent an open change order has changed alone in an administrator's import that bypasses protection", async () => {
      const asm = await draftPart('ASM')
      const co = await raiseChangeOrder()
      await CheckoutService.checkout(
        { itemMasterId: asm.masterId, branchId: co.branchId },
        author.id,
      )
      const held = await trackingOf(co.branchId, asm.masterId)
      await CheckoutService.saveChanges(
        {
          branchId: co.branchId,
          itemId: held!.currentItemId!,
          changes: { name: 'Changed there' },
          commitMessage: 'Rename',
        },
        author.id,
      )

      const result = await importParts({
        rows: ['NEW'],
        lines: [['ASM', 'NEW']],
        bypassBranchProtection: true,
      })

      expect(await linesOf(asm.id)).toEqual([])
      expect(
        result.failedRelationships.map((line) => line.parentItemNumber),
      ).toEqual([num('ASM')])
    })

    it.each([true, false])(
      "keeps a colleague's lock in an administrator's import that bypasses protection (main protected: %s)",
      async (mainProtected) => {
        const held = await draftPart('HELD')
        const free = await draftPart('FREE')
        await CheckoutService.checkout(
          { itemMasterId: held.masterId, branchId: mainBranchId },
          colleague.id,
        )
        if (mainProtected) {
          await setState(held, 'Released')
          await setState(free, 'Released')
        }

        const result = await importParts({
          rows: ['NEW'],
          lines: [
            ['HELD', 'NEW'],
            ['FREE', 'NEW'],
          ],
          bypassBranchProtection: true,
        })

        expect(await linesOf(held.id)).toEqual([])
        expect(await childrenOf(free.id)).toEqual([num('NEW')])
        expect(
          result.failedRelationships.map((line) => line.parentItemNumber),
        ).toEqual([num('HELD')])
        const tracking = await trackingOf(mainBranchId, held.masterId)
        expect(tracking!.checkedOutBy).toBe(colleague.id)
      },
    )

    it("writes the same drafts whether main's own branch is named or none", async () => {
      // The wizard names main's branch for a design that has released nothing
      await draftPart('ASM')

      const result = await importParts({
        branchId: mainBranchId,
        rows: ['NEW'],
        lines: [['ASM', 'NEW']],
      })

      expect(result.failedRelationships).toEqual([])
      const row = await rowOf(result.createdItems[0]!.itemId)
      expect(row.revision).toBe(RevisionService.getUnreleasedRevision())
      expect(await trackingOf(mainBranchId, row.masterId)).toBeUndefined()
    })

    it('imports a formal release with the structure between its own rows', async () => {
      await releasedDesign()

      const result = await importParts({
        rows: ['REL-ASM', 'REL-PART'],
        revision: 'C',
        lines: [['REL-ASM', 'REL-PART', 6]],
        importAsReleased: true,
      })

      expect(result.failedRows).toEqual([])
      expect(result.failedRelationships).toEqual([])
      const parent = result.createdItems.find(
        (item) => item.itemNumber === num('REL-ASM'),
      )!
      expect((await rowOf(parent.itemId)).state).toBe('Released')
      expect(await childrenOf(parent.itemId)).toEqual([num('REL-PART')])
    })

    it.each([
      [
        'a formal release',
        { importAsReleased: true, revision: 'C' },
        { state: 'Released', revision: 'C' },
      ],
      [
        "an administrator's import that bypasses protection",
        { bypassBranchProtection: true },
        { state: 'Draft', revision: RevisionService.getUnreleasedRevision() },
      ],
    ])(
      'puts %s on main, though a change order is named',
      async (_what, how, asIt) => {
        await releasedDesign()
        const co = await raiseChangeOrder()

        const result = await importParts({
          rows: ['NEW'],
          branchId: co.branchId,
          ...how,
        })

        expect(result.failedRows).toEqual([])
        const row = await rowOf(result.createdItems[0]!.itemId)
        expect(row).toMatchObject(asIt)
        expect(await onMain(row.masterId)).toEqual(row)
        expect(await trackingOf(co.branchId, row.masterId)).toBeUndefined()
      },
    )

    it('does not treat a formal-release import as leave to edit a parent already released here', async () => {
      const { asm } = await releasedDesign()
      const lines = await linesOf(asm.id)

      const result = await importParts({
        rows: ['REL-PART'],
        revision: 'C',
        lines: [['ASM', 'REL-PART']],
        importAsReleased: true,
      })

      expect(result.successCount).toBe(1)
      expect(await linesOf(asm.id)).toEqual(lines)
      expect(result.failedRelationships).toHaveLength(1)
      expect(result.failedRelationships[0]?.parentItemNumber).toBe(num('ASM'))
    })
  })
})
