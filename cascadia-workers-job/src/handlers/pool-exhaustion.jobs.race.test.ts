// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Cascadia PLM LLC

/**
 * More simultaneous writers than database connections: the jobs worker
 *
 * The rule and the reasons are in the api's
 * `cascadia-api/src/db/pool-exhaustion.race.test.ts`: code that holds a
 * database connection never waits for a second one. The worker is a process
 * with a pool of its own and runs several jobs at once, so its handlers are
 * held to it too — and a frozen worker answers its health check with nobody
 * waiting on the other end to notice.
 *
 * Run: npx vitest run cascadia-workers-job/src/handlers/pool-exhaustion.jobs.race.test.ts
 */

import { randomUUID } from 'node:crypto'
import { expect } from 'vitest'
import { eq } from 'drizzle-orm'
import {
  createAssembly,
  unique,
} from '@cascadia/api/__tests__/fixtures/pool-scenarios'
import {
  SmallPoolDatabase,
  describePoolScenarios,
} from '@cascadia/api/__tests__/helpers/small-pool'
import { items } from '@cascadia/api/db/schema'
import { cloneDesignHandler } from './design-clone'
import type { JobContext } from '@cascadia/api/jobs/types'

import '@cascadia/api/items/registerItemTypes.server'

const pool = new SmallPoolDatabase()

/** A context that records nothing: progress and log calls are not the subject. */
function jobContext(): JobContext {
  const said = () => Promise.resolve()
  return {
    jobId: randomUUID(),
    attempt: 1,
    updateProgress: said,
    log: { debug: said, info: said, warn: said, error: said },
    signal: new AbortController().signal,
  }
}

describePoolScenarios(pool, [
  {
    operation: 'cloning a design',
    arrange: async (scope, callers) => {
      await createAssembly(scope)
      return Array.from({ length: callers }, () => async () => {
        const { designId } = await cloneDesignHandler.execute(
          {
            sourceDesignId: scope.designId,
            targetCode: `PXJ-${unique()}`,
            targetName: 'Clone',
            targetProgramId: scope.programId,
            userId: scope.user.id,
          },
          jobContext(),
        )
        pool.trackDesign(designId)
        const copied = await pool.db
          .select({ id: items.id })
          .from(items)
          .where(eq(items.designId, designId))
        expect(copied).toHaveLength(2)
      })
    },
  },
])
