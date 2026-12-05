// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Cascadia PLM LLC

/**
 * ChangeOrderMergeService Tests
 *
 * Integration tests for the ChangeOrderMergeService class.
 * Tests cover change order merge, conflict detection, and revision assignment.
 *
 * Run: npm run test -- src/services/ChangeOrderMergeService.test.ts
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
import { and, eq, isNotNull } from 'drizzle-orm'
import type { TestUser } from '@/__tests__/fixtures/users'
import { ItemService } from '@/items/services/ItemService'
import { ChangeOrderService } from '@/items/services/ChangeOrderService'
import { ChangeOrderMergeService } from '@/services/ChangeOrderMergeService'
import { BranchService } from '@/services/BranchService'
import { DesignService } from '@/services/DesignService'
import { TestDatabase } from '@/__tests__/helpers/db'
import { insertTestUser } from '@/__tests__/fixtures/users'
import {
  branchItems,
  changeOrderDesigns,
  designs,
  items,
  lifecycleDefinitions,
  lifecycleInstances,
  programMembers,
  programs,
} from '@/db/schema'
import { upstreamChanges } from '@/db/schema/upstream-changes'
import { ItemTypeRegistry } from '@/items/registry'
import { seedStandardPartLifecycle } from '@/__tests__/fixtures/lifecycles'
import { takeFirst } from '@/db/take-first'

// Import to register item types
import '@/items/registerItemTypes.server'

// Well-known test workflow ID for ChangeOrderMergeService ECO workflow
const MERGE_TEST_WORKFLOW_ID = '00000000-0000-4000-8000-000000000201'

describe('ChangeOrderMergeService', () => {
  const testDb = new TestDatabase()
  let user: TestUser
  let programId: string
  let designId: string
  let workflowId: string
  let uniquePrefix: string

  beforeAll(async () => {
    await testDb.setup()

    // System user + Part lifecycle + Part item-type link via shared fixture
    await seedStandardPartLifecycle(testDb.db)

    // ECO workflow is specific to these merge tests — unique ID avoids races
    // with other test files that define their own ECO workflows.
    await testDb.db
      .insert(lifecycleDefinitions)
      .values({
        id: MERGE_TEST_WORKFLOW_ID,
        name: 'Test ECO Workflow - MergeService',
        version: 1,
        workflowType: 'strict',
        definition: {
          states: [
            { id: 'Draft', name: 'Draft', isInitial: true, isFinal: false },
            {
              id: 'Submitted',
              name: 'Submitted',
              isInitial: false,
              isFinal: false,
            },
            {
              id: 'Approved',
              name: 'Approved',
              isInitial: false,
              isFinal: false,
            },
            {
              id: 'Released',
              name: 'Released',
              isInitial: false,
              isFinal: true,
              finalKind: 'release',
            },
          ],
          transitions: [
            {
              id: 't1',
              name: 'Submit',
              fromStateId: 'Draft',
              toStateId: 'Submitted',
            },
            {
              id: 't2',
              name: 'Approve',
              fromStateId: 'Submitted',
              toStateId: 'Approved',
            },
            {
              id: 't3',
              name: 'Release',
              fromStateId: 'Approved',
              toStateId: 'Released',
            },
          ],
          applicableItemTypes: ['ChangeOrder'],
        },
        isActive: true,
        lifecycleType: 'Driving',
      })
      .onConflictDoNothing()

    workflowId = MERGE_TEST_WORKFLOW_ID

    // Reload ItemTypeRegistry to pick up the Part lifecycle
    await ItemTypeRegistry.reload()
  })

  afterAll(async () => {
    await testDb.teardown()
  })

  beforeEach(async () => {
    await testDb.beginTransaction()

    // Generate unique prefix for this test run
    uniquePrefix = `T${Date.now()}-${Math.random().toString(36).slice(2, 6).toUpperCase()}`

    // Create test user
    user = await insertTestUser(testDb.db)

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

    // The creator is not automatically a member when the row is inserted
    // directly (ProgramService.create is what enrols them), and reaching a
    // change order now requires reaching one of its designs.
    await testDb.db.insert(programMembers).values({
      programId,
      userId: user.id,
      role: 'admin',
      invitedBy: user.id,
    })

    // Create test design with main branch
    const design = await DesignService.create(
      {
        programId,
        name: 'Test Design',
        code: `DESIGN-${uniquePrefix}`,
        designType: 'Engineering',
      },
      user.id,
    )

    designId = design.id!
  })

  afterEach(async () => {
    await testDb.rollback()
  })

  // Helper to create a part
  async function createPart(suffix: string = '', state: string = 'Draft') {
    return ItemService.create(
      'Part',
      {
        itemNumber: `PN-${uniquePrefix}-${suffix || Math.random().toString(36).slice(2, 6)}`,
        revision: 'A',
        name: `Test Part ${suffix}`,
        designId,
        state,
      } as any,
      user.id,
    )
  }

  // Helper to create a change order
  // Note: ChangeOrders use auto-generated item numbers
  async function createChangeOrder() {
    const changeOrder = await ItemService.create(
      'ChangeOrder',
      {
        // itemNumber is auto-generated for ChangeOrders
        revision: '-',
        name: 'Test ECO',
        changeType: 'ECO',
        priority: 'medium',
        reasonForChange: 'Test',
      } as any,
      user.id,
    )

    // Start workflow instance for the ECO
    await testDb.db.insert(lifecycleInstances).values({
      workflowDefinitionId: workflowId,
      itemId: changeOrder.id,
      currentState: 'Draft',
    })

    return changeOrder
  }

  // Helper to approve an ECO (skip workflow for testing)
  async function approveChangeOrder(changeOrderId: string) {
    // Real change orders accumulate their affected items as branch content is
    // created - CheckoutService registers each one, so what merges and what
    // reviewers approved are the same set, and the merge refuses to release
    // branch content the change order does not list. These fixtures insert
    // branch rows directly, so mirror that registration before releasing.
    const changeOrderDesignsForSync =
      await ChangeOrderService.getChangeOrderDesigns(changeOrderId)
    for (const changeOrderDesign of changeOrderDesignsForSync) {
      if (!changeOrderDesign.branchId) continue
      const branchRows = await testDb.db
        .select()
        .from(branchItems)
        .where(
          and(
            eq(branchItems.branchId, changeOrderDesign.branchId),
            isNotNull(branchItems.changeType),
          ),
        )
      for (const row of branchRows) {
        await ChangeOrderService.registerBranchChange(
          changeOrderDesign.branchId,
          row.itemMasterId,
          row.currentItemId,
          user.id,
        )
      }
    }

    await testDb.db
      .update(items)
      .set({ state: 'Approved' })
      .where(eq(items.id, changeOrderId))

    await testDb.db
      .update(lifecycleInstances)
      .set({ currentState: 'Approved' })
      .where(eq(lifecycleInstances.itemId, changeOrderId))
  }

  describe('upstream change notification to derived MBOMs', () => {
    it('notifies MBOMs derived from the design when an ECO branch merges', async () => {
      // Regression: notifyDerivedMboms had no caller anywhere, so
      // upstream_changes was never written and the whole MBOM
      // upstream-review feature was unreachable — GET upstream-changes could
      // only ever return empty.
      const part = await createPart('upstream-notify', 'Released')
      const mainBranch = await BranchService.getMainBranch(designId)

      await testDb.db.insert(branchItems).values({
        branchId: mainBranch!.id,
        itemMasterId: part.masterId!,
        currentItemId: part.id,
        baseItemId: part.id,
        changeType: null,
      })

      // A Manufacturing design derived from this one. Inserted directly:
      // MbomService.createFromEbom is the only legal producer, and this test
      // only needs the sourceDesignId link it establishes.
      const mbom = takeFirst(
        await testDb.db
          .insert(designs)
          .values({
            programId,
            name: 'Derived MBOM',
            code: `MBOM-${uniquePrefix}`,
            designType: 'Manufacturing',
            sourceDesignId: designId,
            createdBy: user.id,
          })
          .returning(),
      )

      const changeOrder = await createChangeOrder()
      const { branch } = await BranchService.getOrCreateChangeOrderBranch(
        designId,
        changeOrder.id,
        user.id,
      )

      const workingCopy = takeFirst(
        await testDb.db
          .insert(items)
          .values({
            itemNumber: part.itemNumber,
            itemType: 'Part',
            revision: '-',
            name: 'Branch Working Copy',
            state: 'Draft',
            masterId: part.masterId,
            designId: part.designId,
            isCurrent: false,
            createdBy: user.id,
            modifiedBy: user.id,
          })
          .returning(),
      )

      await testDb.db.insert(branchItems).values({
        branchId: branch.id,
        itemMasterId: part.masterId!,
        currentItemId: workingCopy.id,
        baseItemId: part.id,
        changeType: 'modified',
      })

      await testDb.db.insert(changeOrderDesigns).values({
        changeOrderId: changeOrder.id,
        designId: designId,
        branchId: branch.id,
        mergeStatus: 'pending',
      })

      await approveChangeOrder(changeOrder.id)
      await ChangeOrderMergeService.merge(changeOrder.id, user.id)

      const notifications = await testDb.db
        .select()
        .from(upstreamChanges)
        .where(eq(upstreamChanges.targetDesignId, mbom.id))

      expect(notifications.length).toBe(1)
      expect(notifications[0]!.sourceDesignId).toBe(designId)
      expect(notifications[0]!.sourceEcoId).toBe(changeOrder.id)
      expect(notifications[0]!.status).toBe('pending')

      // The payload must describe the change well enough to review it.
      const changed = notifications[0]!.changedItems
      expect(changed.length).toBe(1)
      expect(changed[0]!.masterId).toBe(part.masterId)
      expect(changed[0]!.itemNumber).toBe(part.itemNumber)
      expect(changed[0]!.changeType).toBe('modified')
      expect(changed[0]!.previousRevision).toBe('A')
      expect(changed[0]!.newRevision).toBe('B')
    })

    it('does not notify when the design has no derived MBOMs', async () => {
      const part = await createPart('upstream-none', 'Released')
      const mainBranch = await BranchService.getMainBranch(designId)

      await testDb.db.insert(branchItems).values({
        branchId: mainBranch!.id,
        itemMasterId: part.masterId!,
        currentItemId: part.id,
        baseItemId: part.id,
        changeType: null,
      })

      const changeOrder = await createChangeOrder()
      const { branch } = await BranchService.getOrCreateChangeOrderBranch(
        designId,
        changeOrder.id,
        user.id,
      )

      const workingCopy = takeFirst(
        await testDb.db
          .insert(items)
          .values({
            itemNumber: part.itemNumber,
            itemType: 'Part',
            revision: '-',
            name: 'Branch Working Copy',
            state: 'Draft',
            masterId: part.masterId,
            designId: part.designId,
            isCurrent: false,
            createdBy: user.id,
            modifiedBy: user.id,
          })
          .returning(),
      )

      await testDb.db.insert(branchItems).values({
        branchId: branch.id,
        itemMasterId: part.masterId!,
        currentItemId: workingCopy.id,
        baseItemId: part.id,
        changeType: 'modified',
      })

      await testDb.db.insert(changeOrderDesigns).values({
        changeOrderId: changeOrder.id,
        designId: designId,
        branchId: branch.id,
        mergeStatus: 'pending',
      })

      await approveChangeOrder(changeOrder.id)
      await ChangeOrderMergeService.merge(changeOrder.id, user.id)

      const notifications = await testDb.db
        .select()
        .from(upstreamChanges)
        .where(eq(upstreamChanges.sourceDesignId, designId))

      expect(notifications.length).toBe(0)
    })
  })

  // ================================================================
  // Revision base for affected items with no branch content
  //
  // `change_order_affected_items.affected_item_id` pins the item row that was
  // current when the item was added to the change order. Every pass that acts
  // on affected items rather than branch content bumped that pinned revision,
  // so a change order listing a master another change order has since
  // released minted a letter from a stale base: one letter behind re-minted a
  // letter that already exists (a unique violation the serializable retry can
  // only reproduce, never resolve), and two or more behind minted a letter
  // below main's current one - which collides only where the letters in
  // between exist, and otherwise becomes current and walks the master's
  // revision backwards.
  //
  // These passes are what make the stale pin reachable in the first place.
  // Only the branch merge and the branchless working-copy arm call
  // `supersedePriorVersions`; a `revise` with no working copy goes through
  // `ItemService.revise`, which clears `isCurrent` and leaves the row it
  // replaced in its old state. A prior revision that is still "Released"
  // passes `canApplyAction`, so nothing stops a second change order that
  // pinned it from releasing it again.
  //
  // Invariant: whatever a change order pinned, releasing a `revise` mints the
  // letter after main's current revision, and leaves exactly one current row.
  // ================================================================
})
