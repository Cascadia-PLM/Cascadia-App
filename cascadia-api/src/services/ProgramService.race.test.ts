// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Cascadia PLM LLC

/**
 * A program that somebody else is changing at the same moment
 *
 * Security gate. Two writes of a program take more authority than editing it:
 * changing its branch-protection scope, and deleting it while it holds
 * designs, which leaves them open to everybody. Both are asked before the
 * write opens its transaction. An edit that sent the scope it had read would,
 * had somebody changed it since, put the old one back with no check made; a
 * delete that had seen no design would take the one that has just joined out
 * of every program.
 *
 * On `ConcurrentTestDatabase`, because the two writes have to overlap.
 *
 * Run: npx vitest run cascadia-api/src/services/ProgramService.race.test.ts
 */

import { setTimeout as sleep } from 'node:timers/promises'
import { afterAll, afterEach, beforeAll, expect, it } from 'vitest'
import { eq } from 'drizzle-orm'
import { ProgramService } from './ProgramService'
import { ConcurrentTestDatabase } from '@/__tests__/helpers/concurrent-db'
import { designs, programs } from '@/db/schema'
import { ConflictError, PermissionDeniedError } from '@/errors'

const concurrent = new ConcurrentTestDatabase()

beforeAll(() => {
  concurrent.setup()
})

afterEach(async () => {
  await concurrent.cleanup()
})

afterAll(async () => {
  await concurrent.teardown()
})

it('does not put back a scope somebody has just changed', async () => {
  const { user, programId } = await concurrent.seedScope('scope-race')

  let echoing: Promise<unknown> = Promise.resolve()
  await concurrent.db.transaction(async (tx) => {
    await tx
      .update(programs)
      .set({ settings: { branchProtectionScope: 'released-items' } })
      .where(eq(programs.id, programId))
    echoing = ProgramService.update(
      programId,
      { name: 'Renamed', settings: { branchProtectionScope: 'design' } },
      user.id,
    )
    echoing.catch(() => undefined)
    // Long enough to have read the program, and to be waiting for its row.
    await sleep(300)
  })

  await expect(echoing).rejects.toBeInstanceOf(ConflictError)
  const [stored] = await concurrent.db
    .select({ settings: programs.settings })
    .from(programs)
    .where(eq(programs.id, programId))
  expect(stored?.settings?.branchProtectionScope).toBe('released-items')
})

it('does not delete a program from under a design that is just joining it', async () => {
  const { user, designId } = await concurrent.seedScope('joining')
  const empty = await ProgramService.create(
    { name: 'Still empty', code: `CRE-${Date.now()}` },
    user.id,
  )
  concurrent.trackProgram(empty.id)

  const deleting = await concurrent.overtakenBy(
    (tx) =>
      tx
        .update(designs)
        .set({ programId: empty.id })
        .where(eq(designs.id, designId)),
    () =>
      ProgramService.delete(empty.id, {
        userId: user.id,
        authorizeOpeningDesigns: () => Promise.resolve(),
      }),
  )

  expect(deleting).toMatchObject({
    status: 'rejected',
    reason: expect.any(PermissionDeniedError),
  })
  const [design] = await concurrent.db
    .select({ programId: designs.programId })
    .from(designs)
    .where(eq(designs.id, designId))
  expect(design?.programId).toBe(empty.id)
})
