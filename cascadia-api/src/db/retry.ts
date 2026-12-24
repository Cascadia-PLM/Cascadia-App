// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Cascadia PLM LLC

/**
 * Retry wrapper for SERIALIZABLE transactions.
 *
 * PostgreSQL raises error code 40001 (serialization_failure) when two
 * concurrent SERIALIZABLE transactions conflict. This wrapper retries
 * with exponential backoff, which is the standard mitigation.
 */

/**
 * The Postgres error code carried by `error`, walked through wrapper chains.
 *
 * Drizzle wraps every failed statement in a `DrizzleQueryError` whose `cause`
 * is the driver error — so a 40001 raised by a statement (rather than at
 * COMMIT, where postgres.js surfaces it unwrapped) carries its code one level
 * down. Reading only the top-level `code` made this wrapper retry commit-time
 * conflicts but silently give up on statement-time ones.
 */
export function pgErrorCode(error: unknown): string | null {
  let current: unknown = error
  for (
    let depth = 0;
    depth < 5 && typeof current === 'object' && current !== null;
    depth++
  ) {
    const code = (current as { code?: unknown }).code
    if (typeof code === 'string') return code
    current = (current as { cause?: unknown }).cause
  }
  return null
}

/**
 * Whether `error` means the whole transaction has to be run again: a
 * serialization failure or a deadlock.
 *
 * For a best-effort step inside a transaction it does not own. Such a step may
 * log its own failure and carry on, but never this one: Postgres has given up
 * on the transaction, so the next statement fails with 25P02 ("current
 * transaction is aborted"), and the caller's retry sees that code instead of
 * the one it is waiting for.
 */
export function isTransactionConflict(error: unknown): boolean {
  const code = pgErrorCode(error)
  return code === '40001' || code === '40P01'
}

/**
 * `longestPauseMs` stops the pauses from doubling further: for work that waits
 * in line for its turn anyway, where a longer pause only leaves the line empty.
 */
export async function withSerializableRetry<T>(
  fn: () => Promise<T>,
  maxRetries = 3,
  retryCodes: ReadonlyArray<string> = ['40001'],
  longestPauseMs = Infinity,
): Promise<T> {
  for (let attempt = 0; attempt <= maxRetries; attempt++) {
    try {
      return await fn()
    } catch (error: unknown) {
      const code = pgErrorCode(error)
      if (code === null || !retryCodes.includes(code) || attempt === maxRetries)
        throw error
      const pause = Math.min(50 * Math.pow(2, attempt), longestPauseMs)
      await new Promise((r) => setTimeout(r, pause))
    }
  }
  throw new Error('Unreachable')
}
