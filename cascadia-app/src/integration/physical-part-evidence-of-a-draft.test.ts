// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Cascadia PLM LLC

/**
 * A physical part is on no branch, so what it evidences is a requirement
 * everybody has: main's version, never one that exists only on a change order
 * or a workspace. The rule is core's (`foreign-drafts.ts`); this link is
 * written by the Requirements module and not through core's service.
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
import { TestDatabase } from '@/__tests__/helpers/db'
import { insertTestUser } from '@/__tests__/fixtures/users'
import { itemRelationships, items, programs } from '@/db/schema'
import { takeFirst } from '@/db/take-first'
import { ValidationError } from '@/errors'
import { ItemService } from '@/items/services/ItemService'
import { BranchService } from '@/services/BranchService'
import { CheckoutService } from '@/services/CheckoutService'
import { DesignService } from '@/services/DesignService'
import { EvidenceService } from '@/services/EvidenceService'
import { WorkOrderMaterialService } from '@/services/WorkOrderMaterialService'
import { WorkOrderService } from '@/services/WorkOrderService'

import '@/items/registerItemTypes.server'

describe('evidence for a requirement of a branch', () => {
  const testDb = new TestDatabase()
  let user: TestUser
  let designId: string
  let lotId: string

  beforeAll(async () => {
    await testDb.setup()
  })
  afterAll(async () => {
    await testDb.teardown()
  })
  afterEach(async () => {
    await testDb.rollback()
  })

  beforeEach(async () => {
    await testDb.beginTransaction()
    user = await insertTestUser(testDb.db)
    const program = takeFirst(
      await testDb.db
        .insert(programs)
        .values({
          name: 'Test Program',
          code: `PROG-${Date.now()}`,
          createdBy: user.id,
        })
        .returning(),
    )
    const design = await DesignService.create(
      {
        programId: program.id,
        name: 'Test Design',
        code: `DESIGN-${Date.now()}`,
        designType: 'Engineering',
      },
      user.id,
    )
    designId = design.id
    lotId = await lot()
  })

  async function part(name: string, trackingMode: 'lot' | 'serial') {
    return (await ItemService.create(
      'Part',
      {
        designId,
        revision: 'A',
        name,
        partType: 'Manufacture',
        trackingMode,
      } as never,
      user.id,
    )) as { id: string; masterId: string }
  }

  /** A lot of feedstock, as a work order consumed it. */
  async function lot(): Promise<string> {
    const feedstock = await part('Feedstock', 'lot')
    const component = await part('Component', 'serial')
    const order = await WorkOrderService.create(
      { partId: component.id, quantity: 1, assignedTo: [] } as never,
      user.id,
    )
    await WorkOrderMaterialService.consume(
      order.id,
      { partMasterId: feedstock.masterId, lotNumber: 'LOT-A', quantity: 1 },
      user.id,
    )
    return (await WorkOrderMaterialService.list(order.id))[0]!.targetItemId
  }

  const evidenced = async (): Promise<Array<string>> =>
    (
      await testDb.db
        .select({ id: itemRelationships.targetId })
        .from(itemRelationships)
        .where(
          and(
            eq(itemRelationships.sourceId, lotId),
            eq(itemRelationships.relationshipType, 'Evidences'),
          ),
        )
    ).map(({ id }) => id)

  it('is refused while the requirement exists only on that branch', async () => {
    const workspace = await BranchService.createWorkspaceBranch(
      designId,
      user.id,
      'mine',
    )
    const { item: draft } = await CheckoutService.createOnBranch(
      {
        itemType: 'Requirement',
        designId,
        itemNumber: `REQ-${Date.now()}`,
        name: 'Unfinished',
      },
      workspace.id,
      'Create',
      user.id,
    )

    await expect(
      EvidenceService.addEvidence(lotId, draft.id, user.id),
    ).rejects.toBeInstanceOf(ValidationError)
    expect(await evidenced()).toEqual([])
  })

  it("names main's version of a requirement a branch has open", async () => {
    const requirement = (await ItemService.create(
      'Requirement',
      { designId, revision: 'A', name: 'Material certification' } as never,
      user.id,
    )) as { id: string; masterId: string }
    const workspace = await BranchService.createWorkspaceBranch(
      designId,
      user.id,
      'mine',
    )
    await CheckoutService.checkout(
      { itemMasterId: requirement.masterId, branchId: workspace.id },
      user.id,
    )
    await CheckoutService.saveChanges(
      {
        itemId: requirement.id,
        branchId: workspace.id,
        changes: { name: 'Reworded' },
        commitMessage: 'Reword',
      },
      user.id,
    )
    const copy = takeFirst(
      await testDb.db
        .select({ id: items.id })
        .from(items)
        .where(
          and(
            eq(items.masterId, requirement.masterId),
            eq(items.name, 'Reworded'),
          ),
        ),
    )
    expect(copy.id).not.toBe(requirement.id)

    const link = await EvidenceService.addEvidence(lotId, copy.id, user.id)
    expect(link.requirementItemId).toBe(requirement.id)
    expect(await evidenced()).toEqual([requirement.id])
  })
})
