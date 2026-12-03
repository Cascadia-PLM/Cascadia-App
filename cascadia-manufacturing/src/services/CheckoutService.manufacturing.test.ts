// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Cascadia PLM LLC

/**
 * CheckoutService Tests
 *
 * Integration tests for the CheckoutService class.
 * Tests cover checkout/checkin workflow, branch operations, and validation.
 *
 * Run: npm run test -- src/services/CheckoutService.test.ts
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
import type { TestUser } from '@/__tests__/fixtures/users'
import { ItemService } from '@/items/services/ItemService'
import { ChangeOrderService } from '@/items/services/ChangeOrderService'
import { CheckoutService } from '@/services/CheckoutService'
import { BranchService } from '@/services/BranchService'
import { DesignService } from '@/services/DesignService'
import { TestDatabase } from '@/__tests__/helpers/db'
import { insertTestUser } from '@/__tests__/fixtures/users'
import { ValidationError } from '@/errors'
import {
  branchItems,
  itemVersions,
  items,
  programMembers,
  programs,
} from '@/db/schema'
import {
  workInstructionOperations,
  workInstructionPartAttachments,
  workInstructionSteps,
  workInstructions,
} from '@/db/schema/manufacturing'
import { takeFirst } from '@/db/take-first'

// Import to register item types
import '@/items/registerItemTypes.server'

describe('CheckoutService with a Free type that carries type-specific content', () => {
  const testDb = new TestDatabase()
  let user: TestUser
  let otherUser: TestUser
  let programId: string
  let designId: string
  let mainBranchId: string
  let initialCommitId: string
  let changeOrderBranchId: string
  let changeOrderId: string

  beforeAll(async () => {
    await testDb.setup()
  })

  afterAll(async () => {
    await testDb.teardown()
  })

  // Generate unique prefix for test isolation
  let uniquePrefix: string

  beforeEach(async () => {
    await testDb.beginTransaction()

    // Generate unique prefix for this test run
    uniquePrefix = `T${Date.now()}-${Math.random().toString(36).slice(2, 6).toUpperCase()}`

    // Create test users (let fixture generate unique emails)
    user = await insertTestUser(testDb.db)
    otherUser = await insertTestUser(testDb.db)

    // Create test program
    const program = takeFirst(
      await testDb.db
        .insert(programs)
        .values({
          name: 'Test Program',
          code: `PROG-${uniquePrefix}`,
          createdBy: user.id,
        })
        .returning(),
    )

    programId = program.id

    // The program's creator is not automatically a member when the row is
    // inserted directly (ProgramService.create is what enrols them), and
    // ItemService.update/delete now refuse a write to a design the caller
    // cannot reach. Enrol the acting user so these cases exercise their own
    // subject rather than the program boundary.
    // otherUser is enrolled too: the edit-lock cases below are about who holds
    // the checkout, and an outsider would be turned away before reaching it.
    for (const member of [user, otherUser]) {
      await testDb.db.insert(programMembers).values({
        programId,
        userId: member.id,
        role: 'engineer',
        invitedBy: user.id,
      })
    }

    // Create test design
    const design = await DesignService.create(
      {
        programId,
        name: 'Test Design',
        code: `DES-${uniquePrefix}`,
        designType: 'Engineering',
      },
      user.id,
    )

    designId = design.id
    mainBranchId = design.mainBranch!.id
    initialCommitId = design.initialCommit!.id

    // Create an ECO branch for testing
    // ChangeOrders are exempt from branch protection (workflow control objects)
    // Note: ChangeOrders use auto-generated item numbers
    const changeOrder = await ItemService.create(
      'ChangeOrder',
      {
        // itemNumber is auto-generated for ChangeOrders
        revision: 'A',
        name: 'Test ECO',
        changeType: 'ECO',
        priority: 'medium',
        reasonForChange: 'Test',
        designId,
      } as any,
      user.id,
    )

    changeOrderId = changeOrder.id

    const { branch } = await BranchService.getOrCreateChangeOrderBranch(
      designId,
      changeOrder.id,
      user.id,
    )
    changeOrderBranchId = branch.id
  })

  afterEach(async () => {
    await testDb.rollback()
  })

  // Helper to create a released part and link it to the initial commit
  // Bypasses branch protection since these tests focus on checkout logic
  async function createReleasedPart(overrides: Record<string, any> = {}) {
    const part = await ItemService.create(
      'Part',
      {
        itemNumber: `PN-${uniquePrefix}-${Math.random().toString(36).slice(2, 7)}`,
        revision: 'A',
        name: 'Test Part',
        state: 'Released',
        designId,
        ...overrides,
      } as any,
      user.id,
      { bypassBranchProtection: true },
    )

    // Link the item to the initial commit so VersionResolver can find it
    await testDb.db.insert(itemVersions).values({
      commitId: initialCommitId,
      itemId: part.id,
      changeType: 'added',
    })

    return part
  }

  describe('checkout', () => {
    it('lets a branch-protection-exempt type check out on a protected main', async () => {
      // Protection is design-wide; exemption is per type. One released Part
      // protects main for everything in the design, but a Free lifecycle —
      // here a work instruction — stays editable on that same main:
      // `ItemEditPolicy.requireContentEditable` lets its writes through.
      // Refusing it the lock protected nothing (the write was allowed either
      // way) and removed the only mutual exclusion it had, while breaking its
      // Edit button outright, since that acquires the lock before entering
      // edit mode.
      await createReleasedPart({ name: 'Protects Main' })
      expect(await BranchService.isMainBranchProtected(designId)).toBe(true)

      const outputPart = await createReleasedPart({ name: 'WI Output' })
      const wi = await ItemService.create(
        'WorkInstruction',
        {
          itemNumber: `WI-${uniquePrefix}-EXEMPT`,
          revision: 'A',
          name: 'Exempt WI',
          state: 'Released',
          designId,
          outputPartId: outputPart.id,
        } as any,
        user.id,
        { bypassBranchProtection: true },
      )
      await testDb.db.insert(itemVersions).values({
        commitId: initialCommitId,
        itemId: wi.id,
        changeType: 'added',
      })

      const branchItem = await CheckoutService.checkout(
        { itemMasterId: wi.masterId, branchId: mainBranchId },
        user.id,
      )

      expect(branchItem.branchId).toBe(mainBranchId)
      expect(branchItem.checkedOutBy).toBe(user.id)

      // The contrast is the point: a Driven type on the same protected main is
      // still refused. If this half ever passes, the exemption has widened to
      // something it must not cover.
      const part = await createReleasedPart({ name: 'Still Refused' })
      await expect(
        CheckoutService.checkout(
          { itemMasterId: part.masterId, branchId: mainBranchId },
          user.id,
        ),
      ).rejects.toThrow(ValidationError)
    })
  })

  describe('createOnBranch', () => {
    // The type-specific row used to be written after the transaction had
    // already committed, so a type handler that refuses its input left the
    // base row, its branch tracking, the commit and the change order's scope
    // row behind with nothing to extend them — and `findById` spreads absent
    // type data, so the wreckage reads back as an ordinary fieldless item
    // rather than an error. A failed create must leave the branch untouched.
    it('leaves no branch content behind when the type handler refuses the item', async () => {
      const affectedBefore =
        await ChangeOrderService.getAffectedItems(changeOrderId)
      const branchRowsBefore = await testDb.db
        .select()
        .from(branchItems)
        .where(eq(branchItems.branchId, changeOrderBranchId))

      await expect(
        ItemService.createOnBranch(
          'WorkInstruction',
          {
            name: 'Procedure with no output part',
            // Names nothing: the handler's own existence check throws, from
            // inside what is now the creating transaction
            outputPartId: '00000000-0000-0000-0000-000000000000',
          } as any,
          changeOrderBranchId,
          'Added work instruction',
          user.id,
        ),
      ).rejects.toThrow(ValidationError)

      const strays = await testDb.db
        .select()
        .from(items)
        .where(
          and(
            eq(items.designId, designId),
            eq(items.itemType, 'WorkInstruction'),
          ),
        )
      expect(strays).toHaveLength(0)

      const branchRowsAfter = await testDb.db
        .select()
        .from(branchItems)
        .where(eq(branchItems.branchId, changeOrderBranchId))
      expect(branchRowsAfter).toHaveLength(branchRowsBefore.length)

      expect(
        await ChangeOrderService.getAffectedItems(changeOrderId),
      ).toHaveLength(affectedBefore.length)
    })
  })

  // Note: saveChanges tests removed due to transaction complexity causing timeouts
  // These are covered by E2E tests instead

  // Work-instruction content lives in sub-tables keyed by the item version
  // id — a revision working copy must carry all of it or the ECO revise flow
  // silently loses the instruction content.
  describe('work instruction revision copies', () => {
    it('copies extension row, operations, steps, and part attachments', async () => {
      const outputPart = await createReleasedPart({ name: 'Output Part' })
      const wi = await ItemService.create(
        'WorkInstruction',
        {
          itemNumber: `WI-${uniquePrefix}-COPY`,
          revision: 'A',
          name: 'Released WI',
          state: 'Released',
          designId,
          description: 'Assembly instructions',
          estimatedTime: 45,
          outputPartId: outputPart.id,
        } as any,
        user.id,
        { bypassBranchProtection: true },
      )
      await testDb.db.insert(itemVersions).values({
        commitId: initialCommitId,
        itemId: wi.id,
        changeType: 'added',
      })

      const op = takeFirst(
        await testDb.db
          .insert(workInstructionOperations)
          .values({
            workInstructionId: wi.id,
            orderIndex: 0,
            title: 'Assembly',
          })
          .returning(),
      )
      await testDb.db.insert(workInstructionSteps).values([
        {
          workInstructionId: wi.id,
          operationId: op.id,
          orderIndex: 0,
          title: 'Step in operation',
          content: { blocks: [] },
        },
        {
          workInstructionId: wi.id,
          operationId: null,
          orderIndex: 1,
          title: 'Ungrouped step',
          content: { blocks: [] },
        },
      ])
      const attachedPart = await createReleasedPart({ name: 'Attached Part' })
      await testDb.db.insert(workInstructionPartAttachments).values({
        workInstructionId: wi.id,
        partId: attachedPart.id,
        inheritToMBOM: true,
        createdBy: user.id,
      })

      const { workingCopy } =
        await ChangeOrderService.createRevisionWorkingCopy(
          wi,
          changeOrderBranchId,
          user.id,
        )

      const [wcExt] = await testDb.db
        .select()
        .from(workInstructions)
        .where(eq(workInstructions.itemId, workingCopy.id))
        .limit(1)
      expect(wcExt!.description).toBe('Assembly instructions')
      expect(wcExt!.estimatedTime).toBe(45)

      const wcOps = await testDb.db
        .select()
        .from(workInstructionOperations)
        .where(eq(workInstructionOperations.workInstructionId, workingCopy.id))
      expect(wcOps.length).toBe(1)
      expect(wcOps[0]!.title).toBe('Assembly')
      expect(wcOps[0]!.id).not.toBe(op.id) // new id, not shared

      const wcSteps = await testDb.db
        .select()
        .from(workInstructionSteps)
        .where(eq(workInstructionSteps.workInstructionId, workingCopy.id))
      expect(wcSteps.length).toBe(2)
      const grouped = wcSteps.find((s) => s.title === 'Step in operation')
      const ungrouped = wcSteps.find((s) => s.title === 'Ungrouped step')
      expect(grouped!.operationId).toBe(wcOps[0]!.id) // remapped to the copy
      expect(ungrouped!.operationId).toBeNull()

      const wcAttachments = await testDb.db
        .select()
        .from(workInstructionPartAttachments)
        .where(
          eq(workInstructionPartAttachments.workInstructionId, workingCopy.id),
        )
      expect(wcAttachments.length).toBe(2)

      // The output part has to survive the revision: it is what the new
      // version's designId is derived from, so losing the flag would leave the
      // working copy in a design with nothing anchoring it there.
      const wcOutput = wcAttachments.find((a) => a.isOutput)
      expect(wcOutput!.partId).toBe(outputPart.id)

      const wcExtra = wcAttachments.find((a) => !a.isOutput)
      expect(wcExtra!.partId).toBe(attachedPart.id)
      expect(wcExtra!.inheritToMBOM).toBe(true)
    })
  })
})
