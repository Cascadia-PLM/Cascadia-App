// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Cascadia PLM LLC

/**
 * What a rebase leaves on a change order's working copy where the two sides
 * meet in more than one line: a line moved to another place on both, a child
 * the branch changed itself, a save that lands in between, and an item main no
 * longer has in service.
 *
 * Order A releases first and B follows, as in `structure-merge.release.test.ts`,
 * which has the ordinary cases.
 *
 * Run: npx vitest run cascadia-api/src/services/structure-merge.working-copy.test.ts
 */

import {
  afterAll,
  afterEach,
  beforeAll,
  beforeEach,
  describe,
  expect,
  it,
  vi,
} from 'vitest'
import { eq } from 'drizzle-orm'
import { ErrorCode } from '@cascadia/commons/errors/codes'
import type { Make, OptionModel } from '@cascadia/commons/types/variants'
import type { Order } from '@/__tests__/fixtures/structure-scenario'
import { TestDatabase } from '@/__tests__/helpers/db'
import { seedStandardPartLifecycle } from '@/__tests__/fixtures/lifecycles'
import {
  StructureScenario,
  describeLine,
} from '@/__tests__/fixtures/structure-scenario'
import { parts } from '@/db/schema'
import { takeFirst } from '@/db/take-first'
import { AppError, ConflictError } from '@/errors'
import { ItemTypeRegistry } from '@/items/registry'
import { ChangeOrderService } from '@/items/services/ChangeOrderService'
import { ChangeOrderMergeService } from '@/services/ChangeOrderMergeService'
import { CheckoutService } from '@/services/CheckoutService'
import { ConflictDetectionService } from '@/services/ConflictDetectionService'
import { FileService } from '@/vault/services/FileService'
import '@/items/registerItemTypes.server'

const make = (code: string): Make => ({
  code,
  name: '',
  selections: {},
  active: true,
})

const COATED: OptionModel = {
  families: [
    {
      code: 'coating',
      name: 'Coating',
      required: false,
      values: [{ code: 'zinc', label: 'Zinc' }],
    },
  ],
  constraints: [],
}

describe('the working copy a rebase leaves', () => {
  const testDb = new TestDatabase()
  const s = new StructureScenario(testDb)
  let a: Order
  let b: Order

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
    await s.start()
    await s.part('ASM')
    await s.part('BOLT', {
      optionModel: COATED,
      makes: [make('MK1'), make('MK2')],
    })
    await s.part('NUT')
    await s.addOnMain('ASM', {
      to: 'BOLT',
      quantity: '2',
      referenceDesignator: 'R1',
    })
    await s.addOnMain('ASM', {
      to: 'BOLT',
      quantity: '4',
      referenceDesignator: 'R9',
    })
    await s.releaseAll()
    a = await s.order('A')
    b = await s.order('B')
    await s.open(a, 'ASM')
    await s.open(b, 'ASM')
  })

  afterEach(async () => {
    vi.restoreAllMocks()
    await testDb.rollback()
  })

  const bolt = (referenceDesignator: string, quantity: string) =>
    describeLine('BOLT', { referenceDesignator, quantity })
  const R1 = { to: 'BOLT', referenceDesignator: 'R1' }

  const description = async (order: Order) =>
    takeFirst(
      await testDb.db
        .select({ description: parts.description })
        .from(parts)
        .where(eq(parts.itemId, await s.on(order, 'ASM'))),
    ).description
  const resolve = (resolution: 'keep_ours' | 'keep_theirs' | 'skip') =>
    ChangeOrderService.resolveConflicts(
      b.id,
      [{ itemId: s.item('ASM').masterId, resolution }],
      s.user.id,
    )
  const conflictsOf = async (order: Order) =>
    (
      await ConflictDetectionService.detectConflictsForBranch(order.branchId)
    ).conflicts.filter((conflict) => conflict.severity === 'error')
  const blocked = expect.objectContaining({
    code: ErrorCode.MERGE_CONFLICT,
  }) as unknown

  it.each([
    ['keep_ours', '5', 'R3'],
    ['keep_theirs', '3', 'R2'],
  ] as const)(
    'has a line both sides moved in one place only, and releases it so: %s',
    async (resolution, quantity, place) => {
      await s.change(a, 'ASM', R1, { quantity: '3', referenceDesignator: 'R2' })
      await s.change(b, 'ASM', R1, { quantity: '5', referenceDesignator: 'R3' })
      await s.release(a)

      expect((await conflictsOf(b))[0]?.fieldConflicts).toHaveLength(1)
      expect(await resolve(resolution)).toMatchObject([{ success: true }])

      const lines = [bolt(place, quantity), bolt('R9', '4')].sort()
      expect(await s.linesOn(b, 'ASM')).toEqual(lines)
      await s.release(b)
      expect(await s.linesOnMain('ASM')).toEqual(lines)
    },
  )

  it('never pins an execution its own version of the child has retired', async () => {
    await s.open(b, 'BOLT')
    await s.edit(b, 'BOLT', { makes: [make('MK1')] })
    await s.add(a, 'ASM', { to: 'BOLT', targetMakeCode: 'MK2' })
    await s.release(a)
    const before = await s.rows(await s.on(b, 'ASM'))

    for (const way of ['rebase', 'pull'] as const) {
      const refusal = await s[way](b, 'ASM').then(
        () => null,
        (error: unknown) => error,
      )
      expect(refusal).toBeInstanceOf(AppError)
      expect(await s.rows(await s.on(b, 'ASM'))).toEqual(before)
    }
  })

  it('keeps a save that lands while the rebase is being worked out', async () => {
    await s.add(a, 'ASM', { to: 'NUT', quantity: '7' })
    await s.release(a)
    const compare = FileService.planMergeFromMain.bind(FileService)
    vi.spyOn(FileService, 'planMergeFromMain').mockImplementationOnce(
      async (versions) => {
        const plan = await compare(versions)
        await s.edit(b, 'ASM', { description: 'saved meanwhile' })
        return plan
      },
    )

    await expect(s.rebase(b, 'ASM')).rejects.toBeInstanceOf(ConflictError)
    expect(await description(b)).toBe('saved meanwhile')

    expect(await s.rebase(b, 'ASM')).toMatchObject({ success: true })
    expect(await description(b)).toBe('saved meanwhile')
    expect(await s.linesOn(b, 'ASM')).toContain(
      describeLine('NUT', { quantity: '7' }),
    )
  })

  it('is not made for an item main has deleted, which only skipping settles', async () => {
    await s.edit(b, 'ASM', { description: 'described by B' })
    await CheckoutService.deleteOnBranch(
      s.item('ASM').masterId,
      a.branchId,
      'no longer built',
      s.user.id,
    )
    await s.release(a)

    expect(await conflictsOf(b)).toMatchObject([
      { conflictType: 'concurrent_modification', severity: 'error' },
    ])
    const preview = await ChangeOrderMergeService.previewMerge(b.id)
    expect(preview.canRelease).toBe(false)
    await expect(s.release(b)).rejects.toEqual(blocked)

    for (const keep of ['keep_ours', 'keep_theirs'] as const) {
      expect(await resolve(keep)).toMatchObject([
        { success: false, error: expect.stringMatching(/\S/) as string },
      ])
    }
    expect(await resolve('skip')).toMatchObject([{ success: true }])
    expect(await conflictsOf(b)).toEqual([])
  })

  it('is asked for when main has retired the item and changed nothing else', async () => {
    // A releases the assembly as it was; C takes that version out of service
    await s.release(a)
    expect(await conflictsOf(b)).toEqual([])
    const c = await s.order('C')
    await ChangeOrderService.addAffectedItem(
      c.id,
      { affectedItemId: await s.onMain('ASM'), changeAction: 'obsolete' },
      s.user.id,
    )
    await s.release(c)

    expect(await conflictsOf(b)).toMatchObject([
      {
        conflictType: 'concurrent_modification',
        severity: 'error',
        fieldConflicts: [{ fieldName: 'state' }],
      },
    ])
    await expect(s.release(b)).rejects.toEqual(blocked)
  })

  describe('when main retires the version the branch started from', () => {
    beforeEach(async () => {
      const c = await s.order('C')
      await ChangeOrderService.addAffectedItem(
        c.id,
        { affectedItemId: await s.onMain('ASM'), changeAction: 'obsolete' },
        s.user.id,
      )
      await s.release(c)
      // The same row, in another state: there is no newer version to notice
      expect((await s.rowOn(b.branchId, 'ASM')).baseItemId).toBe(
        await s.onMain('ASM'),
      )
    })

    it('the branch does not put it back into service', async () => {
      expect(await conflictsOf(b)).toMatchObject([
        {
          conflictType: 'concurrent_modification',
          severity: 'error',
          fieldConflicts: [{ fieldName: 'state' }],
        },
      ])
      expect(
        (await ChangeOrderMergeService.previewMerge(b.id)).canRelease,
      ).toBe(false)
      const before = await s.onMain('ASM')
      await expect(s.release(b)).rejects.toEqual(blocked)
      expect(await s.onMain('ASM')).toBe(before)

      // There is nothing of main's to take in, so no answer but one settles it
      for (const keep of ['keep_ours', 'keep_theirs'] as const) {
        expect(await resolve(keep)).toMatchObject([{ success: false }])
      }
      expect(await resolve('skip')).toMatchObject([{ success: true }])
      expect(await conflictsOf(b)).toEqual([])
    })

    it('a branch that deletes it is released', async () => {
      await CheckoutService.deleteOnBranch(
        s.item('ASM').masterId,
        b.branchId,
        'no longer built',
        s.user.id,
      )
      expect(await conflictsOf(b)).toEqual([])
      await s.release(b)
    })
  })
})
