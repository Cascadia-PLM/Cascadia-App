// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Cascadia PLM LLC

/**
 * A program's branch-protection scope under two simultaneous edits
 *
 * Security gate. Changing the scope takes an authority that an ordinary edit
 * of the program does not, and is checked before the write opens its
 * transaction. An edit that sent the scope it had read would, had somebody
 * changed it since, put the old one back with no check made.
 *
 * On `ConcurrentTestDatabase`, because the two edits have to overlap.
 *
 * Run: npx vitest run cascadia-api/src/services/ProgramService.race.test.ts
 */

import { setTimeout as sleep } from 'node:timers/promises'
import { afterAll, afterEach, beforeAll, expect, it } from 'vitest'
import { eq } from 'drizzle-orm'
import { ProgramService } from './ProgramService'
import { ConcurrentTestDatabase } from '@/__tests__/helpers/concurrent-db'
import { programs } from '@/db/schema'
import { ConflictError } from '@/errors'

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
