// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Cascadia PLM LLC

/**
 * One CAD conversion at a time — in this process, and across every jobs
 * worker of the deployment.
 *
 * A conversion is one native call that takes between one and three gigabytes,
 * so two at once on a host is how a worker gets OOM-killed. There are two
 * scopes to cover and so two gates:
 *
 * - a flag in this process, because a worker runs several jobs concurrently;
 * - a PostgreSQL session advisory lock, because a deployment may run several
 *   workers. It is held on a connection reserved for the purpose, and the
 *   server releases it by itself if this process dies.
 *
 * **Taking the slot never waits.** A handler that waited would do so inside a
 * claimed job: the job type's timeout would run down while it queued, the
 * waiting job would occupy one of the worker's concurrency slots (starving
 * every other job type behind a backlog of uploads), and the stale-running
 * sweep would eventually reap it as a dead worker. So the answer to "busy" is
 * `null`, and the caller gives the job back to the queue.
 *
 * The slot says nothing about whose turn it is. Order is kept by the handler,
 * from the jobs table: it starts a conversion only when no older one is
 * waiting, and whoever frees the slot delivers the oldest waiting conversion
 * (`deliverNextConversion` in `conversion.ts`). {@link isConversionRunning} is
 * the question that hand-over asks first.
 */

import { sql } from 'drizzle-orm'
import { db, reserveConnection } from '@cascadia/api/db'
import { workerLogger } from '@cascadia/api/logging/logger'

/**
 * Key of the fleet-wide advisory lock. Any stable 64-bit value works; this
 * one is `'CADC'` in ASCII, which makes it recognisable in `pg_locks`.
 */
const CONVERSION_ADVISORY_LOCK_KEY = 0x43414443

/** Gives the slot back. Safe to call more than once. */
export type ReleaseConversionSlot = () => Promise<void>

let convertingInThisProcess = false

/**
 * Take the fleet-wide lock if nobody holds it. The returned function unlocks
 * and returns the connection to the pool; `null` means another worker is
 * converting.
 */
async function tryAcquireFleetLock(): Promise<(() => Promise<void>) | null> {
  const connection = await reserveConnection()
  let locked = false
  try {
    const rows = await connection<Array<{ locked: boolean }>>`
      SELECT pg_try_advisory_lock(${CONVERSION_ADVISORY_LOCK_KEY}::bigint) AS locked
    `
    locked = rows[0]?.locked === true
  } finally {
    if (!locked) connection.release()
  }
  if (!locked) return null

  return async () => {
    try {
      await connection`
        SELECT pg_advisory_unlock(${CONVERSION_ADVISORY_LOCK_KEY}::bigint)
      `
    } catch (error) {
      // An unlock only fails on a connection that has gone away, and a
      // session that has gone away has dropped its locks with it. The
      // conversion this guarded has already finished and stored its files;
      // failing the job over the unlock would throw that work away.
      workerLogger.warn(
        { err: error },
        'Could not release the CAD conversion lock explicitly; the server ' +
          'drops it with the session',
      )
    } finally {
      connection.release()
    }
  }
}

/**
 * Take the conversion slot, or return `null` at once when a conversion is
 * already running here or on another worker.
 */
export async function tryAcquireConversionSlot(): Promise<ReleaseConversionSlot | null> {
  if (convertingInThisProcess) return null
  // Set before the first await: two handlers interleave only at awaits, so
  // this check-and-set is the whole of the in-process gate.
  convertingInThisProcess = true

  let unlockFleet: (() => Promise<void>) | null
  try {
    unlockFleet = await tryAcquireFleetLock()
  } catch (error) {
    convertingInThisProcess = false
    throw error
  }
  if (unlockFleet === null) {
    convertingInThisProcess = false
    return null
  }

  let released = false
  return async () => {
    if (released) return
    released = true
    try {
      await unlockFleet()
    } finally {
      convertingInThisProcess = false
    }
  }
}

/**
 * Whether a conversion holds the slot right now, here or on another worker.
 *
 * A read of `pg_locks`, not an attempt on the lock: trying and letting go
 * would hold the slot for an instant, and a conversion arriving in that
 * instant would be turned away by a lock nobody was using. A bigint advisory
 * key appears there as its two halves (`classid` high, `objid` low) with
 * `objsubid = 1`, scoped to the database.
 *
 * The answer is stale as soon as it is read, and its one caller is built for
 * that: a wrong "free" costs a duplicate delivery the claim discards.
 */
export async function isConversionRunning(): Promise<boolean> {
  if (convertingInThisProcess) return true
  const rows = await db.execute<{ held: boolean }>(sql`
    SELECT EXISTS (
      SELECT 1
      FROM pg_locks
      WHERE locktype = 'advisory'
        AND granted
        AND database = (
          SELECT oid FROM pg_database WHERE datname = current_database()
        )
        AND classid = ${Math.floor(CONVERSION_ADVISORY_LOCK_KEY / 2 ** 32)}
        AND objid = ${CONVERSION_ADVISORY_LOCK_KEY % 2 ** 32}
        AND objsubid = 1
    ) AS held
  `)
  return rows[0]?.held === true
}
