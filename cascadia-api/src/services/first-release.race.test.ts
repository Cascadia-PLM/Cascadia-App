// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Cascadia PLM LLC

/**
 * Naming a draft at the moment a change order releases it
 *
 * Data-integrity gate. A first release can put another row in a draft's place,
 * and moves the lines that name the draft to it. A line written meanwhile was
 * worked out against the draft, and the release has read what it is going to
 * move: unless one learns of the other, the line is accepted and names a part
 * nobody can release, look up or build. So each is moved with the rest or
 * refused, whichever comes first.
 *
 * Run: npx vitest run cascadia-api/src/services/first-release.race.test.ts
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
import { eq, or, sql } from 'drizzle-orm'
import type { Order } from '@/__tests__/fixtures/structure-scenario'
import { StructureScenario } from '@/__tests__/fixtures/structure-scenario'
import { ConcurrentTestDatabase } from '@/__tests__/helpers/concurrent-db'
import { branchItems, itemRelationships, items } from '@/db/schema'
import { ConflictError } from '@/errors'
import { ItemEditPolicy } from '@/items/services/ItemEditPolicy'
import { ItemRelationshipService } from '@/items/services/ItemRelationshipService'
import { CommitService } from '@/services/CommitService'
import { DesignService } from '@/services/DesignService'
import { UsageService } from '@/services/UsageService'
import '@/items/registerItemTypes.server'

describe('what names a draft while the draft is first released', () => {
  const concurrent = new ConcurrentTestDatabase(8)
  const s = new StructureScenario(concurrent)
  let first: Order
  let second: Order
  let elsewhere: string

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
    for (const name of ['ASM', 'KIT', 'BOLT']) await s.part(name)
    // KIT names the draft already, and is what the second order opens
    await s.addOnMain('KIT', { to: 'BOLT', quantity: '2' })
    first = await s.order('Releases the bolt')
    second = await s.order('Works on the kit')
    // A row of its own, and so another row on main once it is released
    await s.lock(first, 'BOLT')
    const design = await DesignService.create(
      {
        programId: s.programId,
        name: 'Elsewhere',
        code: `ELSE-${s.designId.slice(0, 8).toUpperCase()}`,
        designType: 'Engineering',
      },
      s.user.id,
    )
    elsewhere = design.id
    concurrent.trackDesign(elsewhere)
  })
  afterEach(async () => {
    vi.restoreAllMocks()
    await concurrent.cleanup()
  })

  const draft = () => s.item('BOLT').id

  /** Whatever names the draft's row: the lines, and the parts made from it. */
  async function leftNamingTheDraft(): Promise<Array<string>> {
    const lines = await concurrent.db
      .select({ id: itemRelationships.id })
      .from(itemRelationships)
      .where(eq(itemRelationships.targetId, draft()))
    const usages = await concurrent.db
      .select({ id: items.id })
      .from(items)
      .where(eq(items.usageOf, draft()))
    return [...lines, ...usages].map((row) => row.id)
  }

  /** How many there are that name it, or what the release made of it. */
  async function naming(): Promise<number> {
    const released = await s.onMain('BOLT')
    expect(released).not.toBe(draft())
    const rows = await Promise.all([
      concurrent.db
        .select({ id: itemRelationships.id })
        .from(itemRelationships)
        .where(
          or(
            eq(itemRelationships.targetId, draft()),
            eq(itemRelationships.targetId, released),
          ),
        ),
      concurrent.db
        .select({ id: items.id })
        .from(items)
        .where(or(eq(items.usageOf, draft()), eq(items.usageOf, released))),
    ])
    return rows.flat().length
  }

  const WAYS: Array<[what: string, write: () => Promise<unknown>]> = [
    [
      'a line',
      () =>
        ItemRelationshipService.addRelationship(
          s.item('ASM').id,
          draft(),
          'BOM',
          s.user.id,
          { quantity: '4' },
        ),
    ],
    [
      'a list of lines',
      () =>
        ItemRelationshipService.addRelationshipBatch([
          {
            sourceId: s.item('ASM').id,
            targetId: draft(),
            relationshipType: 'BOM',
            userId: s.user.id,
            data: { quantity: '4' },
          },
        ]),
    ],
    ['the copy an order opens of its assembly', () => s.lock(second, 'KIT')],
    [
      'a part brought into another design',
      () =>
        UsageService.createUsageSubtree(
          { rootItemId: draft(), targetDesignId: elsewhere },
          s.user.id,
        ),
    ],
  ]

  /** Resolves once somebody waits for a lock this backend holds. */
  async function waitedOn(pid: number): Promise<void> {
    for (let attempt = 0; attempt < 400; attempt++) {
      const waiting = await concurrent.db.execute(
        sql`select pid from pg_stat_activity where ${pid} = any(pg_blocking_pids(pid))`,
      )
      if (waiting.length > 0) return
      await new Promise((resolve) => setTimeout(resolve, 25))
    }
    throw new Error('Nobody waited')
  }

  /** Refused in words a person can act on, if it was refused at all. */
  async function settle(writing: Promise<unknown>): Promise<boolean> {
    const [outcome] = await Promise.allSettled([writing])
    if (outcome.status === 'rejected') {
      expect(outcome.reason).toBeInstanceOf(ConflictError)
    }
    return outcome.status === 'fulfilled'
  }

  it.each(WAYS.slice(0, 2))(
    'refuses %s that was worked out before the release',
    async (_what, write) => {
      const judge = ItemEditPolicy.requireContentEditable.bind(ItemEditPolicy)
      vi.spyOn(ItemEditPolicy, 'requireContentEditable').mockImplementationOnce(
        async (...args) => {
          const answer = await judge(...args)
          await s.release(first)
          return answer
        },
      )

      await expect(write()).rejects.toBeInstanceOf(ConflictError)

      expect(await leftNamingTheDraft()).toEqual([])
      expect(await naming()).toBe(1)
    },
  )

  it.each(WAYS)(
    'takes %s along that was written after the release began',
    async (_what, write) => {
      // A release that waits for its branch's rows has read by then, and not
      // held yet, what it is going to retire
      let letGo: () => void = () => {}
      const mayLetGo = new Promise<void>((resolve) => (letGo = resolve))
      let taken: (pid: number) => void = () => {}
      const backend = new Promise<number>((resolve) => (taken = resolve))
      const holding = concurrent.db.transaction(async (tx) => {
        await tx
          .select({ id: branchItems.id })
          .from(branchItems)
          .where(eq(branchItems.branchId, first.branchId))
          .for('no key update')
        const [row] = await tx.execute<{ pid: number }>(
          sql`select pg_backend_pid() as pid`,
        )
        taken(row!.pid)
        await mayLetGo
      })
      const releasing = s.release(first)
      try {
        await waitedOn(await backend)
        await write()
      } finally {
        letGo()
        await Promise.allSettled([holding, releasing])
      }
      await releasing

      expect(await leftNamingTheDraft()).toEqual([])
      expect(await naming()).toBe(2)
    },
  )

  it.each(WAYS)(
    'takes %s along or refuses it, if it comes as the release ends',
    async (_what, write) => {
      let arrive: () => void = () => {}
      const reached = new Promise<void>((resolve) => (arrive = resolve))
      let goOn: () => void = () => {}
      const mayGoOn = new Promise<void>((resolve) => (goOn = resolve))
      const record = CommitService.createMergeCommit.bind(CommitService)
      vi.spyOn(CommitService, 'createMergeCommit').mockImplementation(
        async (...args) => {
          const commit = await record(...args)
          arrive()
          await mayGoOn
          return commit
        },
      )
      const releasing = s.release(first)
      await Promise.race([reached, releasing])
      const writing = settle(write())
      // Long enough for a write that waits for nobody
      await Promise.race([
        writing,
        new Promise((resolve) => setTimeout(resolve, 1500)),
      ])
      goOn()
      await releasing
      const accepted = await writing

      expect(await leftNamingTheDraft()).toEqual([])
      expect(await naming()).toBe(accepted ? 2 : 1)
    },
  )
})
