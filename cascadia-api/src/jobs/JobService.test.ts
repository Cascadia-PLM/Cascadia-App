// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Cascadia PLM LLC

/**
 * Job claim and retry-parking invariants
 *
 * Data-integrity gate. RabbitMQ promises at-least-once delivery, so the same
 * job message can arrive twice — after a connection drop, or when the retry
 * sweep re-publishes a job a worker already took. Execution used to start
 * with a read ("is it cancelled?") followed by a blind status write, so both
 * deliveries ran the job. `claimJob` is the fix: one atomic UPDATE that only
 * a claimable row satisfies, making the second delivery's claim come back
 * empty.
 *
 * The claim also settles what `attempts` means: an execution that starts is
 * an attempt, counted at claim time — the semantics the Python workers had
 * all along, while the TS side counted at failure time. `markFailed` now
 * only compares, so these tests pin the whole ledger: a job that fails to
 * the end reports exactly maxAttempts executions, not double.
 *
 * The last block covers the window the claim opened up: `submit` and `retry`
 * publish first and flip the row to 'queued' second, so a worker can claim
 * (or an operator cancel) the job in between. Those flips are guarded to the
 * status they expect, and these tests race them on purpose.
 *
 * `releaseClaimedJob` is the one way an execution ends without an outcome: a
 * handler found the work was not its to run right now and gave the claim
 * back. Its tests pin what makes that different from a failure — the attempt
 * comes back, and a re-typed row is delivered to its new consumer and never
 * to the one that released it.
 *
 * A job type that runs one execution at a time keeps its jobs in order with
 * `findWaitingAhead` and `deliverOldestWaiting`. The last block pins who is in
 * that line: every job that is ready to run, oldest first — and nobody else,
 * because a job that holds a place it cannot use stalls everything behind it.
 *
 * Run: npx vitest run cascadia-api/src/jobs/JobService.test.ts
 */

import {
  afterAll,
  afterEach,
  beforeAll,
  beforeEach,
  describe,
  expect,
  it,
  vi,
} from 'vitest'
import { eq } from 'drizzle-orm'
import { z } from 'zod'
import type { MockInstance } from 'vitest'
import type { TestUser } from '@/__tests__/fixtures/users'
import type { JobStatus } from '@/db/schema/jobs'
import { TestDatabase } from '@/__tests__/helpers/db'
import { insertTestUser } from '@/__tests__/fixtures/users'
import { JobService } from '@/jobs/JobService'
import { JobTypeRegistry } from '@/jobs/registry'
import { RabbitMQClient } from '@/jobs/rabbitmq/client'
import { NotFoundError, ValidationError } from '@/errors'
import { jobs } from '@/db/schema/jobs'
import { takeFirst } from '@/db/take-first'

const TEST_TYPE = 'test.jobs.claim-invariants'
/** A second consumer's type, for a job that is handed from one to the other. */
const HANDOVER_TYPE = 'test.jobs.claim-invariants.handover'
const HANDOVER_ROUTING_KEY = 'jobs.test.claim-handover'
const MAX_ATTEMPTS = 3
const RETRY_DELAYS = [30000, 60000, 120000]

describe('JobService — claim and retry invariants', () => {
  const testDb = new TestDatabase()
  let user: TestUser

  beforeAll(async () => {
    await testDb.setup()
    JobTypeRegistry.register({
      type: TEST_TYPE,
      label: 'Claim invariant fixture',
      routingKey: 'jobs.test.claim',
      payloadSchema: z.object({}),
      resultSchema: z.object({}),
      timeout: 1000,
      maxAttempts: MAX_ATTEMPTS,
      retryDelays: RETRY_DELAYS,
      priority: 'normal',
    })
    JobTypeRegistry.register({
      type: HANDOVER_TYPE,
      label: 'Claim invariant fixture (handed over)',
      routingKey: HANDOVER_ROUTING_KEY,
      payloadSchema: z.object({}),
      resultSchema: z.object({}),
      timeout: 1000,
      maxAttempts: MAX_ATTEMPTS,
      retryDelays: RETRY_DELAYS,
      priority: 'normal',
    })
  })

  afterAll(async () => {
    await testDb.teardown()
  })

  beforeEach(async () => {
    await testDb.beginTransaction()
    user = await insertTestUser(testDb.db)
  })

  afterEach(async () => {
    await testDb.rollback()
  })

  /**
   * `retryDelays` defaults to null — the legacy shape of a row submitted
   * before the column existed, so the existing backoff tests keep exercising
   * the config fallback. Pass a schedule to write the snapshot a real
   * `JobService.submit` would.
   */
  async function insertJob(
    status: JobStatus,
    attempts = 0,
    retryDelays: Array<number> | null = null,
  ) {
    return takeFirst(
      await testDb.db
        .insert(jobs)
        .values({
          type: TEST_TYPE,
          status,
          payload: {},
          createdBy: user.id,
          maxAttempts: MAX_ATTEMPTS,
          attempts,
          retryDelays,
        })
        .returning(),
    )
  }

  async function rowFor(jobId: string) {
    const row = await JobService.get(jobId)
    if (!row) throw new Error(`job ${jobId} vanished`)
    return row
  }

  describe('claimJob', () => {
    it('claims a queued job: running, attempts counted exactly once', async () => {
      const job = await insertJob('queued')

      const claimed = await JobService.claimJob(job.id)

      expect(claimed).not.toBeNull()
      expect(claimed!.status).toBe('running')
      expect(claimed!.attempts).toBe(1)
      expect(claimed!.startedAt).not.toBeNull()

      const row = await rowFor(job.id)
      expect(row.status).toBe('running')
      expect(row.attempts).toBe(1)
    })

    it('claims a pending job (the retry-parked shape)', async () => {
      const job = await insertJob('pending', 1)

      const claimed = await JobService.claimJob(job.id)

      expect(claimed).not.toBeNull()
      expect(claimed!.attempts).toBe(2)
    })

    it('refuses the second claim for the same job', async () => {
      const job = await insertJob('queued')

      const first = await JobService.claimJob(job.id)
      const second = await JobService.claimJob(job.id)

      expect(first).not.toBeNull()
      expect(second).toBeNull()

      // The refused duplicate changed nothing.
      const row = await rowFor(job.id)
      expect(row.status).toBe('running')
      expect(row.attempts).toBe(1)
    })

    it.each(['cancelled', 'completed', 'failed'] as const)(
      'refuses to claim a %s job',
      async (status) => {
        const job = await insertJob(status)

        expect(await JobService.claimJob(job.id)).toBeNull()

        const row = await rowFor(job.id)
        expect(row.status).toBe(status)
        expect(row.attempts).toBe(0)
      },
    )

    it('returns null for a job that does not exist', async () => {
      expect(
        await JobService.claimJob('00000000-0000-0000-0000-000000000000'),
      ).toBeNull()
    })
  })

  describe('markFailed after a claim', () => {
    it('parks for retry without touching attempts, with the first backoff delay', async () => {
      const job = await insertJob('queued')
      await JobService.claimJob(job.id)

      const before = Date.now()
      await JobService.markFailed(job.id, 'boom')

      const row = await rowFor(job.id)
      expect(row.status).toBe('pending')
      expect(row.attempts).toBe(1) // counted at claim, not re-counted here
      expect(row.error).toBe('boom')
      expect(row.nextRetryAt).not.toBeNull()
      const delay = row.nextRetryAt!.getTime() - before
      expect(delay).toBeGreaterThan(RETRY_DELAYS[0]! - 5000)
      expect(delay).toBeLessThan(RETRY_DELAYS[0]! + 5000)
    })

    it('walks the backoff schedule as attempts accumulate', async () => {
      const job = await insertJob('queued')

      await JobService.claimJob(job.id)
      await JobService.markFailed(job.id, 'first')

      await JobService.claimJob(job.id)
      const before = Date.now()
      await JobService.markFailed(job.id, 'second')

      const row = await rowFor(job.id)
      expect(row.status).toBe('pending')
      expect(row.attempts).toBe(2)
      const delay = row.nextRetryAt!.getTime() - before
      expect(delay).toBeGreaterThan(RETRY_DELAYS[1]! - 5000)
      expect(delay).toBeLessThan(RETRY_DELAYS[1]! + 5000)
    })

    it('fails terminally at the last allowed attempt', async () => {
      const job = await insertJob('queued', MAX_ATTEMPTS - 1)
      await JobService.claimJob(job.id) // attempts -> MAX_ATTEMPTS

      await JobService.markFailed(job.id, 'final straw')

      const row = await rowFor(job.id)
      expect(row.status).toBe('failed')
      expect(row.attempts).toBe(MAX_ATTEMPTS)
      expect(row.completedAt).not.toBeNull()
    })

    it('parks on the schedule carried by the row, not the registry (JOBS2-10)', async () => {
      // The row's snapshot is deliberately nothing like the registered
      // config's 30s first delay. Whichever the Python workers and this
      // implementation read, they must read the same one — and that is the
      // row, so a per-type schedule governs Python-executed types too.
      const ROW_DELAY_MS = 7000
      const job = await insertJob('queued', 0, [ROW_DELAY_MS])
      await JobService.claimJob(job.id)

      const before = Date.now()
      await JobService.markFailed(job.id, 'boom')

      const row = await rowFor(job.id)
      expect(row.status).toBe('pending')
      const delay = row.nextRetryAt!.getTime() - before
      expect(delay).toBeGreaterThan(ROW_DELAY_MS - 5000)
      expect(delay).toBeLessThan(ROW_DELAY_MS + 5000)
      // Well clear of the registry's schedule, so this cannot pass by luck.
      expect(delay).toBeLessThan(RETRY_DELAYS[0]! - 5000)
    })

    it('a pre-migration row with no schedule falls back to the config', async () => {
      const job = await insertJob('queued', 0, null)
      await JobService.claimJob(job.id)

      const before = Date.now()
      await JobService.markFailed(job.id, 'boom')

      const row = await rowFor(job.id)
      expect(row.status).toBe('pending')
      const delay = row.nextRetryAt!.getTime() - before
      expect(delay).toBeGreaterThan(RETRY_DELAYS[0]! - 5000)
      expect(delay).toBeLessThan(RETRY_DELAYS[0]! + 5000)
    })

    it('an empty carried schedule falls back rather than indexing nothing', async () => {
      // A type may declare `retryDelays: []`. Empty
      // must behave exactly like absent in both executors.
      const job = await insertJob('queued', 0, [])
      await JobService.claimJob(job.id)

      const before = Date.now()
      await JobService.markFailed(job.id, 'boom')

      const row = await rowFor(job.id)
      expect(row.status).toBe('pending')
      const delay = row.nextRetryAt!.getTime() - before
      expect(delay).toBeGreaterThan(RETRY_DELAYS[0]! - 5000)
      expect(delay).toBeLessThan(RETRY_DELAYS[0]! + 5000)
    })

    it('a job that fails every attempt reports exactly maxAttempts, not double', async () => {
      const job = await insertJob('queued')

      let executions = 0
      // Drive the full lifecycle the worker + sweep would: claim, fail,
      // until the claim refuses. The loop bound proves termination.
      for (let i = 0; i < MAX_ATTEMPTS * 2; i++) {
        const claimed = await JobService.claimJob(job.id)
        if (!claimed) break
        executions++
        await JobService.markFailed(job.id, `failure ${executions}`)
      }

      const row = await rowFor(job.id)
      expect(executions).toBe(MAX_ATTEMPTS)
      expect(row.status).toBe('failed')
      expect(row.attempts).toBe(MAX_ATTEMPTS)
    })
  })

  describe('cross-process cancel and terminal-state immutability (JOBS-6)', () => {
    it('cancels a running job; late completion and failure marks change nothing', async () => {
      const job = await insertJob('queued')
      await JobService.claimJob(job.id)

      await JobService.cancel(job.id)
      let row = await rowFor(job.id)
      expect(row.status).toBe('cancelled')
      expect(row.completedAt).not.toBeNull()
      const settledAt = row.completedAt

      // The worker whose handler is still unwinding eventually reports —
      // the terminal state must win both races.
      await JobService.markCompleted(job.id, { late: true })
      row = await rowFor(job.id)
      expect(row.status).toBe('cancelled')
      expect(row.result).toBeNull()

      await JobService.markFailed(job.id, 'late failure')
      row = await rowFor(job.id)
      expect(row.status).toBe('cancelled')
      expect(row.error).toBeNull()
      expect(row.nextRetryAt).toBeNull()
      expect(row.completedAt).toEqual(settledAt)
    })

    it('still refuses to cancel a settled job', async () => {
      const job = await insertJob('completed')
      await expect(JobService.cancel(job.id)).rejects.toThrow(ValidationError)
    })

    it('updateProgress writes to a running row and reports its status; a cancelled row stays untouched', async () => {
      const job = await insertJob('queued')
      await JobService.claimJob(job.id)

      expect(await JobService.updateProgress(job.id, 40, 'homing')).toBe(
        'running',
      )
      let row = await rowFor(job.id)
      expect(row.progress).toBe(40)

      await JobService.cancel(job.id)

      expect(await JobService.updateProgress(job.id, 90, 'late write')).toBe(
        'cancelled',
      )
      row = await rowFor(job.id)
      expect(row.progress).toBe(40)
      expect(row.progressMessage).toBe('homing')
    })
  })

  describe('publish-window races (JOBS2-3)', () => {
    let publishSpy: MockInstance<typeof RabbitMQClient.publish>
    let connectSpy: MockInstance<typeof RabbitMQClient.connect>

    beforeEach(() => {
      // `submit` connects before it writes the row, and no broker runs in CI.
      connectSpy = vi
        .spyOn(RabbitMQClient, 'connect')
        .mockResolvedValue(undefined)
      publishSpy = vi
        .spyOn(RabbitMQClient, 'publish')
        .mockResolvedValue(undefined)
    })

    afterEach(() => {
      vi.restoreAllMocks()
    })

    /**
     * The other side of the race, run from inside the publish call: the
     * message is live the moment `publish` returns, so a worker claiming it
     * — or an operator cancelling — genuinely can land before the flip to
     * 'queued' that follows.
     */
    function duringPublish(act: (jobId: string) => Promise<unknown>) {
      publishSpy.mockImplementation(async (_routingKey, message) => {
        await act(message.jobId)
      })
    }

    it('submit queues the job and reports it when nothing races the publish', async () => {
      const submitted = await JobService.submit(TEST_TYPE, {}, user.id)

      expect(submitted.status).toBe('queued')
      expect(submitted.queuedAt).not.toBeNull()
      expect((await rowFor(submitted.id)).status).toBe('queued')
    })

    it('submit never demotes a job a worker claimed inside the publish window', async () => {
      duringPublish((jobId) => JobService.claimJob(jobId))

      const submitted = await JobService.submit(TEST_TYPE, {}, user.id)

      // The claim owns the execution; a flip back to 'queued' would strand
      // it with its message already consumed.
      const row = await rowFor(submitted.id)
      expect(row.status).toBe('running')
      expect(row.attempts).toBe(1)
      expect(row.queuedAt).toBeNull()
      // And the caller is told what is true, not the 'queued' this used to
      // fabricate.
      expect(submitted.status).toBe('running')
    })

    it('submit never resurrects a job cancelled inside the publish window', async () => {
      duringPublish((jobId) => JobService.cancel(jobId))

      const submitted = await JobService.submit(TEST_TYPE, {}, user.id)

      expect(submitted.status).toBe('cancelled')
      const row = await rowFor(submitted.id)
      expect(row.status).toBe('cancelled')
      expect(row.completedAt).not.toBeNull()
    })

    it('writes no row when the broker cannot be reached', async () => {
      const refused = new Error('connect ECONNREFUSED 127.0.0.1:5672')
      connectSpy.mockRejectedValue(refused)

      // The connection error reaches the caller unwrapped, as a publish
      // failure's does.
      await expect(JobService.submit(TEST_TYPE, {}, user.id)).rejects.toBe(
        refused,
      )

      // Nothing was queued, so no row claims anything was: a caller retrying
      // through an outage must not leave a failed job behind per attempt.
      const rows = await testDb.db
        .select()
        .from(jobs)
        .where(eq(jobs.type, TEST_TYPE))
      expect(rows).toHaveLength(0)
    })

    it('marks the job failed when the publish fails and nothing raced it', async () => {
      const brokerDown = new Error('broker unreachable')
      let submittedId = ''
      publishSpy.mockImplementation((_routingKey, message) => {
        submittedId = message.jobId
        return Promise.reject(brokerDown)
      })

      // The original error reaches the caller unwrapped.
      await expect(JobService.submit(TEST_TYPE, {}, user.id)).rejects.toBe(
        brokerDown,
      )

      const row = await rowFor(submittedId)
      expect(row.status).toBe('failed')
      expect(row.error).not.toBeNull()
    })

    it('a failed publish does not overwrite a cancel that beat it, since the broker may have the message anyway', async () => {
      const brokerDown = new Error('broker unreachable')
      let submittedId = ''
      publishSpy.mockImplementation(async (_routingKey, message) => {
        submittedId = message.jobId
        await JobService.cancel(message.jobId)
        throw brokerDown
      })

      await expect(JobService.submit(TEST_TYPE, {}, user.id)).rejects.toBe(
        brokerDown,
      )

      const row = await rowFor(submittedId)
      expect(row.status).toBe('cancelled')
      expect(row.error).toBeNull()
    })

    it('retry never demotes a job a worker claimed inside the publish window', async () => {
      const job = await insertJob('failed', MAX_ATTEMPTS)
      duringPublish((jobId) => JobService.claimJob(jobId))

      const retried = await JobService.retry(job.id, user.id)

      const row = await rowFor(job.id)
      expect(row.status).toBe('running')
      // The reset zeroed the ledger, then the claim counted its own attempt.
      expect(row.attempts).toBe(1)
      expect(retried.status).toBe('running')
    })

    it('retry resets a failed job exactly once when two operators race it', async () => {
      const job = await insertJob('failed', MAX_ATTEMPTS)

      const outcomes = await Promise.allSettled([
        JobService.retry(job.id, user.id),
        JobService.retry(job.id, user.id),
      ])

      // Whichever loses — at its pre-check or at the guarded reset — is
      // refused rather than resetting the job a second time.
      const reasons = outcomes.flatMap((outcome) =>
        outcome.status === 'rejected' ? [outcome.reason as unknown] : [],
      )
      expect(reasons).toHaveLength(1)
      expect(reasons[0]).toBeInstanceOf(ValidationError)

      expect(publishSpy).toHaveBeenCalledTimes(1)
      const row = await rowFor(job.id)
      expect(row.status).toBe('queued')
      expect(row.attempts).toBe(0)
    })
  })

  describe('releaseClaimedJob', () => {
    let publishSpy: MockInstance<typeof RabbitMQClient.publish>

    beforeEach(() => {
      publishSpy = vi
        .spyOn(RabbitMQClient, 'publish')
        .mockResolvedValue(undefined)
    })

    afterEach(() => {
      vi.restoreAllMocks()
    })

    it('parks the job for a later delivery and gives the attempt back', async () => {
      const job = await insertJob('queued')
      await JobService.claimJob(job.id)

      const before = Date.now()
      await JobService.releaseClaimedJob(job.id, {
        delayMs: 15_000,
        message: 'Waiting for its turn',
      })

      const row = await rowFor(job.id)
      expect(row.status).toBe('pending')
      expect(row.attempts).toBe(0)
      expect(row.startedAt).toBeNull()
      expect(row.error).toBeNull()
      expect(row.progressMessage).toBe('Waiting for its turn')
      // Not due yet, so nothing is published now and the sweep leaves it.
      expect(row.nextRetryAt?.getTime()).toBeGreaterThanOrEqual(before + 15_000)
      expect(publishSpy).not.toHaveBeenCalled()
      const due = await JobService.getJobsForRetry()
      expect(due.map((candidate) => candidate.id)).not.toContain(job.id)
    })

    it('a job released any number of times still has every attempt left', async () => {
      const job = await insertJob('queued')

      // More releases than the type allows attempts: waiting is not failing.
      for (let turn = 0; turn < MAX_ATTEMPTS + 2; turn++) {
        expect(await JobService.claimJob(job.id)).not.toBeNull()
        await JobService.releaseClaimedJob(job.id, { delayMs: 15_000 })
      }
      expect((await rowFor(job.id)).attempts).toBe(0)

      // The execution that finally runs is attempt one, and a failure there
      // parks for a retry instead of ending the job.
      const claimed = await JobService.claimJob(job.id)
      expect(claimed?.attempts).toBe(1)
      await JobService.markFailed(job.id, 'first real failure')
      expect((await rowFor(job.id)).status).toBe('pending')
    })

    it('re-types a handed-over job and publishes it to the new consumer only', async () => {
      const job = await insertJob('queued')
      await JobService.claimJob(job.id)

      const released = await JobService.releaseClaimedJob(job.id, {
        delayMs: 0,
        asType: HANDOVER_TYPE,
      })

      expect(released.asType).toBe(HANDOVER_TYPE)
      const row = await rowFor(job.id)
      expect(row.type).toBe(HANDOVER_TYPE)
      expect(row.status).toBe('queued')
      expect(row.attempts).toBe(0)
      expect(publishSpy).toHaveBeenCalledTimes(1)
      expect(publishSpy).toHaveBeenCalledWith(
        HANDOVER_ROUTING_KEY,
        expect.objectContaining({ jobId: job.id, type: HANDOVER_TYPE }),
      )

      // The type is on the row, so a retry the new consumer parks follows it
      // too: nothing ever publishes this job on the old routing key again.
      await JobService.claimJob(job.id)
      await JobService.markFailed(job.id, 'the new consumer failed once')
      publishSpy.mockClear()
      await JobService.requeueForRetry(job.id)
      expect(publishSpy).toHaveBeenCalledWith(
        HANDOVER_ROUTING_KEY,
        expect.objectContaining({ type: HANDOVER_TYPE }),
      )
    })

    it('refuses a delivery still addressed to the type a handed-over job had', async () => {
      const job = await insertJob('queued')
      await JobService.claimJob(job.id)
      await JobService.releaseClaimedJob(job.id, {
        delayMs: 0,
        asType: HANDOVER_TYPE,
      })
      const handedOver = await rowFor(job.id)

      // A copy of the original message, published before the hand-over: the
      // consumer that gave the job up must not get to run it again.
      expect(await JobService.claimJob(job.id, TEST_TYPE)).toBeNull()
      expect(await rowFor(job.id)).toEqual(handedOver)

      // The new consumer's delivery claims it as usual.
      const claimed = await JobService.claimJob(job.id, HANDOVER_TYPE)
      expect(claimed?.status).toBe('running')
      expect(claimed?.type).toBe(HANDOVER_TYPE)
    })

    it('leaves a released job due for the sweep when its publish fails', async () => {
      const job = await insertJob('queued')
      await JobService.claimJob(job.id)
      publishSpy.mockRejectedValue(new Error('channel closed'))

      // Resolving is the point: the handler has given the job up either way.
      await JobService.releaseClaimedJob(job.id, {
        delayMs: 0,
        asType: HANDOVER_TYPE,
      })

      const row = await rowFor(job.id)
      expect(row.status).toBe('pending')
      expect(row.type).toBe(HANDOVER_TYPE)
      const due = await JobService.getJobsForRetry()
      expect(due.map((candidate) => candidate.id)).toContain(job.id)
    })

    it('refuses an unregistered type and leaves the claim as it was', async () => {
      const job = await insertJob('queued')
      await JobService.claimJob(job.id)

      await expect(
        JobService.releaseClaimedJob(job.id, {
          delayMs: 0,
          asType: 'test.jobs.claim-invariants.nobody-registered',
        }),
      ).rejects.toThrow(NotFoundError)

      const row = await rowFor(job.id)
      expect(row.status).toBe('running')
      expect(row.type).toBe(TEST_TYPE)
      expect(row.attempts).toBe(1)
      expect(publishSpy).not.toHaveBeenCalled()
    })

    it('does not resurrect a job that was cancelled while its handler ran', async () => {
      const job = await insertJob('queued')
      await JobService.claimJob(job.id)
      await JobService.cancel(job.id)

      await JobService.releaseClaimedJob(job.id, {
        delayMs: 0,
        asType: HANDOVER_TYPE,
      })

      const row = await rowFor(job.id)
      expect(row.status).toBe('cancelled')
      expect(row.type).toBe(TEST_TYPE)
      expect(row.nextRetryAt).toBeNull()
      expect(publishSpy).not.toHaveBeenCalled()
    })
  })

  describe('the line a one-at-a-time job type keeps', () => {
    let publishSpy: MockInstance<typeof RabbitMQClient.publish>

    beforeEach(() => {
      publishSpy = vi
        .spyOn(RabbitMQClient, 'publish')
        .mockResolvedValue(undefined)
    })

    afterEach(() => {
      vi.restoreAllMocks()
    })

    /**
     * A job requested `minute` minutes into the test's own timeline. Explicit,
     * because every row of one test shares a transaction and so a `now()`.
     */
    async function insertRequestedAt(
      minute: number,
      status: JobStatus,
      type = TEST_TYPE,
    ) {
      return takeFirst(
        await testDb.db
          .insert(jobs)
          .values({
            type,
            status,
            payload: {},
            createdBy: user.id,
            maxAttempts: MAX_ATTEMPTS,
            retryDelays: RETRY_DELAYS,
            createdAt: new Date(Date.UTC(2026, 0, 1, 0, minute)),
          })
          .returning(),
      )
    }

    it('puts a job behind the oldest job still waiting, and nobody ahead of that one', async () => {
      const oldest = await insertRequestedAt(0, 'queued')
      const middle = await insertRequestedAt(1, 'queued')
      const youngest = await insertRequestedAt(2, 'running')

      expect(await JobService.findWaitingAhead(youngest.id)).toBe(oldest.id)
      expect(await JobService.findWaitingAhead(middle.id)).toBe(oldest.id)
      expect(await JobService.findWaitingAhead(oldest.id)).toBeNull()
    })

    it('keeps the place of a job that gave its claim back to wait', async () => {
      const older = await insertRequestedAt(0, 'queued')
      const younger = await insertRequestedAt(1, 'running')
      await JobService.claimJob(older.id)
      await JobService.releaseClaimedJob(older.id, { delayMs: 60_000 })

      expect(await JobService.findWaitingAhead(younger.id)).toBe(older.id)
    })

    it('does not hold the line for a failed job until its backoff has run out', async () => {
      const older = await insertRequestedAt(0, 'queued')
      const younger = await insertRequestedAt(1, 'running')
      await JobService.claimJob(older.id)
      await JobService.markFailed(older.id, 'boom')
      expect((await rowFor(older.id)).status).toBe('pending')

      // Parked a backoff away: not ready, so the younger job is next.
      expect(await JobService.findWaitingAhead(younger.id)).toBeNull()
      expect(await JobService.deliverOldestWaiting(TEST_TYPE)).toBeNull()

      // Backoff over: it is the oldest ready job again and takes its place.
      await testDb.db
        .update(jobs)
        .set({ nextRetryAt: new Date(Date.now() - 1000) })
        .where(eq(jobs.id, older.id))
      expect(await JobService.findWaitingAhead(younger.id)).toBe(older.id)
      expect(await JobService.deliverOldestWaiting(TEST_TYPE)).toBe(older.id)
    })

    it('does not hold the line for a job that is running or settled', async () => {
      // A worker that died mid-execution leaves 'running' behind; the line
      // must not wait for the stale-running sweep to notice.
      for (const status of [
        'running',
        'completed',
        'failed',
        'cancelled',
      ] satisfies Array<JobStatus>) {
        await insertRequestedAt(0, status)
      }
      const younger = await insertRequestedAt(1, 'running')

      expect(await JobService.findWaitingAhead(younger.id)).toBeNull()
      expect(await JobService.deliverOldestWaiting(TEST_TYPE)).toBeNull()
    })

    it('keeps one line per job type', async () => {
      await insertRequestedAt(0, 'queued', HANDOVER_TYPE)
      const job = await insertRequestedAt(1, 'running')

      expect(await JobService.findWaitingAhead(job.id)).toBeNull()
      expect(await JobService.deliverOldestWaiting(TEST_TYPE)).toBeNull()
    })

    it('orders two jobs requested in the same instant, so exactly one is first', async () => {
      const a = await insertRequestedAt(0, 'queued')
      const b = await insertRequestedAt(0, 'queued')

      const aheadOfA = await JobService.findWaitingAhead(a.id)
      const aheadOfB = await JobService.findWaitingAhead(b.id)

      // Neither both first (two conversions at once would each think it was
      // their turn) nor both behind the other (neither would ever start).
      expect([aheadOfA, aheadOfB].filter((id) => id === null)).toHaveLength(1)
      expect([aheadOfA, aheadOfB]).toContain(aheadOfA === null ? a.id : b.id)
    })

    it('delivers the oldest waiting job and leaves its row as it was parked', async () => {
      const older = await insertRequestedAt(0, 'queued')
      await insertRequestedAt(1, 'queued')
      await JobService.claimJob(older.id)
      await JobService.releaseClaimedJob(older.id, { delayMs: 60_000 })
      const parked = await rowFor(older.id)
      publishSpy.mockClear()

      expect(await JobService.deliverOldestWaiting(TEST_TYPE)).toBe(older.id)

      expect(publishSpy).toHaveBeenCalledTimes(1)
      expect(publishSpy).toHaveBeenCalledWith(
        'jobs.test.claim',
        expect.objectContaining({ jobId: older.id, type: TEST_TYPE }),
      )
      // Still parked and still due: if that message is lost, the retry sweep
      // delivers the job anyway.
      const after = await rowFor(older.id)
      expect(after.status).toBe('pending')
      expect(after.nextRetryAt).toEqual(parked.nextRetryAt)
      expect(after.attempts).toBe(parked.attempts)

      // And once that message is claimed, the job is no longer due: it must
      // not run, or finish, still announcing a retry.
      const claimed = await JobService.claimJob(older.id)
      expect(claimed?.status).toBe('running')
      expect(claimed?.nextRetryAt).toBeNull()
    })

    it('refuses to deliver for an unregistered type', async () => {
      await expect(
        JobService.deliverOldestWaiting('test.jobs.no-such-type'),
      ).rejects.toBeInstanceOf(NotFoundError)
      expect(publishSpy).not.toHaveBeenCalled()
    })
  })
})
