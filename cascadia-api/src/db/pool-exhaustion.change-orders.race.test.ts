// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Cascadia PLM LLC

/**
 * More simultaneous writers than database connections: change orders
 *
 * The rule and the reasons are in `pool-exhaustion.race.test.ts` beside this
 * file: code that holds a database connection never waits for a second one.
 *
 * Change orders have a file of their own because they are where it matters
 * most. Creating one, scoping it and releasing it each touch several designs
 * and most of the services, so they hold a connection longer than anything
 * else does — and a release that is cut off half way is the one outcome a PLM
 * cannot have.
 *
 * Run: npx vitest run cascadia-api/src/db/pool-exhaustion.change-orders.race.test.ts
 */

import { expect, it } from 'vitest'
import { and, eq } from 'drizzle-orm'
import { LIFECYCLE_IDS } from '@cascadia/commons/items/lifecycle-ids'
import type { SeededScope } from '@/__tests__/helpers/concurrent-db'
import type { PoolScenario } from '@/__tests__/helpers/small-pool'
import {
  changeOrderBranch,
  createAssembly,
  createChangeOrder,
  createDesign,
  createPart,
  createPartOnBranch,
  createReleasedPart,
  moveChangeOrder,
  unique,
} from '@/__tests__/fixtures/pool-scenarios'
import {
  SmallPoolDatabase,
  describePoolScenarios,
  expectAllFinished,
  series,
} from '@/__tests__/helpers/small-pool'
import {
  branchItems,
  changeOrderAffectedItems,
  changeOrderDesigns,
  items,
} from '@/db/schema'
import { pgErrorCode } from '@/db/retry'
import { ChangeOrderService } from '@/items/services/ChangeOrderService'
import { ApprovalService } from '@/lifecycles/ApprovalService'
import { LifecycleInstanceService } from '@/lifecycles/LifecycleInstanceService'
import { BranchService } from '@/services/BranchService'
import { CheckoutService } from '@/services/CheckoutService'
import { ConflictDetectionService } from '@/services/ConflictDetectionService'

// Import to register item types
import '@/items/registerItemTypes.server'

const pool = new SmallPoolDatabase()

/** Every design each of the caller's released change orders covers is merged. */
async function expectReleased(userId: string, designs: number) {
  const merged = await pool.db
    .select({ mergeStatus: changeOrderDesigns.mergeStatus })
    .from(changeOrderDesigns)
    .innerJoin(items, eq(items.id, changeOrderDesigns.changeOrderId))
    .where(
      and(
        eq(items.createdBy, userId),
        eq(items.itemType, 'ChangeOrder'),
        eq(items.state, 'Approved'),
      ),
    )
  expect(merged).toHaveLength(designs)
}

/**
 * Release a change order, trying again when the database asks for that.
 *
 * Merges are serializable, so releases that overlap may be told to retry
 * (SQLSTATE 40001) — which is an answer, and a transition may be repeated. How
 * many releases can overlap before that happens is not the question here.
 */
async function release(scope: SeededScope, changeOrderId: string) {
  for (let attempt = 1; ; attempt++) {
    try {
      return await moveChangeOrder(scope, changeOrderId, 'Approved')
    } catch (error) {
      if (pgErrorCode(error) !== '40001' || attempt === 10) throw error
    }
  }
}

const releaseOverSeveralDesigns: PoolScenario = {
  operation: 'releasing a change order over several designs',
  arrange: async (scope, callers) =>
    series(callers, async () => {
      const designIds = await series(2, () => createDesign(pool, scope))
      const changeOrderId = await createChangeOrder(scope, designIds)
      for (const designId of designIds) {
        const branchId = await changeOrderBranch(pool, changeOrderId, designId)
        await createPartOnBranch(scope, designId, branchId)
        await editOnBranch(scope, designId, branchId)
      }
      await moveChangeOrder(scope, changeOrderId, 'InReview')
      return () => release(scope, changeOrderId)
    }),
  expectStored: (scope, callers) => expectReleased(scope.user.id, callers * 2),
}

describePoolScenarios(pool, [
  {
    operation: 'creating a change order over several designs',
    arrange: async (scope, callers) => {
      const designIds = await series(2, () => createDesign(pool, scope))
      return Array.from(
        { length: callers },
        () => () => createChangeOrder(scope, designIds),
      )
    },
    expectStored: async (scope, callers) => {
      const links = await pool.db
        .select({ branchId: changeOrderDesigns.branchId })
        .from(changeOrderDesigns)
        .innerJoin(items, eq(items.id, changeOrderDesigns.changeOrderId))
        .where(eq(items.createdBy, scope.user.id))
      expect(links).toHaveLength(callers * 2)
      expect(links.every((link) => link.branchId !== null)).toBe(true)
    },
  },
  {
    operation: 'adding a design to a change order',
    arrange: async (scope, callers) => {
      const changeOrderId = await createChangeOrder(scope)
      const designIds = await series(callers, () => createDesign(pool, scope))
      return designIds.map(
        (designId) => () =>
          ChangeOrderService.addDesign(changeOrderId, designId, scope.user.id),
      )
    },
  },
  {
    operation: 'adding an affected item to revise',
    arrange: async (scope, callers) =>
      series(callers, async () => {
        const part = await createReleasedPart(scope)
        const changeOrderId = await createChangeOrder(scope)
        return () =>
          ChangeOrderService.addAffectedItem(
            changeOrderId,
            { affectedItemId: part.id, changeAction: 'revise' },
            scope.user.id,
          )
      }),
    expectStored: async (scope, callers) => {
      const affected = await pool.db
        .select({ workingCopyId: changeOrderAffectedItems.workingCopyId })
        .from(changeOrderAffectedItems)
        .where(eq(changeOrderAffectedItems.createdBy, scope.user.id))
      expect(affected).toHaveLength(callers)
      expect(affected.every((row) => row.workingCopyId !== null)).toBe(true)
    },
  },
  {
    operation:
      'adding an affected item of a design not yet on the change order',
    arrange: async (scope, callers) => {
      const covered = await createDesign(pool, scope)
      return series(callers, async () => {
        const designId = await createDesign(pool, scope)
        const part = await createReleasedPart(scope, { designId })
        const changeOrderId = await createChangeOrder(scope, [covered])
        return () =>
          ChangeOrderService.addAffectedItem(
            changeOrderId,
            { affectedItemId: part.id, changeAction: 'revise' },
            scope.user.id,
          )
      })
    },
  },
  {
    operation: 'adding a batch of affected items',
    arrange: async (scope, callers) =>
      series(callers, async () => {
        const parts = await series(2, () => createPart(scope))
        const changeOrderId = await createChangeOrder(scope)
        return () =>
          ChangeOrderService.addAffectedItemsBatch(
            changeOrderId,
            parts.map((part) => ({
              affectedItemId: part.id,
              changeAction: 'release' as const,
            })),
            scope.user.id,
          )
      }),
    expectStored: async (scope, callers) => {
      const affected = await pool.db
        .select({ id: changeOrderAffectedItems.id })
        .from(changeOrderAffectedItems)
        .where(eq(changeOrderAffectedItems.createdBy, scope.user.id))
      expect(affected).toHaveLength(callers * 2)
    },
  },
  {
    operation: 'checking an item out to a change order',
    arrange: async (scope, callers) =>
      series(callers, async () => {
        const part = await createReleasedPart(scope)
        const changeOrderId = await createChangeOrder(scope)
        return () =>
          ChangeOrderService.checkoutItem(changeOrderId, part.id, scope.user.id)
      }),
  },
  {
    operation: 'adopting a workspace into a change order',
    arrange: async (scope, callers) =>
      series(callers, async () => {
        const workspace = await BranchService.createWorkspaceBranch(
          scope.designId,
          scope.user.id,
          `ws-${unique()}`,
        )
        await createPartOnBranch(scope, scope.designId, workspace.id)
        const changeOrderId = await createChangeOrder(scope)
        return () =>
          ChangeOrderService.adoptWorkspaceItems(
            changeOrderId,
            workspace.id,
            scope.user.id,
          )
      }),
  },
  {
    operation: 'bringing a branch up to date with main',
    arrange: async (scope, callers) =>
      series(callers, async () => {
        const { parent, child } = await createAssembly(scope)
        const changeOrderId = await createChangeOrder(scope)
        const branchId = await changeOrderBranch(
          pool,
          changeOrderId,
          scope.designId,
        )
        await CheckoutService.checkout(
          { branchId, itemMasterId: parent.masterId },
          scope.user.id,
        )
        await CheckoutService.saveChanges(
          {
            branchId,
            itemId: parent.id,
            changes: { name: 'Edited' },
            commitMessage: 'edit',
          },
          scope.user.id,
        )
        const [tracked] = await pool.db
          .select({ id: branchItems.id })
          .from(branchItems)
          .where(
            and(
              eq(branchItems.branchId, branchId),
              eq(branchItems.itemMasterId, parent.masterId),
            ),
          )
        expect(child.id).not.toBe(parent.id)
        return () =>
          ConflictDetectionService.rebaseItem(
            tracked!.id,
            parent.id,
            scope.user.id,
          )
      }),
  },
  {
    operation: 'submitting a change order for review',
    arrange: async (scope, callers) => {
      const designId = await createDesign(pool, scope)
      const changeOrderIds = await series(callers, () =>
        createChangeOrder(scope, [designId]),
      )
      return changeOrderIds.map(
        (id) => () => moveChangeOrder(scope, id, 'InReview'),
      )
    },
  },
  {
    operation: 'voting on a change order',
    arrange: async (scope, callers) =>
      series(callers, async () => {
        const instanceId = await instanceInReview(scope)
        return () =>
          ApprovalService.submitApproval(
            instanceId,
            'InReview',
            scope.user.id,
            'approved',
          )
      }),
  },
  {
    operation: 'cancelling a change order',
    arrange: async (scope, callers) => {
      const designId = await createDesign(pool, scope)
      const changeOrderIds = await series(callers, () =>
        createChangeOrder(scope, [designId]),
      )
      return changeOrderIds.map(
        (id) => () => moveChangeOrder(scope, id, 'Cancelled'),
      )
    },
  },
  releaseOverSeveralDesigns,
  {
    operation: 'releasing items a change order only lists',
    arrange: async (scope, callers) =>
      series(callers, async () => {
        const designId = await createDesign(pool, scope)
        const drafts = await series(2, () => createPart(scope, { designId }))
        const changeOrderId = await createChangeOrder(scope, [designId])
        for (const part of drafts) {
          await ChangeOrderService.addAffectedItem(
            changeOrderId,
            { affectedItemId: part.id, changeAction: 'release' },
            scope.user.id,
          )
        }
        await moveChangeOrder(scope, changeOrderId, 'InReview')
        return () => release(scope, changeOrderId)
      }),
    expectStored: async (scope, callers) => {
      await expectReleased(scope.user.id, callers)
      const released = await pool.db
        .select({ revision: items.revision })
        .from(items)
        .where(
          and(
            eq(items.createdBy, scope.user.id),
            eq(items.itemType, 'Part'),
            eq(items.state, 'Released'),
          ),
        )
      expect(released).toHaveLength(callers * 2)
      expect(released.every((row) => row.revision === 'A')).toBe(true)
    },
  },
  {
    operation: 'retiring a released item',
    arrange: async (scope, callers) =>
      series(callers, async () => {
        const designId = await createDesign(pool, scope)
        const part = await createReleasedPart(scope, { designId })
        const changeOrderId = await createChangeOrder(scope, [designId])
        await ChangeOrderService.addAffectedItem(
          changeOrderId,
          { affectedItemId: part.id, changeAction: 'obsolete' },
          scope.user.id,
        )
        await moveChangeOrder(scope, changeOrderId, 'InReview')
        return () => release(scope, changeOrderId)
      }),
    expectStored: (scope, callers) => expectReleased(scope.user.id, callers),
  },
])

// A release spends most of its time on connections it needs and gives back, so
// eight of them on three seldom reach their last step together. On one, the
// first to get there is holding what it would have to ask for.
it('several change orders released at once finish, however few the connections', async () => {
  const scope = await pool.seedScope('releases')
  const callers = 3
  const calls = await releaseOverSeveralDesigns.arrange(scope, callers)

  expectAllFinished(await pool.together(calls, 1))
  await releaseOverSeveralDesigns.expectStored?.(scope, callers)
})

/** Edit a draft of the design on the branch, so the release replaces a row. */
async function editOnBranch(
  scope: SeededScope,
  designId: string,
  branchId: string,
) {
  const part = await createReleasedPart(scope, { designId })
  await CheckoutService.checkout(
    { branchId, itemMasterId: part.masterId },
    scope.user.id,
  )
  const [tracked] = await pool.db
    .select({ currentItemId: branchItems.currentItemId })
    .from(branchItems)
    .where(
      and(
        eq(branchItems.branchId, branchId),
        eq(branchItems.itemMasterId, part.masterId),
      ),
    )
  await CheckoutService.saveChanges(
    {
      branchId,
      itemId: tracked!.currentItemId!,
      changes: { name: `Edited ${unique()}` },
      commitMessage: 'edit',
    },
    scope.user.id,
  )
}

/** The workflow instance of a fresh change order that is under review. */
async function instanceInReview(scope: SeededScope): Promise<string> {
  const designId = await createDesign(pool, scope)
  const changeOrderId = await createChangeOrder(scope, [designId])
  await moveChangeOrder(scope, changeOrderId, 'InReview')
  const instance =
    await LifecycleInstanceService.getInstanceByItemId(changeOrderId)
  if (!instance) throw new Error('no workflow instance')
  expect(instance.workflowDefinitionId).toBe(LIFECYCLE_IDS.changeOrder)
  return instance.id
}
