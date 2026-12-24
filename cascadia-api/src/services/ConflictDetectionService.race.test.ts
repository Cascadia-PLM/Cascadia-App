// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Cascadia PLM LLC

/**
 * Bringing one item of a change order up to date while others work on the same
 * change order.
 *
 * Everybody who changes an item of a change order commits to its branch, so
 * all of them write one row. That is no reason to turn anybody down: a rebase
 * and a pull fail for what happened to *their* item and for nothing else, and
 * the others' saves succeed as well.
 *
 * Run: npx vitest run cascadia-api/src/services/ConflictDetectionService.race.test.ts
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
import type { Order } from '@/__tests__/fixtures/structure-scenario'
import { ConcurrentTestDatabase } from '@/__tests__/helpers/concurrent-db'
import {
  StructureScenario,
  describeLine,
} from '@/__tests__/fixtures/structure-scenario'
import { commits, itemRelationships, items } from '@/db/schema'
import { takeFirst } from '@/db/take-first'
import { ConflictError } from '@/errors'
import { BranchService } from '@/services/BranchService'
import { CheckoutService } from '@/services/CheckoutService'
import { CommitService } from '@/services/CommitService'
import { FileService } from '@/vault/services/FileService'
import '@/items/registerItemTypes.server'

const WAYS = ['rebase', 'pull'] as const
const pause = (ms: number) => new Promise((done) => setTimeout(done, ms))

/** A point one flow reaches and stops at, until the test lets it go on. */
function halt() {
  let arrive!: () => void
  let goOn!: () => void
  const reached = new Promise<void>((done) => (arrive = done))
  const released = new Promise<void>((done) => (goOn = done))
  return {
    reached,
    goOn,
    here: async () => {
      arrive()
      await released
    },
  }
}

describe('a rebase or a pull while others work on the same change order', () => {
  const concurrent = new ConcurrentTestDatabase()
  const s = new StructureScenario(concurrent)
  let a: Order
  let b: Order

  beforeAll(() => {
    concurrent.setup()
  })

  afterAll(async () => {
    await concurrent.teardown()
  })

  beforeEach(async () => {
    await s.start()
    concurrent.trackUser(s.user.id)
    concurrent.trackProgram(s.programId)
    concurrent.trackDesign(s.designId)
    for (const name of ['ARM', 'LEG', 'LID', 'BOLT']) await s.part(name)
    await s.releaseAll()
    a = await s.order('A')
    b = await s.order('B')
    for (const name of ['ARM', 'LEG']) {
      await s.open(a, name)
      await s.open(b, name)
      await s.add(a, name, { to: 'BOLT', quantity: '4' })
      await s.edit(b, name, { description: `${name} described by B` })
    }
    await s.lockShared(b, 'LID')
    await s.release(a)
  })

  afterEach(async () => {
    vi.restoreAllMocks()
    await concurrent.cleanup()
  })

  const bolts = [describeLine('BOLT', { quantity: '4' })]
  /** The first save of an item the branch still shares with main. */
  const saveLid = (name: string) =>
    CheckoutService.saveChanges(
      {
        branchId: b.branchId,
        itemId: s.item('LID').id,
        changes: { name },
        commitMessage: 'edit the lid',
      },
      s.user.id,
    )
  const nameOnB = async (item: string) =>
    takeFirst(
      await concurrent.db
        .select({ name: items.name })
        .from(items)
        .where(eq(items.id, await s.on(b, item))),
    ).name

  it.each(WAYS)(
    'a %s and a save of another item, made in the middle of it, both succeed',
    async (way) => {
      const merge = FileService.mergeFilesFromMain.bind(FileService)
      const middle = halt()
      vi.spyOn(FileService, 'mergeFilesFromMain').mockImplementationOnce(
        async (args) => {
          await middle.here()
          return merge(args)
        },
      )
      const merged = s[way](b, 'ARM')
      await middle.reached
      const save = saveLid('Lid by a colleague')
      // The save waits for its turn. Had it gone first, the merge would have
      // had to start over, and over again for as long as anybody saves.
      const finished = await Promise.race([
        save.then(() => 'the save'),
        pause(400).then(() => 'neither'),
      ])
      middle.goOn()
      expect(finished).toBe('neither')

      expect(await merged).toMatchObject({ success: true })
      await save
      expect(await s.linesOn(b, 'ARM')).toEqual(bolts)
      expect(await nameOnB('LID')).toBe('Lid by a colleague')
    },
  )

  it.each(WAYS)('a %s waits for a commit that is being made', async (way) => {
    const before = await BranchService.getById(b.branchId)
    const made = halt()
    const colleague = concurrent.db.transaction(async (tx) => {
      const commit = await CommitService.create(
        { branchId: b.branchId, message: 'a colleague', itemChanges: [] },
        s.user.id,
        tx,
      )
      await made.here()
      return commit
    })
    await made.reached
    const merged = s[way](b, 'ARM')
    await Promise.race([merged.catch(() => {}), pause(400)])
    made.goOn()

    expect(await merged).toMatchObject({ success: true })
    expect(await s.linesOn(b, 'ARM')).toEqual(bolts)
    // Both commits are on the branch, one behind the other
    const { id, parentId } = await colleague
    expect(parentId).toBe(before?.headCommitId)
    const head = await BranchService.getById(b.branchId)
    const [last] = await concurrent.db
      .select({ parentId: commits.parentId })
      .from(commits)
      .where(eq(commits.id, head!.headCommitId!))
    expect(last?.parentId).toBe(id)
  })

  it('two of different items at once both succeed', async () => {
    const results = await Promise.all([s.rebase(b, 'ARM'), s.pull(b, 'LEG')])
    expect(results).toMatchObject([{ success: true }, { success: true }])
    expect(await s.linesOn(b, 'ARM')).toEqual(bolts)
    expect(await s.linesOn(b, 'LEG')).toEqual(bolts)
  })

  it('several of one item at once leave it brought up to date once', async () => {
    const outcomes = await Promise.allSettled(
      Array.from({ length: 4 }, () => s.rebase(b, 'ARM')),
    )
    const refusals = outcomes.flatMap((outcome) =>
      outcome.status === 'rejected' ? [outcome.reason as unknown] : [],
    )
    expect(refusals.length).toBeLessThan(outcomes.length)
    // Whoever came second is told to look again, which is an answer. A
    // failure of the database to serialize them is not.
    for (const refusal of refusals) {
      expect(refusal).toBeInstanceOf(ConflictError)
    }
    expect(await s.linesOn(b, 'ARM')).toEqual(bolts)
  })

  it('two first saves of different items at once both succeed', async () => {
    await s.lockShared(b, 'BOLT')
    const saveBolt = CheckoutService.saveChanges(
      {
        branchId: b.branchId,
        itemId: await s.onMain('BOLT'),
        changes: { name: 'Bolt by B' },
        commitMessage: 'edit the bolt',
      },
      s.user.id,
    )
    await Promise.all([saveLid('Lid by B'), saveBolt])
    expect(await nameOnB('LID')).toBe('Lid by B')
    expect(await nameOnB('BOLT')).toBe('Bolt by B')
  })

  it.each(WAYS)(
    'a line of the item edited in the middle of a %s is never lost',
    async (way) => {
      const merge = FileService.mergeFilesFromMain.bind(FileService)
      const [line] = await s.rows(await s.on(b, 'ARM'))
      expect(line).toBeUndefined()
      vi.spyOn(FileService, 'mergeFilesFromMain').mockImplementationOnce(
        async (args) => {
          // Straight to the table: the services take more locks than that
          await concurrent.db.insert(itemRelationships).values({
            sourceId: args.ourItemId,
            targetId: s.item('LEG').id,
            relationshipType: 'Reference',
            createdBy: s.user.id,
          })
          return merge(args)
        },
      )
      await s[way](b, 'ARM').catch((error: unknown) => {
        expect(error).toBeInstanceOf(ConflictError)
      })
      expect(await s.linesOn(b, 'ARM')).toContain(
        describeLine('LEG', { type: 'Reference' }),
      )
    },
  )
})
