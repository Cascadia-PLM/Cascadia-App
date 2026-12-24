// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Cascadia PLM LLC

/**
 * What main's requirement and test reads have of a change order's own items.
 *
 * Data-integrity gate (branching, release). An item created on a branch is
 * current from the start, so a read that asks only for current rows takes it
 * for main's: it counted while the change order was open, and for good once it
 * was cancelled, when nobody could remove it any more. Every reader of main is
 * asked here, open and cancelled, and the branch itself, which has them all.
 *
 * Run: npx vitest run cascadia-requirements/src/services/main-reads.requirements.test.ts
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
import { RequirementService } from './RequirementService'
import { RequirementsMatrixService } from './RequirementsMatrixService'
import { VerificationService } from './VerificationService'
import type { BaseItem } from '@cascadia/commons/items/types/base'
import type { VersionContext } from '@/services/VersionResolver'
import type { Order } from '@/__tests__/fixtures/structure-scenario'
import { seedStandardPartLifecycle } from '@/__tests__/fixtures/lifecycles'
import { StructureScenario } from '@/__tests__/fixtures/structure-scenario'
import { TestDatabase } from '@/__tests__/helpers/db'
import { ItemTypeRegistry } from '@/items/registry'
import { ChangeOrderService } from '@/items/services/ChangeOrderService'
import { ItemService } from '@/items/services/ItemService'
import { seedRequirementLifecycle } from '@/requirements/testing/lifecycles'
import { CheckoutService } from '@/services/CheckoutService'
import '@/items/registerItemTypes.server'

describe('items created on a change order, in the reads of main', () => {
  const testDb = new TestDatabase()
  const s = new StructureScenario(testDb)
  let order: Order
  let newPlanId: string

  const createOn = async (
    itemType: string,
    name: string,
    values: Record<string, unknown> = {},
  ): Promise<string> => {
    const item: BaseItem = {
      ...values,
      itemType,
      designId: s.designId,
      itemNumber: `${name}-${s.designId}`,
      revision: '-',
      name,
    }
    const made = await ItemService.createOnBranch(
      itemType,
      item,
      order.branchId,
      `Create ${name}`,
      s.user.id,
    )
    return made.item.id!
  }

  const names = (rows: Iterable<{ name: string | null }>) =>
    [...rows].map((row) => row.name).sort()

  const matrixAt = async (context: VersionContext) =>
    names(
      (await RequirementsMatrixService.forDesign(s.designId, context)).rows.map(
        (row) => row.requirement,
      ),
    )

  /** Everything that says what main has, each as the names it shows. */
  const readMain = async () => {
    const onMain: VersionContext = { type: 'released', designId: s.designId }
    const coverage = await RequirementService.getCoverage(s.designId)
    const tests = await VerificationService.getTestCoverage(s.designId)
    const rollup = await RequirementsMatrixService.forProgram(s.programId)
    return {
      rows: names(
        (
          await RequirementsMatrixService.rowsAtContext(s.designId, onMain)
        ).values(),
      ),
      matrix: await matrixAt(onMain),
      programTotal: rollup.totals.total,
      coverage: names(coverage.gaps),
      coverageTotal: coverage.totalRequirements,
      export: names(await RequirementService.exportRows(s.designId, s.user.id)),
      verificationGaps: names(
        await VerificationService.getVerificationGaps(s.designId),
      ),
      testCoverage: [tests.totalRequirements, tests.totalTests],
      plan: names(
        await VerificationService.getTestCasesForPlan(s.item('PLAN').id),
      ),
    }
  }

  beforeAll(async () => {
    await testDb.setup()
    await seedStandardPartLifecycle(testDb.db)
    await seedRequirementLifecycle(testDb.db)
    await ItemTypeRegistry.reload()
  })
  afterAll(async () => {
    await testDb.teardown()
  })
  beforeEach(async () => {
    await testDb.beginTransaction()
    await s.start()
    // Drafts, straight under the design: main's, although no release put them
    // there
    await s.make('Requirement', 'LOAD')
    await s.make('Requirement', 'SPEED')
    await s.make('TestPlan', 'PLAN')
    await s.make('TestCase', 'PULL', { testPlanId: s.item('PLAN').id })
    order = await s.order('Order')
  })
  afterEach(async () => {
    await testDb.rollback()
  })

  /** Items of the order's own, and its say about two that main has. */
  const workOnTheOrder = async () => {
    await createOn('Requirement', 'NOISE')
    newPlanId = await createOn('TestPlan', 'NEW PLAN')
    await createOn('TestCase', 'LISTEN', { testPlanId: s.item('PLAN').id })
    await createOn('TestCase', 'HEAR', { testPlanId: newPlanId })
    await s.lock(order, 'LOAD')
    await s.edit(order, 'LOAD', { name: 'Load of the order' })
    await CheckoutService.deleteOnBranch(
      s.item('SPEED').masterId,
      order.branchId,
      'Not needed',
      s.user.id,
    )
  }

  it.each(['open', 'cancelled'])(
    'are in none of them while the change order is %s',
    async (now) => {
      const before = await readMain()
      expect(before.matrix).toEqual(['LOAD', 'SPEED'])
      expect(before.plan).toEqual(['PULL'])

      await workOnTheOrder()
      if (now === 'cancelled') {
        await ChangeOrderService.cancel(order.id, s.user.id)
      }

      expect(await readMain()).toEqual(before)
    },
  )

  it('are there for a read at the branch of the change order', async () => {
    await workOnTheOrder()

    expect(
      await matrixAt({ type: 'branch', branchId: order.branchId }),
    ).toEqual(['Load of the order', 'NOISE'])
    const planAt = async (planId: string, branchId?: string) =>
      names(await VerificationService.getTestCasesForPlan(planId, branchId))
    expect(await planAt(s.item('PLAN').id, order.branchId)).toEqual([
      'LISTEN',
      'PULL',
    ])
    // A plan that is the branch's own says itself where it is read
    expect(await planAt(newPlanId)).toEqual(['HEAR'])
  })
})
