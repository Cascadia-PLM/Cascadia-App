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
  onTestFinished,
  vi,
} from 'vitest'
import { eq } from 'drizzle-orm'
import { ErrorCode } from '@cascadia/commons/errors/codes'
import type { Part } from '@cascadia/commons/items/types/part'
import type { Make, OptionModel } from '@cascadia/commons/types/variants'
import type { Order } from '@/__tests__/fixtures/structure-scenario'
import { TestDatabase } from '@/__tests__/helpers/db'
import { seedStandardPartLifecycle } from '@/__tests__/fixtures/lifecycles'
import {
  StructureScenario,
  describeLine,
} from '@/__tests__/fixtures/structure-scenario'
import { itemRelationships, items, parts } from '@/db/schema'
import { takeFirst } from '@/db/take-first'
import { AppError, ConflictError } from '@/errors'
import { ItemTypeRegistry } from '@/items/registry'
import {
  clearRelationshipEffects,
  registerRelationshipEffect,
} from '@/items/relationship-effects'
import { ChangeOrderService } from '@/items/services/ChangeOrderService'
import { ItemRelationshipService } from '@/items/services/ItemRelationshipService'
import { ItemService } from '@/items/services/ItemService'
import { ChangeOrderMergeService } from '@/services/ChangeOrderMergeService'
import { CheckoutService } from '@/services/CheckoutService'
import { ConflictDetectionService } from '@/services/ConflictDetectionService'
import { RevisionService } from '@/services/RevisionService'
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

  it('does not bring in what main’s version no longer says', async () => {
    await s.edit(a, 'ASM', { description: 'released by A' })
    await s.release(a)
    const compare = FileService.planMergeFromMain.bind(FileService)
    vi.spyOn(FileService, 'planMergeFromMain').mockImplementationOnce(
      async (versions) => {
        const plan = await compare(versions)
        await ItemService.update<Part>(
          await s.onMain('ASM'),
          { description: 'corrected on main' },
          s.user.id,
          { bypassBranchProtection: true },
        )
        return plan
      },
    )

    await expect(s.rebase(b, 'ASM')).rejects.toBeInstanceOf(ConflictError)
    expect(await s.rebase(b, 'ASM')).toMatchObject({ success: true })
    expect(await description(b)).toBe('corrected on main')
  })

  /**
   * Somebody who answers one by one has seen a list, and main can have moved
   * since. What was not on the list is no choice of theirs.
   */
  describe('of choices made one by one', () => {
    const R9 = { to: 'BOLT', referenceDesignator: 'R9' }
    const keep = async (
      fieldResolutions: Record<string, 'ours' | 'theirs'>,
      resolution?: 'keep_ours' | 'keep_theirs',
    ) =>
      takeFirst(
        await ChangeOrderService.resolveConflicts(
          b.id,
          [{ itemId: s.item('ASM').masterId, resolution, fieldResolutions }],
          s.user.id,
        ),
      )
    let r1: string
    let r9: string

    beforeEach(async () => {
      await s.change(a, 'ASM', R1, { quantity: '22' })
      await s.change(a, 'ASM', R9, { quantity: '99' })
      await s.edit(a, 'ASM', { description: 'described by A' })
      await s.change(b, 'ASM', R1, { quantity: '21' })
      await s.change(b, 'ASM', R9, { quantity: '91' })
      await s.edit(b, 'ASM', { description: 'described by B' })
      await s.release(a)
      const names = (await conflictsOf(b))[0]!.fieldConflicts.map(
        (conflict) => conflict.fieldName,
      )
      r1 = names.find((name) => name.includes('R1'))!
      r9 = names.find((name) => name.includes('R9'))!
    })

    it.each([undefined, 'keep_ours', 'keep_theirs'] as const)(
      'a line without one is named, and nothing is written (item: %s)',
      async (resolution) => {
        const before = await s.linesOn(b, 'ASM')
        const outcome = await keep(
          { [r1]: 'theirs', description: 'ours' },
          resolution,
        )
        expect(outcome).toMatchObject({
          success: false,
          error: expect.stringContaining(r9) as string,
        })
        expect(outcome.error).not.toContain(r1)
        expect(await s.linesOn(b, 'ASM')).toEqual(before)
        expect(await description(b)).toBe('described by B')
      },
    )

    it('a field without one follows the choice for the whole item, if there is one', async () => {
      const answers = { [r1]: 'theirs', [r9]: 'ours' } as const
      expect(await keep(answers)).toMatchObject({
        success: false,
        error: expect.stringContaining('description') as string,
      })
      expect(await description(b)).toBe('described by B')

      expect(await keep(answers, 'keep_theirs')).toMatchObject({
        success: true,
      })
      expect(await description(b)).toBe('described by A')
      expect(await s.linesOn(b, 'ASM')).toEqual(
        [bolt('R1', '22'), bolt('R9', '91')].sort(),
      )
    })

    it('are enough without one for the whole item', async () => {
      expect(
        await keep({ [r1]: 'ours', [r9]: 'theirs', description: 'ours' }),
      ).toMatchObject({ success: true })
      expect(await description(b)).toBe('described by B')
      expect(await s.linesOn(b, 'ASM')).toEqual(
        [bolt('R1', '21'), bolt('R9', '99')].sort(),
      )
    })
  })

  /** Somebody only locked the item, so taking main in is what mints the copy. */
  it.each(['rebase', 'pull'] as const)(
    'is the one a first save would have made, when a %s makes it',
    async (way) => {
      const saved = await s.order('saved')
      const c = await s.order('C')
      await s.lock(saved, 'ASM')
      await s.lock(c, 'ASM')
      await CheckoutService.saveChanges(
        {
          itemId: await s.on(saved, 'ASM'),
          branchId: saved.branchId,
          changes: { description: 'saved' },
          commitMessage: 'first save',
        },
        s.user.id,
      )
      await s.edit(a, 'ASM', { description: 'released by A' })
      await s.release(a)
      const main = await s.onMain('ASM')
      expect((await s.rowOn(c.branchId, 'ASM')).currentItemId).not.toBe(main)

      expect(await s[way](c, 'ASM')).toMatchObject({ success: true })

      const copyOn = async ({ branchId }: Order) => {
        const { changeType, currentItemId } = await s.rowOn(branchId, 'ASM')
        const { state, isCurrent, revision, commitId } = takeFirst(
          await testDb.db
            .select()
            .from(items)
            .where(eq(items.id, currentItemId)),
        )
        expect(revision).toBe(RevisionService.getWorkingRevision(branchId))
        expect(commitId).not.toBeNull()
        return { changeType, state, isCurrent }
      }
      expect(await copyOn(c)).toEqual(await copyOn(saved))
      expect(await copyOn(c)).toEqual({
        changeType: 'modified',
        state: 'Draft',
        isCurrent: false,
      })
      // And main's own version is not touched by any of it
      expect(await ItemService.findById(main)).toMatchObject({
        state: 'Released',
        isCurrent: true,
      })
    },
  )

  it.each(['rebase', 'pull'] as const)(
    'leaves what a module derives from its lines right after a %s',
    async (way) => {
      const nut = s.item('NUT').masterId
      const naming = async (client: Pick<typeof testDb.db, 'select'>) =>
        (
          await client
            .select({ id: itemRelationships.id })
            .from(itemRelationships)
            .innerJoin(items, eq(items.id, itemRelationships.targetId))
            .where(eq(items.masterId, nut))
        ).length
      let derived = 0
      registerRelationshipEffect('BOM', async (tx, { targetMasterIds }) => {
        if (targetMasterIds.includes(nut)) derived = await naming(tx)
      })
      onTestFinished(clearRelationshipEffects)

      // A line main has gained
      await s.add(a, 'ASM', { to: 'NUT', quantity: '7' })
      await s.release(a)
      const before = derived
      expect(await s[way](b, 'ASM')).toMatchObject({ success: true })
      expect(derived).toBe(await naming(testDb.db))
      expect(derived).toBeGreaterThan(before)

      // And one it has dropped
      const c = await s.order('C')
      await s.open(c, 'ASM')
      await s.remove(c, 'ASM', { to: 'NUT' })
      await s.release(c)
      const between = derived
      expect(await s[way](b, 'ASM')).toMatchObject({ success: true })
      expect(derived).toBe(await naming(testDb.db))
      expect(derived).toBeLessThan(between)
    },
  )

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

  /**
   * A line keeps naming the version of its child it was written for when the
   * child alone is released again, and a line for the new version can be put
   * beside it. The two agree on everything but the version.
   */
  describe('where a child is listed twice, under two of its versions', () => {
    const SECOND = { ...R1, quantity: '2' }
    /** What an item version lists: which version of the child, and how many. */
    const listed = async (itemId: string) =>
      (await s.rows(itemId))
        .map(
          ({ targetId, quantity, referenceDesignator }) =>
            `${targetId} x${Number(quantity)} at ${referenceDesignator}`,
        )
        .sort()

    /** Main lists the bolt at R1 twice from here on. */
    async function releaseSecondLine(): Promise<void> {
      const c = await s.order('C')
      await s.open(c, 'BOLT')
      await s.edit(c, 'BOLT', { description: 'the next BOLT' })
      await s.release(c)
      await s.add(a, 'ASM', SECOND)
      await s.release(a)
      expect(
        (await s.linesOnMain('ASM')).filter((l) => l === bolt('R1', '2')),
      ).toHaveLength(2)
    }

    it.each(['rebase', 'pull'] as const)(
      'a branch that left them alone ends with main’s by a %s',
      async (way) => {
        await s.edit(b, 'ASM', { description: 'described by B' })
        await releaseSecondLine()
        const both = await listed(await s.onMain('ASM'))

        expect(await conflictsOf(b)).toHaveLength(1)
        expect(await s[way](b, 'ASM')).toMatchObject({ success: true })
        expect(await listed(await s.on(b, 'ASM'))).toEqual(both)

        // Main drops the older of the two again
        const c = await s.order('C again')
        await s.open(c, 'ASM')
        const newest = await s.onMain('BOLT')
        const old = (await s.rows(await s.on(c, 'ASM'))).find(
          (row) => row.referenceDesignator === 'R1' && row.targetId !== newest,
        )
        await ItemRelationshipService.removeRelationship(old!.id, s.user.id)
        await s.release(c)
        const one = await listed(await s.onMain('ASM'))
        expect(one).toHaveLength(both.length - 1)

        expect(await s[way](b, 'ASM')).toMatchObject({ success: true })
        expect(await listed(await s.on(b, 'ASM'))).toEqual(one)
        await s.release(b)
        expect(await listed(await s.onMain('ASM'))).toEqual(one)
      },
    )

    it('a branch’s own removal of one of them stays removed', async () => {
      await releaseSecondLine()
      const d = await s.order('D')
      const e = await s.order('E')
      await s.open(d, 'ASM')
      await s.open(e, 'ASM')
      const [removed] = (await s.rows(await s.on(e, 'ASM'))).filter(
        (row) => row.referenceDesignator === 'R1',
      )
      await ItemRelationshipService.removeRelationship(removed!.id, s.user.id)
      const own = await listed(await s.on(e, 'ASM'))

      await s.edit(d, 'ASM', { description: 'described by D' })
      await s.release(d)
      expect(await s.rebase(e, 'ASM')).toMatchObject({ success: true })
      expect(await listed(await s.on(e, 'ASM'))).toEqual(own)
      await s.release(e)
      expect(await listed(await s.onMain('ASM'))).toEqual(own)
    })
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
