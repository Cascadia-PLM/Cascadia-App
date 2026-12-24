// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Cascadia PLM LLC

/**
 * The database module as a process has it: its pool, its limits, its guard
 *
 * Every question here is put to a process of its own (`db-process.ts`),
 * because the answer depends on the environment the module was imported in —
 * and because one of the answers may be that the process is gone.
 *
 * Data-integrity gate: a pool that is smaller than configured, and a frozen
 * transaction nothing ends, are both an application that has stopped.
 *
 * Run: npx vitest run cascadia-api/src/db/database-process.race.test.ts
 */

import { execFile } from 'node:child_process'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { afterEach, describe, expect, it } from 'vitest'
import type { Cut, CuttingProxy } from '@/__tests__/helpers/cutting-proxy'
import { cuttingProxy } from '@/__tests__/helpers/cutting-proxy'

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '../../..')
const DB_PROCESS = join(
  ROOT,
  'cascadia-api/src/__tests__/fixtures/db-process.ts',
)

interface ProcessResult {
  exitCode: number | string | null
  /** Undefined when the process ended without one. */
  answer: unknown
  /** What it logged, one entry per line that is a log record. */
  log: Array<{ level: number }>
  stderr: string
}

/** The pool, as this process's own test pool: same server, same database. */
function databaseUrl(parameters: Record<string, string> = {}): string {
  const url = new URL(process.env.TEST_DATABASE_URL ?? '')
  for (const [name, value] of Object.entries(parameters)) {
    url.searchParams.set(name, value)
  }
  return url.toString()
}

function ask(
  question: string,
  environment: Record<string, string> = {},
): Promise<ProcessResult> {
  return new Promise((resolve) => {
    execFile(
      process.execPath,
      ['--import', 'tsx', DB_PROCESS, question],
      {
        cwd: ROOT,
        timeout: 25_000,
        env: {
          PATH: process.env.PATH,
          // A developer's own .env must not answer for the application.
          DOTENV_CONFIG_PATH: 'no-such-file',
          DOTENV_CONFIG_QUIET: 'true',
          NODE_ENV: 'test',
          LOG_DESTINATION: 'stderr',
          DATABASE_URL: databaseUrl(),
          DATABASE_SSL: 'disable',
          ...environment,
        },
      },
      (error, stdout, stderr) => {
        const answered = stdout
          .split('\n')
          .find((line) => line.startsWith('{"question"'))
        resolve({
          exitCode: error ? (error.code ?? null) : 0,
          answer: answered
            ? (JSON.parse(answered) as { answer?: unknown }).answer
            : undefined,
          log: stderr
            .split('\n')
            .filter((line) => line.startsWith('{"level"'))
            .map((line) => JSON.parse(line) as { level: number }),
          stderr,
        })
      },
    )
  })
}

/** Pino's number for an error; a fatal one is higher. */
const ERROR_LEVEL = 50

describe('the size of the pool', () => {
  it('is ten when nothing says otherwise', async () => {
    expect(await ask('connections')).toMatchObject({ exitCode: 0, answer: 10 })
  })

  it('is ten when a template passes the setting through unset', async () => {
    expect(await ask('connections', { DATABASE_POOL_MAX: '' })).toMatchObject({
      exitCode: 0,
      answer: 10,
    })
  })

  it.each([4, 16])('is DATABASE_POOL_MAX when that is %i', async (size) => {
    expect(
      await ask('connections', { DATABASE_POOL_MAX: String(size) }),
    ).toMatchObject({ exitCode: 0, answer: size })
  })

  it('is what ?max= in the URL says, when the setting is absent', async () => {
    expect(
      await ask('connections', { DATABASE_URL: databaseUrl({ max: '4' }) }),
    ).toMatchObject({ exitCode: 0, answer: 4 })
  })

  // Which of the two a value that is no size gets — a refusal to start, or the
  // default — is the setting's own business. A pool nobody asked for is not.
  describe('is never guessed from a value that is not a size', () => {
    const refusedOrTen = ({ exitCode, answer }: ProcessResult) =>
      answer === undefined ? exitCode !== 0 : answer === 10

    it.each(['ten', '0', '-3', '2.5'])(
      'DATABASE_POOL_MAX=%s',
      async (value) => {
        const result = await ask('connections', { DATABASE_POOL_MAX: value })
        expect(result).toSatisfy(refusedOrTen)
      },
    )

    it.each(['ten', '0', '-3', '2.5'])('?max=%s', async (value) => {
      const result = await ask('connections', {
        DATABASE_URL: databaseUrl({ max: value }),
      })
      expect(result).toSatisfy(refusedOrTen)
    })
  })
})

describe('a transaction the server ends for sitting idle', () => {
  // PgBouncer in transaction mode refuses a connection that opens with a
  // parameter it does not know.
  it('has its limit from the transaction, not from the connection', async () => {
    const { exitCode, answer } = await ask('idleLimitSource')
    expect(exitCode).toBe(0)
    expect(answer).not.toBe('client')
  })

  it('fails for its caller, and the process and its pool go on', async () => {
    const result = await ask('idleTransactions')

    // The error first: without an answer it is the only thing that says why.
    expect(result.answer === undefined ? result.stderr : '').toBe('')
    expect(result).toMatchObject({
      exitCode: 0,
      answer: { refused: 12, servedAfterwards: 24 },
    })
  })
})

describe('a connection the server closes inside a transaction', () => {
  it('fails what the transaction’s own code is waiting for', async () => {
    expect(await ask('lostInSavepoint')).toMatchObject({
      exitCode: 0,
      answer: 'failed',
    })
  })
})

describe('a connection the server closes while it is being opened', () => {
  let proxy: CuttingProxy | undefined

  afterEach(async () => {
    await proxy?.close()
  })

  async function openThrough(cuts: Array<Cut>): Promise<ProcessResult> {
    proxy = await cuttingProxy(databaseUrl(), cuts)
    return ask('lostWhileOpening', {
      DATABASE_URL: proxy.url,
      DATABASE_POOL_MAX: '2',
    })
  }

  it.each(['shutdown', 'crash'] as const)(
    'costs its caller an error at most, in a %s',
    async (as) => {
      const result = await openThrough(
        [1, 2, 3, 4, 5].map((atQuestion) => ({ atQuestion, as })),
      )

      expect(result.answer === undefined ? result.stderr : '').toBe('')
      expect(result.exitCode).toBe(0)
    },
  )

  it('is opened again within seconds of the server being back', async () => {
    const { answer } = await openThrough(
      Array.from({ length: 8 }, () => ({
        atQuestion: 1,
        as: 'crash' as const,
      })),
    )

    // Four connections in a row on each of two, a second apart at the longest.
    // By the driver's own rule the last of them alone is ten or more.
    const { longestWaitMs } = answer as { longestWaitMs: number }
    expect(longestWaitMs).toBeLessThan(8_000)
  })

  it.each(['forgottenError', 'forgottenQuery'])(
    'and any other error nobody handles still ends the process: %s',
    async (question) => {
      const { exitCode, answer } = await ask(question)
      expect(answer).toBeUndefined()
      expect(exitCode).toBe(1)
    },
  )
})

describe('a query that forgot its transaction, in production', () => {
  it('is answered all the same, and reported once for each place', async () => {
    const result = await ask('missedCases', { NODE_ENV: 'production' })

    expect(result).toMatchObject({ exitCode: 0, answer: [1, 1, 1, 1, 1, 1] })
    expect(result.log.filter((line) => line.level >= ERROR_LEVEL)).toHaveLength(
      2,
    )
  })
})
