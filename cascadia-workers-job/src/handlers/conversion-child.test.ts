// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Cascadia PLM LLC

/**
 * The converter child process: one outcome per run, and no survivor
 *
 * Complex-algorithm gate, with a security edge. `runConverterInChild` is the
 * boundary around a native call that can hold gigabytes for minutes: it has to
 * settle exactly once whichever of five things happens first, name which one
 * it was (the handler decides retry, failure or hand-over from that name, not
 * from text), and leave no process behind. It also decides what the child may
 * see of the worker's environment, which holds every credential the worker
 * has.
 *
 * Real child processes on purpose. Each case forks a small stand-in script
 * that behaves the way the converter can — replies, refuses, dies, hangs — so
 * what is exercised is the actual fork, IPC, deadline and SIGKILL, on the
 * platform the suite runs on. Only the memory ceiling needs Linux: resident
 * size is read from procfs.
 *
 * Run: npx vitest run cascadia-workers-job/src/handlers/conversion-child.test.ts
 */

import fs from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'
import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest'
import { ConversionChildError, runConverterInChild } from './conversion-child'
import type {
  ConversionChildFailure,
  ConversionChildJob,
} from './conversion-child'

const MB = 1024 * 1024

/**
 * Stand-ins for `occt/occt-convert-child.js`, CommonJS like it. Each reads the
 * job from `CASCADIA_OCCT_JOB` the way the real one does. The ones that stay
 * alive first write their pid where the "GLB" would go, so a test can check
 * the process is really gone afterwards.
 */
const CHILD_SCRIPTS = {
  // Converts: writes its output, replies once, exits when the reply is flushed.
  'succeeds.cjs': `
    const fs = require('node:fs')
    const job = JSON.parse(process.env.CASCADIA_OCCT_JOB)
    fs.writeFileSync(job.glbPath, JSON.stringify(Object.keys(process.env)))
    process.send(
      { ok: true, withThumbnail: true, withStl: false, glbBytes: 12,
        timings: { loadMs: 1, readMs: 2, convertMs: 3, totalMs: 6 } },
      () => process.exit(0),
    )
  `,
  // The converter ran and said no.
  'refuses.cjs': `
    process.send(
      { ok: false, error: 'no shapes in file', stack: 'stand-in stack' },
      () => process.exit(1),
    )
  `,
  // A wasm abort: gone without a reply, with something on stderr.
  'dies.cjs': `
    process.stderr.write('stand-in abort: memory access out of bounds')
    process.exit(134)
  `,
  // A wedged native call.
  'hangs.cjs': `
    const fs = require('node:fs')
    const job = JSON.parse(process.env.CASCADIA_OCCT_JOB)
    fs.writeFileSync(job.glbPath, String(process.pid))
    setInterval(() => {}, 1000)
  `,
  // A conversion that outgrows its ceiling.
  'grows.cjs': `
    const fs = require('node:fs')
    const job = JSON.parse(process.env.CASCADIA_OCCT_JOB)
    fs.writeFileSync(job.glbPath, String(process.pid))
    const held = Buffer.alloc(400 * 1024 * 1024, 1)
    setInterval(() => held.length, 1000)
  `,
} as const

type ChildScript = keyof typeof CHILD_SCRIPTS

let workDir: string
const controllers: Array<AbortController> = []

beforeAll(async () => {
  workDir = await fs.mkdtemp(path.join(os.tmpdir(), 'cascadia-child-test-'))
  await Promise.all(
    Object.entries(CHILD_SCRIPTS).map(([name, source]) =>
      fs.writeFile(path.join(workDir, name), source),
    ),
  )
})

afterEach(() => {
  // Whatever a failed assertion left running dies with its test.
  for (const controller of controllers.splice(0)) controller.abort()
})

afterAll(async () => {
  await fs.rm(workDir, { recursive: true, force: true })
})

function jobFor(outputName: string): ConversionChildJob {
  return {
    converterDir: workDir,
    operation: 'step',
    inputPath: path.join(workDir, 'input.step'),
    glbPath: path.join(workDir, outputName),
    thumbnailPath: null,
    stlPath: null,
    binaryStl: true,
    thumbnailWidth: 512,
    thumbnailHeight: 512,
    deflectionMm: 0.5,
  }
}

function run(
  script: ChildScript,
  outputName: string,
  limits: { timeoutMs?: number; maxRssBytes?: number } = {},
) {
  const controller = new AbortController()
  controllers.push(controller)
  const outcome = runConverterInChild({
    childScript: path.join(workDir, script),
    job: jobFor(outputName),
    signal: controller.signal,
    timeoutMs: limits.timeoutMs ?? 30_000,
    maxRssBytes: limits.maxRssBytes ?? 4096 * MB,
  })
  return { controller, outcome }
}

/** The failure a run ended with; fails the test if it did not fail. */
async function failureOf(
  outcome: Promise<unknown>,
): Promise<ConversionChildError> {
  const error: unknown = await outcome.then(
    () => new Error('the converter run was expected to fail'),
    (reason: unknown) => reason,
  )
  expect(error).toBeInstanceOf(ConversionChildError)
  return error as ConversionChildError
}

function isRunning(pid: number): boolean {
  try {
    process.kill(pid, 0)
    return true
  } catch {
    return false
  }
}

/** The pid a long-lived stand-in wrote, once it has started. */
async function pidWrittenTo(outputName: string): Promise<number> {
  const file = path.join(workDir, outputName)
  await expect
    .poll(() => fs.readFile(file, 'utf8').catch(() => ''), { timeout: 10_000 })
    .toMatch(/^\d+$/)
  return Number(await fs.readFile(file, 'utf8'))
}

async function expectGone(pid: number): Promise<void> {
  await expect.poll(() => isRunning(pid), { timeout: 10_000 }).toBe(false)
}

describe('runConverterInChild', () => {
  it('resolves with the reply of a child that answers and exits at once', async () => {
    const { outcome } = run('succeeds.cjs', 'succeeds.out')

    // Reply and exit arrive together here. Reading the exit first would
    // report a finished conversion as a crash.
    const result = await outcome
    expect(result.withThumbnail).toBe(true)
    expect(result.withStl).toBe(false)
    expect(result.glbBytes).toBe(12)
    expect(result.timings?.totalMs).toBe(6)
  })

  it("gives the child the job and none of the worker's credentials", async () => {
    const secrets = {
      DATABASE_URL: 'postgresql://stand-in',
      RABBITMQ_URL: 'amqp://stand-in',
      S3_SECRET_ACCESS_KEY: 'stand-in',
      ENCRYPTION_KEY: 'stand-in',
    }
    const previous = new Map(
      Object.keys(secrets).map((name) => [name, process.env[name]]),
    )
    Object.assign(process.env, secrets)
    try {
      await run('succeeds.cjs', 'environment.out').outcome
    } finally {
      for (const [name, value] of previous) {
        if (value === undefined) delete process.env[name]
        else process.env[name] = value
      }
    }

    const seen = JSON.parse(
      await fs.readFile(path.join(workDir, 'environment.out'), 'utf8'),
    ) as Array<string>
    expect(seen).toContain('CASCADIA_OCCT_JOB')
    for (const name of Object.keys(secrets)) expect(seen).not.toContain(name)
  })

  it('reports a converter refusal as the converter saying no, with its stack', async () => {
    const error = await failureOf(run('refuses.cjs', 'refuses.out').outcome)

    expect(error.kind).toBe<ConversionChildFailure>('converter')
    expect(error.detail).toBe('stand-in stack')
  })

  it('reports a child that exits without replying as a crash, with its stderr', async () => {
    const error = await failureOf(run('dies.cjs', 'dies.out').outcome)

    expect(error.kind).toBe<ConversionChildFailure>('crashed')
    expect(error.detail).toContain('memory access out of bounds')
  })

  it('reports a script that cannot be started as a crash', async () => {
    const controller = new AbortController()
    controllers.push(controller)
    const error = await failureOf(
      runConverterInChild({
        childScript: path.join(workDir, 'not-installed.cjs'),
        job: jobFor('not-installed.out'),
        signal: controller.signal,
        timeoutMs: 30_000,
        maxRssBytes: 4096 * MB,
      }),
    )

    expect(error.kind).toBe<ConversionChildFailure>('crashed')
  })

  it('kills a child that outlives its deadline', async () => {
    const { outcome } = run('hangs.cjs', 'deadline.out', { timeoutMs: 3_000 })
    const pid = await pidWrittenTo('deadline.out')

    const error = await failureOf(outcome)

    expect(error.kind).toBe<ConversionChildFailure>('timeout')
    await expectGone(pid)
  }, 30_000)

  it('kills the child when the job is cancelled, and does not call that a failure of the file', async () => {
    const { controller, outcome } = run('hangs.cjs', 'cancelled.out')
    const pid = await pidWrittenTo('cancelled.out')

    controller.abort()
    const error = await failureOf(outcome)

    expect(error.kind).toBe<ConversionChildFailure>('cancelled')
    await expectGone(pid)
  }, 30_000)

  it('does not run a conversion for a job already cancelled', async () => {
    const controller = new AbortController()
    controller.abort()
    const error = await failureOf(
      runConverterInChild({
        childScript: path.join(workDir, 'succeeds.cjs'),
        job: jobFor('never-started.out'),
        signal: controller.signal,
        timeoutMs: 30_000,
        maxRssBytes: 4096 * MB,
      }),
    )

    expect(error.kind).toBe<ConversionChildFailure>('cancelled')
  })

  it.runIf(process.platform === 'linux')(
    'kills a child that grows past its memory ceiling',
    async () => {
      const { outcome } = run('grows.cjs', 'memory.out', {
        maxRssBytes: 150 * MB,
      })
      const pid = await pidWrittenTo('memory.out')

      const error = await failureOf(outcome)

      expect(error.kind).toBe<ConversionChildFailure>('memory')
      await expectGone(pid)
    },
    30_000,
  )
})
