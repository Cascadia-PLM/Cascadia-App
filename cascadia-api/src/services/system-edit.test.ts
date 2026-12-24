// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Cascadia PLM LLC

/**
 * System edits — which version a run means, and what it leaves behind
 *
 * Data integrity gate. A sheet import and a design-engine materialization
 * both edit items that were there before them. Their own suites cover what
 * they write; here are the invariants of what they share:
 *
 *   - what a branch adds is seen by that branch alone until it merges
 *   - a branch is only ever paired with the design it belongs to, and an
 *     import that pairs it with another writes nothing
 *   - an item that cannot be opened is left as it was: not on the branch, not
 *     on its change order, not locked
 *
 * Run: npx vitest run cascadia-api/src/services/system-edit.test.ts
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
import { and, eq } from 'drizzle-orm'
import {
  importDocumentsRequestSchema,
  importPartsWithBomRequestSchema,
} from '@cascadia/commons/import'
import { BranchService } from './BranchService'
import { DesignService } from './DesignService'
import { RevisionService } from './RevisionService'
import {
  SystemEdits,
  resolveEditContext,
  visibleItemsByMaster,
  visibleItemsByNumber,
} from './system-edit'
import type {
  BaseItem,
  PersistedItem,
} from '@cascadia/commons/items/types/base'
import type { TestUser } from '@/__tests__/fixtures/users'
import { TestDatabase } from '@/__tests__/helpers/db'
import { insertTestUserWithRole } from '@/__tests__/fixtures/users'
import {
  SYSTEM_USER_ID,
  overrideItemTypeConfig,
  seedStandardPartLifecycle,
} from '@/__tests__/fixtures/lifecycles'
import { ValidationError } from '@/errors'
import { ImportService } from '@/import/ImportService'
import { ChangeOrderService } from '@/items/services/ChangeOrderService'
import { ItemService } from '@/items/services/ItemService'
import {
  branchItems,
  changeOrderAffectedItems,
  items,
  programMembers,
  programs,
} from '@/db/schema'
import { lifecycleDefinitions } from '@/db/schema/lifecycles'
import { takeFirst } from '@/db/take-first'

// Import to register item types
import '@/items/registerItemTypes.server'

const WORKFLOW_ID = '00000000-0000-4000-8000-0000000007f3'

describe('system edits', () => {
  const testDb = new TestDatabase()
  let restoreItemTypeConfig: (() => Promise<void>) | undefined
  let author: TestUser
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
        name: 'Test ECO Workflow - SystemEdit',
        version: 1,
        workflowType: 'strict',
        definition: {
          states: [
            { id: 'Draft', name: 'Draft', isInitial: true, isFinal: false },
            {
              id: 'Approved',
              name: 'Approved',
              isInitial: false,
              isFinal: true,
              finalKind: 'release',
            },
          ],
          transitions: [
            {
              id: 't1',
              name: 'Approve',
              fromStateId: 'Draft',
              toStateId: 'Approved',
            },
          ],
          applicableItemTypes: ['ChangeOrder'],
        },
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
    prefix = `SED${Date.now().toString(36)}${sequence++}`.toUpperCase()
    author = (await insertTestUserWithRole(testDb.db, 'Power User')).user
    programId = takeFirst(
      await testDb.db
        .insert(programs)
        .values({
          name: 'System Edit Program',
          code: `${prefix}-P`,
          createdBy: author.id,
        })
        .returning(),
    ).id
    await testDb.db
      .insert(programMembers)
      .values({ programId, userId: author.id, role: 'engineer' })
    designId = await createDesign('D')
  })

  afterEach(async () => {
    await testDb.rollback()
  })

  const num = (name: string) => `${prefix}-${name}`

  async function createDesign(code: string): Promise<string> {
    const design = await DesignService.create(
      {
        programId,
        name: `System Edit ${code}`,
        code: `${prefix}-${code}`,
        designType: 'Engineering',
      },
      author.id,
    )
    return design.id
  }

  const partData = (name: string): BaseItem => ({
    itemType: 'Part',
    name,
    itemNumber: num(name),
    revision: '-',
    designId,
  })

  async function releasedPart(name: string): Promise<PersistedItem> {
    const part = (await ItemService.create<BaseItem>(
      'Part',
      partData(name),
      author.id,
    )) as PersistedItem
    await testDb.db
      .update(items)
      .set({ state: 'Released', revision: 'A' })
      .where(eq(items.id, part.id))
    return part
  }

  async function raiseChangeOrder(inDesign = designId) {
    const changeOrder = await ChangeOrderService.create(
      {
        itemType: 'ChangeOrder',
        name: 'System edit',
        changeType: 'ECO',
        priority: 'medium',
        reasonForChange: 'Test',
      },
      [inDesign],
      author.id,
    )
    const [link] = await ChangeOrderService.getChangeOrderDesigns(
      changeOrder.id!,
    )
    return { id: changeOrder.id!, branchId: link!.branchId! }
  }

  describe('the version a context sees', () => {
    // The two revisions an item added on a branch has been given: the
    // branch's own, and main's unreleased one.
    it.each(['its branch', 'main'])(
      'is not one another branch adds, under the draft revision of %s',
      async (revisionOf) => {
        await releasedPart('BASE')
        const ours = await raiseChangeOrder()
        const theirs = await raiseChangeOrder()
        const { item: added } = await ItemService.createOnBranch(
          'Part',
          partData('ADDED'),
          theirs.branchId,
          'Added',
          author.id,
        )
        if (revisionOf === 'main') {
          await testDb.db
            .update(items)
            .set({ revision: RevisionService.getUnreleasedRevision() })
            .where(eq(items.id, added.id!))
        }

        const seenBy = async (branchId?: string) => {
          const context = { designId, branchId }
          const byNumber = await visibleItemsByNumber(context, 'Part', [
            num('ADDED'),
          ])
          const byMaster = await visibleItemsByMaster(context, [
            added.masterId!,
          ])
          expect(byNumber.size).toBe(byMaster.size)
          return [...byMaster.values()].map((item) => item.id)
        }

        expect(await seenBy()).toEqual([])
        expect(await seenBy(ours.branchId)).toEqual([])
        expect(await seenBy(theirs.branchId)).toEqual([added.id])
      },
    )
  })

  describe('an item number', () => {
    it('is found in any case, in its own design, and on main however main holds it', async () => {
      const otherDesignId = await createDesign('OTHER')
      // Made on main's own branch, a draft carries that branch's marker
      const main = await BranchService.getMainBranch(designId)
      const { item: tracked } = await ItemService.createOnBranch(
        'Part',
        partData('TRACKED'),
        main!.id,
        'Added',
        author.id,
      )
      const part = await releasedPart('Mixed')
      const { branchId } = await raiseChangeOrder()

      const find = async (context: { designId: string; branchId?: string }) => {
        const found = await visibleItemsByNumber(context, 'Part', [
          ` ${num('mixed').toUpperCase()} `,
          num('TRACKED'),
          num('NOBODY'),
        ])
        return [...found.values()].map((item) => item.id).sort()
      }

      const both = [part.id, tracked.id!].sort()
      expect(await find({ designId })).toEqual(both)
      expect(await find({ designId, branchId })).toEqual(both)
      expect(await find({ designId: otherDesignId })).toEqual([])
    })
  })

  describe('a branch of another design', () => {
    it('is refused, and an import that names one writes nothing', async () => {
      const otherDesignId = await createDesign('OTHER')
      const { branchId } = await raiseChangeOrder(otherDesignId)
      await releasedPart('ASM')
      const rowsBefore = await testDb.db
        .select({ id: items.id })
        .from(items)
        .where(eq(items.createdBy, author.id))

      await expect(resolveEditContext(designId, branchId)).rejects.toThrow(
        ValidationError,
      )
      await expect(
        ImportService.importParts(
          importPartsWithBomRequestSchema.parse({
            designId,
            branchId,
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
          author.id,
        ),
      ).rejects.toThrow(ValidationError)
      await expect(
        ImportService.importDocuments(
          importDocumentsRequestSchema.parse({
            designId,
            branchId,
            rows: [{ name: 'DOC', itemNumber: num('DOC') }],
          }),
          author.id,
        ),
      ).rejects.toThrow(ValidationError)

      expect(
        await testDb.db
          .select({ id: items.id })
          .from(items)
          .where(eq(items.createdBy, author.id)),
      ).toEqual(rowsBefore)
    })

    it("takes main's own branch for main", async () => {
      const main = await BranchService.getMainBranch(designId)
      expect(await resolveEditContext(designId, main!.id)).toEqual({ designId })
    })
  })

  it('leaves an item it could not open as it was', async () => {
    const part = await releasedPart('ASM')
    const { id: changeOrderId, branchId } = await raiseChangeOrder()
    // Already taken: the number and revision the branch's own version needs,
    // by a part of the branch's.
    const masterId = crypto.randomUUID()
    const inTheWay = crypto.randomUUID()
    await testDb.db.insert(items).values({
      id: inTheWay,
      masterId,
      itemNumber: part.itemNumber,
      revision: RevisionService.getWorkingRevision(branchId),
      itemType: 'Part',
      name: 'In the way',
      state: 'Draft',
      isCurrent: false,
      designId,
      createdBy: author.id,
      modifiedBy: author.id,
    })
    await testDb.db.insert(branchItems).values({
      branchId,
      itemMasterId: masterId,
      currentItemId: inTheWay,
      changeType: 'added',
    })

    const edits = new SystemEdits({ designId, branchId }, author.id)
    const [row] = await testDb.db
      .select()
      .from(items)
      .where(eq(items.id, part.id))
    // What counts is what it leaves.
    await expect(edits.open(row!)).rejects.toThrow()
    await edits.close()

    expect(
      await testDb.db
        .select()
        .from(branchItems)
        .where(
          and(
            eq(branchItems.branchId, branchId),
            eq(branchItems.itemMasterId, part.masterId),
          ),
        ),
    ).toEqual([])
    expect(
      await testDb.db
        .select()
        .from(changeOrderAffectedItems)
        .where(eq(changeOrderAffectedItems.changeOrderId, changeOrderId)),
    ).toEqual([])
  })
})
