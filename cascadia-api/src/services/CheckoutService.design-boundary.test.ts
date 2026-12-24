// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Cascadia PLM LLC

/**
 * A branch holds the items of its own design.
 *
 * Everything downstream counts on it. A merge releases a branch's rows onto
 * the main of the branch's design, a change order's reach is read off the
 * designs it links, and a design's history is the commits on its branches. An
 * item of another design on a branch breaks all three at once, so no service
 * call puts one there, whoever makes the call and whatever they may open.
 *
 * The user here belongs to the one program both designs are in, so nothing
 * below is refused for lack of access: only the rule is left. Access is pinned
 * in `server/routes/foreign-items.permissions.test.ts`.
 *
 * A refusal is a typed error and leaves the database as it was. The `keeps`
 * tests are the same calls with an item of the branch's own design.
 *
 * Run: npx vitest run cascadia-api/src/services/CheckoutService.design-boundary.test.ts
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
import { BranchService } from './BranchService'
import { CheckoutService } from './CheckoutService'
import { ConflictDetectionService } from './ConflictDetectionService'
import { DesignService } from './DesignService'
import { DesignTransferService } from './DesignTransferService'
import { LifecycleService } from './LifecycleService'
import { ProgramService } from './ProgramService'
import { UsageService } from './UsageService'
import type { Part } from '@cascadia/commons/items/types/part'
import type { AppError } from '@/errors'
import { TestDatabase } from '@/__tests__/helpers/db'
import { insertTestUserWithRole } from '@/__tests__/fixtures/users'
import { seedStandardPartLifecycle } from '@/__tests__/fixtures/lifecycles'
import { ItemTypeRegistry } from '@/items/registry'
import { ItemService } from '@/items/services/ItemService'
import { ChangeOrderService } from '@/items/services/ChangeOrderService'
import { permissionService } from '@/auth/permission-service'
import {
  branchItems,
  branches,
  changeOrderAffectedItems,
  changeOrderDesigns,
  commits,
  itemRelationships,
  itemVersions,
  items,
  parts,
} from '@/db/schema'
import { takeFirst } from '@/db/take-first'
import { NotFoundError, ValidationError } from '@/errors'

import '@/items/registerItemTypes.server'

type ItemRow = typeof items.$inferSelect

describe('a branch holds the items of its own design', () => {
  const testDb = new TestDatabase()

  let userId: string
  let programId: string
  let designId: string
  let otherDesignId: string
  let changeOrderId: string
  /** The change order's branch, on the design. */
  let branchId: string
  /** Released on main of the design the branch belongs to. */
  let ownPart: ItemRow
  /** Released on main of the other design. */
  let foreignPart: ItemRow
  let counter = 0

  beforeAll(async () => {
    await testDb.setup()
    await seedStandardPartLifecycle(testDb.db)
    await ItemTypeRegistry.reload()
  })

  afterAll(async () => {
    await testDb.teardown()
  })

  beforeEach(async () => {
    await testDb.beginTransaction()
    permissionService.clearCache()

    userId = (await insertTestUserWithRole(testDb.db, 'Power User')).user.id
    programId = (
      await ProgramService.create(
        { name: 'Design boundary', code: `DB-${unique()}` },
        userId,
      )
    ).id
    designId = await makeDesign('This design')
    otherDesignId = await makeDesign('The other design')

    ownPart = await part(designId, 'Own', { importAsReleased: true })
    foreignPart = await part(otherDesignId, 'Foreign', {
      importAsReleased: true,
    })

    await openChangeOrder(designId)
  })

  afterEach(async () => {
    await testDb.rollback()
  })

  // --------------------------------------------------------------------------
  // Fixtures
  // --------------------------------------------------------------------------

  const unique = () =>
    `${Date.now()}-${counter++}-${Math.random().toString(36).slice(2, 6).toUpperCase()}`

  async function makeDesign(name: string): Promise<string> {
    const design = await DesignService.create(
      {
        programId,
        name,
        code: `DBD-${unique()}`,
        designType: 'Engineering',
      },
      userId,
    )
    return design.id
  }

  const row = async (id: string) =>
    takeFirst(await testDb.db.select().from(items).where(eq(items.id, id)))

  async function part(
    inDesign: string,
    name: string,
    options?: { importAsReleased: true },
  ): Promise<ItemRow> {
    const created = await ItemService.create<Part>(
      'Part',
      {
        itemType: 'Part',
        designId: inDesign,
        itemNumber: `PN-DB-${unique()}`,
        revision: 'A',
        name,
        partType: 'Manufacture',
      },
      userId,
      { bypassBranchProtection: true, ...options },
    )
    return row(created.id!)
  }

  /** The change order the calls below work on, and its branch. */
  async function openChangeOrder(onDesignId: string): Promise<void> {
    const eco = await ChangeOrderService.create(
      { revision: 'A', changeType: 'ECO', name: 'Boundary' },
      [onDesignId],
      userId,
    )
    changeOrderId = eco.id!
    const link = takeFirst(
      await testDb.db
        .select({ branchId: changeOrderDesigns.branchId })
        .from(changeOrderDesigns)
        .where(eq(changeOrderDesigns.changeOrderId, changeOrderId)),
    )
    branchId = link.branchId!
  }

  /**
   * A part that began in the design the branch is now on, and was then moved to
   * another one. The first design's commits still name it.
   */
  async function movedPart(): Promise<ItemRow> {
    const source = await makeDesign('Moved from')
    const target = await makeDesign('Moved to')
    const draft = await part(source, 'Moved')
    await DesignTransferService.moveDesign(draft.id, target, 'refuse', userId)
    await openChangeOrder(source)
    const moved = await row(draft.id)
    expect(moved.designId).toBe(target)
    return moved
  }

  /**
   * What releasing another design's item onto this design's main left in its
   * history: the main branch's commits name the item, so a lookup by master
   * alone finds it there.
   */
  async function recordForeignPartInHistory(): Promise<void> {
    const main = await BranchService.getMainBranch(designId)
    await testDb.db.insert(itemVersions).values({
      commitId: main!.headCommitId!,
      itemId: foreignPart.id,
      changeType: 'added',
    })
  }

  /**
   * A row that tracks another design's item, as a version of the application
   * without this rule could leave it: a working copy, checked out by the user.
   */
  async function plantForeignRow(onBranchId: string) {
    const copy = takeFirst(
      await testDb.db
        .insert(items)
        .values({
          masterId: foreignPart.masterId,
          designId: foreignPart.designId,
          itemNumber: foreignPart.itemNumber,
          itemType: 'Part',
          revision: `-${onBranchId.substring(0, 8)}`,
          name: foreignPart.name,
          state: await LifecycleService.getInitialStateId('Part'),
          isCurrent: false,
          createdBy: userId,
          modifiedBy: userId,
        })
        .returning(),
    )
    await testDb.db
      .insert(parts)
      .values({ itemId: copy.id, partType: 'Manufacture' })
    await testDb.db.insert(branchItems).values({
      branchId: onBranchId,
      itemMasterId: foreignPart.masterId,
      currentItemId: copy.id,
      baseItemId: foreignPart.id,
      changeType: 'modified',
    })
    return copy
  }

  /**
   * All the program holds: every item of it, every branch with what it tracks
   * and its commits, and what the change order lists and links.
   */
  async function snapshot() {
    const designIds = (await DesignService.listByProgram(programId)).map(
      (design) => design.id,
    )
    const itemRows = await testDb.db
      .select()
      .from(items)
      .where(inArray(items.designId, designIds))
      .orderBy(asc(items.id))
    const branchRows = await testDb.db
      .select()
      .from(branches)
      .where(inArray(branches.designId, designIds))
      .orderBy(asc(branches.id))
    const branchIds = branchRows.map((branch) => branch.id)
    return {
      items: itemRows,
      parts: await testDb.db
        .select()
        .from(parts)
        .where(
          inArray(
            parts.itemId,
            itemRows.map((item) => item.id),
          ),
        )
        .orderBy(asc(parts.itemId)),
      branches: branchRows,
      tracking: await testDb.db
        .select()
        .from(branchItems)
        .where(inArray(branchItems.branchId, branchIds))
        .orderBy(asc(branchItems.id)),
      commits: await testDb.db
        .select({ id: commits.id })
        .from(commits)
        .where(inArray(commits.branchId, branchIds))
        .orderBy(asc(commits.id)),
      scope: await testDb.db
        .select()
        .from(changeOrderAffectedItems)
        .where(eq(changeOrderAffectedItems.changeOrderId, changeOrderId))
        .orderBy(asc(changeOrderAffectedItems.id)),
      links: await testDb.db
        .select()
        .from(changeOrderDesigns)
        .where(eq(changeOrderDesigns.changeOrderId, changeOrderId))
        .orderBy(asc(changeOrderDesigns.id)),
    }
  }

  /** The call is refused with a ValidationError and leaves nothing behind. */
  async function expectRefused(call: () => Promise<unknown>) {
    const before = await snapshot()
    const outcome = await call().then(
      () => 'accepted',
      (error: unknown) => error,
    )
    expect.soft(outcome).toBeInstanceOf(ValidationError)
    expect(await snapshot()).toEqual(before)
  }

  /**
   * The call finds no such item in the branch's design. "Not found" and "not
   * valid here" both say it, so either will do.
   */
  async function expectNoSuchItem(call: () => Promise<unknown>) {
    const before = await snapshot()
    const outcome = await call().then(
      () => 'accepted',
      (error: unknown) => error,
    )
    expect(
      outcome instanceof NotFoundError || outcome instanceof ValidationError,
    ).toBe(true)
    expect(await snapshot()).toEqual(before)
  }

  const tracked = async (masterId: string, onBranchId = branchId) =>
    testDb.db
      .select()
      .from(branchItems)
      .where(
        and(
          eq(branchItems.branchId, onBranchId),
          eq(branchItems.itemMasterId, masterId),
        ),
      )
      .then((rows) => rows.at(0))

  // --------------------------------------------------------------------------
  // Working copies
  // --------------------------------------------------------------------------

  describe('ensureRevisionWorkingCopy', () => {
    it('refuses an item of another design', async () => {
      await expectRefused(() =>
        CheckoutService.ensureRevisionWorkingCopy(
          foreignPart,
          branchId,
          userId,
        ),
      )
    })

    it('refuses it on a workspace too', async () => {
      const workspace = await BranchService.createWorkspaceBranch(
        designId,
        userId,
        `ws-${unique()}`,
      )
      await expectRefused(() =>
        CheckoutService.ensureRevisionWorkingCopy(
          foreignPart,
          workspace.id,
          userId,
        ),
      )
    })

    it('keeps minting the copy of an item of the branch’s design', async () => {
      await CheckoutService.ensureRevisionWorkingCopy(ownPart, branchId, userId)

      const entry = await tracked(ownPart.masterId)
      expect(entry?.changeType).toBe('modified')
      expect(entry?.baseItemId).toBe(ownPart.id)
      expect((await row(entry!.currentItemId!)).designId).toBe(designId)
    })
  })

  describe('createRevisionWorkingCopy', () => {
    it('refuses an item of another design', async () => {
      await expectRefused(() =>
        ChangeOrderService.createRevisionWorkingCopy(
          foreignPart,
          branchId,
          userId,
        ),
      )
    })

    it('keeps copying an item of the branch’s design', async () => {
      const { workingCopy } =
        await ChangeOrderService.createRevisionWorkingCopy(
          ownPart,
          branchId,
          userId,
        )

      expect(workingCopy.masterId).toBe(ownPart.masterId)
      expect((await tracked(ownPart.masterId))?.currentItemId).toBe(
        workingCopy.id,
      )
    })
  })

  // --------------------------------------------------------------------------
  // Checkout and save
  // --------------------------------------------------------------------------

  describe('checkout', () => {
    it('takes no lock on a row that tracks another design’s item', async () => {
      await plantForeignRow(branchId)
      await expectRefused(() =>
        CheckoutService.checkout(
          { itemMasterId: foreignPart.masterId, branchId },
          userId,
        ),
      )
    })

    it('keeps refusing an item that is not in the design, whatever its history names', async () => {
      const draft = await part(otherDesignId, 'Foreign draft')
      for (const { masterId } of [foreignPart, draft]) {
        await expectNoSuchItem(() =>
          CheckoutService.checkout(
            { itemMasterId: masterId, branchId },
            userId,
          ),
        )
      }
      await recordForeignPartInHistory()
      await expectNoSuchItem(() =>
        CheckoutService.checkout(
          { itemMasterId: foreignPart.masterId, branchId },
          userId,
        ),
      )
      const moved = await movedPart()
      await expectNoSuchItem(() =>
        CheckoutService.checkout(
          { itemMasterId: moved.masterId, branchId },
          userId,
        ),
      )
    })

    it('keeps checking out an item of the branch’s design', async () => {
      const draft = await part(designId, 'Own draft')
      for (const { id, masterId } of [ownPart, draft]) {
        const entry = await CheckoutService.checkout(
          { itemMasterId: masterId, branchId },
          userId,
        )
        expect(entry.checkedOutBy).toBe(userId)
        expect(entry.currentItemId).toBe(id)
      }
    })
  })

  describe('saveChanges', () => {
    it('refuses to edit another design’s item through the branch', async () => {
      const copy = await plantForeignRow(branchId)
      await testDb.db
        .update(branchItems)
        .set({ checkedOutBy: userId, checkedOutAt: new Date() })
        .where(
          and(
            eq(branchItems.branchId, branchId),
            eq(branchItems.itemMasterId, foreignPart.masterId),
          ),
        )

      await expectRefused(() =>
        CheckoutService.saveChanges(
          {
            branchId,
            itemId: copy.id,
            changes: { name: 'Edited from here' },
            commitMessage: 'edit',
          },
          userId,
        ),
      )
    })

    it('keeps saving an item of the branch’s design', async () => {
      await CheckoutService.ensureRevisionWorkingCopy(ownPart, branchId, userId)
      const entry = await CheckoutService.checkout(
        { itemMasterId: ownPart.masterId, branchId },
        userId,
      )

      await CheckoutService.saveChanges(
        {
          branchId,
          itemId: entry.currentItemId!,
          changes: { name: 'Edited' },
          commitMessage: 'edit',
        },
        userId,
      )

      const current = (await tracked(ownPart.masterId))?.currentItemId
      expect((await row(current!)).name).toBe('Edited')
      expect((await row(ownPart.id)).name).toBe('Own')
    })
  })

  // --------------------------------------------------------------------------
  // Creating and deleting on a branch
  // --------------------------------------------------------------------------

  describe('createOnBranch', () => {
    const data = (inDesign: string) => ({
      designId: inDesign,
      itemNumber: `PN-DB-${unique()}`,
      itemType: 'Part',
      name: 'New',
    })

    it('refuses an item for another design', async () => {
      await expectRefused(() =>
        CheckoutService.createOnBranch(
          data(otherDesignId),
          branchId,
          'create',
          userId,
        ),
      )
    })

    it('keeps taking the design from the branch in the item service, whatever the data names', async () => {
      const { item } = await ItemService.createOnBranch(
        'Part',
        {
          ...data(otherDesignId),
          itemType: 'Part',
          partType: 'Manufacture',
        } as Part,
        branchId,
        'create',
        userId,
      )

      expect((await row(item.id!)).designId).toBe(designId)
      expect((await tracked(item.masterId!))?.changeType).toBe('added')
    })

    it('keeps creating an item for the branch’s design', async () => {
      const { item } = await CheckoutService.createOnBranch(
        data(designId),
        branchId,
        'create',
        userId,
      )

      expect(item.designId).toBe(designId)
      expect((await tracked(item.masterId))?.changeType).toBe('added')
    })
  })

  describe('deleteOnBranch', () => {
    it('refuses to delete another design’s item through the branch', async () => {
      await plantForeignRow(branchId)
      await expectRefused(() =>
        CheckoutService.deleteOnBranch(
          foreignPart.masterId,
          branchId,
          'delete',
          userId,
        ),
      )
    })

    it('keeps refusing an item that is not in the design, whatever its history names', async () => {
      await recordForeignPartInHistory()
      await expectNoSuchItem(() =>
        CheckoutService.deleteOnBranch(
          foreignPart.masterId,
          branchId,
          'delete',
          userId,
        ),
      )
      const moved = await movedPart()
      await expectNoSuchItem(() =>
        CheckoutService.deleteOnBranch(
          moved.masterId,
          branchId,
          'delete',
          userId,
        ),
      )
    })

    it('keeps deleting an item of the branch’s design', async () => {
      await CheckoutService.deleteOnBranch(
        ownPart.masterId,
        branchId,
        'delete',
        userId,
      )

      expect((await tracked(ownPart.masterId))?.changeType).toBe('deleted')
      // On the branch only: main still serves it.
      expect((await row(ownPart.id)).isDeleted).toBe(false)
    })
  })

  // --------------------------------------------------------------------------
  // The other writers
  // --------------------------------------------------------------------------

  describe('createUsageSubtree', () => {
    it('refuses a branch of another design than the one it adds to', async () => {
      await expectNoSuchItem(() =>
        UsageService.createUsageSubtree(
          { rootItemId: ownPart.id, targetDesignId: otherDesignId, branchId },
          userId,
        ),
      )
    })

    it('keeps adding to the branch’s own design', async () => {
      const added = await UsageService.createUsageSubtree(
        { rootItemId: foreignPart.id, targetDesignId: designId, branchId },
        userId,
      )

      // A usage of the other design's part is an item of this design.
      const usage = takeFirst(added.items)
      expect(usage.designId).toBe(designId)
      expect((await tracked(usage.masterId))?.changeType).toBe('added')
    })
  })

  describe('rebase and pull', () => {
    it.each(['rebaseItem', 'pullChangesFromMain'] as const)(
      '%s takes in no item that has left the design, though its main still tracks it',
      async (method) => {
        const moved = await movedPart()
        const { designId: movedFrom } = (await BranchService.getById(branchId))!
        const oldMain = await BranchService.getMainBranch(movedFrom)
        const track = async (onBranchId: string) =>
          takeFirst(
            await testDb.db
              .insert(branchItems)
              .values({
                branchId: onBranchId,
                itemMasterId: moved.masterId,
                currentItemId: moved.id,
                baseItemId: moved.id,
              })
              .onConflictDoUpdate({
                target: [branchItems.branchId, branchItems.itemMasterId],
                set: { currentItemId: moved.id },
              })
              .returning(),
          )
        await track(oldMain!.id)
        const entry = await track(branchId)

        await expectRefused(() =>
          ConflictDetectionService[method](entry.id, moved.id, userId),
        )
      },
    )
  })

  describe('adoptWorkspaceItems', () => {
    let workspaceId: string
    let draftMasterId: string

    beforeEach(async () => {
      workspaceId = (
        await BranchService.createWorkspaceBranch(
          designId,
          userId,
          `ws-${unique()}`,
        )
      ).id
      const { item } = await CheckoutService.createOnBranch(
        {
          designId,
          itemNumber: `PN-DB-${unique()}`,
          itemType: 'Part',
          name: 'Drafted',
        },
        workspaceId,
        'draft',
        userId,
      )
      draftMasterId = item.masterId
    })

    it('carries no item of another design into the change order', async () => {
      await plantForeignRow(workspaceId)
      await expectRefused(() =>
        ChangeOrderService.adoptWorkspaceItems(
          changeOrderId,
          workspaceId,
          userId,
        ),
      )
    })

    it('keeps adopting the items of the workspace’s design', async () => {
      const result = await ChangeOrderService.adoptWorkspaceItems(
        changeOrderId,
        workspaceId,
        userId,
      )

      expect(result).toEqual({ itemsAdopted: 1, itemsSkipped: 0 })
      expect((await tracked(draftMasterId))?.changeType).toBe('added')
      expect(await tracked(draftMasterId, workspaceId)).toBe(undefined)
    })
  })

  describe.each(['rebaseItem', 'pullChangesFromMain'] as const)(
    '%s',
    (method) => {
      it('takes nothing from an item of another design', async () => {
        await CheckoutService.ensureRevisionWorkingCopy(
          ownPart,
          branchId,
          userId,
        )
        const entry = (await tracked(ownPart.masterId))!
        const before = await snapshot()

        // Thrown or reported, as these two do for other calls they turn down.
        const outcome = await ConflictDetectionService[method](
          entry.id,
          foreignPart.id,
          userId,
        ).catch(() => ({ success: false }))

        expect.soft(outcome.success).toBe(false)
        expect(await snapshot()).toEqual(before)
      })

      it('says the same of an item of another design whatever that lists', async () => {
        await ChangeOrderService.addAffectedItem(
          changeOrderId,
          { affectedItemId: ownPart.id, changeAction: 'revise' },
          userId,
        )
        const entry = (await tracked(ownPart.masterId))!
        const child = await part(designId, 'Child')
        const list = (sourceId: string, quantity: string) =>
          testDb.db.insert(itemRelationships).values({
            sourceId,
            targetId: child.id,
            relationshipType: 'BOM',
            quantity,
            createdBy: userId,
          })
        const answer = () =>
          ConflictDetectionService[method](
            entry.id,
            foreignPart.id,
            userId,
          ).catch(({ code, message }: AppError) => ({ code, message }))
        await list(entry.currentItemId!, '2')
        const before = await answer()

        // The same child in another number, which two versions of one item
        // would be asked about
        await list(foreignPart.id, '7')

        expect(await answer()).toEqual(before)
      })
    },
  )

  describe('addAffectedItem and checkoutItem', () => {
    it.each(['addAffectedItem', 'checkoutItem'] as const)(
      'keeps putting an item of a second design on that design’s own branch (%s)',
      async (method) => {
        if (method === 'addAffectedItem') {
          await ChangeOrderService.addAffectedItem(
            changeOrderId,
            { affectedItemId: foreignPart.id, changeAction: 'revise' },
            userId,
          )
        } else {
          await ChangeOrderService.checkoutItem(
            changeOrderId,
            foreignPart.id,
            userId,
          )
        }

        const holding = await testDb.db
          .select({
            designId: branches.designId,
            changeOrderId: branches.changeOrderItemId,
          })
          .from(branchItems)
          .innerJoin(branches, eq(branchItems.branchId, branches.id))
          .where(
            and(
              eq(branchItems.itemMasterId, foreignPart.masterId),
              eq(branches.branchType, 'eco'),
            ),
          )
        expect(holding).toEqual([{ designId: otherDesignId, changeOrderId }])
      },
    )
  })
})
