// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Cascadia PLM LLC

/**
 * A real pool that is easy to exhaust, and that says so when it happens.
 *
 * The rule it exists to check: **code that holds a database connection never
 * waits for a second one.** A transaction holds a connection until it ends. If
 * something inside it asks the pool for another, that is harmless while the
 * pool has a spare and permanent once it does not: as many simultaneous
 * writers as there are connections each hold one, each wait for one, and
 * nothing in the process will ever let go. Every later request queues behind
 * them, sign-in and the health check included.
 *
 * Neither of the other harnesses can show it. `TestDatabase` has one
 * connection inside one transaction, where a query that ignores its caller's
 * `tx` lands on the same connection and simply works. `ConcurrentTestDatabase`
 * has a spare connection for each of its few callers, which is what production
 * has too, until it is busy.
 *
 * So this one adds a second pool to its parent's: arranging and cleaning up
 * run on the parent's roomy one, and `together()` points the application at a
 * small one for as long as the calls under test run. A freeze is recognised
 * rather than waited out — every connection is inside a transaction and none
 * has moved for a while — and ended by closing the small pool, so the callers
 * settle, the suite goes on, and the runner never hangs.
 *
 * Every transaction of the calls under test opens with the in-process caches
 * just expired. That is an ordinary half minute in production, where the
 * registries re-read their tables, and it is what decides whether a query
 * that a cache usually answers sits inside the transaction or not.
 *
 * Like its parent it commits, so the same cleanup rules apply. Use it from a
 * dedicated `*.race.test.ts` file, one instance per file:
 *
 * ```ts
 * describePoolScenarios(new SmallPoolDatabase(), [
 *   {
 *     operation: 'creating an item',
 *     arrange: (scope, callers) => … // one call per caller
 *   },
 * ])
 * ```
 */

import { randomUUID } from 'node:crypto'
import { AsyncLocalStorage } from 'node:async_hooks'
import { setTimeout as sleep } from 'node:timers/promises'
import { inArray } from 'drizzle-orm'
import { drizzle } from 'drizzle-orm/postgres-js'
import postgres from 'postgres'
import {
  afterAll,
  afterEach,
  beforeAll,
  describe,
  expect,
  it,
  vi,
} from 'vitest'
import { ConcurrentTestDatabase } from './concurrent-db'
import type { SeededScope } from './concurrent-db'
import type { DbInstance, TransactionClient } from '@/db'
import { db, setTestAutonomousDb, setTestDb } from '@/db'
import * as schema from '@/db/schema'
import { designs } from '@/db/schema'

/** Connections in the pool under test. */
export const POOL_SIZE = 3

/** Simultaneous callers: more than twice the connections. */
export const CALLERS = 8

/** Past every in-process cache's lifetime, the longest of which is a minute. */
const CACHE_LIFETIME_MS = 61_000

/** How often the pool's connections are looked at while callers run. */
const POLL_MS = 100

/**
 * How many consecutive looks must find nothing moved before the pool is called
 * frozen. A count of looks, not a stopwatch: on a machine too busy to run the
 * callers, the looks are late as well.
 */
const STILL_POLLS = 15

/**
 * How long an opened transaction waits for company. Enough callers for every
 * connection is what a busy half second looks like; without this, whether they
 * meet inside their transactions is up to the machine that day.
 */
const COMPANY_MS = 100

/** Give up on callers that neither finish nor freeze, before Vitest does. */
const DEADLINE_MS = 20_000

/** The handle's members that need a connection. */
const QUERY_MEMBERS = new Set<string | symbol>([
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

export interface TogetherOutcome<T> {
  /** One per call, in order. A caller cut off by a freeze is a rejection. */
  settled: Array<PromiseSettledResult<T>>
  /** Callers that had their answer before the harness stepped in. */
  finished: number
  /**
   * What the pool's connections were doing when it froze, one line each.
   * Empty when it did not.
   */
  stuckConnections: Array<string>
  /**
   * Queries that asked the pool for a connection while the flow issuing them
   * was inside a transaction, as the chain of source lines that led to each,
   * innermost first. Not proof of a freeze — nobody may be waiting for the
   * answer — but the place to look when there is one.
   */
  askedInsideTransaction: Array<string>
}

interface ConnectionRow {
  pid: number
  state: string | null
  waitEventType: string | null
  stateChange: string | null
  inTransaction: boolean
}

export class SmallPoolDatabase extends ConcurrentTestDatabase {
  private watcher: postgres.Sql | null = null
  /** Only ever grows: a cache filled "an hour from now" must still expire. */
  private clockOffsetMs = 0
  private readonly programIds = new Set<string>()

  constructor() {
    // As many as production has: arranging a scenario runs the same services,
    // and must not be what freezes.
    super(10)
  }

  override setup(): void {
    super.setup()
    this.watcher = postgres(testDatabaseUrl(), { max: 1, onnotice: () => {} })
  }

  override async teardown(): Promise<void> {
    await super.teardown()
    await this.watcher?.end()
    this.watcher = null
  }

  override trackProgram(id: string): void {
    super.trackProgram(id)
    this.programIds.add(id)
  }

  /**
   * The parent's, and the designs nobody could track: a caller cut off halfway
   * through something that starts with a design never said which one it was.
   */
  override async cleanup(): Promise<void> {
    if (this.programIds.size > 0) {
      const left = await this.db
        .select({ id: designs.id })
        .from(designs)
        .where(inArray(designs.programId, [...this.programIds]))
      for (const { id } of left) this.trackDesign(id)
    }
    await super.cleanup()
    this.programIds.clear()
  }

  /**
   * Start every call at once with `connections` connections between them, and
   * wait for all of them or for the pool to freeze.
   */
  async together<T>(
    calls: Array<() => Promise<T>>,
    connections = POOL_SIZE,
  ): Promise<TogetherOutcome<T>> {
    const applicationName = `small-pool-${randomUUID().slice(0, 8)}`
    const client = postgres(testDatabaseUrl(), {
      max: connections,
      connection: { application_name: applicationName },
      onnotice: () => {},
    })
    const askedInsideTransaction: Array<string> = []
    const pool = this.watch(
      drizzle(client, { schema }),
      connections,
      askedInsideTransaction,
    )
    const realNow = Date.now.bind(Date)
    const clock = vi
      .spyOn(Date, 'now')
      .mockImplementation(() => realNow() + this.clockOffsetMs)
    setTestDb(pool)
    setTestAutonomousDb(pool)

    try {
      let finished = 0
      const settling = Promise.allSettled(
        calls.map(async (call) => {
          try {
            return await call()
          } finally {
            finished += 1
          }
        }),
      )
      const stuckConnections = await this.waitUntilDoneOrFrozen(
        settling,
        applicationName,
        connections,
      )
      const finishedUnaided = finished
      // Closing the pool from our side, not ending its connections from the
      // server's: every query still waiting is refused, and so is everything
      // the cut-off callers try next.
      if (stuckConnections.length > 0) await client.end({ timeout: 0 })

      return {
        settled: await settling,
        finished: finishedUnaided,
        stuckConnections,
        askedInsideTransaction: [...new Set(askedInsideTransaction)],
      }
    } finally {
      setTestDb(this.db)
      setTestAutonomousDb(this.db)
      clock.mockRestore()
      await client.end({ timeout: 5 })
    }
  }

  /** Empty once every call has settled; what is stuck, if they will not. */
  private async waitUntilDoneOrFrozen(
    settling: Promise<unknown>,
    applicationName: string,
    size: number,
  ): Promise<Array<string>> {
    const pending = Symbol('pending')
    const deadline = performance.now() + DEADLINE_MS
    let previous = ''
    let still = 0
    let connections: Array<ConnectionRow> = []
    while (still < STILL_POLLS && performance.now() < deadline) {
      const first = await Promise.race([settling, sleep(POLL_MS, pending)])
      if (first !== pending) return []

      connections = await this.connectionsOf(applicationName)
      const exhausted =
        connections.length === size &&
        connections.every(
          (connection) =>
            connection.inTransaction &&
            (connection.state?.startsWith('idle in transaction') === true ||
              connection.waitEventType === 'Lock'),
        )
      const picture = JSON.stringify(connections)
      still = exhausted && picture === previous ? still + 1 : 0
      previous = picture
    }
    return connections.map((connection) =>
      connection.waitEventType === 'Lock'
        ? 'waiting for a row another one has locked'
        : (connection.state ?? 'unknown'),
    )
  }

  /** The server's own view of the pool under test. */
  private async connectionsOf(
    applicationName: string,
  ): Promise<Array<ConnectionRow>> {
    if (!this.watcher) throw new Error('Call setup() first.')
    const rows = await this.watcher<Array<ConnectionRow>>`
      select pid,
             state,
             wait_event_type as "waitEventType",
             state_change::text as "stateChange",
             xact_start is not null as "inTransaction"
        from pg_stat_activity
       where application_name = ${applicationName}
       order by pid`
    return [...rows]
  }

  /**
   * The pool handle, with every transaction starting its work beside as many
   * others as there are connections, if there are that many, and with the
   * caches just expired; and noting what is asked of it from inside one.
   *
   * It watches the handle the harness injects, so it assumes nothing about how
   * the application keeps the rule. A flow that outlives its transaction is
   * not inside it any more, so work started in a transaction and run after the
   * commit is not noted.
   */
  private watch(
    pool: DbInstance,
    connections: number,
    asked: Array<string>,
  ): DbInstance {
    const flow = new AsyncLocalStorage<{ open: boolean }>()
    let holding = 0
    let everyConnectionHeld = signal()
    return new Proxy(pool, {
      get: (target, member, receiver) => {
        if (QUERY_MEMBERS.has(member) && flow.getStore()?.open) {
          asked.push(`${String(member)} at ${applicationLines()}`)
        }
        if (member !== 'transaction') {
          return Reflect.get(target, member, receiver) as unknown
        }
        const transaction: DbInstance['transaction'] = (body, config) => {
          const store = { open: true }
          return target
            .transaction(async (tx: TransactionClient) => {
              holding += 1
              try {
                if (holding === connections) {
                  everyConnectionHeld.give()
                  everyConnectionHeld = signal()
                } else {
                  await Promise.race([
                    everyConnectionHeld.given,
                    sleep(COMPANY_MS),
                  ])
                }
                this.clockOffsetMs += CACHE_LIFETIME_MS
                return await flow.run(store, () => body(tx))
              } finally {
                holding -= 1
              }
            }, config)
            .finally(() => {
              store.open = false
            })
        }
        return transaction
      },
    })
  }
}

function testDatabaseUrl(): string {
  const url = process.env.TEST_DATABASE_URL
  if (!url) throw new Error('SmallPoolDatabase: TEST_DATABASE_URL is not set.')
  return url
}

/** The application's own lines on the current stack, innermost first. */
function applicationLines(): string {
  const limit = Error.stackTraceLimit
  Error.stackTraceLimit = 60
  const stack = new Error().stack ?? ''
  Error.stackTraceLimit = limit
  return [...stack.matchAll(/\/(cascadia-[\w-]+\/src\/[^:)]+):(\d+)/g)]
    .map((match) => `${match[1]}:${match[2]}`)
    .filter(
      (line) => !line.includes('/__tests__/') && !line.includes('/db/index.ts'),
    )
    .slice(0, 6)
    .join(' <- ')
}

/**
 * Every caller finished and none was cut off. One that was refused is
 * rethrown rather than counted, because its error says what went wrong.
 */
export function expectAllFinished<T>(outcome: TogetherOutcome<T>): Array<T> {
  const frozen = outcome.stuckConnections.length > 0
  expect({
    finished: outcome.finished,
    stuckConnections: outcome.stuckConnections,
    askedInsideTransaction: frozen ? outcome.askedInsideTransaction : [],
  }).toEqual({
    finished: outcome.settled.length,
    stuckConnections: [],
    askedInsideTransaction: [],
  })
  return outcome.settled.map((result) => {
    if (result.status === 'rejected') throw result.reason
    return result.value
  })
}

/** One operation, and what a caller of it needs. */
export interface PoolScenario {
  /** What the callers do, as the subject of a sentence. */
  operation: string
  /** Everything the callers need, and one call for each of them. */
  arrange: (
    scope: SeededScope,
    callers: number,
  ) => Promise<Array<() => Promise<unknown>>>
  /** What must be stored once all of them have finished. */
  expectStored?: (scope: SeededScope, callers: number) => Promise<void>
}

/**
 * The rule, both ways, for every operation — each in a test of its own, so
 * that one of them freezing hides nothing about the next.
 *
 * With several callers this is the harm as a customer meets it. With one, on a
 * pool of one, it is the rule itself: no luck and no timing is involved, so it
 * also finds the operation that several callers happen to survive.
 */
export function describePoolScenarios(
  pool: SmallPoolDatabase,
  scenarios: Array<PoolScenario>,
): void {
  beforeAll(() => {
    pool.setup()
  })

  afterAll(async () => {
    await pool.teardown()
  })

  afterEach(async () => {
    await pool.cleanup()
  })

  const check = async (
    { arrange, expectStored }: PoolScenario,
    callers: number,
    connections: number,
  ) => {
    const scope = await pool.seedScope('pool')
    const calls = await arrange(scope, callers)
    expectAllFinished(await pool.together(calls, connections))
    await expectStored?.(scope, callers)
  }

  describe(`${CALLERS} simultaneous callers finish on ${POOL_SIZE} connections`, () => {
    for (const scenario of scenarios) {
      it(scenario.operation, () => check(scenario, CALLERS, POOL_SIZE))
    }
  })

  describe('one caller finishes on one connection', () => {
    for (const scenario of scenarios) {
      it(scenario.operation, () => check(scenario, 1, 1))
    }
  })
}

/**
 * The freeze no single caller causes: one in a transaction waits for something
 * another caller is reading, and that caller waits for a connection. One
 * connection is enough to show it — the transaction has it, and the reader
 * starts only once it does.
 */
export async function transactionBesideReader(
  pool: SmallPoolDatabase,
  read: () => Promise<unknown>,
  write: (tx: TransactionClient) => Promise<unknown>,
): Promise<void> {
  const open = signal()
  const reading = signal()
  const outcome = await pool.together<unknown>(
    [
      () =>
        db.transaction(async (tx) => {
          open.give()
          await reading.given
          return write(tx)
        }),
      async () => {
        await open.given
        const answer = read()
        // Far enough for it to have asked, whatever it does before it asks.
        await sleep(50)
        reading.give()
        return answer
      },
    ],
    1,
  )
  expectAllFinished(outcome)
}

/** A promise, and the function that keeps it. */
export function signal(): { given: Promise<void>; give: () => void } {
  let give = () => {}
  const given = new Promise<void>((resolve) => {
    give = resolve
  })
  return { given, give }
}

/** `count` things, made one after another. */
export async function series<T>(
  count: number,
  make: (index: number) => Promise<T>,
): Promise<Array<T>> {
  const made: Array<T> = []
  for (let index = 0; index < count; index++) made.push(await make(index))
  return made
}
