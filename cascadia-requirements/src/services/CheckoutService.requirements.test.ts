// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Cascadia PLM LLC

/**
 * CheckoutService — the audit-trail invariant, on the type that exercises
 * it: a Requirement's update schema admits an API alias (`requirementType`)
 * and a field no column or handler stores, and history must record only
 * what was stored. Split from core's `CheckoutService.test.ts`.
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
import { TestDatabase } from '@/__tests__/helpers/db'
import { insertTestUser } from '@/__tests__/fixtures/users'
import {
  itemFieldChanges,
  itemVersions,
  items,
  programMembers,
  programs,
} from '@/db/schema'
import { requirements } from '@/db/schema/requirements'
import { takeFirst } from '@/db/take-first'
import { ItemService } from '@/items/services/ItemService'
import { BranchService } from '@/services/BranchService'
import { CheckoutService } from '@/services/CheckoutService'
import { DesignService } from '@/services/DesignService'
import '@/items/registerItemTypes.server'

describe('CheckoutService with a Requirement', () => {
  const testDb = new TestDatabase()
  let user: TestUser
  let designId: string
  let initialCommitId: string
  let changeOrderBranchId: string
  let uniquePrefix: string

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
    // Inserting the program directly enrols nobody, and item writes refuse a
    // design the caller cannot reach.
    await testDb.db.insert(programMembers).values({
      programId: program.id,
      userId: user.id,
      role: 'engineer',
      invitedBy: user.id,
    })

    const design = await DesignService.create(
      {
        programId: program.id,
        name: 'Test Design',
        code: `DES-${uniquePrefix}`,
        designType: 'Engineering',
      },
      user.id,
    )
    designId = design.id
    initialCommitId = design.initialCommit!.id

    const changeOrder = await ItemService.create(
      'ChangeOrder',
      {
        revision: 'A',
        name: 'Test ECO',
        changeType: 'ECO',
        priority: 'medium',
        reasonForChange: 'Test',
        designId,
      } as any,
      user.id,
    )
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

  // A released requirement on main, recorded in the initial commit.
  async function createReleasedRequirement(
    overrides: Record<string, any> = {},
  ) {
    const requirement = await ItemService.create(
      'Requirement',
      {
        itemNumber: `REQ-${uniquePrefix}-${Math.random().toString(36).slice(2, 7)}`,
        revision: 'A',
        name: 'Test Requirement',
        state: 'Released',
        designId,
        ...overrides,
      } as any,
      user.id,
      { bypassBranchProtection: true },
    )

    await testDb.db.insert(itemVersions).values({
      commitId: initialCommitId,
      itemId: requirement.id,
      changeType: 'added',
    })

    return requirement
  }

  it('records only field changes readable back on the stored item', async () => {
    const requirement = await createReleasedRequirement()
    await CheckoutService.checkout(
      { itemMasterId: requirement.masterId, branchId: changeOrderBranchId },
      user.id,
    )

    // First save mints the branch-local working copy.
    await CheckoutService.saveChanges(
      {
        branchId: changeOrderBranchId,
        itemId: requirement.id,
        changes: { name: 'First edit' },
        commitMessage: 'first',
      },
      user.id,
    )

    const afterFirst = await CheckoutService.getCheckoutStatus(
      requirement.masterId,
      changeOrderBranchId,
    )
    const workingCopyId = afterFirst.branchItem!.currentItemId!

    // Second save takes the in-place path. `requirementType` is an API
    // alias the handler folds onto the `type` column, so history records it
    // under the column's own name; `rationale` has no column and no handler
    // at all, so nothing is written for it - and the commit must not claim
    // otherwise.
    const second = await CheckoutService.saveChanges(
      {
        branchId: changeOrderBranchId,
        itemId: workingCopyId,
        changes: {
          name: 'Second edit',
          description: 'stored on the extension row',
          requirementType: 'Functional',
          rationale: 'nothing stores this',
        },
        commitMessage: 'second',
      },
      user.id,
    )

    const recorded = await testDb.db
      .select({
        fieldName: itemFieldChanges.fieldName,
        fieldPath: itemFieldChanges.fieldPath,
        newValue: itemFieldChanges.newValue,
      })
      .from(itemFieldChanges)
      .innerJoin(
        itemVersions,
        eq(itemFieldChanges.itemVersionId, itemVersions.id),
      )
      .where(eq(itemVersions.commitId, second.commit.id))

    const storedItem = takeFirst(
      await testDb.db.select().from(items).where(eq(items.id, workingCopyId)),
    )
    const storedExt = takeFirst(
      await testDb.db
        .select()
        .from(requirements)
        .where(eq(requirements.itemId, workingCopyId)),
    )
    const stored: Record<string, unknown> = { ...storedItem, ...storedExt }

    // The invariant: history is a diff of what was stored. Every value the
    // commit claims must be readable back on the item it names - a row for
    // a field nothing persisted has no truthful value to report.
    expect(recorded.length).toBeGreaterThan(0)
    for (const row of recorded) {
      const actual = row.fieldPath
        ? (stored.attributes as Record<string, unknown> | null)?.[row.fieldName]
        : stored[row.fieldName]
      expect({ field: row.fieldName, value: actual }).toEqual({
        field: row.fieldName,
        value: row.newValue,
      })
    }
  })
})
