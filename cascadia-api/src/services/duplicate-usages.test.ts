// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Cascadia PLM LLC

/**
 * Change orders that need the same part of another design, each of which brings
 * in a copy of its own.
 *
 * The invariant: a design has one item for one definition, whichever orders
 * brought it in and in whatever sequence they are released, and no line in use
 * names an item that is not. Where the copies say different things somebody
 * decides, and until then nothing is written.
 *
 * Run: npx vitest run cascadia-api/src/services/duplicate-usages.test.ts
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
} from 'vitest'
import { and, eq } from 'drizzle-orm'
import { ErrorCode } from '@cascadia/commons/errors/codes'
import { AFFIRMATION_KEY } from '@cascadia/commons/items/relationships/metadata'
import type { Issue } from '@cascadia/commons/items/types/issue'
import type { Order } from '@/__tests__/fixtures/shared-parts'
import type { TestUser } from '@/__tests__/fixtures/users'
import { SharedParts } from '@/__tests__/fixtures/shared-parts'
import { TestDatabase } from '@/__tests__/helpers/db'
import { seedStandardPartLifecycle } from '@/__tests__/fixtures/lifecycles'
import { insertTestUserWithRole } from '@/__tests__/fixtures/users'
import {
  branchItems,
  domainEvents,
  issueAffectedItems,
  itemFieldChanges,
  itemRelationships,
  itemVersions,
  items,
  lifecycleInstances,
  parts,
  vaultFiles,
} from '@/db/schema'
import { ConflictError } from '@/errors'
import { ItemTypeRegistry } from '@/items/registry'
import {
  clearRelationshipEffects,
  registerRelationshipEffect,
} from '@/items/relationship-effects'
import { ChangeOrderService } from '@/items/services/ChangeOrderService'
import { ItemRelationshipService } from '@/items/services/ItemRelationshipService'
import { ItemSearchService } from '@/items/services/ItemSearchService'
import { ItemService } from '@/items/services/ItemService'
import { BranchService } from '@/services/BranchService'
import { ChangeOrderMergeService } from '@/services/ChangeOrderMergeService'
import { CheckoutService } from '@/services/CheckoutService'
import { ConflictDetectionService } from '@/services/ConflictDetectionService'
import { DesignService } from '@/services/DesignService'
import { planLinesFromMain } from '@/services/item-structure'
import { ProgramService } from '@/services/ProgramService'
import { takeFirst } from '@/db/take-first'
import { UsageService } from '@/services/UsageService'
import { VersionResolver } from '@/services/VersionResolver'
import '@/items/registerItemTypes.server'

const refusedAsConflict = expect.objectContaining({
  code: ErrorCode.MERGE_CONFLICT,
}) as unknown

describe('two change orders that bring in the same part', () => {
  const testDb = new TestDatabase()
  let user: TestUser
  let designId: string
  let s: SharedParts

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
    const suffix = Math.random().toString(36).slice(2, 10).toUpperCase()
    user = (await insertTestUserWithRole(testDb.db, 'Power User')).user
    const program = await ProgramService.create(
      { name: 'Shared', code: `SH-${suffix}` },
      user.id,
    )
    const design = (name: string) =>
      DesignService.create(
        {
          programId: program.id,
          name,
          code: `${name}-${suffix}`,
          designType: 'Engineering',
        },
        user.id,
      )
    const library = await design('LIB')
    designId = (await design('PUMPS')).id
    s = new SharedParts(() => testDb.db, {
      userId: user.id,
      libraryId: library.id,
      designId,
    })
    await s.define('SCREW')
    await s.define('PLATE', ['SCREW'])
    await s.define('PUMP-A', ['PLATE'])
    await s.define('PUMP-B', ['PLATE', 'SCREW'])
    await s.define('PUMP-C', ['SCREW'])
  })

  afterEach(async () => {
    await testDb.rollback()
  })

  const conflictsOf = async (order: Order) =>
    (
      await ConflictDetectionService.detectConflictsForChangeOrder(order.id)
    ).conflicts.filter((conflict) => conflict.severity === 'error')

  const resolve = (
    order: Order,
    itemId: string,
    resolution: 'keep_ours' | 'keep_theirs' | 'skip',
  ) =>
    ChangeOrderService.resolveConflicts(
      order.id,
      [{ itemId, resolution }],
      user.id,
    )

  async function checkOut(order: Order, number: string) {
    const { masterId } = await s.copyOn(order, number)
    await CheckoutService.checkout(
      { branchId: order.branchId, itemMasterId: masterId },
      user.id,
    )
    return s.copyOn(order, number)
  }

  /** Have an order delete what main holds under these numbers. */
  async function takeOffMain(order: Order, ...numbers: Array<string>) {
    for (const number of numbers) {
      await CheckoutService.deleteOnBranch(
        (await s.onMain(number)).masterId,
        order.branchId,
        `Take ${number} off main`,
        user.id,
      )
    }
  }

  /** Put an order where its reviewers have it: its scope is closed. */
  const submit = (order: Order) =>
    testDb.db
      .update(lifecycleInstances)
      .set({ scopeLocked: true, scopeLockedAt: new Date() })
      .where(eq(lifecycleInstances.itemId, order.id))

  describe('and mean the same by it', () => {
    it('is one item on main, with everything beneath it, whoever released first', async () => {
      const a = await s.orderWith('A', 'PUMP-A')
      const b = await s.orderWith('B', 'PUMP-B')
      const c = await s.orderWith('C', 'PUMP-C')

      await s.release(a)
      const screw = await s.onMain('SCREW')
      await s.release(b)
      await s.release(c)

      expect(await s.main()).toEqual([
        'PLATE A Released',
        'PUMP-A A Released',
        'PUMP-B A Released',
        'PUMP-C A Released',
        'SCREW A Released',
      ])
      expect(await s.linesOnMain('PUMP-A')).toEqual(['2 x PLATE A'])
      expect(await s.linesOnMain('PUMP-B')).toEqual([
        '2 x PLATE A',
        '2 x SCREW A',
      ])
      expect(await s.linesOnMain('PUMP-C')).toEqual(['2 x SCREW A'])
      expect((await s.onMain('SCREW')).id).toBe(screw.id)
      expect(await s.brokenLines()).toEqual([])
      expect(await s.finished(a, b, c)).toEqual([true, true, true])
    })

    it("lists main's item in the order that used it, and nothing it dropped", async () => {
      const a = await s.orderWith('A', 'PUMP-A')
      const b = await s.orderWith('B', 'PUMP-B')
      await s.release(a)
      await s.release(b)
      expect(
        (await s.listed(b)).filter((entry) => !entry.startsWith('PUMP-B')),
      ).toEqual(['PLATE A Released', 'SCREW A Released'])
    })

    it('asks nothing, and says so before the release', async () => {
      const a = await s.orderWith('A', 'PUMP-A')
      const b = await s.orderWith('B', 'PUMP-B')
      await s.release(a)

      expect(await conflictsOf(b)).toEqual([])
      const preview = await ChangeOrderMergeService.previewMerge(b.id)
      expect(preview.allConflicts).toEqual([])
      expect(
        preview.designs.flatMap((design) =>
          design.items.map((item) => item.itemNumber),
        ),
      ).toEqual(['PUMP-B'])
      for (const number of ['PLATE', 'SCREW']) {
        expect(
          preview.validationIssues.some((issue) => issue.includes(number)),
        ).toBe(true)
      }
    })

    it('releases an order that brought in nothing else', async () => {
      const a = await s.orderWith('A', 'PUMP-A')
      const b = await s.orderWith('B', 'PLATE')
      await s.release(a)
      const before = await s.main()
      await s.release(b)
      expect(await s.main()).toEqual(before)
      expect(await s.finished(b)).toEqual([true])
    })

    it("releases main's draft, where that is what main has", async () => {
      const b = await s.orderWith('B', 'PUMP-C')
      // Nothing is released in the design yet, so main takes new items
      await UsageService.createUsageSubtree(
        {
          rootItemId: s.definition('SCREW').id,
          targetDesignId: designId,
        },
        user.id,
      )
      const draft = await s.onMain('SCREW')

      await s.release(b)
      expect(await s.main()).toEqual(['PUMP-C A Released', 'SCREW A Released'])
      expect((await s.onMain('SCREW')).masterId).toBe(draft.masterId)
      expect(await s.brokenLines()).toEqual([])
    })

    it("has whatever named the dropped copy name main's item", async () => {
      const a = await s.orderWith('A', 'PUMP-A')
      const b = await s.orderWith('B', 'PUMP-B')
      const copy = await s.copyOn(b, 'SCREW')
      const issue = await ItemService.create<Issue>(
        'Issue',
        { itemType: 'Issue', revision: '-', name: 'It comes loose', designId },
        user.id,
      )
      await testDb.db
        .insert(issueAffectedItems)
        .values({ issueItemId: issue.id!, affectedItemId: copy.id })
      await s.release(a)
      await s.release(b)

      const named = await testDb.db
        .select({ id: issueAffectedItems.affectedItemId })
        .from(issueAffectedItems)
        .where(eq(issueAffectedItems.issueItemId, issue.id!))
      expect(named).toEqual([{ id: (await s.onMain('SCREW')).id }])
    })

    it('leaves the dropped copy neither in the history of main nor to be found', async () => {
      const a = await s.orderWith('A', 'PUMP-A')
      const b = await s.orderWith('B', 'PUMP-B')
      // Saved, so the commits the release merges into main show it
      const { id, masterId } = await checkOut(b, 'SCREW')
      await CheckoutService.saveChanges(
        {
          itemId: id,
          branchId: b.branchId,
          changes: { name: 'SCREW' },
          commitMessage: 'Saved as it was',
        },
        user.id,
      )
      await s.release(a)
      await s.release(b)

      const main = await BranchService.getMainBranch(designId)
      const { items: then } = await VersionResolver.getItemsAtCommit(
        main!.headCommitId!,
      )
      const { items: found } = await ItemSearchService.search('Part', {
        designId,
        currentOnly: false,
      })
      for (const listed of [then, found]) {
        const screws = listed.filter(
          (item: { itemNumber: string }) => item.itemNumber === 'SCREW',
        )
        expect(screws.map((item) => item.masterId)).not.toContain(masterId)
        expect(screws.length).toBeGreaterThan(0)
      }
    })
  })

  describe('and say different things of it', () => {
    let a: Order
    let b: Order

    beforeEach(async () => {
      a = await s.orderWith('A', 'PUMP-A')
      b = await s.orderWith('B', 'PUMP-B')
    })

    /** What B's copy of a part says that main's does not, by field name. */
    async function differences(number: string): Promise<Array<string>> {
      const { masterId } = await s.copyOn(b, number)
      return (await conflictsOf(b))
        .filter((conflict) => conflict.itemMasterId === masterId)
        .flatMap((conflict) => conflict.fieldConflicts)
        .map((conflict) => conflict.fieldName)
    }

    const onCopy: Array<
      [string, string, RegExp, (id: string) => Promise<unknown>]
    > = [
      [
        'a field of the item',
        'SCREW',
        /^name$/,
        (id) =>
          testDb.db.update(items).set({ name: 'Long' }).where(eq(items.id, id)),
      ],
      [
        'a field of its type',
        'SCREW',
        /^material$/,
        (id) =>
          testDb.db
            .update(parts)
            .set({ material: 'Steel' })
            .where(eq(parts.itemId, id)),
      ],
      [
        'the revision of the definition',
        'SCREW',
        /^definition revision$/,
        async (id) => {
          const definition = s.definition('SCREW')
          const [row] = await testDb.db
            .select()
            .from(items)
            .where(eq(items.id, definition.id))
          const [next] = await testDb.db
            .insert(items)
            .values({ ...row!, id: undefined, revision: 'B' })
            .returning()
          await testDb.db
            .update(items)
            .set({ usageOf: next!.id })
            .where(eq(items.id, id))
        },
      ],
      [
        'a line',
        'PLATE',
        /SCREW/,
        (id) =>
          testDb.db
            .update(itemRelationships)
            .set({ quantity: '5' })
            .where(eq(itemRelationships.sourceId, id)),
      ],
      [
        'one line fewer',
        'PLATE',
        /SCREW/,
        (id) =>
          testDb.db
            .delete(itemRelationships)
            .where(eq(itemRelationships.sourceId, id)),
      ],
      [
        'a file',
        'SCREW',
        /thread\.pdf/,
        (id) =>
          testDb.db.insert(vaultFiles).values({
            itemId: id,
            branchId: b.branchId,
            fileName: 'thread.pdf',
            originalFileName: 'thread.pdf',
            fileSize: 1,
            mimeType: 'application/pdf',
            fileHash: 'a'.repeat(64),
            storagePath: `thread-${id}.pdf`,
            uploadedBy: user.id,
          }),
      ],
    ]

    it.each(onCopy)(
      'asks about %s, and releases nothing before it is answered',
      async (_what, number, field, change) => {
        await change((await s.copyOn(b, number)).id)
        // Main has none yet, so there is nothing to ask
        expect(await conflictsOf(b)).toEqual([])
        await s.release(a)

        expect(await differences(number)).toEqual([
          expect.stringMatching(field),
        ])
        const preview = await ChangeOrderMergeService.previewMerge(b.id)
        expect(preview.allConflicts.map((c) => c.itemNumber)).toEqual([number])

        const before = await s.main()
        await expect(s.release(b)).rejects.toEqual(refusedAsConflict)
        expect(await s.main()).toEqual(before)
        expect(await s.finished(b)).toEqual([false])
      },
    )

    it("asks when main's item is out of service, and when the order has a revision of its own for it", async () => {
      const copy = await s.copyOn(b, 'SCREW')
      await s.release(a)
      const main = await s.onMain('SCREW')
      await testDb.db
        .update(items)
        .set({ state: 'Obsolete' })
        .where(eq(items.id, main.id))
      expect(await differences('SCREW')).toEqual(['state'])

      await testDb.db
        .update(items)
        .set({ state: 'Released' })
        .where(eq(items.id, main.id))
      const row = (await ChangeOrderService.getAffectedItems(b.id)).find(
        (affected) => affected.affectedItemMasterId === copy.masterId,
      )
      await ChangeOrderService.setInitialRevisionOverride(b.id, row!.id!, 'D')
      expect(await differences('SCREW')).toEqual(['revision'])
    })

    it('asks when the order puts at the top what main has nowhere in its structure', async () => {
      const screw = await s.orderWith('C', 'SCREW')
      const pump = await s.orderWith('D', 'PUMP-A')
      await s.release(a)
      // Beneath an assembly is somewhere, though it is not where the order has it
      expect(await conflictsOf(screw)).toEqual([])
      expect(await conflictsOf(pump)).toEqual([])

      await testDb.db
        .update(items)
        .set({ inDesignStructure: false })
        .where(eq(items.id, (await s.onMain('PUMP-A')).id))
      expect(await conflictsOf(pump)).toMatchObject([
        { fieldConflicts: [{ fieldName: 'inDesignStructure' }] },
      ])
    })

    it.each(['keep_theirs', 'skip'] as const)(
      "uses main's item for %s, and releases the rest",
      async (resolution) => {
        const copy = await s.copyOn(b, 'SCREW')
        await testDb.db
          .update(items)
          .set({ name: 'Long' })
          .where(eq(items.id, copy.id))
        await s.release(a)

        const [outcome] = await resolve(b, copy.masterId, resolution)
        expect(outcome).toMatchObject({ success: true })

        expect(await conflictsOf(b)).toEqual([])
        expect(await s.brokenLines()).toEqual([])
        expect((await s.listed(b)).filter((n) => n.includes('SCREW'))).toEqual(
          resolution === 'skip' ? [] : ['SCREW A Released'],
        )
        await s.release(b)
        expect(await s.linesOnMain('PUMP-B')).toEqual([
          '2 x PLATE A',
          '2 x SCREW A',
        ])
        expect((await s.onMain('SCREW')).name).toBe('SCREW')
        expect(await s.brokenLines()).toEqual([])
        expect(await s.finished(b)).toEqual([true])
      },
    )

    it("takes main's item after the order was submitted, and shrinks no scope then", async () => {
      const copy = await s.copyOn(b, 'SCREW')
      await testDb.db
        .update(items)
        .set({ name: 'Long' })
        .where(eq(items.id, copy.id))
      await s.release(a)
      await submit(b)

      const [skipped] = await resolve(b, copy.masterId, 'skip')
      expect(skipped).toMatchObject({ success: false })
      const [taken] = await resolve(b, copy.masterId, 'keep_theirs')
      expect(taken).toMatchObject({ success: true })
      await s.release(b)
      expect(await s.brokenLines()).toEqual([])
    })

    describe("once main's item is taken for the order's own", () => {
      let copy: Awaited<ReturnType<SharedParts['copyOn']>>

      beforeEach(async () => {
        copy = await s.copyOn(b, 'SCREW')
        await testDb.db
          .update(items)
          .set({ name: 'Long' })
          .where(eq(items.id, copy.id))
        await s.release(a)
      })

      const takeMains = async () =>
        expect(await resolve(b, copy.masterId, 'keep_theirs')).toMatchObject([
          { success: true },
        ])

      it('what somebody affirmed of the copy is not said of it', async () => {
        const pump = await s.copyOn(b, 'PUMP-B')
        const line = and(
          eq(itemRelationships.sourceId, pump.id),
          eq(itemRelationships.targetId, copy.id),
        )
        const metadata = {
          [AFFIRMATION_KEY]: {
            sourceId: pump.id,
            targetId: copy.id,
            affirmedBy: user.id,
            affirmedAt: new Date().toISOString(),
          },
        }
        await testDb.db.update(itemRelationships).set({ metadata }).where(line)

        await takeMains()

        const main = await s.onMain('SCREW')
        const [moved] = await testDb.db
          .select()
          .from(itemRelationships)
          .where(
            and(
              eq(itemRelationships.sourceId, pump.id),
              eq(itemRelationships.targetId, main.id),
            ),
          )
        // Still about the copy, and so about nothing the line names now
        expect(moved!.metadata).toEqual(metadata)
      })

      it('it is not listed when a release can do nothing with it', async () => {
        await testDb.db
          .update(items)
          .set({ state: 'Obsolete' })
          .where(eq(items.id, (await s.onMain('SCREW')).id))

        await takeMains()

        expect((await s.listed(b)).filter((n) => n.includes('SCREW'))).toEqual(
          [],
        )
      })

      it('it is listed once, where the order lists it already', async () => {
        await ChangeOrderService.addAffectedItem(
          b.id,
          {
            affectedItemId: (await s.onMain('SCREW')).id,
            changeAction: 'obsolete',
          },
          user.id,
        )

        await takeMains()

        expect(
          (await s.listed(b)).filter((n) => n.includes('SCREW')),
        ).toHaveLength(1)
      })

      it('each line that moved is told as one removed and one added', async () => {
        const told = async (type: string) =>
          (
            await testDb.db
              .select({ payload: domainEvents.payload })
              .from(domainEvents)
              .where(
                and(
                  eq(domainEvents.type, type),
                  eq(domainEvents.actorId, user.id),
                ),
              )
          ).map(
            ({ payload }) =>
              `${String(payload.sourceId)} -> ${String(payload.targetId)}`,
          )
        const parents = [
          (await s.copyOn(b, 'PLATE')).id,
          (await s.copyOn(b, 'PUMP-B')).id,
        ].sort()
        const main = await s.onMain('SCREW')
        const linesTo = (id: string) => (said: string) => said.endsWith(id)
        const before = await told('relationship.removed')
        expect(before.filter(linesTo(copy.id))).toEqual([])

        await takeMains()

        const removed = await told('relationship.removed')
        const added = await told('relationship.added')
        expect(removed.filter(linesTo(copy.id)).sort()).toEqual(
          parents.map((id) => `${id} -> ${copy.id}`),
        )
        expect(added.filter(linesTo(main.id)).sort()).toEqual(
          parents.map((id) => `${id} -> ${main.id}`),
        )
      })
    })

    it("does not put the order's own item over main's", async () => {
      const copy = await s.copyOn(b, 'SCREW')
      await testDb.db
        .update(items)
        .set({ name: 'Long' })
        .where(eq(items.id, copy.id))
      await s.release(a)
      const [outcome] = await resolve(b, copy.masterId, 'keep_ours')
      expect(outcome).toMatchObject({ success: false })
      expect((await s.copyOn(b, 'SCREW')).name).toBe('Long')
      await expect(s.release(b)).rejects.toEqual(refusedAsConflict)
    })

    it('leaves an item somebody else has checked out alone', async () => {
      const copy = await s.copyOn(b, 'SCREW')
      await testDb.db
        .update(items)
        .set({ name: 'Long' })
        .where(eq(items.id, copy.id))
      await s.release(a)
      const other = (await insertTestUserWithRole(testDb.db, 'Power User')).user
      // The item itself, and then only an assembly with a line to it
      for (const number of ['SCREW', 'PUMP-B']) {
        const { masterId } = await s.copyOn(b, number)
        const held = and(
          eq(branchItems.branchId, b.branchId),
          eq(branchItems.itemMasterId, masterId),
        )
        await testDb.db
          .update(branchItems)
          .set({ checkedOutBy: other.id, checkedOutAt: new Date() })
          .where(held)
        for (const resolution of ['keep_theirs', 'skip'] as const) {
          const [outcome] = await resolve(b, copy.masterId, resolution)
          expect(outcome).toMatchObject({ success: false })
        }
        expect((await s.copyOn(b, 'SCREW')).id).toBe(copy.id)
        await testDb.db
          .update(branchItems)
          .set({ checkedOutBy: null, checkedOutAt: null })
          .where(held)
      }
    })

    it('asks when an assembly names both and they differ, and keeps the line to the one chosen', async () => {
      await s.release(a)
      const pump = await checkOut(b, 'PUMP-B')
      const copy = await s.copyOn(b, 'SCREW')
      await ItemRelationshipService.addRelationship(
        pump.id,
        (await s.onMain('SCREW')).id,
        'BOM',
        user.id,
        { quantity: '9' },
      )
      expect(await differences('SCREW')).toEqual([
        expect.stringContaining('PUMP-B'),
      ])
      const [outcome] = await resolve(b, copy.masterId, 'keep_theirs')
      expect(outcome).toMatchObject({ success: true })
      const lines = await s.lines(pump.id)
      expect(lines).toHaveLength(2)
      expect(lines.filter((line) => line.includes('SCREW'))).toEqual([
        expect.stringContaining('9'),
      ])
    })
  })

  describe('or only the same number', () => {
    const create = (order: Order, name: string) =>
      CheckoutService.createOnBranch(
        { itemType: 'Part', designId, itemNumber: 'BRACKET', name },
        order.branchId,
        `Create ${name}`,
        user.id,
      )

    it('is found where main has only a draft made there', async () => {
      const order = await s.order('A')
      await create(order, 'Short')
      const main = (await BranchService.getMainBranch(designId))!
      await ItemService.createOnBranch(
        'Part',
        { itemType: 'Part', designId, itemNumber: 'BRACKET', name: 'Long' },
        main.id,
        'Create Long',
        user.id,
      )

      expect((await conflictsOf(order)).map((c) => c.itemNumber)).toEqual([
        'BRACKET',
      ])
    })

    it('is settled by taking the item out and creating it under another number', async () => {
      const a = await s.order('A')
      const b = await s.order('B')
      await create(a, 'Short')
      const { item } = await create(b, 'Long')
      const { masterId } = item
      await s.release(a)

      expect((await conflictsOf(b)).map((c) => c.itemNumber)).toEqual([
        'BRACKET',
      ])
      await expect(s.release(b)).rejects.toEqual(refusedAsConflict)
      for (const resolution of ['keep_ours', 'keep_theirs'] as const) {
        const [outcome] = await resolve(b, masterId, resolution)
        expect(outcome).toMatchObject({ success: false })
      }

      expect((await resolve(b, masterId, 'skip'))[0]).toMatchObject({
        success: true,
      })
      await CheckoutService.createOnBranch(
        {
          itemType: 'Part',
          designId,
          itemNumber: 'BRACKET-2',
          name: 'Long',
        },
        b.branchId,
        'Create it again',
        user.id,
      )
      expect(await conflictsOf(b)).toEqual([])
      await s.release(b)
      expect(await s.main()).toEqual([
        'BRACKET A Released',
        'BRACKET-2 A Released',
      ])
    })

    it('goes with the lines that name it when it is taken out', async () => {
      const a = await s.order('A')
      const b = await s.order('B')
      await create(a, 'Short')
      const { item } = await create(b, 'Long')
      const { masterId } = item
      await s.bringIn(b, 'PUMP-C')
      const pump = await checkOut(b, 'PUMP-C')
      await ItemRelationshipService.addRelationship(
        pump.id,
        item.id,
        'BOM',
        user.id,
        { quantity: '1' },
      )
      await s.release(a)

      const [outcome] = await resolve(b, masterId, 'skip')
      expect(outcome).toMatchObject({ success: true })
      await s.release(b)
      expect(await s.linesOnMain('PUMP-C')).toEqual(['2 x SCREW A'])
      expect(await s.brokenLines()).toEqual([])
    })

    it('asks as well when the item that had the number is gone from main', async () => {
      const a = await s.order('A')
      await create(a, 'Short')
      await s.release(a)
      const old = await s.onMain('BRACKET')
      const removal = await s.order('Removal')
      await ChangeOrderService.addAffectedItem(
        removal.id,
        { affectedItemId: old.id, changeAction: 'revise' },
        user.id,
      )
      await CheckoutService.deleteOnBranch(
        old.masterId,
        removal.branchId,
        'No longer needed',
        user.id,
      )
      await s.release(removal)
      expect(await s.main()).toEqual([])

      const b = await s.order('B')
      await create(b, 'Long')
      expect((await conflictsOf(b)).map((c) => c.itemNumber)).toEqual([
        'BRACKET',
      ])
      await expect(s.release(b)).rejects.toEqual(refusedAsConflict)
    })
  })

  describe('under a number a release has given out before', () => {
    const bringInWithSuffix = (order: Order) =>
      UsageService.createUsageSubtree(
        {
          rootItemId: s.definition('SCREW').id,
          targetDesignId: designId,
          branchId: order.branchId,
          suffixItemNumber: true,
        },
        user.id,
      )
    const rowsOf = async (order: Order) =>
      testDb.db
        .select()
        .from(branchItems)
        .where(eq(branchItems.branchId, order.branchId))

    /** An order that deletes the screw main has. */
    async function deletion(): Promise<Order> {
      const order = await s.order('Removal')
      const { id, masterId } = await s.onMain('SCREW')
      await ChangeOrderService.addAffectedItem(
        order.id,
        { affectedItemId: id, changeAction: 'revise' },
        user.id,
      )
      await CheckoutService.deleteOnBranch(
        masterId,
        order.branchId,
        'No longer needed',
        user.id,
      )
      return order
    }

    /** Refused with nothing written, and the way out leads to a release. */
    async function isRefusedOn(order: Order): Promise<void> {
      const [rows, listed] = [await rowsOf(order), await s.listed(order)]
      await expect(s.bringIn(order, 'SCREW')).rejects.toBeInstanceOf(
        ConflictError,
      )
      // Beneath an assembly as well, which then does not come in either
      await expect(s.bringIn(order, 'PUMP-C')).rejects.toBeInstanceOf(
        ConflictError,
      )
      expect(await rowsOf(order)).toEqual(rows)
      expect(await s.listed(order)).toEqual(listed)

      await bringInWithSuffix(order)
      expect(await conflictsOf(order)).toEqual([])
      await s.release(order)
      expect(
        (await s.main()).filter((entry) => entry.startsWith('SCREW-')),
      ).toHaveLength(1)
    }

    it('is refused where the item that had it is deleted', async () => {
      await s.release(await s.orderWith('A', 'SCREW'))
      await s.release(await deletion())
      expect(await s.main()).toEqual([])
      await isRefusedOn(await s.order('B'))
    })

    it('is refused on the change order that deletes it', async () => {
      await s.release(await s.orderWith('A', 'SCREW'))
      await isRefusedOn(await deletion())
    })

    it("is refused where it is the number of an item of the design's own", async () => {
      const a = await s.order('A')
      await CheckoutService.createOnBranch(
        { itemType: 'Part', designId, itemNumber: 'SCREW', name: 'Our own' },
        a.branchId,
        'Create',
        user.id,
      )
      await s.release(a)
      await isRefusedOn(await s.order('B'))
    })

    it('brings the item in while no release has given the number out', async () => {
      const a = await s.order('A')
      await s.bringIn(a, 'SCREW')
      await s.bringIn(await s.order('B'), 'SCREW')
      await s.release(a)
      expect(await s.main()).toEqual(['SCREW A Released'])
    })
  })

  describe('and put it into an assembly main has already', () => {
    let a: Order
    let b: Order

    /** The orders revise RIG, and each gives it its own copy of the screw. */
    async function useScrew(quantityOnB: string): Promise<void> {
      await s.define('WASHER')
      await s.define('RIG', ['WASHER'])
      await s.release(await s.orderWith('Base', 'RIG'))
      const rig = await s.onMain('RIG')
      a = await s.order('A')
      b = await s.order('B')
      for (const [order, quantity] of [
        [a, '2'],
        [b, quantityOnB],
      ] as const) {
        await s.bringIn(order, 'SCREW')
        await ChangeOrderService.checkoutItem(order.id, rig.id, user.id)
        await ItemRelationshipService.addRelationship(
          (await checkOut(order, 'RIG')).id,
          (await s.copyOn(order, 'SCREW')).id,
          'BOM',
          user.id,
          { quantity },
        )
      }
      await s.release(a)
    }

    const screwsOnRig = async (): Promise<Array<string>> =>
      (await s.lines((await s.copyOn(b, 'RIG')).id)).filter((line) =>
        line.includes('SCREW'),
      )

    it('asks nothing where both say the same', async () => {
      await useScrew('2')
      expect(await conflictsOf(b)).toEqual([])
    })

    it('compares the two as one line, with what each of them says', async () => {
      await useScrew('4')
      const { masterId } = await s.onMain('RIG')
      const [conflict, ...others] = (await conflictsOf(b)).flatMap((found) =>
        found.itemMasterId === masterId ? found.fieldConflicts : [],
      )
      expect(others).toEqual([])
      expect(conflict).toMatchObject({
        ourValue: expect.stringContaining('4') as string,
        theirValue: expect.stringContaining('2') as string,
      })
    })

    it.each(['2', '4'])(
      'has one line to it after a pull and after either answer, with %s on the order',
      async (quantityOnB) => {
        await useScrew(quantityOnB)
        const { masterId } = await s.onMain('RIG')
        const answers = {
          pull: async () =>
            ConflictDetectionService.pullChangesFromMain(
              takeFirst(
                await testDb.db
                  .select({ id: branchItems.id })
                  .from(branchItems)
                  .where(
                    and(
                      eq(branchItems.branchId, b.branchId),
                      eq(branchItems.itemMasterId, masterId),
                    ),
                  ),
              ).id,
              (await s.onMain('RIG')).id,
              user.id,
            ),
          keep_ours: () => resolve(b, masterId, 'keep_ours'),
          keep_theirs: () => resolve(b, masterId, 'keep_theirs'),
        }
        for (const answer of Object.values(answers)) {
          await answer()
          expect(await screwsOnRig()).toHaveLength(1)
        }
        // Nothing is left that would need an answer nobody can give
        const screw = await s.copyOn(b, 'SCREW')
        await resolve(b, screw.masterId, 'keep_theirs')
        expect(await conflictsOf(b)).toEqual([])
        expect(await screwsOnRig()).toHaveLength(1)
        await s.release(b)
        expect(
          (await s.linesOnMain('RIG')).filter((line) => line.includes('SCREW')),
        ).toHaveLength(1)
        expect(await s.brokenLines()).toEqual([])
      },
    )

    it('is two items again where main has dropped the line to its own', async () => {
      await useScrew('4')
      const rig = await s.onMain('RIG')
      await resolve(b, rig.masterId, 'keep_ours')
      const own = await s.copyOn(b, 'RIG')
      await ItemRelationshipService.addRelationship(
        own.id,
        (await s.onMain('SCREW')).id,
        'BOM',
        user.id,
        { quantity: '2' },
      )

      // Main gives RIG a nut in place of its screw
      await s.define('NUT')
      const c = await s.orderWith('C', 'NUT')
      await ChangeOrderService.checkoutItem(c.id, rig.id, user.id)
      const next = (await checkOut(c, 'RIG')).id
      await testDb.db
        .delete(itemRelationships)
        .where(
          and(
            eq(itemRelationships.sourceId, next),
            eq(itemRelationships.targetId, (await s.onMain('SCREW')).id),
          ),
        )
      await ItemRelationshipService.addRelationship(
        next,
        (await s.copyOn(c, 'NUT')).id,
        'BOM',
        user.id,
        { quantity: '1' },
      )
      await s.release(c)

      // The branch has not changed the line main dropped, so nobody is asked
      const changes = await planLinesFromMain({
        baseItemId: rig.id,
        ourItemId: own.id,
        theirItemId: (await s.onMain('RIG')).id,
        branchId: b.branchId,
      })
      expect(changes).toHaveLength(2)
      expect(changes.filter((change) => change.conflict)).toEqual([])
    })
  })

  it('leaves an item main tracks alone, whatever a branch says about it', async () => {
    await s.release(await s.orderWith('A', 'PUMP-C'))
    const main = await s.main()
    const screw = await s.onMain('SCREW')
    const b = await s.order('B')
    const own = await s.orderWith('Own', 'PUMP-A')
    // As an earlier version left it, where another change order had released
    // the very row this one was still adding.
    for (const { branchId } of [b, own]) {
      await testDb.db.insert(branchItems).values({
        branchId,
        itemMasterId: screw.masterId,
        currentItemId: screw.id,
        changeType: 'added',
      })
    }

    await CheckoutService.deleteOnBranch(
      screw.masterId,
      b.branchId,
      'Drop it',
      user.id,
    )
    expect(await s.main()).toEqual(main)
    expect((await s.onMain('SCREW')).id).toBe(screw.id)
    expect(await s.linesOnMain('PUMP-C')).toEqual(['2 x SCREW A'])

    // A save on the branch is the branch's, and main's row stays as released
    await CheckoutService.checkout(
      { branchId: own.branchId, itemMasterId: screw.masterId },
      user.id,
    )
    await CheckoutService.saveChanges(
      {
        itemId: screw.id,
        branchId: own.branchId,
        changes: { name: 'Another screw' },
        commitMessage: 'Rename',
      },
      user.id,
    )
    expect((await s.onMain('SCREW')).name).toBe('SCREW')
    expect(await s.main()).toEqual(main)
  })

  describe('and one of them drops its copy', () => {
    const discard = async (order: Order, number: string) =>
      ChangeOrderService.removeAffectedItemByMasterId(
        order.id,
        (await s.copyOn(order, number)).masterId,
        user.id,
        { discardBranchChanges: true },
      )
    const remove = async (order: Order, number: string) =>
      CheckoutService.deleteOnBranch(
        (await s.copyOn(order, number)).masterId,
        order.branchId,
        `Delete ${number}`,
        user.id,
      )
    const ways: Array<[string, typeof discard | typeof remove]> = [
      ['taken off the change order', discard],
      ['deleted on its branch', remove],
    ]

    it.each(ways)(
      "names main's item in its lines once it is %s",
      async (_how, drop) => {
        const a = await s.orderWith('A', 'PUMP-A')
        const b = await s.orderWith('B', 'PUMP-B')
        await s.release(a)
        await drop(b, 'SCREW')
        expect(await s.brokenLines()).toEqual([])
        await s.release(b)
        expect(await s.linesOnMain('PUMP-B')).toEqual([
          '2 x PLATE A',
          '2 x SCREW A',
        ])
        expect(await s.brokenLines()).toEqual([])
      },
    )

    it.each(ways)(
      'takes its lines along once it is %s and main has none',
      async (_how, drop) => {
        const b = await s.orderWith('B', 'PUMP-B')
        await drop(b, 'SCREW')
        await s.release(b)
        expect(await s.main()).toEqual([
          'PLATE A Released',
          'PUMP-B A Released',
        ])
        expect(await s.linesOnMain('PUMP-B')).toEqual(['2 x PLATE A'])
        expect(await s.linesOnMain('PLATE')).toEqual([])
      },
    )

    it('names no item in its lines that it takes off main itself', async () => {
      const a = await s.orderWith('A', 'PUMP-C')
      const b = await s.orderWith('B', 'PUMP-B')
      const own = await s.copyOn(b, 'SCREW')
      await s.release(a)
      await takeOffMain(b, 'PUMP-C', 'SCREW')

      await CheckoutService.deleteOnBranch(
        own.masterId,
        b.branchId,
        'Delete SCREW',
        user.id,
      )

      const pump = await s.copyOn(b, 'PUMP-B')
      expect(await s.lines(pump.id)).toHaveLength(1)
    })

    it('says so to what a module derives from the lines that moved', async () => {
      const a = await s.orderWith('A', 'PUMP-A')
      const b = await s.orderWith('B', 'PUMP-B')
      await s.release(a)
      const own = await s.copyOn(b, 'SCREW')
      const main = await s.onMain('SCREW')
      const told: Array<string> = []
      registerRelationshipEffect('BOM', (_tx, change) => {
        told.push(
          ...change.targetMasterIds.map((id) => `${change.cause} ${id}`),
        )
        return Promise.resolve()
      })
      onTestFinished(clearRelationshipEffects)

      await remove(b, 'SCREW')

      expect(new Set(told)).toEqual(
        new Set([`unlink ${own.masterId}`, `link ${main.masterId}`]),
      )
    })

    it('names the lines that went with it in its commit', async () => {
      const b = await s.orderWith('B', 'PUMP-B')
      const pump = await s.copyOn(b, 'PUMP-B')

      const commit = await remove(b, 'SCREW')

      const recorded = await testDb.db
        .select({ field: itemFieldChanges.fieldName })
        .from(itemFieldChanges)
        .innerJoin(
          itemVersions,
          eq(itemVersions.id, itemFieldChanges.itemVersionId),
        )
        .where(
          and(
            eq(itemVersions.commitId, commit.id),
            eq(itemVersions.itemId, pump.id),
          ),
        )
      expect(recorded).toEqual([{ field: 'bom_removed' }])
    })
  })

  it("does not stand in for a part with main's item it takes off main itself", async () => {
    const a = await s.orderWith('A', 'PUMP-C')
    const b = await s.orderWith('B', 'PUMP-C')
    await s.release(a)
    await takeOffMain(b, 'PUMP-C', 'SCREW')
    const before = await s.main()

    expect((await conflictsOf(b)).map((c) => c.itemNumber).sort()).toEqual([
      'PUMP-C',
      'SCREW',
    ])
    await expect(s.release(b)).rejects.toEqual(refusedAsConflict)
    expect(await s.main()).toEqual(before)
  })

  it('leaves an item that a part of another type shares its number with alone', async () => {
    const a = await s.orderWith('A', 'PUMP-C')
    await s.release(a)
    const b = await s.order('B')
    await CheckoutService.createOnBranch(
      {
        itemType: 'Document',
        designId,
        itemNumber: 'SCREW',
        name: 'Drawing of the screw',
      },
      b.branchId,
      'Create',
      user.id,
    )
    expect(await conflictsOf(b)).toEqual([])
    await s.release(b)
    expect(await s.main()).toContain('PUMP-C A Released')
  })
})
