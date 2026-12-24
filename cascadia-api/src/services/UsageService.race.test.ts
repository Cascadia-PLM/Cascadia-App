// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Cascadia PLM LLC

/**
 * Copying parts into a design under real concurrency
 *
 * Data-integrity gate. A copy is planned first and written afterwards, and a
 * large one takes seconds to write. What the plan was made on can change in
 * between: the change order is submitted, its branch archived, the design's
 * main protected, or somebody copies the same part. Content that lands on a
 * branch nobody will merge is lost without a word, and content that lands
 * after the scope was closed is released unseen.
 *
 * Every test holds the row the write needs, waits until the write stands at
 * it, does the other thing and lets go, so none of them depends on timing.
 *
 * Run: npx vitest run cascadia-api/src/services/UsageService.race.test.ts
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
import { and, eq, inArray, isNotNull, sql } from 'drizzle-orm'
import { LIFECYCLE_IDS } from '@cascadia/commons/items/lifecycle-ids'
import { BranchService } from './BranchService'
import { CheckoutService } from './CheckoutService'
import { CommitService } from './CommitService'
import { CrossDesignReferenceService } from './CrossDesignReferenceService'
import { DesignService } from './DesignService'
import { UsageService } from './UsageService'
import type { Part } from '@cascadia/commons/items/types/part'
import type { TransactionClient } from '@/db'
import { ConcurrentTestDatabase } from '@/__tests__/helpers/concurrent-db'
import { takeFirst } from '@/db/take-first'
import {
  branchItems,
  branches,
  changeOrderAffectedItems,
  changeOrderDesigns,
  designCrossReferences,
  designs,
  itemRelationships,
  items,
  lifecycleInstances,
} from '@/db/schema'
import { AlreadyExistsError, AppError, ConflictError } from '@/errors'
import { ChangeOrderService } from '@/items/services/ChangeOrderService'
import { ItemService } from '@/items/services/ItemService'

// Import to register item types
import '@/items/registerItemTypes.server'

describe('UsageService — copies that meet another request', () => {
  const concurrent = new ConcurrentTestDatabase(8)
  /** Lets go of what a test that failed is still holding. */
  const held: Array<() => Promise<void>> = []

  let userId: string
  let targetId: string
  let mainBranchId: string
  let familyId: string // … of the same program
  let source: { id: string; itemNumber: string }
  let childId: string // … under it
  let ownPart: { id: string; itemNumber: string } // a draft of the target's own
  let changeOrder: { id: string; branchId: string }

  beforeAll(() => {
    concurrent.setup()
  })

  afterAll(async () => {
    await concurrent.teardown()
  })

  afterEach(async () => {
    vi.restoreAllMocks()
    for (const letGo of held.splice(0)) await letGo()
    await concurrent.cleanup()
  })

  beforeEach(async () => {
    const scope = await concurrent.seedScope('copy')
    userId = scope.user.id
    const target = await DesignService.create(
      {
        programId: scope.programId,
        name: 'Concurrent copy target',
        code: `CRC-${Date.now()}-${Math.random().toString(36).slice(2, 6).toUpperCase()}`,
        designType: 'Engineering',
        workflowPolicies: { ECO: LIFECYCLE_IDS.changeOrder },
      },
      userId,
    )
    concurrent.trackDesign(target.id)
    targetId = target.id
    mainBranchId = (await BranchService.getMainBranch(targetId))!.id

    ownPart = await part(targetId, 'Own part')
    source = await part(scope.designId, 'Assembly')
    const child = await part(scope.designId, 'Child')
    childId = child.id
    const family = await DesignService.create(
      {
        programId: scope.programId,
        name: 'Family',
        code: `${target.code}-F`,
        designType: 'Family',
      },
      userId,
    )
    concurrent.trackDesign(family.id)
    familyId = family.id
    await concurrent.db.insert(itemRelationships).values({
      sourceId: source.id,
      targetId: child.id,
      relationshipType: 'BOM',
      quantity: '1',
      createdBy: userId,
      modifiedBy: userId,
    })

    const created = await ChangeOrderService.create(
      { revision: 'A', changeType: 'ECO', name: 'Copy a part in' },
      [targetId],
      userId,
    )
    const link = takeFirst(
      await concurrent.db
        .select({ branchId: changeOrderDesigns.branchId })
        .from(changeOrderDesigns)
        .where(eq(changeOrderDesigns.changeOrderId, created.id!)),
    )
    changeOrder = { id: created.id!, branchId: link.branchId! }
  })

  async function part(
    designId: string,
    name: string,
    fields: Partial<Part> = {},
  ) {
    const created = await ItemService.create<Part>(
      'Part',
      {
        itemType: 'Part',
        designId,
        revision: 'A',
        name,
        partType: 'Manufacture',
        ...fields,
      },
      userId,
    )
    return { id: created.id!, itemNumber: created.itemNumber! }
  }

  const copy = (branchId?: string, input = {}) =>
    UsageService.createUsageSubtree(
      { rootItemId: source.id, targetDesignId: targetId, branchId, ...input },
      userId,
    )

  const submit = () =>
    ChangeOrderService.executeWorkflowTransition(
      changeOrder.id,
      'InReview',
      userId,
    )

  /** What a copy writes, wherever it lands. */
  async function traces() {
    const copies = await concurrent.db
      .select()
      .from(items)
      .where(and(eq(items.designId, targetId), isNotNull(items.usageOf)))
    const branchIds = (
      await concurrent.db
        .select({ id: branches.id })
        .from(branches)
        .where(eq(branches.designId, targetId))
    ).map((branch) => branch.id)
    return {
      copies,
      tracked: await concurrent.db
        .select()
        .from(branchItems)
        .where(inArray(branchItems.branchId, branchIds)),
      listed: await concurrent.db
        .select()
        .from(changeOrderAffectedItems)
        .where(eq(changeOrderAffectedItems.changeOrderId, changeOrder.id)),
    }
  }

  // --------------------------------------------------------------------------
  // Holding a write at a chosen point
  // --------------------------------------------------------------------------

  /** The backends waiting for a lock this one holds. */
  async function waitingOn(pid: number): Promise<Array<number>> {
    const rows = await concurrent.db.execute<{ pid: number }>(
      sql`select pid from pg_stat_activity where ${pid} = any(pg_blocking_pids(pid))`,
    )
    return [...rows].map((row) => row.pid)
  }

  /** Resolves once this many backends wait on the one named. */
  async function standingAt(
    pid: number,
    count: number,
  ): Promise<Array<number>> {
    for (let attempt = 0; attempt < 400; attempt++) {
      const waiting = await waitingOn(pid)
      if (waiting.length >= count) return waiting
      await new Promise((resolve) => setTimeout(resolve, 25))
    }
    throw new Error(`${count} backend(s) never waited on ${pid}`)
  }

  async function backendOf(tx: TransactionClient): Promise<number> {
    const [backend] = await tx.execute<{ pid: number }>(
      sql`select pg_backend_pid() as pid`,
    )
    return backend!.pid
  }

  /** A transaction that keeps the locks `lock` takes until it is let go. */
  async function hold(lock: (tx: TransactionClient) => Promise<unknown>) {
    let letGo: () => void = () => {}
    const released = new Promise<void>((resolve) => {
      letGo = resolve
    })
    let started: (pid: number) => void = () => {}
    const holding = new Promise<number>((resolve) => {
      started = resolve
    })
    const done = concurrent.db.transaction(async (tx) => {
      await lock(tx)
      started(await backendOf(tx))
      await released
    })
    const pid = await Promise.race([
      holding,
      done.then(() => {
        throw new Error('The holding transaction ended early')
      }),
    ])
    const release = async () => {
      letGo()
      await done
    }
    held.push(release)
    return { pid, release }
  }

  const lockBranchRow = (branchId: string) => (tx: TransactionClient) =>
    tx
      .select({ id: branches.id })
      .from(branches)
      .where(eq(branches.id, branchId))
      .for('update')

  const lockWorkflowRow = (tx: TransactionClient) =>
    tx
      .select({ id: lifecycleInstances.id })
      .from(lifecycleInstances)
      .where(eq(lifecycleInstances.itemId, changeOrder.id))
      .for('update')

  // --------------------------------------------------------------------------

  describe('between the plan and the write', () => {
    it.each<
      [
        string,
        'workflow' | 'branch' | 'main',
        (tx: TransactionClient) => Promise<unknown>,
      ]
    >([
      [
        'the change order is submitted',
        'workflow',
        (tx) =>
          tx
            .update(lifecycleInstances)
            .set({ currentState: 'InReview', scopeLocked: true })
            .where(eq(lifecycleInstances.itemId, changeOrder.id)),
      ],
      [
        // A lifecycle may end straight from its initial state, where nothing
        // ever closed the scope
        'the change order’s release begins',
        'workflow',
        (tx) =>
          tx
            .update(lifecycleInstances)
            .set({ releasingAt: new Date() })
            .where(eq(lifecycleInstances.itemId, changeOrder.id)),
      ],
      [
        'the branch is archived',
        'branch',
        (tx) =>
          tx
            .update(branches)
            .set({ isArchived: true })
            .where(eq(branches.id, changeOrder.branchId)),
      ],
      [
        'the branch is locked',
        'branch',
        (tx) =>
          tx
            .update(branches)
            .set({ isLocked: true })
            .where(eq(branches.id, changeOrder.branchId)),
      ],
      [
        'the design releases its first part',
        'main',
        (tx) =>
          tx
            .update(items)
            .set({ state: 'Released' })
            .where(eq(items.id, ownPart.id)),
      ],
    ])(
      'refuses, and leaves no trace, when %s',
      async (_what, where, happen) => {
        const branchId = where === 'main' ? undefined : changeOrder.branchId
        const before = await traces()

        let copying: Promise<unknown> = Promise.resolve()
        await concurrent.db.transaction(async (tx) => {
          // The row the write stands at is the one that is about to change
          await (where === 'workflow'
            ? lockWorkflowRow(tx)
            : lockBranchRow(branchId ?? mainBranchId)(tx))
          copying = copy(branchId).then(
            () => null,
            (error: unknown) => error,
          )
          await standingAt(await backendOf(tx), 1)
          await happen(tx)
        })

        expect(await copying).toBeInstanceOf(AppError)
        const ids = (found: Awaited<ReturnType<typeof traces>>) => ({
          copies: found.copies.map((row) => row.id).sort(),
          tracked: found.tracked.map((row) => row.id).sort(),
          listed: found.listed.map((row) => row.id).sort(),
        })
        expect(ids(await traces())).toEqual(ids(before))
      },
    )

    it('refuses, and leaves the line as it is, when somebody points it elsewhere', async () => {
      const [line] = await concurrent.db
        .insert(itemRelationships)
        .values({
          sourceId: ownPart.id,
          targetId: source.id,
          relationshipType: 'BOM',
          quantity: '1',
          createdBy: userId,
          modifiedBy: userId,
        })
        .returning()
      const elsewhere = await part(targetId, 'Put in its place')

      let pulling: Promise<unknown> = Promise.resolve()
      await concurrent.db.transaction(async (tx) => {
        await lockBranchRow(mainBranchId)(tx)
        pulling = UsageService.pullInChain(
          {
            designId: targetId,
            itemIds: [source.id],
            parentLineId: line!.id,
          },
          userId,
        ).then(
          () => null,
          (error: unknown) => error,
        )
        await standingAt(await backendOf(tx), 1)
        await tx
          .update(itemRelationships)
          .set({ targetId: elsewhere.id })
          .where(eq(itemRelationships.id, line!.id))
      })

      expect(await pulling).toBeInstanceOf(ConflictError)
      const [after] = await concurrent.db
        .select({ targetId: itemRelationships.targetId })
        .from(itemRelationships)
        .where(eq(itemRelationships.id, line!.id))
      expect(after!.targetId).toBe(elsewhere.id)
      expect((await traces()).copies).toHaveLength(0)
    })
  })

  // --------------------------------------------------------------------------

  describe('beside colleagues who work in the same design', () => {
    /** What everyone holds who is adding an item to the design. */
    const addAnItem = (tx: TransactionClient) =>
      Promise.all([
        tx
          .select({ id: designs.id })
          .from(designs)
          .where(eq(designs.id, targetId))
          .for('key share'),
        tx
          .select({ id: branches.id })
          .from(branches)
          .where(eq(branches.designId, targetId))
          .for('key share'),
      ])

    it.each<[string, () => Promise<unknown>]>([
      ['a copy into main', () => copy()],
      ['a copy into a change order', () => copy(changeOrder.branchId)],
      [
        'a reference',
        () =>
          CrossDesignReferenceService.createReference(
            { referencingDesignId: targetId, referencedItemId: source.id },
            userId,
          ),
      ],
      [
        'a reference on a change order',
        () =>
          CrossDesignReferenceService.createReference(
            {
              referencingDesignId: targetId,
              referencedItemId: source.id,
              branchId: changeOrder.branchId,
            },
            userId,
          ),
      ],
      [
        'a move into a family',
        () =>
          DesignService.update(targetId, { parentDesignId: familyId }, userId),
      ],
    ])('%s does not wait until nobody adds an item', async (_what, write) => {
      const holder = await hold(addAnItem)

      const outcome = await Promise.race([
        write().then(() => 'written'),
        standingAt(holder.pid, 1).then(
          () => 'waits',
          () => 'never waited',
        ),
      ])

      expect(outcome).toBe('written')
    })

    it.each(['main', 'branch'] as const)(
      'lets a save of a part it nests through: %s',
      async (where) => {
        // The design has the child already, at the top; the copy nests it
        const branchId = where === 'main' ? undefined : changeOrder.branchId
        const { items: copies } = await UsageService.createUsageSubtree(
          { rootItemId: childId, targetDesignId: targetId, branchId },
          userId,
        )
        const there = copies[0]!
        if (branchId) {
          await CheckoutService.checkout(
            { branchId, itemMasterId: there.masterId },
            userId,
          )
        }

        // The save has the part and stands before its commit, which takes the
        // branch, when the copy comes
        const commit = CommitService.create.bind(CommitService)
        let goOn: () => void = () => {}
        const mayGoOn = new Promise<void>((resolve) => (goOn = resolve))
        held.push(() => Promise.resolve(goOn()))
        let stopped: (pid: number) => void = () => {}
        const standing = new Promise<number>((resolve) => (stopped = resolve))
        vi.spyOn(CommitService, 'create').mockImplementationOnce(
          async (...args) => {
            stopped(await backendOf(args[2]!))
            await mayGoOn
            return commit(...args)
          },
        )
        const saving = ItemService.update(there.id, { name: 'Saved' }, userId)
        const pid = await standing
        const copying = copy(branchId)
        await Promise.race([copying, standingAt(pid, 1)])
        goOn()
        await Promise.all([saving, copying])

        const [row] = await concurrent.db
          .select({ name: items.name, atTheTop: items.inDesignStructure })
          .from(items)
          .where(eq(items.id, there.id))
        expect(row).toEqual({ name: 'Saved', atTheTop: false })
      },
    )
  })

  it('refuses a reference, too, on a branch that is locked at that moment', async () => {
    const adding = await concurrent.overtakenBy(
      (tx) =>
        tx
          .update(branches)
          .set({ isLocked: true })
          .where(eq(branches.id, changeOrder.branchId)),
      () =>
        CrossDesignReferenceService.createReference(
          {
            referencingDesignId: targetId,
            referencedItemId: source.id,
            branchId: changeOrder.branchId,
          },
          userId,
        ),
    )

    expect(adding).toMatchObject({
      status: 'rejected',
      reason: expect.any(AppError),
    })
    expect(
      await concurrent.db.$count(
        designCrossReferences,
        eq(designCrossReferences.referencingDesignId, targetId),
      ),
    ).toBe(0)
  })

  it('makes a submit wait for the copy that is being written, and covers it', async () => {
    // The first row the copy inserts names its design, so it stands there: the
    // branch asked, nothing committed.
    const holder = await hold((tx) =>
      tx
        .select({ id: designs.id })
        .from(designs)
        .where(eq(designs.id, targetId))
        .for('update'),
    )
    const settled: Array<string> = []
    const copying = copy(changeOrder.branchId).finally(() =>
      settled.push('copy'),
    )
    const [writer] = await standingAt(holder.pid, 1)

    const submitting = submit().finally(() => settled.push('submit'))
    await Promise.race([
      submitting,
      standingAt(writer!, 1),
      copying.catch(() => {}),
    ])
    await holder.release()
    await Promise.all([copying, submitting])

    expect(settled).toEqual(['copy', 'submit'])
    const { copies, listed } = await traces()
    expect(copies).toHaveLength(2)
    expect(listed.map((row) => row.affectedItemMasterId).sort()).toEqual(
      copies.map((row) => row.masterId).sort(),
    )
  })

  it.each(['main', 'branch'] as const)(
    'makes one copy of a part that several requests bring into %s at once',
    async (where) => {
      const branchId = where === 'main' ? undefined : changeOrder.branchId
      const holder = await hold(lockBranchRow(branchId ?? mainBranchId))
      const requests = [copy(branchId), copy(branchId), copy(branchId)]
      const settled = Promise.allSettled(requests)
      await standingAt(holder.pid, 1)
      // All three planned; the others queue behind the first
      await new Promise((resolve) => setTimeout(resolve, 200))
      await holder.release()

      const lost = (await settled).flatMap((outcome) =>
        outcome.status === 'rejected' ? [outcome.reason as unknown] : [],
      )
      expect(lost).toHaveLength(2)
      for (const error of lost) {
        expect(error).toBeInstanceOf(AlreadyExistsError)
        expect((error as AlreadyExistsError).message).toContain(
          source.itemNumber,
        )
      }
      const { copies } = await traces()
      expect(copies.filter((row) => row.usageOf === source.id)).toHaveLength(1)
      expect(copies).toHaveLength(2)
    },
  )

  it('makes one copy of a part brought in twice under different numbers', async () => {
    const holder = await hold(lockBranchRow(mainBranchId))
    const settled = Promise.allSettled([
      copy(),
      copy(undefined, { suffixItemNumber: true }),
    ])
    await standingAt(holder.pid, 1)
    await new Promise((resolve) => setTimeout(resolve, 200))
    await holder.release()

    const lost = (await settled).filter(({ status }) => status === 'rejected')
    expect(lost).toHaveLength(1)
    expect(lost[0]).toMatchObject({ reason: expect.any(AlreadyExistsError) })
    expect((await traces()).copies).toHaveLength(2)
  })

  it('names the item number when another part of the design has it', async () => {
    // Unreleased, as a copy is
    await part(targetId, 'Unrelated', {
      itemNumber: source.itemNumber,
      revision: '-',
    })

    const error = await copy().catch((reason: unknown) => reason)

    expect(error).toBeInstanceOf(AlreadyExistsError)
    const { message } = error as AlreadyExistsError
    expect(message).toContain(source.itemNumber)
    // Said in words, not as the database reports its key
    expect(message).not.toMatch(/key|constraint|design_id/i)
    expect((await traces()).copies).toHaveLength(0)
  })
})
