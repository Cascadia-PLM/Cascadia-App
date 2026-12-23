// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Cascadia PLM LLC

/**
 * The numbers the connection pool runs on: the two an operator can set, read
 * from the environment, and how soon a lost connection is tried again. Apart
 * from `db/index.ts` so they can be checked without opening a pool.
 */

export const DEFAULT_POOL_MAX = 10

/**
 * One connection is not enough to run on: the CAD converter keeps one to
 * itself for as long as a conversion runs (`reserveConnection`), and the job
 * it is working on still has progress to write.
 */
export const MINIMUM_POOL_MAX = 2

export const DEFAULT_IDLE_TRANSACTION_TIMEOUT_MS = 60_000

/** Postgres keeps the limit in a 32-bit integer of milliseconds. */
const LONGEST_TIMEOUT_MS = 2_147_483_647

/**
 * The whole number an environment variable holds, or `undefined` when it is
 * unset. A compose file that passes an unset variable on sends an empty one,
 * so empty is unset. Anything else is refused: a pool or a limit of a size
 * nobody asked for is found out when the application has stopped.
 */
function wholeNumberSetting(
  name: string,
  value: string | undefined,
  minimum: number,
  maximum = Number.MAX_SAFE_INTEGER,
): number | undefined {
  const text = value?.trim() ?? ''
  if (text === '') return undefined
  const number = Number(text)
  if (!/^\d+$/.test(text) || number < minimum || number > maximum) {
    throw new Error(
      `Invalid ${name} "${text}". It must be a whole number, at least ` +
        `${minimum}${maximum === Number.MAX_SAFE_INTEGER ? '' : ` and at most ${maximum}`}.`,
    )
  }
  return number
}

/**
 * How many connections the pool may open: `DATABASE_POOL_MAX`, else `?max=` in
 * `DATABASE_URL`, else ten.
 *
 * The driver reads `?max=` itself, but as text, which it then takes for a pool
 * of one. An installation whose URL carries one has been running that way, so
 * a value that is no size is replaced and reported rather than refused.
 */
export function resolvePoolMax(args: {
  setting: string | undefined
  urlMax: string | undefined
  warn: (message: string) => void
}): number {
  const configured = wholeNumberSetting(
    'DATABASE_POOL_MAX',
    args.setting,
    MINIMUM_POOL_MAX,
  )
  if (configured !== undefined) return configured
  if (args.urlMax === undefined) return DEFAULT_POOL_MAX

  const asked = /^\d+$/.test(args.urlMax) ? Number(args.urlMax) : 0
  if (asked >= MINIMUM_POOL_MAX && Number.isSafeInteger(asked)) return asked
  const used = asked === 1 ? MINIMUM_POOL_MAX : DEFAULT_POOL_MAX
  args.warn(
    `Ignoring max=${args.urlMax} in DATABASE_URL: the connection pool needs a ` +
      `whole number of at least ${MINIMUM_POOL_MAX}. Using ${used}. ` +
      'Set DATABASE_POOL_MAX instead.',
  )
  return used
}

/**
 * How long a transaction may sit idle before the server ends it, in
 * milliseconds: `DATABASE_IDLE_TRANSACTION_TIMEOUT_MS`, else a minute. Zero
 * sets no limit and leaves the server's own.
 */
export function resolveIdleTransactionTimeoutMs(
  setting: string | undefined,
): number {
  return (
    wholeNumberSetting(
      'DATABASE_IDLE_TRANSACTION_TIMEOUT_MS',
      setting,
      0,
      LONGEST_TIMEOUT_MS,
    ) ?? DEFAULT_IDLE_TRANSACTION_TIMEOUT_MS
  )
}

/** The longest the driver waits before it tries a lost connection again. */
const LONGEST_RECONNECT_DELAY_S = 1

/**
 * How long to wait before opening a connection again that has just failed
 * `failures` times in a row, in seconds. The driver's own rule, which doubles
 * and more with each one, but for the ceiling: its twenty seconds are what the
 * requests after a database restart would wait, long after the database is
 * back. A process has only its pool's few connections to try with.
 */
export function reconnectDelay(failures: number): number {
  const delay = Math.min(3 ** failures / 100, LONGEST_RECONNECT_DELAY_S)
  return delay * (0.5 + Math.random() / 2)
}
