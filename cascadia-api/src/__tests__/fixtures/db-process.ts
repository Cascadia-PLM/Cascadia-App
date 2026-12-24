// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Cascadia PLM LLC

/**
 * A process that uses the application's own database module, for the suites
 * that ask what that module does with its environment.
 *
 * The pool is built when the module is first imported, from `DATABASE_URL` and
 * `NODE_ENV` as they are then, and a suite's process has them set for the
 * suite. Some of the questions also need a process to lose: one in production
 * mode, and those whose connection or transaction the server ends.
 *
 * Run by `db-process.ts <question>`; answers with one line of JSON on stdout.
 * The application's log goes to stderr.
 */

import { setTimeout as sleep } from 'node:timers/promises'
import { sql } from 'drizzle-orm'
import { db } from '../../db'
import { surviveLostConnections } from '../../server/lost-connection'
import type { TransactionClient } from '../../db'

/** More than any pool a suite configures, so the pool is what limits it. */
const SIMULTANEOUS = 24

/** Unanswered after this long is unanswered. */
const PATIENCE_MS = 5_000

const numberOfOne = async () => {
  const rows = await db.execute<{ one: number }>(sql`select 1 as one`)
  return rows[0]?.one
}

/** How many connections serve many simultaneous queries. */
async function connections() {
  const served = await Promise.all(
    Array.from({ length: SIMULTANEOUS }, () =>
      db.execute<{ pid: number }>(
        sql`select pg_backend_pid() as pid from pg_sleep(0.25)`,
      ),
    ),
  )
  return new Set(served.map((rows) => rows[0]?.pid)).size
}

/** Where the server got this connection's idle limit from. */
async function idleLimitSource() {
  const rows = await db.execute<{ source: string }>(
    sql`select source from pg_settings
         where name = 'idle_in_transaction_session_timeout'`,
  )
  return rows[0]?.source
}

/**
 * Transactions that sit idle for longer than they may, on every connection
 * there is, and then whether the same pool still serves. The limit is made
 * short here, inside the transaction, so nothing has to wait for the real one.
 *
 * The caller hears of it when the server hangs up. The code inside the
 * transaction does not: it wakes later, and either returns, for its work to be
 * committed, or asks its transaction for something more. So the pool is asked
 * again only once all of them have woken.
 */
async function idleTransactions() {
  const limitMs = 200
  const idleMs = 600
  const oversleep = async (tx: TransactionClient) => {
    await tx.execute(
      sql.raw(`set local idle_in_transaction_session_timeout = '${limitMs}ms'`),
    )
    await sleep(idleMs)
  }
  const ways: Array<() => Promise<unknown>> = [
    () => db.transaction(oversleep),
    () =>
      db.transaction(async (tx) => {
        await oversleep(tx)
        await tx.execute(sql`select 1`)
      }),
    () => db.transaction((tx) => tx.transaction(oversleep)),
    () =>
      db.transaction((tx) =>
        tx.transaction(async (savepoint) => {
          await oversleep(savepoint)
          await savepoint.execute(sql`select 1`)
        }),
      ),
  ]

  const settled = await Promise.race([
    Promise.allSettled([...ways, ...ways, ...ways].map((way) => way())),
    sleep(PATIENCE_MS, []),
  ])
  await sleep(2 * idleMs)

  const next = await Promise.race([
    Promise.all(Array.from({ length: SIMULTANEOUS }, numberOfOne)),
    sleep(PATIENCE_MS, []),
  ])
  return {
    refused: settled.filter((outcome) => outcome.status === 'rejected').length,
    servedAfterwards: next.length,
  }
}

/** What code that waits for a savepoint hears when the connection is lost. */
async function lostInSavepoint() {
  let hear: (what: string) => void = () => {}
  const heard = new Promise<string>((resolve) => {
    hear = resolve
  })
  const lose = (savepoint: TransactionClient) =>
    savepoint.execute(sql`select pg_terminate_backend(pg_backend_pid())`)

  await db
    .transaction((tx) =>
      tx.transaction(lose).then(
        () => hear('done'),
        () => hear('failed'),
      ),
    )
    .catch(() => {})
  return Promise.race([heard, sleep(PATIENCE_MS, 'nothing')])
}

/**
 * Queries sent again until all of them are answered, as an app server's users
 * would, while the first connections of the pool are cut (`cuttingProxy`): how
 * long the last of them waited for its answer, or for its error.
 */
async function lostWhileOpening() {
  surviveLostConnections()
  let longestWaitMs = 0
  let refused = true
  while (refused) {
    const sentAt = performance.now()
    const outcomes = await Promise.allSettled(
      Array.from({ length: SIMULTANEOUS }, numberOfOne),
    )
    refused = outcomes.some((outcome) => outcome.status === 'rejected')
    longestWaitMs = Math.max(longestWaitMs, performance.now() - sentAt)
  }
  return { longestWaitMs }
}

/** An app server in which somebody forgot to handle an error. */
async function forgottenError() {
  surviveLostConnections()
  void Promise.reject(new Error('nobody handles this'))
  await sleep(500)
  return 'still running'
}

/** The same, where the error is a lost connection's and the query is ours. */
async function forgottenQuery() {
  surviveLostConnections()
  void db
    .execute(sql`select pg_terminate_backend(pg_backend_pid())`)
    .then(() => {})
  await sleep(500)
  return 'still running'
}

/** What a missed case costs in production: two places that forgot their `tx`. */
async function missedCases() {
  const firstPlace = () => db.execute<{ one: number }>(sql`select 1 as one`)
  const secondPlace = () => db.execute<{ one: number }>(sql`select 1 as one`)

  const answers: Array<number | undefined> = []
  for (let round = 0; round < 3; round++) {
    await db.transaction(async () => {
      answers.push((await firstPlace())[0]?.one)
      answers.push((await secondPlace())[0]?.one)
    })
  }
  return answers
}

const QUESTIONS: Record<string, () => Promise<unknown>> = {
  connections,
  idleLimitSource,
  idleTransactions,
  lostInSavepoint,
  lostWhileOpening,
  forgottenError,
  forgottenQuery,
  missedCases,
}

const question = process.argv[2] ?? ''
const answer = await QUESTIONS[question]?.()
process.stdout.write(`${JSON.stringify({ question, answer })}\n`, () => {
  process.exit(0)
})
