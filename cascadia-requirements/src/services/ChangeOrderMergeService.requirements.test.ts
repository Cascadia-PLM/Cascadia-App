// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Cascadia PLM LLC

/**
 * ChangeOrderMergeService — release, on this module's items: a requirement
 * authored on a change-order branch (its lifecycle releases from a state it
 * is not created in), and the traceability a revision has to carry across.
 * Split from core's `ChangeOrderMergeService.test.ts`, whose fixtures the
 * setup here repeats.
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
import { and, eq, inArray, isNotNull } from 'drizzle-orm'
import { RequirementService } from './RequirementService'
import { VerificationService } from './VerificationService'
import type { TestUser } from '@/__tests__/fixtures/users'
import type { PersistedItem } from '@cascadia/commons/items/types/base'
import { TestDatabase } from '@/__tests__/helpers/db'
import { insertTestUser } from '@/__tests__/fixtures/users'
import {
  branchItems,
  changeOrderAffectedItems,
  itemRelationships,
  items,
  lifecycleDefinitions,
  lifecycleInstances,
  programMembers,
  programs,
} from '@/db/schema'
import { ItemTypeRegistry } from '@/items/registry'
import { seedStandardPartLifecycle } from '@/__tests__/fixtures/lifecycles'
import { takeFirst } from '@/db/take-first'
import { ValidationError } from '@/errors'
import { ChangeOrderService } from '@/items/services/ChangeOrderService'
import { ItemRelationshipService } from '@/items/services/ItemRelationshipService'
import { ItemService } from '@/items/services/ItemService'
import { seedRequirementLifecycle } from '@/requirements/testing/lifecycles'
import { ChangeOrderMergeService } from '@/services/ChangeOrderMergeService'
import { DesignService } from '@/services/DesignService'
import { LifecycleService } from '@/services/LifecycleService'
import { ThreadCacheService } from '@/services/ThreadCacheService'
import { ThreadService } from '@/services/ThreadService'

// Import to register item types
import '@/items/registerItemTypes.server'

// Well-known test workflow ID for ChangeOrderMergeService ECO workflow
const MERGE_TEST_WORKFLOW_ID = '00000000-0000-4000-8000-000000000201'

describe('ChangeOrderMergeService with Requirements items', () => {
  const testDb = new TestDatabase()
  let user: TestUser
  let designId: string
  let workflowId: string
  let uniquePrefix: string

  beforeAll(async () => {
    await testDb.setup()

    // System user + Part lifecycle + Part item-type link via shared fixture
    await seedStandardPartLifecycle(testDb.db)
    // Requirements release from a state they are not created in — the shape
    // the "authored on the ECO branch" scenarios turn on
    await seedRequirementLifecycle(testDb.db)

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

    // The creator is not automatically a member when the row is inserted
    // directly (ProgramService.create is what enrols them), and reaching a
    // change order now requires reaching one of its designs.
    await testDb.db.insert(programMembers).values({
      programId: program.id,
      userId: user.id,
      role: 'admin',
      invitedBy: user.id,
    })

    // Create test design with main branch
    const design = await DesignService.create(
      {
        programId: program.id,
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

  describe('items authored on the ECO branch', () => {
    // Requirements release from 'Approved', not from the state they are
    // created in — the shape that made this fail. Creating one on the branch
    // is the author's whole interaction: no checkout, no affected-items call.
    async function authorRequirementOnChangeOrder() {
      const changeOrder = await createChangeOrder()
      const changeOrderDesign = await ChangeOrderService.addDesign(
        changeOrder.id,
        designId,
        user.id,
      )
      const { item } = await ItemService.createOnBranch(
        'Requirement',
        {
          itemNumber: `REQ-${uniquePrefix}-${Math.random().toString(36).slice(2, 6)}`,
          revision: '-',
          name: 'Authored under this ECO',
          designId,
        } as any,
        changeOrderDesign.branchId!,
        'Authored on the ECO',
        user.id,
      )
      // Read the row back so the assertions get the stored item, not the
      // partial shape `BaseItem` allows
      const created = takeFirst(
        await testDb.db.select().from(items).where(eq(items.id, item.id!)),
      )
      return { eco: changeOrder, item: created }
    }

    it('lists them in scope, even though release does not map from their state', async () => {
      const { eco: changeOrder, item } = await authorRequirementOnChangeOrder()

      // The state it was created in is not the one `release` maps from
      expect(item.state).toBe('Draft')
      expect(
        await LifecycleService.canApplyAction(
          'Requirement',
          item.state,
          'release',
        ),
      ).toMatchObject({ valid: false })

      const affected = await ChangeOrderService.getAffectedItems(changeOrder.id)
      const listed = affected.find(
        (a) => a.affectedItemMasterId === item.masterId,
      )
      expect(listed).toBeDefined()
      expect(listed?.changeAction).toBe('release')
    })

    it('releases them without any manual scope work', async () => {
      const { eco: changeOrder, item } = await authorRequirementOnChangeOrder()

      // Deliberately not approveChangeOrder(): its registration loop is what this
      // path must no longer need.
      await testDb.db
        .update(items)
        .set({ state: 'Approved' })
        .where(eq(items.id, changeOrder.id))
      await testDb.db
        .update(lifecycleInstances)
        .set({ currentState: 'Approved' })
        .where(eq(lifecycleInstances.itemId, changeOrder.id))

      await ChangeOrderMergeService.merge(changeOrder.id, user.id)

      const versions = await testDb.db
        .select()
        .from(items)
        .where(eq(items.masterId, item.masterId))
      const released = versions.find((v) => v.isCurrent)
      expect(released?.state).toBe('Released')
      expect(released?.revision).toBe('A')
    })

    it('previews as releasable rather than reporting a lifecycle violation', async () => {
      const { eco: changeOrder } = await authorRequirementOnChangeOrder()

      const preview = await ChangeOrderMergeService.previewMerge(changeOrder.id)

      expect(preview.validationIssues).toEqual([])
      expect(preview.totalItems).toBe(1)
    })

    it('reports branch content the change order does not list, before release', async () => {
      const { eco: changeOrder, item } = await authorRequirementOnChangeOrder()

      // Scope removed behind the merge's back — legacy rows, or content that
      // arrived by some path that never registered it
      await testDb.db
        .delete(changeOrderAffectedItems)
        .where(eq(changeOrderAffectedItems.changeOrderId, changeOrder.id))

      const preview = await ChangeOrderMergeService.previewMerge(changeOrder.id)

      expect(preview.canRelease).toBe(false)
      expect(
        preview.validationIssues.some((issue) =>
          issue.includes(item.itemNumber),
        ),
      ).toBe(true)
      // …and the release itself still refuses, for the same reason
      await expect(
        ChangeOrderMergeService.merge(changeOrder.id, user.id),
      ).rejects.toThrow(ValidationError)
    })
  })

  // ================================================================
  // Traceability across a revision
  //
  // A relationship names one item version, and the merge rebuilds only the
  // OUTGOING edges of the items the change order touched. Links that point AT
  // a revised item belong to whatever sits on the other end - a test case, a
  // satisfying part - and nothing in the release moves them, so they keep
  // naming the row the release superseded. Invariant: releasing a revision
  // never costs the item the coverage its predecessor had.
  // ================================================================

  describe('incoming traceability survives a revision', () => {
    async function createRequirement(suffix: string): Promise<PersistedItem> {
      return ItemService.create<PersistedItem>(
        'Requirement',
        {
          itemNumber: `REQ-${uniquePrefix}-${suffix}`,
          revision: 'A',
          name: `Test Requirement ${suffix}`,
          designId,
        } as PersistedItem,
        user.id,
      )
    }

    async function createTestCase(suffix: string): Promise<PersistedItem> {
      return ItemService.create<PersistedItem>(
        'TestCase',
        {
          itemNumber: `TC-${uniquePrefix}-${suffix}`,
          revision: 'A',
          name: `Test Case ${suffix}`,
          designId,
        } as PersistedItem,
        user.id,
      )
    }

    /** The row of `masterId` the design is currently working from. */
    async function currentRevision(masterId: string) {
      const rows = await testDb.db
        .select()
        .from(items)
        .where(and(eq(items.masterId, masterId), eq(items.isCurrent, true)))
      return takeFirst(rows, 'current revision')
    }

    it('carries verification and satisfaction onto the new revision', async () => {
      const requirement = await createRequirement('trace')
      const testCase = await createTestCase('trace')
      const part = await createPart('trace-sat')

      // Linked while the design is still open, then released: this is the
      // state a design is in before its first change order.
      await RequirementService.linkVerification(
        requirement.id,
        [testCase.id],
        user.id,
      )
      await RequirementService.linkSatisfaction(
        requirement.id,
        [part.id!],
        user.id,
      )
      // Verified means the test passed, not that it is linked: the status is
      // derived from the execution, and the revision must keep it.
      await VerificationService.recordExecution(
        testCase.id,
        { status: 'Passed' },
        user.id,
      )
      await testDb.db
        .update(items)
        .set({ state: 'Released' })
        .where(eq(items.id, requirement.id))

      // A thread cached for the requirement read its claims off this row.
      // The release moves them, so the entry must not survive it.
      const threadRequest = { itemId: requirement.id }
      await ThreadCacheService.cacheThread(
        threadRequest,
        await ThreadService.getThread(threadRequest),
        1,
      )
      expect(await ThreadCacheService.getCachedThread(threadRequest)).not.toBe(
        null,
      )

      // An ECO that revises the requirement and nothing else.
      const changeOrder = await createChangeOrder()
      await testDb.db.insert(changeOrderAffectedItems).values({
        changeOrderId: changeOrder.id,
        affectedItemId: requirement.id,
        affectedItemMasterId: requirement.masterId,
        changeAction: 'revise',
        currentState: 'Released',
        currentRevision: 'A',
        targetRevision: 'B',
        createdBy: user.id,
      })
      await approveChangeOrder(changeOrder.id)
      await ChangeOrderMergeService.merge(changeOrder.id, user.id)

      expect(await ThreadCacheService.getCachedThread(threadRequest)).toBe(null)

      const revised = await currentRevision(requirement.masterId)
      expect(revised.id).not.toBe(requirement.id)

      const verifying = await RequirementService.getVerifyingTests(revised.id)
      expect(verifying.map((t) => t.id)).toEqual([testCase.id])

      const satisfying = await RequirementService.getSatisfyingItems(revised.id)
      expect(satisfying.map((i) => i.id)).toEqual([part.id])

      // ...and read from the other end, the link names the new revision
      // rather than the row the release superseded.
      expect(
        (await RequirementService.getRequirementsSatisfiedBy(part.id)).map(
          (r) => r.id,
        ),
      ).toEqual([revised.id])
      expect(
        (await RequirementService.getRequirementsVerifiedBy(testCase.id)).map(
          (r) => r.id,
        ),
      ).toEqual([revised.id])

      // ...and the coverage report agrees that the links are there: the
      // revision is satisfied, not raised as a fresh gap. Its verification is
      // another matter. The claim was affirmed against the row the release
      // superseded, so it is suspect now, and a claim under review is not
      // evidence - the requirement changed, and whether the test still
      // verifies it is exactly the open question. The derived status rode the
      // revision; affirming the claim is all it takes.
      const before = await RequirementService.getCoverage(designId)
      expect(before.satisfied).toBe(1)
      expect(before.suspect).toBe(1)
      expect(before.verified).toBe(0)

      const [claim] = verifying
      expect(claim?.suspect).toBe(true)
      await ItemRelationshipService.affirmRelationship(
        claim!.relationshipId,
        user.id,
      )
      const after = await RequirementService.getCoverage(designId)
      expect(after.satisfied).toBe(1)
      expect(after.verified).toBe(1)
      // The satisfaction claim is still under review; that is its own call.
      expect(after.suspect).toBe(1)
    })

    /**
     * The derive hierarchy runs on `requirements.parent_requirement_id`, not on
     * the edge table, and was the one traceability read the edge-table fix
     * left uncovered. The column names the parent row that was current at
     * derive time and is never re-pointed — the type handler copies it onto
     * every later revision of the child — so after the parent is revised
     * through an ECO the read by exact id inverts: the current parent row
     * reported no children at all, while the row it superseded reported
     * every historical row of every child, two or three per child.
     */
    it('keeps the derive hierarchy pointing at the revised parent', async () => {
      const parent = await createRequirement('derive-parent')
      const first = await RequirementService.deriveRequirement(
        parent.id,
        { name: 'Derived One' },
        user.id,
      )
      const second = await RequirementService.deriveRequirement(
        parent.id,
        { name: 'Derived Two' },
        user.id,
      )
      await testDb.db
        .update(items)
        .set({ state: 'Released' })
        .where(inArray(items.id, [parent.id, first.id!, second.id!]))

      // An ECO that revises the parent and nothing else — the children are
      // untouched, so nothing re-points what they name.
      const changeOrder = await createChangeOrder()
      await testDb.db.insert(changeOrderAffectedItems).values({
        changeOrderId: changeOrder.id,
        affectedItemId: parent.id,
        affectedItemMasterId: parent.masterId,
        changeAction: 'revise',
        currentState: 'Released',
        currentRevision: 'A',
        targetRevision: 'B',
        createdBy: user.id,
      })
      await approveChangeOrder(changeOrder.id)
      await ChangeOrderMergeService.merge(changeOrder.id, user.id)

      const revised = await currentRevision(parent.masterId)
      expect(revised.id).not.toBe(parent.id)

      // Downward: the revised parent reports both children, one row each —
      // it used to report none. This count is also what numbers the next
      // derived child, so `-D3` follows from it rather than `-D1` or `-D5`.
      const children = await RequirementService.getChildRequirements(revised.id)
      expect(children.map((c) => c.id).sort()).toEqual(
        [first.id!, second.id!].sort(),
      )

      // Upward: each child answers with the revision that replaced the row it
      // names, rather than the superseded row itself.
      expect(
        (await RequirementService.getParentRequirement(first.id!))?.id,
      ).toBe(revised.id)
      expect(
        (await RequirementService.getParentRequirement(second.id!))?.id,
      ).toBe(revised.id)

      // Reading the superseded parent row still reports the children derived
      // from it — a row inherits nothing, so an old revision reports what it
      // had — but as two children, not as every historical row of them.
      const fromSuperseded = await RequirementService.getChildRequirements(
        parent.id,
      )
      expect(fromSuperseded.map((c) => c.id).sort()).toEqual(
        [first.id!, second.id!].sort(),
      )
    })

    /**
     * The other end of the same link. A revision copies the item's OUTGOING
     * edges onto its working copy, so after PN-001 rev B is released both rev
     * A and rev B claim to satisfy the requirement and the reader listed the
     * part twice, once Released and once Superseded.
     */
    async function reviseTheSatisfyingPart(
      beforeRelease?: (ctx: {
        workingCopyId: string
        requirementId: string
        otherId: string
      }) => Promise<void>,
    ) {
      // Two requirements, so the link the change order KEEPS still reads
      // afterwards — the surviving link is what distinguishes a surgical
      // removal from everything having disappeared.
      const requirement = await createRequirement('src')
      const other = await createRequirement('src-other')
      const part = await createPart('src-sat')
      await RequirementService.linkSatisfaction(
        requirement.id,
        [part.id!],
        user.id,
      )
      await RequirementService.linkSatisfaction(other.id, [part.id!], user.id)
      await testDb.db
        .update(items)
        .set({ state: 'Released' })
        .where(eq(items.id, part.id))

      const changeOrder = await createChangeOrder()
      const { branchItem } = await ChangeOrderService.checkoutItem(
        changeOrder.id,
        part.id,
        user.id,
      )
      await beforeRelease?.({
        workingCopyId: branchItem.currentItemId!,
        requirementId: requirement.id,
        otherId: other.id,
      })
      await approveChangeOrder(changeOrder.id)
      await ChangeOrderMergeService.merge(changeOrder.id, user.id)

      return { requirement, other, part }
    }

    it('lists a revised satisfying item once, at its new revision', async () => {
      const { requirement, part } = await reviseTheSatisfyingPart()

      const satisfying = await RequirementService.getSatisfyingItems(
        requirement.id,
      )
      expect(satisfying).toHaveLength(1)
      expect(satisfying[0]!.state).toBe('Released')
      expect(satisfying[0]!.id).not.toBe(part.id)
    })

    it('counts a revised satisfying item once in coverage', async () => {
      await reviseTheSatisfyingPart()

      const coverage = await RequirementService.getCoverage(designId)
      expect(coverage.satisfied).toBe(2)
      expect(coverage.totalRequirements).toBe(2)
    })

    it('does not resurrect a link the revision dropped', async () => {
      // Why the superseded source is dropped rather than followed forward: the
      // new revision carries its own copy of the edge whenever it still means
      // it, so redirecting the old row's edge would re-assert a link this
      // change order deleted on purpose.
      const { requirement, other } = await reviseTheSatisfyingPart(
        async ({ workingCopyId, requirementId }) => {
          const [edge] = await testDb.db
            .select()
            .from(itemRelationships)
            .where(
              and(
                eq(itemRelationships.sourceId, workingCopyId),
                eq(itemRelationships.targetId, requirementId),
                eq(itemRelationships.relationshipType, 'SATISFIES'),
              ),
            )
          await ItemService.removeRelationship(edge!.id, user.id)
        },
      )

      // The link this ECO removed is gone...
      expect(
        await RequirementService.getSatisfyingItems(requirement.id),
      ).toHaveLength(0)
      // ...and the one it kept still reads, so this is not just "everything
      // disappeared".
      expect(
        await RequirementService.getSatisfyingItems(other.id),
      ).toHaveLength(1)

      const coverage = await RequirementService.getCoverage(designId)
      expect(coverage.satisfied).toBe(1)
    })
  })
})
