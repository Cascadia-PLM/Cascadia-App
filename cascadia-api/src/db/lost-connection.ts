// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Cascadia PLM LLC

import { pgErrorCode } from './retry'
import type { Sql, TransactionSql } from 'postgres'

type Body = (sql: TransactionSql) => unknown

/** One transaction, and why its handle may no longer be used once it may not. */
interface Lifetime {
  over: Error | null
  /** Rejects when the connection is lost, for whoever is waiting on it. */
  lost: Promise<never>
  end: (reason: Error) => void
}

/**
 * Make a transaction's handle end with the transaction.
 *
 * When a connection closes under a transaction — the server's idle limit, a
 * restart, a network that went away — postgres.js rejects the transaction for
 * its caller, and that is all. The code inside has not heard of it: it goes on,
 * and whatever it asks next, its COMMIT included, is still sent to the same
 * connection object. That object has no socket then, which throws where nobody
 * can catch it and ends the process; or it has already been reconnected for
 * somebody else, whose transaction the statement would join.
 *
 * So the driver gets a handle and a body that know when they are over. A query
 * on the handle after that is refused like any other failed query, and a body
 * that is over reports nothing back, so the driver sends no COMMIT and no
 * ROLLBACK after it. The server has rolled the work back by itself.
 */
export function endTransactionsWithTheirConnection(client: Sql): void {
  const begin = client.begin.bind(client) as (
    options: string,
    body: Body,
  ) => Promise<unknown>

  const beginAndEnd = async (
    ...args: [body: Body] | [options: string, body: Body]
  ): Promise<unknown> => {
    const [options, body] = args.length === 1 ? ['', args[0]] : args
    const lifetime = newLifetime()
    try {
      const result = await begin(options, (sql) => until(lifetime, sql, body))
      lifetime.end(new Error('The transaction this query belongs to is over'))
      return result
    } catch (error) {
      lifetime.end(error instanceof Error ? error : new Error(String(error)))
      throw error
    }
  }
  client.begin = beginAndEnd as Sql['begin']
}

function newLifetime(): Lifetime {
  let reject: (reason: Error) => void = () => {}
  const lost = new Promise<never>((_resolve, rejectLost) => {
    reject = rejectLost
  })
  // Nobody may be waiting, and then its rejection is nobody's business.
  lost.catch(() => {})
  const lifetime: Lifetime = {
    over: null,
    lost,
    end: (reason) => {
      if (lifetime.over) return
      lifetime.over = reason
      reject(reason)
    },
  }
  return lifetime
}

/** Run `body` on `sql`, and never settle once the transaction is over. */
function until(
  lifetime: Lifetime,
  sql: TransactionSql,
  body: Body,
): Promise<unknown> {
  const { unsafe, savepoint } = sql
  const refuseWhenOver = () => {
    if (lifetime.over) throw lifetime.over
  }

  sql.unsafe = ((...args: Parameters<typeof unsafe>) => {
    refuseWhenOver()
    const query = unsafe(...args)
    // The driver's query starts when somebody listens to it, so this listens
    // the way a plain promise does. Being the first to is the point: the code
    // that sent the query must not get to send another before this has run.
    Promise.prototype.then.call(query, undefined, (error: unknown) => {
      if (isConnectionLoss(error)) lifetime.end(error)
    })
    return query
  }) as typeof unsafe

  sql.savepoint = (async (
    ...args: [body: Body] | [name: string, body: Body]
  ) => {
    refuseWhenOver()
    const inner = args.length === 1 ? args[0] : args[1]
    const name = args.length === 1 ? undefined : args[0]
    const guarded: Body = (nested) => until(lifetime, nested, inner)
    return Promise.race([
      name === undefined ? savepoint(guarded) : savepoint(name, guarded),
      lifetime.lost,
    ])
  }) as typeof savepoint

  return new Promise((resolve, reject) => {
    const report =
      <T>(settle: (outcome: T) => void) =>
      (outcome: T) => {
        if (!lifetime.over) settle(outcome)
      }
    Promise.resolve()
      .then(() => body(sql))
      .then(report(resolve), report(reject))
  })
}

/**
 * Whether a query failed because its connection did. The driver's own
 * connection errors and Node's socket errors carry an `errno`; what the server
 * answered, and what the driver refused to send, do not.
 */
function isConnectionLoss(error: unknown): error is Error {
  return error instanceof Error && 'errno' in error
}

/**
 * Whether `reason` is the driver's own query, cut off with its connection.
 *
 * postgres.js asks the server for its array types on every connection it
 * opens, and nobody waits for that query: when the connection closes right
 * then, its rejection reaches no caller, which ends a process that does not
 * say otherwise. Nothing is lost by it. Whoever wanted the connection has an
 * error of its own, or is given another.
 *
 * Not asking (`fetch_types: false`) is no way out: Drizzle would then read
 * the text of an array itself, which loses backslashes, and a raw query would
 * return that text in place of the array.
 */
export function isLostTypeQuery(reason: unknown): boolean {
  if (!(reason instanceof Error) || !('query' in reason)) return false
  const isTypeQuery = String(reason.query).includes('pg_catalog.pg_type')
  return isTypeQuery && (isConnectionLoss(reason) || isServerClosing(reason))
}

/**
 * Class 57P is the server ending its sessions, class 08 a connection that
 * broke, which is what a pooler in front of the server reports.
 */
function isServerClosing(error: Error): boolean {
  return /^(57P|08)/.test(pgErrorCode(error) ?? '')
}
