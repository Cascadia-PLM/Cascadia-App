// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Cascadia PLM LLC

// Load .env before anything reads process.env. Every consumer of `db` comes
// through here — the API server, the jobs worker, and every tsx script under
// scripts/ — and bare `tsx foo.ts` does not load .env on its own. Without this
// the scripts ran against whatever DATABASE_URL defaulted to, which is how
// `npm run db:reset:seed` silently hit the wrong database. dotenv never
// overrides an already-set variable, so CI and Docker still win.
import 'dotenv/config'
import { AsyncLocalStorage } from 'node:async_hooks'
import fs from 'node:fs'
import { sql } from 'drizzle-orm'
import { drizzle } from 'drizzle-orm/postgres-js'
import postgres from 'postgres'
import { logger } from '../logging/logger'
import {
  reconnectDelay,
  resolveIdleTransactionTimeoutMs,
  resolvePoolMax,
} from './connection-settings'
import { endTransactionsWithTheirConnection } from './lost-connection'
import * as schema from './schema'
import type { PostgresJsDatabase } from 'drizzle-orm/postgres-js'
import type { PgTransactionConfig } from 'drizzle-orm/pg-core'

export type DbSchema = typeof schema
export type DbInstance = PostgresJsDatabase<DbSchema>

/**
 * Transaction client type. Use as optional parameter in services
 * to allow callers to pass in an outer transaction.
 * If not provided, the service should use `db` directly.
 */
export type TransactionClient = Parameters<
  Parameters<DbInstance['transaction']>[0]
>[0]

// No fallback on purpose. A default connection string means a missing .env
// points every script at some other machine's database instead of failing.
const envConnectionString = process.env.DATABASE_URL
if (!envConnectionString) {
  throw new Error(
    'DATABASE_URL is not set. Copy .env.example to .env and point ' +
      'DATABASE_URL at your database, or export it in the environment. ' +
      '(Working in a git worktree? .env is gitignored — copy it in.)',
  )
}
const connectionString: string = envConnectionString

/**
 * The connection target with credentials stripped, e.g.
 * `localhost:5432/cascadia`. For logging which database a script is
 * about to touch — never log `connectionString` itself, it carries the password.
 *
 * A URL with an `@` in its path, query or fragment is reported as unparseable,
 * although `new URL()` accepts it. That is what a password containing an
 * unencoded `/`, `?` or `#` looks like: the character ends the authority before
 * its `@`, so `postgresql://postgres:1/s3cr3t@db:5432/app` parses as host
 * `postgres`, port `1` and path `/s3cr3t@db:5432/app`, with no password at all —
 * and host plus path prints it. Digits in front of a `?` or `#` land in the
 * port the same way, and a URL missing its `//` is all path.
 */
export function describeConnection(connStr = connectionString): string {
  try {
    const url = new URL(connStr)
    if (`${url.pathname}${url.search}${url.hash}`.includes('@')) {
      return '(unparseable DATABASE_URL)'
    }
    return `${url.host}${url.pathname}`
  } catch {
    return '(unparseable DATABASE_URL)'
  }
}

export type SslMode = 'disable' | 'require' | 'verify-ca' | 'verify-full'

const VALID_SSL_MODES: ReadonlyArray<SslMode> = [
  'disable',
  'require',
  'verify-ca',
  'verify-full',
]

function isSslMode(value: string): value is SslMode {
  return (VALID_SSL_MODES as ReadonlyArray<string>).includes(value)
}

// Parse connection string for Cloud SQL Unix socket support, libpq-style
// sslmode query parameter and the pool size. postgres.js doesn't honor ?host=
// or ?sslmode= from the URL and takes ?max= for text, so we extract them
// manually and strip them before handing the URL to the driver.
export function parseConnectionOptions(connStr: string): {
  connectionString: string
  options: { host?: string }
  sslMode?: SslMode
  max?: string
} {
  const url = new URL(connStr)
  const max = url.searchParams.get('max') ?? undefined
  url.searchParams.delete('max')
  const socketPath = url.searchParams.get('host')
  const rawSslMode = url.searchParams.get('sslmode')

  let sslMode: SslMode | undefined
  if (rawSslMode !== null) {
    if (!isSslMode(rawSslMode)) {
      throw new Error(
        `Invalid sslmode "${rawSslMode}" in DATABASE_URL. ` +
          `Supported values: ${VALID_SSL_MODES.join(', ')}.`,
      )
    }
    sslMode = rawSslMode
    url.searchParams.delete('sslmode')
  }

  if (socketPath && socketPath.startsWith('/cloudsql/')) {
    // Cloud SQL Unix socket connection
    // Remove the host param from URL and pass it as option
    url.searchParams.delete('host')
    return {
      connectionString: url.toString(),
      options: { host: socketPath },
      sslMode,
      max,
    }
  }

  return {
    connectionString: url.toString(),
    options: {},
    sslMode,
    max,
  }
}

const {
  connectionString: cleanConnString,
  options,
  sslMode: urlSslMode,
  max: urlMax,
} = parseConnectionOptions(connectionString)

// SSL configuration. Precedence (highest first):
//   1. Cloud SQL Unix socket — SSL is meaningless, always off
//   2. DATABASE_SSL env var ("disable" | "require") — explicit operator override
//   3. ?sslmode= in DATABASE_URL — libpq-style URL parameter
//   4. NODE_ENV=production fallback — require SSL by default in production
//
// The DATABASE_CA_CERT_PATH env var supplies a CA bundle when verification is
// requested. verify-ca / verify-full require it; without it we throw rather
// than silently downgrade.
export function resolveSslOption(args: {
  databaseSslEnv: string | undefined
  urlSslMode: SslMode | undefined
  isProduction: boolean
  isCloudSqlSocket: boolean
  caCertPath: string | undefined
  readCaFile: (p: string) => Buffer
}): { ssl?: 'require' | { ca: Buffer } } {
  const {
    databaseSslEnv,
    urlSslMode: urlMode,
    isProduction,
    isCloudSqlSocket,
    caCertPath,
    readCaFile,
  } = args

  if (isCloudSqlSocket) return {}

  // Effective mode after applying precedence. `undefined` means "fall back to
  // NODE_ENV-based default" (off in dev, require in prod).
  let effective: SslMode | undefined
  if (databaseSslEnv === 'disable' || databaseSslEnv === 'require') {
    effective = databaseSslEnv
  } else if (urlMode) {
    effective = urlMode
  } else if (isProduction) {
    effective = 'require'
  }

  if (!effective || effective === 'disable') return {}

  if (effective === 'verify-ca' || effective === 'verify-full') {
    if (!caCertPath) {
      throw new Error(
        `sslmode=${effective} requires DATABASE_CA_CERT_PATH to be set ` +
          `so the server certificate can be verified.`,
      )
    }
    return { ssl: { ca: readCaFile(caCertPath) } }
  }

  // require
  if (caCertPath) return { ssl: { ca: readCaFile(caCertPath) } }
  return { ssl: 'require' }
}

const sslOptions = resolveSslOption({
  databaseSslEnv: process.env.DATABASE_SSL,
  urlSslMode,
  isProduction: process.env.NODE_ENV === 'production',
  isCloudSqlSocket: options.host?.startsWith('/cloudsql/') ?? false,
  caCertPath: process.env.DATABASE_CA_CERT_PATH,
  readCaFile: (p) => fs.readFileSync(p),
})

const dbLogger = logger.child({ module: 'db' })

const poolMax = resolvePoolMax({
  setting: process.env.DATABASE_POOL_MAX,
  urlMax,
  warn: (message) => dbLogger.warn(message),
})

const idleTransactionTimeoutMs = resolveIdleTransactionTimeoutMs(
  process.env.DATABASE_IDLE_TRANSACTION_TIMEOUT_MS,
)

// For query purposes
const queryClient = postgres(cleanConnString, {
  ...options,
  ...sslOptions,
  max: poolMax,
  backoff: reconnectDelay,
})
endTransactionsWithTheirConnection(queryClient)
const defaultDb = drizzle(queryClient, { schema })

// Mutable references for test injection
let currentDb: DbInstance | TransactionClient = defaultDb
let currentAutonomousDb: DbInstance = defaultDb

/** One transaction the application has open, savepoints included. */
interface OpenTransaction {
  /** False from the moment its work has settled, whichever way. */
  open: boolean
  /** Kept until the transaction ends. See `currentTransaction`. */
  memo: Map<unknown, unknown>
  afterCommit: Array<() => void | Promise<void>>
}

/** Where a flow of calls is: in which transaction, and on which handle of it. */
interface TransactionFlow {
  transaction: OpenTransaction
  /** The innermost savepoint's handle, or the transaction's own. */
  tx: TransactionClient
  /** False once that savepoint has ended, while the transaction may go on. */
  open: boolean
}

/**
 * Which transaction the running code is in.
 *
 * It follows the calls and promises of the code that opened the transaction,
 * so a request running beside it is not in it, and work that outlives it is no
 * longer in it once it has ended.
 */
const transactionFlows = new AsyncLocalStorage<TransactionFlow>()

/** The handle's members that take a connection. */
const POOL_MEMBERS: ReadonlySet<string | symbol> = new Set<string | symbol>([
  'select',
  'selectDistinct',
  'selectDistinctOn',
  'insert',
  'update',
  'delete',
  'execute',
  'query',
  'with',
  '$count',
  'refreshMaterializedView',
  'transaction',
])

/** The queries already reported, each by its call stack. */
const reported = new Set<string | undefined>()

/**
 * The rule every service keeps: **code that holds a database connection never
 * waits for a second one.**
 *
 * A transaction holds one connection until it ends. Asking the pool for
 * another from inside it works while the pool has a spare. With as many
 * writers as there are connections, each holds one and waits for one, and
 * nothing in the process ever lets go. So inside a transaction every query
 * goes through its `tx`, which is passed down (`withTx`).
 *
 * A query that asks the pool instead is refused here, so that a test finds it.
 * In production it is answered, and reported once for each way of getting to
 * it: until the pool is empty it does no harm, and refusing it would.
 *
 * `above` is the function the reported stack starts under.
 */
function refuseInsideTransaction(
  above: (...args: Array<any>) => unknown,
): void {
  if (!transactionFlows.getStore()?.transaction.open) return
  const error = new Error(
    'A query inside a transaction asked the connection pool for a second ' +
      'connection. Pass the transaction (`tx`) on to it, or run it before or ' +
      'after the transaction (`afterCommit`).',
  )
  Error.captureStackTrace(error, above)
  // By the whole stack: one query is reached by many ways, and only the caller
  // that held the transaction and did not pass it on is at fault.
  if (!reported.has(error.stack)) {
    reported.add(error.stack)
    dbLogger.error({ err: error }, 'Second connection in a transaction')
  }
  if (process.env.NODE_ENV !== 'production') throw error
}

/**
 * A savepoint around the driver's own. postgres.js opens one for a nested
 * transaction and never releases it, nor says what it is called; releasing the
 * one around it ends both. Left open, every nested write of a transaction
 * would be one more level the next ones are inside of, and a release of many
 * items slower with each of them.
 *
 * One name is enough: to the server it means the latest that has it.
 */
const OPEN_NESTED = sql.raw('savepoint nested')
const RELEASE_NESTED = sql.raw('release savepoint nested')

/** `body` as the work of `flow`, which is over when `body` has settled. */
async function runInFlow<T>(
  flow: Omit<TransactionFlow, 'open'>,
  body: (tx: TransactionClient) => Promise<T>,
): Promise<T> {
  const current: TransactionFlow = { ...flow, open: true }
  const { transaction, tx } = current

  // A savepoint is a flow of its own, on its own handle. It is over once its
  // work has settled, and what it left for after the commit goes with it when
  // it is rolled back.
  const openSavepoint = tx.transaction.bind(tx)
  tx.transaction = async (work) => {
    const left = transaction.afterCommit.length
    await tx.execute(OPEN_NESTED)
    try {
      const result = await openSavepoint((savepoint) =>
        runInFlow({ transaction, tx: savepoint }, work),
      )
      await tx.execute(RELEASE_NESTED)
      return result
    } catch (error) {
      transaction.afterCommit.length = left
      // The caller is told why its work failed. That a lost connection has
      // nothing left to release is not news.
      await tx.execute(RELEASE_NESTED).catch(() => {})
      throw error
    }
  }

  try {
    return await transactionFlows.run(current, () => body(tx))
  } finally {
    current.open = false
  }
}

/**
 * Open a transaction on `handle`. The one way every transaction of the
 * application begins, and so the place for what each of them needs: the limit
 * on sitting idle, the flow the guard reads, and what waits for the commit.
 */
async function openTransaction<T>(
  handle: DbInstance | TransactionClient,
  body: (tx: TransactionClient) => Promise<T>,
  config?: PgTransactionConfig,
): Promise<T> {
  const transaction: OpenTransaction = {
    open: true,
    memo: new Map(),
    afterCommit: [],
  }
  const result = await (handle as DbInstance).transaction(async (tx) => {
    try {
      // SET LOCAL, not a parameter the connection starts with: a pooler such
      // as PgBouncer refuses those, and the limit is the transaction's.
      if (idleTransactionTimeoutMs > 0) {
        await tx.execute(
          sql.raw(
            `set local idle_in_transaction_session_timeout = ${idleTransactionTimeoutMs}`,
          ),
        )
      }
      return await runInFlow({ transaction, tx }, body)
    } finally {
      transaction.open = false
    }
  }, config)

  for (const work of transaction.afterCommit) await runAfterCommit(work)
  return result
}

/** The write is committed, so nothing that follows it may fail its caller. */
async function runAfterCommit(work: () => void | Promise<void>): Promise<void> {
  try {
    await work()
  } catch (error) {
    dbLogger.error({ err: error }, 'Work left for after a commit failed')
  }
}

/** A handle on `current()`'s pool that keeps the rule. */
function poolHandle(current: () => DbInstance | TransactionClient): DbInstance {
  const transaction: DbInstance['transaction'] = (body, config) =>
    openTransaction(current(), body, config)
  const get = (_target: DbInstance, prop: string | symbol): unknown => {
    if (POOL_MEMBERS.has(prop)) refuseInsideTransaction(get)
    if (prop === 'transaction') return transaction
    return (current() as any)[prop]
  }
  return new Proxy({} as DbInstance, { get })
}

/**
 * Get the current database instance.
 * In production, this is always the default db.
 * In tests, this can be replaced with a test db instance.
 *
 * Not for use inside a transaction: see `refuseInsideTransaction`.
 */
export const db: DbInstance = poolHandle(() => currentDb)

/**
 * A handle that always runs on its own pooled connection and commits
 * immediately, never joining a transaction a test holds.
 *
 * For the few writes whose whole point is to be independent of whether the
 * caller commits — number allocation above all. In production `db` already
 * behaves this way for them. Tests are where the distinction matters:
 * `setTestDb` points `db` at the test's long-lived gate transaction, which
 * silently pulls those writes into it.
 *
 * That is not a hypothetical. Two test files, each holding a gate transaction
 * open for its whole run, both upserted the same `number_sequences` rows in
 * different orders and deadlocked — reproducibly, whenever the scheduler
 * happened to run them at the same time. Allocation on this handle releases
 * its row lock at once, so there is nothing left to deadlock on.
 *
 * Independent of the caller's transaction is not free inside one: it is a
 * second connection, so the same rule applies and such a write happens before
 * the transaction opens.
 */
export const autonomousDb: DbInstance = poolHandle(() => currentAutonomousDb)

/**
 * The transaction the running code is in, if any.
 *
 * For the few that cannot be handed a `tx` because their callers do not know
 * they reach a database at all: a process-wide cache that has to read its rows
 * again, and a job submitted from an event handler. **Everything else takes
 * `tx` as a parameter**, where a reader can see it.
 *
 * `memo` lasts as long as the transaction. A shared cache keeps there what it
 * read through `tx`: such a row may be the transaction's own, so it is nothing
 * to share, and asking for it once per transaction is enough.
 */
export function currentTransaction():
  { tx: TransactionClient; memo: Map<unknown, unknown> } | undefined {
  const flow = transactionFlows.getStore()
  if (!flow?.transaction.open) return undefined
  if (!flow.open) {
    throw new Error('The savepoint this work belongs to has already ended')
  }
  return { tx: flow.tx, memo: flow.transaction.memo }
}

/**
 * Run `work` once what the caller has written is there for others to see:
 * after the outermost transaction the running code is in has committed, or at
 * once outside one. Never when it, or the savepoint `work` was left in, is
 * rolled back.
 *
 * The transaction's caller gets its answer after `work` has run, so it should
 * be short. It cannot undo the commit, so a failure is logged.
 */
export async function afterCommit(
  work: () => void | Promise<void>,
): Promise<void> {
  const flow = transactionFlows.getStore()
  if (flow?.transaction.open) flow.transaction.afterCommit.push(work)
  else await runAfterCommit(work)
}

/**
 * Replace the database instance (for testing only).
 * Call resetDb() to restore the original.
 */
export function setTestDb(testDb: DbInstance | TransactionClient): void {
  currentDb = testDb
}

/**
 * Point `autonomousDb` at the test pool (for testing only).
 *
 * Deliberately separate from `setTestDb`: the test harness swaps `db` for a
 * transaction on every test, and this must keep pointing at the pool behind
 * it. The pool needs a spare connection — see `TestDatabase`.
 */
export function setTestAutonomousDb(testDb: DbInstance): void {
  currentAutonomousDb = testDb
}

/**
 * Restore the original database instance.
 */
export function resetDb(): void {
  currentDb = defaultDb
  currentAutonomousDb = defaultDb
}

/**
 * Run `fn` inside the caller's transaction when there is one, otherwise open a
 * new one.
 *
 * The pattern services need in order to compose. A service that always calls
 * `db.transaction()` cannot take part in a caller's transaction: on the global
 * `db` handle that opens a *second*, independent transaction on another pooled
 * connection, so the caller's rollback leaves its writes behind. That is what
 * made the change-order release's outer transaction decorative — every nested
 * `ItemService.update()` committed on its own.
 *
 * Accept an optional `tx`, pass it down, and hand it to this. Nesting a real
 * transaction client produces a savepoint, which is what you want.
 *
 * A service that ignores its caller's `tx` looks perfectly atomic under
 * `TestDatabase`, whose one connection it lands on either way. The guard above
 * is what a test fails on.
 */
export async function withTx<T>(
  tx: TransactionClient | undefined,
  fn: (tx: TransactionClient) => Promise<T>,
  txConfig?: PgTransactionConfig,
): Promise<T> {
  if (tx) return fn(tx)
  refuseInsideTransaction(withTx)
  return openTransaction(currentDb, fn, txConfig)
}

/**
 * Take one connection out of the pool for the caller's exclusive use, until
 * the caller's `release()`.
 *
 * For state that belongs to a database *session* rather than a transaction. A
 * pooled query cannot hold any: its next statement may run on a different
 * backend. A session-level advisory lock is the case this exists for — the
 * CAD converter's fleet-wide single-flight takes one and holds it across a
 * conversion that runs for minutes, far too long to sit inside a transaction,
 * and the server drops it by itself if the process dies.
 *
 * Always the real pool, never the handle a test injected with `setTestDb`: a
 * test's gate transaction is one backend and cannot contend with itself.
 * Every reservation must be released, or the pool is one connection short for
 * the life of the process.
 */
export function reserveConnection(): ReturnType<typeof queryClient.reserve> {
  refuseInsideTransaction(reserveConnection)
  return queryClient.reserve()
}

// For migrations
export const migrationClient = postgres(cleanConnString, {
  ...options,
  ...sslOptions,
  max: 1,
})
