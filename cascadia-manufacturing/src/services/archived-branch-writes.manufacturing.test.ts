// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Cascadia PLM LLC

/**
 * An archived branch accepts no writes.
 *
 * A branch is archived when its change order releases or is cancelled, when
 * the change order that owns it is deleted, when its workspace is deleted, or
 * by hand. From then on it is history — the record of what a release merged or
 * a cancellation abandoned — and nothing may land on it: no checkout, no
 * working copy, no edit, no commit.
 *
 * Every write path is driven against an archived branch in each shape
 * archiving leaves, and each asserts the same invariant: the write is refused
 * with a ValidationError, and the branch, its content and main read back
 * exactly as they did before the attempt. Releasing a lock is the one
 * deliberate exception, and is pinned here too.
 *
 * Run: npx vitest run cascadia-api/src/services/archived-branch-writes.test.ts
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
import { eq } from 'drizzle-orm'
import type { TestUser } from '@/__tests__/fixtures/users'
import { ItemService } from '@/items/services/ItemService'
import { ChangeOrderService } from '@/items/services/ChangeOrderService'
import { BranchService } from '@/services/BranchService'
import { DesignService } from '@/services/DesignService'
import { TestDatabase } from '@/__tests__/helpers/db'
import { insertTestUser } from '@/__tests__/fixtures/users'
import { ValidationError } from '@/errors'
import {
  branchItems,
  branches,
  commits,
  designCrossReferences,
  itemRelationships,
  itemVersions,
  items,
  programMembers,
  programs,
} from '@/db/schema'
import { takeFirst } from '@/db/take-first'

// Import to register item types
import '@/items/registerItemTypes.server'

const SHAPES = [
  'change-order branch',
  'change-order branch whose change order was deleted',
  'workspace branch',
] as const
type Shape = (typeof SHAPES)[number]

type ItemRow = typeof items.$inferSelect

describe("archived branches accept no writes — a Free type's working copy", () => {
  const testDb = new TestDatabase()
  let user: TestUser
  let otherUser: TestUser
  let uniquePrefix: string
  let designId: string
  let mainBranchId: string
  let initialCommitId: string
  let changeOrderId: string
  let changeOrderBranchId: string
  let workspaceBranchId: string

  beforeAll(async () => {
    await testDb.setup()
  })

  afterAll(async () => {
    await testDb.teardown()
  })

  beforeEach(async () => {
    await testDb.beginTransaction()

    uniquePrefix = `T${Date.now()}-${Math.random().toString(36).slice(2, 6).toUpperCase()}`

    user = await insertTestUser(testDb.db)
    otherUser = await insertTestUser(testDb.db)

    const program = takeFirst(
      await testDb.db
        .insert(programs)
        .values({
          name: 'Archive Program',
          code: `PROG-${uniquePrefix}`,
          createdBy: user.id,
        })
        .returning(),
    )
    // ItemService.update and delete refuse a design the caller cannot reach
    for (const member of [user, otherUser]) {
      await testDb.db.insert(programMembers).values({
        programId: program.id,
        userId: member.id,
        role: 'engineer',
        invitedBy: user.id,
      })
    }

    const design = await DesignService.create(
      {
        programId: program.id,
        name: 'Archive Design',
        code: `DES-${uniquePrefix}`,
        designType: 'Engineering',
      },
      user.id,
    )
    designId = design.id
    mainBranchId = design.mainBranch!.id
    initialCommitId = design.initialCommit!.id

    const changeOrder = await ItemService.create(
      'ChangeOrder',
      {
        revision: 'A',
        name: 'Archive ECO',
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

    const workspace = await BranchService.createWorkspaceBranch(
      designId,
      user.id,
      `archive-${uniquePrefix}`,
    )
    workspaceBranchId = workspace.id
  })

  afterEach(async () => {
    await testDb.rollback()
  })

  function branchOf(shape: Shape): string {
    return shape === 'workspace branch'
      ? workspaceBranchId
      : changeOrderBranchId
  }

  /**
   * Archive the shape's branch through `archiveBranch`, which every archiving
   * path ends in, and for the deleted-change-order shape delete the change
   * order afterwards. Nothing here releases locks, which is how a lock
   * outlives its branch: the branch update route archived without releasing
   * any until `retireBranch`.
   */
  async function archive(shape: Shape): Promise<string> {
    const branchId = branchOf(shape)
    await BranchService.archiveBranch(branchId, undefined, user.id)
    if (shape === 'change-order branch whose change order was deleted') {
      await ItemService.delete(changeOrderId, user.id)
    }

    const archived = await BranchService.getById(branchId)
    expect(archived?.isArchived).toBe(true)
    if (shape === 'change-order branch whose change order was deleted') {
      // ON DELETE SET NULL: the branch outlives its change order, with no
      // change order left to ask whether it still accepts new scope
      expect(archived?.changeOrderItemId).toBeNull()
    }
    return branchId
  }

  async function rowOf(id: string): Promise<ItemRow> {
    return takeFirst(
      await testDb.db.select().from(items).where(eq(items.id, id)),
    )
  }

  async function createReleasedPart(
    targetDesignId: string = designId,
  ): Promise<ItemRow> {
    const part = await ItemService.create(
      'Part',
      {
        itemNumber: `PN-${uniquePrefix}-${Math.random().toString(36).slice(2, 7)}`,
        revision: 'A',
        name: 'Released Part',
        state: 'Released',
        designId: targetDesignId,
      } as any,
      user.id,
      { bypassBranchProtection: true },
    )
    if (targetDesignId === designId) {
      // Linked to the initial commit so VersionResolver finds it on main
      await testDb.db.insert(itemVersions).values({
        commitId: initialCommitId,
        itemId: part.id,
        changeType: 'added',
      })
    }
    return rowOf(part.id)
  }

  /**
   * Everything a write to the branch could leave behind: the branch and its
   * head, its tracking rows and commits, every version row in the design, the
   * structure hanging off them, the design's cross-design references, and
   * main's head — an edit misread as main's own content commits there.
   */
  async function snapshot(branchId: string) {
    const branch = takeFirst(
      await testDb.db.select().from(branches).where(eq(branches.id, branchId)),
    )
    const main = takeFirst(
      await testDb.db
        .select()
        .from(branches)
        .where(eq(branches.id, mainBranchId)),
    )
    const tracking = await testDb.db
      .select()
      .from(branchItems)
      .where(eq(branchItems.branchId, branchId))
      .orderBy(branchItems.id)
    const history = await testDb.db
      .select()
      .from(commits)
      .where(eq(commits.branchId, branchId))
      .orderBy(commits.id)
    const versions = await testDb.db
      .select()
      .from(items)
      .where(eq(items.designId, designId))
      .orderBy(items.id)
    const structure = await testDb.db
      .select({ relationship: itemRelationships })
      .from(itemRelationships)
      .innerJoin(items, eq(itemRelationships.sourceId, items.id))
      .where(eq(items.designId, designId))
      .orderBy(itemRelationships.id)
    const references = await testDb.db
      .select()
      .from(designCrossReferences)
      .where(eq(designCrossReferences.referencingDesignId, designId))
      .orderBy(designCrossReferences.id)

    return {
      branch,
      mainHead: main.headCommitId,
      tracking,
      history,
      versions,
      structure,
      references,
    }
  }

  describe.each([...SHAPES])(
    'revision working copies on an archived %s',
    (shape) => {
      let branchId: string
      let workInstructionCopy: ItemRow

      beforeEach(async () => {
        const liveBranchId = branchOf(shape)
        const output = await createReleasedPart()
        const workInstruction = await ItemService.create(
          'WorkInstruction',
          {
            itemNumber: `WI-${uniquePrefix}`,
            revision: 'A',
            name: 'Released WI',
            state: 'Released',
            designId,
            outputPartId: output.id,
          } as any,
          user.id,
          { bypassBranchProtection: true },
        )

        workInstructionCopy = (
          await ChangeOrderService.createRevisionWorkingCopy(
            await rowOf(workInstruction.id),
            liveBranchId,
            user.id,
          )
        ).workingCopy

        branchId = await archive(shape)
        expect(await BranchService.isMainBranchProtected(designId)).toBe(true)
      })

      // Branch protection exempts a Free lifecycle, so main's rules let an
      // edit to this copy through even with main protected.
      it('refuses an edit to a work instruction copy and is left as it was', async () => {
        const before = await snapshot(branchId)

        await expect(
          ItemService.update(
            workInstructionCopy.id,
            { name: 'Edited after archiving' },
            user.id,
          ),
        ).rejects.toThrow(ValidationError)

        expect(await snapshot(branchId)).toEqual(before)
      })
    },
  )
})
