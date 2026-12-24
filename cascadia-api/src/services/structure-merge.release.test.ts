// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Cascadia PLM LLC

/**
 * Two change orders with one assembly open, both free to change its lines,
 * released one after the other.
 *
 * An item's lines — its BOM, its document links, whatever else it points at —
 * hang off a version of the item, and a release publishes the working copy's
 * lines as the item's lines. So the order that releases second has to take in
 * what the first one released, line by line, or its release removes it. A is
 * always the order that releases first and B the one that follows, and the
 * question every case ends on is what main holds afterwards.
 *
 * Numbers stand for values: 0 is "no such line", 11 the line the assembly was
 * released with, 22 and 33 two different edits of it. They turn up as the
 * quantity of a BOM line and as the note on a document link.
 *
 * Run: npx vitest run cascadia-api/src/services/structure-merge.release.test.ts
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
import { ErrorCode } from '@cascadia/commons/errors/codes'
import type { FieldConflict } from '@cascadia/commons/services/types/conflicts'
import type { OptionModel } from '@cascadia/commons/types/variants'
import type {
  Line,
  LineValues,
  Order,
} from '@/__tests__/fixtures/structure-scenario'
import { TestDatabase } from '@/__tests__/helpers/db'
import { seedStandardPartLifecycle } from '@/__tests__/fixtures/lifecycles'
import {
  StructureScenario,
  describeLine,
} from '@/__tests__/fixtures/structure-scenario'
import {
  branchItems,
  commits,
  domainEvents,
  itemFieldChanges,
  itemRelationships,
  itemVersions,
  items,
} from '@/db/schema'
import { takeFirst } from '@/db/take-first'
import { AppError } from '@/errors'
import { ItemTypeRegistry } from '@/items/registry'
import { ChangeOrderService } from '@/items/services/ChangeOrderService'
import { ItemRelationshipService } from '@/items/services/ItemRelationshipService'
import { ItemService } from '@/items/services/ItemService'
import { ChangeOrderMergeService } from '@/services/ChangeOrderMergeService'
import { ConflictDetectionService } from '@/services/ConflictDetectionService'
import { RevisionService } from '@/services/RevisionService'
import { setInDesignStructure } from '@/services/design-structure-writes'
import '@/items/registerItemTypes.server'

/** The two ways to take in what main released. */
const WAYS = ['rebase', 'pull'] as const
type Way = (typeof WAYS)[number]

/** 0: no line. 11: the released one. 22, 33: two different edits of it. */
type Value = 0 | 11 | 22 | 33

interface Kind {
  type: string
  to: string
  values: (value: Value) => LineValues
}

const BOM_LINE: Kind = {
  type: 'BOM',
  to: 'BOLT',
  values: (value) => ({ quantity: String(value) }),
}
const DOCUMENT_LINK: Kind = {
  type: 'Reference',
  to: 'SPEC',
  values: (value) => ({ metadata: { note: `sheet ${value}` } }),
}
const KINDS: Array<[string, Kind]> = [
  ['a BOM line', BOM_LINE],
  ['a document link', DOCUMENT_LINK],
]

/** A line no case touches, so every case shows the others are left alone. */
const NUT: Line = { to: 'NUT', quantity: '7' }

const size = (value: string) => ({ all: [{ family: 'size', values: [value] }] })
const sizes = (...values: Array<string>): OptionModel => ({
  families: [
    {
      code: 'size',
      name: 'Size',
      required: false,
      values: values.map((code) => ({ code, label: code })),
    },
  ],
  constraints: [],
})

describe('the lines of an assembly that two change orders release in turn', () => {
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
    await s.part('ASM', { optionModel: sizes('s', 'l') })
    await s.part('BOLT', {
      makes: ['MK1', 'MK2'].map((code) => ({
        code,
        name: '',
        selections: {},
        active: true,
      })),
    })
    await s.part('NUT')
    await s.document('SPEC')
  })

  afterEach(async () => {
    await testDb.rollback()
  })

  // --- steps ----------------------------------------------------------------

  /** Release the assembly with these lines, and open it in both orders. */
  async function openBoth(...lines: Array<Line>): Promise<void> {
    for (const line of [...lines, NUT]) await s.addOnMain('ASM', line)
    await s.releaseAll()
    a = await s.order('A')
    b = await s.order('B')
    await s.open(a, 'ASM')
    await s.open(b, 'ASM')
  }

  const line = ({ to, type, values }: Kind, value: Value): Array<Line> =>
    value === 0 ? [] : [{ to, type, ...values(value) }]

  /** Take a line of the order's copy from the value it was released with. */
  async function bring(
    order: Order,
    kind: Kind,
    from: Value,
    next: Value,
  ): Promise<void> {
    if (next === from) return
    const { to, type, values } = kind
    if (next === 0) await s.remove(order, 'ASM', { to, type })
    else if (from === 0)
      await s.add(order, 'ASM', { to, type, ...values(next) })
    else await s.change(order, 'ASM', { to, type }, values(next))
  }

  /** Both orders change the item itself too, so main always has news for B. */
  async function editBoth(): Promise<void> {
    await s.edit(a, 'ASM', { name: 'Assembly by A' })
    await s.edit(b, 'ASM', { description: 'described by B' })
  }

  async function takeIn(way: Way): Promise<void> {
    const result = await s[way](b, 'ASM')
    expect(result.success, JSON.stringify(result)).toBe(true)
  }

  /**
   * Whether the operation was turned down, by an answer or by an error. A
   * refusal the caller can read is one of the two; a crash is neither.
   */
  async function outcomeOf(
    attempt: () => Promise<{ success: boolean }>,
  ): Promise<string> {
    try {
      return (await attempt()).success ? 'went through' : 'refused'
    } catch (error) {
      if (error instanceof AppError && error.httpStatus < 500) return 'refused'
      return `crashed: ${String(error)}`
    }
  }

  const resolve = (
    resolution: 'keep_ours' | 'keep_theirs',
    fieldResolutions?: Record<string, 'ours' | 'theirs'>,
  ) =>
    ChangeOrderService.resolveConflicts(
      b.id,
      [{ itemId: s.item('ASM').masterId, resolution, fieldResolutions }],
      s.user.id,
    )

  async function resolved(
    ...choice: Parameters<typeof resolve>
  ): Promise<void> {
    expect(await resolve(...choice)).toEqual([
      {
        itemId: s.item('ASM').masterId,
        resolution: choice[0],
        success: true,
      },
    ])
  }

  // --- what there is --------------------------------------------------------

  const reads = (...lines: Array<Line>): Array<string> =>
    lines.map((one) => describeLine(one.to, one)).sort()

  const about = (
    conflicts: Array<FieldConflict>,
    name: string,
  ): Array<FieldConflict> =>
    conflicts.filter((conflict) =>
      conflict.fieldName.includes(s.item(name).itemNumber),
    )

  /** The conflicts a refused rebase hands back about one child. */
  async function asked(name: string): Promise<Array<FieldConflict>> {
    return about((await s.rebase(b, 'ASM')).fieldConflicts, name)
  }

  const text = (value: unknown): string =>
    typeof value === 'string' ? value : JSON.stringify(value ?? null)

  async function blocking() {
    const { conflicts } =
      await ConflictDetectionService.detectConflictsForBranch(b.branchId)
    return conflicts.filter((conflict) => conflict.severity === 'error')
  }

  /** The branch's row, the version it names, and that version's lines. */
  async function copyOnB() {
    const row = await s.rowOn(b.branchId, 'ASM')
    return {
      row,
      item: await testDb.db
        .select()
        .from(items)
        .where(eq(items.id, row.currentItemId)),
      lines: await s.rows(row.currentItemId),
    }
  }

  const refusedAsConflict = expect.objectContaining({
    code: ErrorCode.MERGE_CONFLICT,
  }) as unknown

  // --------------------------------------------------------------------------
  // Every combination of what the two orders did to one line
  // --------------------------------------------------------------------------

  describe.each(KINDS)('%s', (_, kind) => {
    const settled: Array<[string, Value, Value, Value, Value]> = [
      // rule, released with, B's, A's, the outcome
      ['neither touched is kept', 11, 11, 11, 11],
      ["only main changed is main's", 11, 11, 22, 22],
      ['only main removed is gone', 11, 11, 0, 0],
      ['only main added is there', 0, 0, 22, 22],
      ["only the branch changed is the branch's", 11, 22, 11, 22],
      ['only the branch removed stays gone', 11, 0, 11, 0],
      ['only the branch added is kept', 0, 22, 0, 22],
      ['both changed alike is not asked about', 11, 22, 22, 22],
      ['both removed is gone', 11, 0, 0, 0],
      ['both added alike is one line', 0, 22, 22, 22],
    ]

    describe.each(WAYS)('after a %s', (way) => {
      it.each(settled)(
        'that %s, on the branch and in the release',
        async (_rule, released, ours, theirs, outcome) => {
          await openBoth(...line(kind, released))
          await editBoth()
          await bring(a, kind, released, theirs)
          await bring(b, kind, released, ours)
          await s.release(a)
          const expected = reads(...line(kind, outcome), NUT)

          await takeIn(way)
          expect(await s.linesOn(b, 'ASM')).toEqual(expected)

          await s.release(b)
          expect(await s.linesOnMain('ASM')).toEqual(expected)
        },
      )
    })

    const contested: Array<[string, Value, Value, Value]> = [
      // rule, released with, B's, A's
      ['both changed differently', 11, 22, 33],
      ['the branch changed and main removed', 11, 22, 0],
      ['the branch removed and main changed', 11, 0, 33],
      ['both added differently', 0, 22, 33],
    ]

    describe.each(contested)('that %s', (_rule, released, ours, theirs) => {
      beforeEach(async () => {
        await openBoth(...line(kind, released))
        await editBoth()
        await bring(a, kind, released, theirs)
        await bring(b, kind, released, ours)
        await s.release(a)
      })

      it('is asked about, and nothing is written until it is answered', async () => {
        const before = await copyOnB()
        const number = s.item(kind.to).itemNumber

        const refused = await s.rebase(b, 'ASM')
        expect(refused).toMatchObject({
          success: false,
          manualResolutionRequired: true,
        })
        // Nothing but the line: every other change is on one side only.
        expect(refused.fieldConflicts.map((c) => c.fieldName)).toEqual([
          expect.stringContaining(number),
        ])
        const [conflict] = refused.fieldConflicts
        for (const [value, shown] of [
          [ours, text(conflict?.ourValue)],
          [theirs, text(conflict?.theirValue)],
        ] as const) {
          if (value === 0) expect(shown).toMatch(/removed/i)
          else expect(shown).toContain(String(value))
        }

        expect(await outcomeOf(() => s.pull(b, 'ASM'))).toBe('refused')
        const listed = await blocking()
        expect(listed.map((found) => found.conflictType)).toEqual([
          'field_conflict',
        ])
        expect(about(listed[0]?.fieldConflicts ?? [], kind.to)).toHaveLength(1)
        expect(await copyOnB()).toEqual(before)
        await expect(s.release(b)).rejects.toEqual(refusedAsConflict)
      })

      it.each([
        ['keep_ours', ours],
        ['keep_theirs', theirs],
      ] as const)('is released as chosen: %s', async (choice, outcome) => {
        await resolved(choice)
        await s.release(b)

        expect(await s.linesOnMain('ASM')).toEqual(
          reads(...line(kind, outcome), NUT),
        )
      })
    })
  })

  // --------------------------------------------------------------------------
  // The branch's copy does not exist yet
  // --------------------------------------------------------------------------

  describe('an assembly the order has only locked', () => {
    let old: string
    let current: string
    let expected: Array<string>

    beforeEach(async () => {
      for (const name of ['WASHER', 'PIN']) await s.part(name)
      await s.document('MANUAL')
      for (const one of [
        { to: 'BOLT', quantity: '11' },
        { to: 'WASHER', quantity: '4' },
        { to: 'SPEC', type: 'Reference', metadata: { note: 'sheet 11' } },
        NUT,
      ]) {
        await s.addOnMain('ASM', one)
      }
      await s.releaseAll()
      old = await s.onMain('ASM')
      a = await s.order('A')
      b = await s.order('B')
      await s.open(a, 'ASM')
      // As a branch from before a checkout made the copy: its row names main's
      // version, and goes on naming it when main moves past it. The copy is
      // minted by whichever way takes main's in.
      await s.lockShared(b, 'ASM')
      expect(await s.on(b, 'ASM')).toBe(old)

      await s.change(a, 'ASM', { to: 'BOLT' }, { quantity: '22' })
      await s.remove(a, 'ASM', { to: 'WASHER' })
      await s.add(a, 'ASM', { to: 'PIN', quantity: '3' })
      await s.change(
        a,
        'ASM',
        { to: 'SPEC', type: 'Reference' },
        { metadata: { note: 'sheet 22' } },
      )
      await s.add(a, 'ASM', { to: 'MANUAL', type: 'Reference' })
      await s.release(a)
      current = await s.onMain('ASM')
      expected = reads(
        { to: 'BOLT', quantity: '22' },
        { to: 'PIN', quantity: '3' },
        { to: 'SPEC', type: 'Reference', metadata: { note: 'sheet 22' } },
        { to: 'MANUAL', type: 'Reference' },
        NUT,
      )
    })

    describe.each(WAYS)('and then takes main in by a %s', (way) => {
      it("has a copy with main's lines, and main's versions are as they were", async () => {
        const main = [await s.rows(old), await s.rows(current)]

        await takeIn(way)
        const copy = await s.on(b, 'ASM')
        expect([old, current]).not.toContain(copy)
        expect(await s.lines(copy)).toEqual(expected)
        expect([await s.rows(old), await s.rows(current)]).toEqual(main)
      })

      it('is released with those lines', async () => {
        await takeIn(way)
        await s.open(b, 'ASM')
        await s.release(b)

        expect(await s.onMain('ASM')).not.toBe(current)
        expect(await s.linesOnMain('ASM')).toEqual(expected)
      })

      it('can be edited further, and is released as edited', async () => {
        await takeIn(way)
        await s.open(b, 'ASM')
        await s.edit(b, 'ASM', { description: 'described by B' })
        await s.change(b, 'ASM', { to: 'NUT' }, { quantity: '8' })
        await s.release(b)

        expect(await s.linesOnMain('ASM')).toEqual(
          reads(
            { to: 'BOLT', quantity: '22' },
            { to: 'PIN', quantity: '3' },
            { to: 'SPEC', type: 'Reference', metadata: { note: 'sheet 22' } },
            { to: 'MANUAL', type: 'Reference' },
            { to: 'NUT', quantity: '8' },
          ),
        )
      })
    })
  })

  // Whether the order holds a copy or, from before a lock made one, main's own
  // row: nobody touches a line on it, so nobody chose to remove one.
  it.each([
    ['before its first release', 'lock'],
    ['after it was released', 'lock'],
    ['before its first release', 'lockShared'],
    ['after it was released', 'lockShared'],
  ] as const)(
    'an assembly an order locked %s (%s), and never edited, keeps its lines',
    async (when, lock) => {
      await s.addOnMain('ASM', { to: 'BOLT', quantity: '11' })
      await s.addOnMain('ASM', { to: 'SPEC', type: 'Reference' })
      b = await s.order('B')
      if (when === 'before its first release') await s[lock](b, 'ASM')
      await s.releaseAll()
      if (when === 'after it was released') await s[lock](b, 'ASM')
      const released = await s.linesOnMain('ASM')
      expect(released).toEqual(
        reads(
          { to: 'BOLT', quantity: '11' },
          { to: 'SPEC', type: 'Reference' },
        ),
      )

      await s.open(b, 'ASM')
      await s.release(b)
      expect(await s.linesOnMain('ASM')).toEqual(released)
    },
  )

  // --------------------------------------------------------------------------
  // Which line is which
  // --------------------------------------------------------------------------

  describe.each([
    [
      'reference designators',
      { referenceDesignator: 'R1' },
      { referenceDesignator: 'R2' },
    ],
    ['option conditions', { option: size('s') }, { option: size('l') }],
    ['executions', { targetMakeCode: 'MK1' }, { targetMakeCode: 'MK2' }],
  ])('two lines of one child told apart by their %s', (_, first, second) => {
    const one = { to: 'BOLT', ...first }
    const other = { to: 'BOLT', ...second }

    beforeEach(() =>
      openBoth({ ...one, quantity: '1' }, { ...other, quantity: '2' }),
    )

    it.each(WAYS)('are merged each on its own by a %s', async (way) => {
      await s.change(a, 'ASM', one, { quantity: '22' })
      await s.change(b, 'ASM', other, { quantity: '33' })
      await s.release(a)

      await takeIn(way)
      await s.release(b)
      expect(await s.linesOnMain('ASM')).toEqual(
        reads({ ...one, quantity: '22' }, { ...other, quantity: '33' }, NUT),
      )
    })

    it('are asked about each on its own, and answered so', async () => {
      await s.change(a, 'ASM', one, { quantity: '21' })
      await s.change(a, 'ASM', other, { quantity: '22' })
      await s.change(b, 'ASM', one, { quantity: '31' })
      await s.change(b, 'ASM', other, { quantity: '32' })
      await s.release(a)

      const conflicts = await asked('BOLT')
      expect(new Set(conflicts.map((c) => c.fieldName)).size).toBe(2)
      const about32 = conflicts.find((c) => text(c.ourValue).includes('32'))
      const about31 = conflicts.find((c) => text(c.ourValue).includes('31'))
      if (!about32) throw new Error('nothing is asked about the second line')
      if (!about31) throw new Error('nothing is asked about the first line')

      await resolved('keep_ours', {
        [about31.fieldName]: 'ours',
        [about32.fieldName]: 'theirs',
      })
      await s.release(b)
      expect(await s.linesOnMain('ASM')).toEqual(
        reads({ ...one, quantity: '31' }, { ...other, quantity: '22' }, NUT),
      )
    })
  })

  it('asks about two kinds of link to one document under two names', async () => {
    const reference = { to: 'SPEC', type: 'Reference' }
    const document = { to: 'SPEC', type: 'Document' }
    await openBoth(reference, document)
    for (const [order, value] of [
      [a, 22],
      [b, 33],
    ] as const) {
      await s.change(order, 'ASM', reference, {
        metadata: { note: `reference ${value}` },
      })
      await s.change(order, 'ASM', document, {
        metadata: { note: `document ${value}` },
      })
    }
    await s.release(a)

    const names = (await asked('SPEC')).map((c) => c.fieldName)
    expect(names).toHaveLength(2)
    expect(new Set(names).size).toBe(2)
  })

  // --------------------------------------------------------------------------
  // What counts as a change
  // --------------------------------------------------------------------------

  describe('what counts as a change to a line', () => {
    beforeEach(() => openBoth({ to: 'BOLT', quantity: '1', findNumber: 10 }))

    it('is not how the same quantity is written', async () => {
      await s.edit(a, 'ASM', { name: 'Assembly by A' })
      await s.change(a, 'ASM', { to: 'BOLT' }, { quantity: '2' })
      await s.change(b, 'ASM', { to: 'BOLT' }, { quantity: '2.000' })
      await s.release(a)

      expect((await blocking()).map((c) => c.conflictType)).toEqual([
        'concurrent_modification',
      ])
      await takeIn('rebase')
      await s.release(b)
      expect(await s.linesOnMain('ASM')).toEqual(
        reads({ to: 'BOLT', quantity: '2', findNumber: 10 }, NUT),
      )
    })

    it('is the line as a whole, so one question covers all of its values', async () => {
      await s.change(a, 'ASM', { to: 'BOLT' }, { quantity: '22' })
      await s.change(b, 'ASM', { to: 'BOLT' }, { findNumber: 30 })
      await s.release(a)
      expect(await asked('BOLT')).toHaveLength(1)

      await resolved('keep_theirs')
      await s.release(b)
      expect(await s.linesOnMain('ASM')).toEqual(
        reads({ to: 'BOLT', quantity: '22', findNumber: 10 }, NUT),
      )
    })

    it.each<[string, LineValues, LineValues]>([
      ['find number', { findNumber: 20 }, { findNumber: 30 }],
      [
        'note',
        { metadata: { note: 'glued' } },
        { metadata: { note: 'torqued' } },
      ],
    ])(
      'can be its %s alone, and the two sides then read differently',
      async (_, theirs, ours) => {
        await s.change(a, 'ASM', { to: 'BOLT' }, theirs)
        await s.change(b, 'ASM', { to: 'BOLT' }, ours)
        await s.release(a)

        const conflicts = await asked('BOLT')
        expect(conflicts).toHaveLength(1)
        expect(text(conflicts[0]?.ourValue)).not.toBe(
          text(conflicts[0]?.theirValue),
        )
        // The answer that names main's value has to mean main's line.
        const { fieldName, theirValue } = conflicts[0]!
        expect(
          (await s.rebase(b, 'ASM', { [fieldName]: theirValue })).success,
        ).toBe(true)
        await s.release(b)
        expect(await s.linesOnMain('ASM')).toEqual(
          reads({ to: 'BOLT', quantity: '1', findNumber: 10, ...theirs }, NUT),
        )
      },
    )
  })

  // --------------------------------------------------------------------------
  // Answers
  // --------------------------------------------------------------------------

  describe('a line both changed', () => {
    beforeEach(async () => {
      await openBoth(
        { to: 'BOLT', quantity: '11' },
        { to: 'SPEC', type: 'Reference', metadata: { note: 'sheet 11' } },
      )
      for (const [order, value] of [
        [a, 22],
        [b, 33],
      ] as const) {
        await bring(order, BOM_LINE, 11, value)
        await bring(order, DOCUMENT_LINK, 11, value)
        await s.edit(order, 'ASM', { name: `Assembly ${value}` })
      }
      await s.release(a)
    })

    it('never takes a side nobody chose', async () => {
      const before = await copyOnB()
      const [bolt] = await asked('BOLT')
      const [spec] = await asked('SPEC')
      if (!bolt || !spec) throw new Error('the lines are not asked about')

      for (const answers of [
        {},
        { name: 'Assembly 22' },
        // One line answered, the other not.
        { name: 'Assembly 22', [bolt.fieldName]: bolt.ourValue },
        // Neither side's value is an answer to the question.
        {
          name: 'Assembly 22',
          [bolt.fieldName]: 'something else',
          [spec.fieldName]: spec.ourValue,
        },
      ]) {
        expect(await s.rebase(b, 'ASM', answers)).toMatchObject({
          success: false,
          manualResolutionRequired: true,
        })
      }
      expect(await copyOnB()).toEqual(before)
    })

    it('can be answered by itself, beside the fields and the other lines', async () => {
      const [bolt] = await asked('BOLT')
      const [spec] = await asked('SPEC')
      if (!bolt || !spec) throw new Error('a line is not asked about')

      await resolved('keep_ours', {
        [bolt.fieldName]: 'theirs',
        [spec.fieldName]: 'ours',
      })
      await s.release(b)

      expect(await s.linesOnMain('ASM')).toEqual(
        reads(
          { to: 'BOLT', quantity: '22' },
          { to: 'SPEC', type: 'Reference', metadata: { note: 'sheet 33' } },
          NUT,
        ),
      )
      expect(await ItemService.findById(await s.onMain('ASM'))).toMatchObject({
        name: 'Assembly 33',
      })
    })

    it('is not asked about again when main moves on elsewhere', async () => {
      await resolved('keep_ours')
      const c = await s.order('C')
      await s.open(c, 'ASM')
      await s.edit(c, 'ASM', { description: 'described by C' })
      await s.release(c)

      await takeIn('rebase')
      await s.release(b)
      expect(await s.linesOnMain('ASM')).toEqual(
        reads(
          { to: 'BOLT', quantity: '33' },
          { to: 'SPEC', type: 'Reference', metadata: { note: 'sheet 33' } },
          NUT,
        ),
      )
    })
  })

  // --------------------------------------------------------------------------
  // Children with versions of their own
  // --------------------------------------------------------------------------

  describe('a child that was revised', () => {
    beforeEach(async () => {
      await s.part('PLATE')
      await openBoth({ to: 'BOLT', quantity: '1' })
    })

    /** The version of each child the released assembly names. */
    const childVersions = async () =>
      (await s.rows(await s.onMain('ASM'))).map((row) => row.targetId).sort()
    const versionsOnMain = async (...names: Array<string>) =>
      (await Promise.all(names.map((name) => s.onMain(name)))).sort()

    it('on main only is the same line, and no conflict', async () => {
      await s.open(a, 'BOLT')
      await s.edit(a, 'BOLT', { description: 'longer' })
      await s.edit(b, 'ASM', { description: 'described by B' })
      const before = await s.onMain('BOLT')
      await s.release(a)
      expect(await s.onMain('BOLT')).not.toBe(before)

      expect(await blocking()).toEqual([])
      await s.release(b)
      expect(await s.linesOnMain('ASM')).toEqual(
        reads({ to: 'BOLT', quantity: '1' }, NUT),
      )
    })

    it.each(WAYS)(
      "on main is named by main's version after a %s",
      async (way) => {
        await s.open(a, 'BOLT')
        await s.edit(a, 'BOLT', { description: 'longer' })
        await s.change(a, 'ASM', { to: 'NUT' }, { quantity: '8' })
        await s.edit(b, 'ASM', { description: 'described by B' })
        await s.release(a)

        await takeIn(way)
        await s.release(b)
        expect(await s.linesOnMain('ASM')).toEqual(
          reads({ to: 'BOLT', quantity: '1' }, { to: 'NUT', quantity: '8' }),
        )
        expect(await childVersions()).toEqual(
          await versionsOnMain('BOLT', 'NUT'),
        )
      },
    )

    it("on main is still the same line when the branch changed the line's quantity", async () => {
      await s.open(a, 'BOLT')
      await s.edit(a, 'BOLT', { description: 'longer' })
      await s.edit(a, 'ASM', { name: 'Assembly by A' })
      await s.change(b, 'ASM', { to: 'BOLT' }, { quantity: '22' })
      await s.release(a)

      await takeIn('rebase')
      await s.release(b)
      expect(await s.linesOnMain('ASM')).toEqual(
        reads({ to: 'BOLT', quantity: '22' }, NUT),
      )
      expect(await childVersions()).toEqual(await versionsOnMain('BOLT', 'NUT'))
    })

    it.each(WAYS)(
      "on the branch stays the branch's own version after a %s",
      async (way) => {
        await s.open(b, 'BOLT', 'PLATE')
        await s.edit(b, 'BOLT', { description: 'longer' })
        await s.edit(b, 'PLATE', { description: 'thicker' })
        // Main changes the line of one, and adds a line of the other.
        await s.change(a, 'ASM', { to: 'BOLT' }, { quantity: '22' })
        await s.add(a, 'ASM', { to: 'PLATE', quantity: '3' })
        await s.release(a)
        const expected = reads(
          { to: 'BOLT', quantity: '22' },
          { to: 'PLATE', quantity: '3' },
          NUT,
        )

        await takeIn(way)
        expect(await s.linesOn(b, 'ASM')).toEqual(expected)
        // What the branch shows, whichever version the stored line names.
        const shown =
          await ItemRelationshipService.getRelationshipsWithDetailsForBranch(
            await s.on(b, 'ASM'),
            b.branchId,
          )
        expect(shown.map(({ targetItem }) => targetItem?.id).sort()).toEqual(
          [
            await s.on(b, 'BOLT'),
            await s.on(b, 'PLATE'),
            await s.onMain('NUT'),
          ].sort(),
        )

        await s.release(b)
        expect(await s.linesOnMain('ASM')).toEqual(expected)
        expect(await childVersions()).toEqual(
          await versionsOnMain('BOLT', 'PLATE', 'NUT'),
        )
      },
    )

    it('and added by both, under two of its versions, is one line', async () => {
      await s.open(b, 'PLATE')
      await s.edit(b, 'PLATE', { description: 'thicker' })
      await s.addOwn(b, 'ASM', { to: 'PLATE', quantity: '3' })
      await s.add(a, 'ASM', { to: 'PLATE', quantity: '3' })
      await s.release(a)

      await takeIn('rebase')
      const expected = reads(
        { to: 'BOLT', quantity: '1' },
        { to: 'PLATE', quantity: '3' },
        NUT,
      )
      expect(await s.linesOn(b, 'ASM')).toEqual(expected)
      await s.release(b)
      expect(await s.linesOnMain('ASM')).toEqual(expected)
    })

    it('and added by both differently is one question, not two lines', async () => {
      await s.open(b, 'PLATE')
      await s.edit(b, 'PLATE', { description: 'thicker' })
      await s.addOwn(b, 'ASM', { to: 'PLATE', quantity: '3' })
      await s.add(a, 'ASM', { to: 'PLATE', quantity: '5' })
      await s.release(a)

      expect(await asked('PLATE')).toHaveLength(1)
      await resolved('keep_theirs')
      await s.release(b)
      expect(await s.linesOnMain('ASM')).toEqual(
        reads(
          { to: 'BOLT', quantity: '1' },
          { to: 'PLATE', quantity: '5' },
          NUT,
        ),
      )
    })
  })

  // --------------------------------------------------------------------------
  // Being told before the release
  // --------------------------------------------------------------------------

  describe.each(KINDS)('%s that only main', (_, kind) => {
    const changes: Array<[string, Value, Value]> = [
      ['added', 0, 22],
      ['removed', 11, 0],
      ['changed', 11, 22],
    ]

    /** A changes the one line and nothing else about the assembly. */
    async function mainChanges(released: Value, next: Value): Promise<void> {
      await openBoth(...line(kind, released))
      await s.edit(b, 'ASM', { description: 'described by B' })
      await bring(a, kind, released, next)
      await s.release(a)
    }

    it.each(changes)(
      '%s blocks the release of the other order until it is taken in',
      async (_change, released, next) => {
        await mainChanges(released, next)
        const main = await s.linesOnMain('ASM')

        expect((await blocking()).map((c) => c.itemMasterId)).toEqual([
          s.item('ASM').masterId,
        ])
        const preview = await ChangeOrderMergeService.previewMerge(b.id)
        expect(preview.canRelease).toBe(false)
        expect(preview.allConflicts.map((c) => c.itemId)).toEqual([
          s.item('ASM').masterId,
        ])

        await expect(s.release(b)).rejects.toEqual(refusedAsConflict)
        // The check the release makes against its own snapshot, by itself.
        await expect(
          ChangeOrderMergeService.mergeBranchToMain(
            b.branchId,
            b.id,
            s.user.id,
          ),
        ).rejects.toEqual(refusedAsConflict)
        expect(await s.linesOnMain('ASM')).toEqual(main)
      },
    )

    it.each(changes)(
      '%s is listed by name',
      async (_change, released, next) => {
        await mainChanges(released, next)

        const [found] = await blocking()
        expect(found?.conflictType).toBe('concurrent_modification')
        const listed = about(found?.fieldConflicts ?? [], kind.to)
        expect(listed).toHaveLength(1)
        if (next === 0) expect(text(listed[0]?.theirValue)).toMatch(/removed/i)
        else expect(text(listed[0]?.theirValue)).toContain(String(next))
      },
    )

    // The two checks have to agree: a release refused over a conflict nobody
    // was shown leaves nothing to resolve.
    it('removed and put back is no change', async () => {
      await openBoth(...line(kind, 11))
      await s.edit(b, 'ASM', { description: 'described by B' })
      await bring(a, kind, 11, 0)
      await bring(a, kind, 0, 11)
      await s.release(a)

      expect(await blocking()).toEqual([])
      await s.release(b)
      expect(await s.linesOnMain('ASM')).toEqual(reads(...line(kind, 11), NUT))
    })
  })

  // --------------------------------------------------------------------------
  // The merged structure is held to the rules of any other
  // --------------------------------------------------------------------------

  describe.each(WAYS)('a %s that would nest an assembly in itself', (way) => {
    it.each(['directly', 'through another assembly'])(
      '%s is refused, and writes nothing',
      async (how) => {
        await s.part('SUB')
        await s.part('FRAME')
        await s.addOnMain('FRAME', { to: 'ASM' })
        await openBoth()
        await s.open(b, 'SUB')
        await s.edit(b, 'ASM', { description: 'described by B' })
        // Each half is sound by itself: main nests SUB under the assembly,
        // the branch nests the assembly under SUB.
        await s.add(b, 'SUB', { to: how === 'directly' ? 'ASM' : 'FRAME' })
        await s.add(a, 'ASM', { to: 'SUB' })
        await s.release(a)
        const before = await copyOnB()

        expect(await outcomeOf(() => s[way](b, 'ASM'))).toBe('refused')
        expect(await copyOnB()).toEqual(before)
      },
    )

    it('is told by the branch’s own version of an assembly, not by main’s', async () => {
      await s.part('SUB')
      await s.part('FRAME')
      await s.addOnMain('FRAME', { to: 'ASM' })
      await openBoth()
      await s.open(b, 'SUB', 'FRAME')
      // On the branch FRAME has let the assembly go, so SUB may hold FRAME
      await s.remove(b, 'FRAME', { to: 'ASM' })
      await s.addOwn(b, 'SUB', { to: 'FRAME' })
      await s.add(a, 'ASM', { to: 'SUB' })
      await s.release(a)

      await takeIn(way)
      expect(await s.linesOn(b, 'ASM')).toEqual(reads({ to: 'SUB' }, NUT))
    })

    it('does not stand in the way of a second line of a part it already held', async () => {
      await openBoth({ to: 'BOLT', quantity: '11' })
      await s.open(b, 'BOLT')
      // Past the service, which refuses it: a loop that is there already
      await testDb.db.insert(itemRelationships).values({
        sourceId: await s.on(b, 'BOLT'),
        targetId: await s.on(b, 'ASM'),
        relationshipType: 'BOM',
        quantity: '1',
        createdBy: s.user.id,
      })
      const second = { to: 'BOLT', quantity: '3', referenceDesignator: 'R2' }
      await s.add(a, 'ASM', second)
      await s.release(a)

      await takeIn(way)
      expect(await s.linesOn(b, 'ASM')).toEqual(
        reads({ to: 'BOLT', quantity: '11' }, second, NUT),
      )
    })
  })

  it.each(WAYS)(
    'a part main has nested is off the top level of the branch after a %s',
    async (way) => {
      await s.part('SUB')
      await openBoth()
      await s.open(b, 'SUB')
      const sub = await s.on(b, 'SUB')
      const isTopLevel = async () =>
        takeFirst(
          await testDb.db
            .select({ is: items.inDesignStructure })
            .from(items)
            .where(eq(items.id, sub)),
        ).is
      await setInDesignStructure(
        { designId: s.designId, itemId: sub, inDesignStructure: true },
        s.user.id,
      )
      expect(await isTopLevel()).toBe(true)
      await s.add(a, 'ASM', { to: 'SUB' })
      await s.release(a)

      await takeIn(way)
      expect(await isTopLevel()).toBe(false)
    },
  )

  describe('a line under an option value the merged assembly lacks', () => {
    // A pull takes main's option model, so a value only the branch retired is
    // back with it: there is no third pull case.
    it.each<[string, Way]>([
      ['main', 'rebase'],
      ['the branch', 'rebase'],
      ['main', 'pull'],
    ])(
      'because %s retired it is refused by a %s, and nothing is written',
      async (retirer, way) => {
        await openBoth()
        const [retires, uses] = retirer === 'main' ? [a, b] : [b, a]
        await s.edit(retires, 'ASM', { optionModel: sizes('s') })
        await s.edit(uses, 'ASM', { description: 'large ones' })
        await s.add(uses, 'ASM', { to: 'BOLT', option: size('l') })
        await s.release(a)
        const before = await copyOnB()

        expect(await outcomeOf(() => s[way](b, 'ASM'))).toBe('refused')
        expect(await copyOnB()).toEqual(before)
      },
    )
  })

  it('takes a line under an option value main declared for it', async () => {
    await openBoth()
    await s.edit(a, 'ASM', { optionModel: sizes('s', 'l', 'xl') })
    await s.add(a, 'ASM', { to: 'BOLT', quantity: '3', option: size('xl') })
    await s.edit(b, 'ASM', { description: 'described by B' })
    await s.release(a)

    await takeIn('rebase')
    await s.release(b)
    expect(await s.linesOnMain('ASM')).toEqual(
      reads({ to: 'BOLT', quantity: '3', option: size('xl') }, NUT),
    )
    expect(await ItemService.findById(await s.onMain('ASM'))).toMatchObject({
      optionModel: sizes('s', 'l', 'xl'),
    })
  })

  // --------------------------------------------------------------------------
  // The record
  // --------------------------------------------------------------------------

  it.each(WAYS)(
    'records the lines a %s brought in, on the branch and on the event log',
    async (way) => {
      await s.part('WASHER')
      await openBoth(
        { to: 'BOLT', quantity: '11' },
        { to: 'WASHER', quantity: '4' },
      )
      await s.edit(b, 'ASM', { description: 'described by B' })
      await s.change(a, 'ASM', { to: 'BOLT' }, { quantity: '22' })
      await s.remove(a, 'ASM', { to: 'WASHER' })
      await s.add(a, 'ASM', { to: 'SPEC', type: 'Reference' })
      await s.release(a)

      const copy = await s.on(b, 'ASM')
      const commitsOnB = async () =>
        testDb.db.$count(commits, eq(commits.branchId, b.branchId))
      /** What the event log says of the copy's lines. */
      const facts = async () =>
        (
          await testDb.db
            .select()
            .from(domainEvents)
            .where(eq(domainEvents.subjectId, copy))
        )
          .filter(({ type }) => type.startsWith('relationship.'))
          .map(({ id, type, actorId, payload }) => ({
            id,
            actorId,
            what: `${type} ${String(payload.targetItemNumber)}`,
          }))
      const number = (name: string) => s.item(name).itemNumber

      // An edit by hand first, so the log is known to be read correctly.
      await s.change(b, 'ASM', { to: 'NUT' }, { quantity: '8' })
      const before = await facts()
      expect(before.map(({ what }) => what)).toEqual([
        `relationship.updated ${number('NUT')}`,
      ])
      const commitsBefore = await commitsOnB()

      await takeIn(way)

      expect(await commitsOnB()).toBeGreaterThan(commitsBefore)
      const added = (await facts()).filter(
        ({ id }) => !before.some((fact) => fact.id === id),
      )
      const said = added.map(({ what }) => what)
      expect(said).toContain(`relationship.added ${number('SPEC')}`)
      expect(said).toContain(`relationship.removed ${number('WASHER')}`)
      // As one change of the line, or as the old one out and the new one in.
      expect(said.some((what) => what.endsWith(number('BOLT')))).toBe(true)
      // A line that merely stayed is no news.
      expect(said.some((what) => what.endsWith(number('NUT')))).toBe(false)
      expect(new Set(added.map(({ actorId }) => actorId))).toEqual(
        new Set([s.user.id]),
      )
    },
  )

  it.each(WAYS)(
    'names the fields and the lines a %s brought in, in its commit',
    async (way) => {
      await openBoth({ to: 'BOLT', quantity: '11' })
      await s.edit(b, 'ASM', { description: 'described by B' })
      await s.edit(a, 'ASM', { material: 'Steel' })
      await s.remove(a, 'ASM', { to: 'BOLT' })
      await s.add(a, 'ASM', { to: 'SPEC', type: 'Reference' })
      await s.release(a)
      const recorded = async () =>
        testDb.db
          .select({
            commitId: itemVersions.commitId,
            field: itemFieldChanges.fieldName,
          })
          .from(itemFieldChanges)
          .innerJoin(
            itemVersions,
            eq(itemVersions.id, itemFieldChanges.itemVersionId),
          )
          .innerJoin(commits, eq(commits.id, itemVersions.commitId))
          .where(eq(commits.branchId, b.branchId))
      const before = new Set((await recorded()).map((one) => one.commitId))

      await takeIn(way)

      const added = (await recorded()).filter(
        ({ commitId }) => !before.has(commitId),
      )
      expect(new Set(added.map(({ commitId }) => commitId)).size).toBe(1)
      expect(added.map(({ field }) => field)).toEqual(
        expect.arrayContaining(['material', 'bom_removed', 'reference_added']),
      )
    },
  )

  // --------------------------------------------------------------------------
  // What a release is about to remove
  // --------------------------------------------------------------------------

  describe('the release preview', () => {
    /** Everything it says about the assembly's own entry. */
    async function said(): Promise<string> {
      const { designs } = await ChangeOrderMergeService.previewMerge(b.id)
      const entry = designs
        .flatMap((design) => design.items)
        .find((item) => item.itemNumber === s.item('ASM').itemNumber)
      if (!entry) throw new Error('the assembly is not in the preview')
      return JSON.stringify(entry)
    }

    beforeEach(async () => {
      await s.part('PLATE')
      await openBoth(
        { to: 'BOLT', quantity: '11' },
        { to: 'BOLT', quantity: '2', referenceDesignator: 'R7' },
      )
    })

    it('names the BOM lines main has and the release would remove', async () => {
      await s.remove(b, 'ASM', { to: 'NUT' })

      expect(await said()).toContain(s.item('NUT').itemNumber)
      expect(await said()).not.toContain(s.item('BOLT').itemNumber)
    })

    it('tells which of two lines of one child it would remove', async () => {
      await s.remove(b, 'ASM', { to: 'BOLT', referenceDesignator: 'R7' })

      expect(await said()).toContain(s.item('BOLT').itemNumber)
      expect(await said()).toContain('R7')
    })

    it('names no line for a child the same order revises', async () => {
      await s.open(b, 'BOLT')
      await s.edit(b, 'BOLT', { description: 'longer' })
      await s.edit(b, 'ASM', { description: 'described by B' })

      expect(await said()).not.toContain(s.item('BOLT').itemNumber)
      expect(await said()).not.toContain(s.item('NUT').itemNumber)
    })

    it('names what main added when the branch moved past it without taking it', async () => {
      await s.edit(b, 'ASM', { description: 'described by B' })
      await s.add(a, 'ASM', { to: 'PLATE' })
      await s.release(a)
      // What a rebase left behind before it merged lines: the branch counts as
      // up to date with main, and its copy lacks a line main has. Such branches
      // exist in deployments, and only the preview can still tell.
      await testDb.db
        .update(branchItems)
        .set({ baseItemId: await s.onMain('ASM') })
        .where(eq(branchItems.id, (await s.rowOn(b.branchId, 'ASM')).id))

      expect(await said()).toContain(s.item('PLATE').itemNumber)
    })
  })

  it.each(WAYS)(
    'keeps the working revision and the state of a copy whose lines a %s merged',
    async (way) => {
      await openBoth({ to: 'BOLT', quantity: '11' })
      await s.change(a, 'ASM', { to: 'BOLT' }, { quantity: '22' })
      await s.release(a)
      const copy = await s.on(b, 'ASM')
      const { state } = (await ItemService.findById(copy))!
      expect(state).not.toBe(
        (await ItemService.findById(await s.onMain('ASM')))!.state,
      )

      await takeIn(way)
      expect(await s.on(b, 'ASM')).toBe(copy)
      expect(await ItemService.findById(copy)).toMatchObject({
        revision: RevisionService.getWorkingRevision(b.branchId),
        state,
      })
    },
  )
})
