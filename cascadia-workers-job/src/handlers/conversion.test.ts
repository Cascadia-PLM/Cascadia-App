// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Cascadia PLM LLC

/**
 * CAD conversion handler: whose turn it is, and what an unfinished conversion
 * becomes
 *
 * Complex-algorithm gate. The handler makes two decisions that are easy to get
 * subtly wrong and expensive when they are:
 *
 * - **Order.** Conversions run one at a time, oldest request first. A job that
 *   finds the slot taken, or free with an older request still waiting, must
 *   give its claim back without converting — and whoever frees the slot must
 *   start the next one, or the line stalls until the retry sweep comes round.
 * - **What stopping means.** A conversion that does not finish is retried,
 *   failed for good, or (in `CAD_CONVERTER=multi`) handed to the Python
 *   converter, depending on why. Only work the Python converter can actually
 *   finish may be handed over: a hand-over for a timeout or a crash costs that
 *   worker minutes and gigabytes to fail the same way.
 *
 * The converter child, the conversion slot, the vault and `JobService` are
 * stand-ins: each is a boundary with its own tests (`conversion-child`,
 * `JobService`), and what is under test here is the decision between them.
 * Outcomes are read the way the worker reads them — a `JobReleased`, a
 * `NonRetryableJobError`, or any other error, which the worker retries.
 *
 * Run: npx vitest run cascadia-workers-job/src/handlers/conversion.test.ts
 */

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { JobService } from '@cascadia/api/jobs/JobService'
import { JobReleased } from '@cascadia/api/jobs/types'
import { NonRetryableJobError } from '@cascadia/api/jobs/execution-errors'
import { cadConversionConfig } from '@cascadia/api/jobs/definitions/conversion/config'
import { CAD_PYTHON_FALLBACK_JOB_TYPE } from '@cascadia/api/jobs/definitions/conversion/mode'
import type { Mock, MockInstance } from 'vitest'
import type { CadConversionPayload } from '@cascadia/api/jobs/definitions/conversion/types'
import type { JobContext } from '@cascadia/api/jobs/types'
import type * as ConversionChild from './conversion-child'
import type * as ConversionMemory from './conversion-memory'
import type { ConversionChildFailure } from './conversion-child'

const mocks = vi.hoisted(() => ({
  findConverter: vi.fn(),
  runConverterInChild: vi.fn(),
  tryAcquireConversionSlot: vi.fn(),
  isConversionRunning: vi.fn(),
  readMemorySnapshot: vi.fn(),
  getFileMetadata: vi.fn(),
}))

vi.mock('./conversion-child', async (importOriginal) => ({
  ...(await importOriginal<typeof ConversionChild>()),
  findConverter: mocks.findConverter,
  runConverterInChild: mocks.runConverterInChild,
}))
vi.mock('./conversion-single-flight', () => ({
  tryAcquireConversionSlot: mocks.tryAcquireConversionSlot,
  isConversionRunning: mocks.isConversionRunning,
}))
vi.mock('./conversion-memory', async (importOriginal) => ({
  ...(await importOriginal<typeof ConversionMemory>()),
  readMemorySnapshot: mocks.readMemorySnapshot,
}))
vi.mock('@cascadia/api/vault/services/FileService', () => ({
  FileService: { getFileMetadata: mocks.getFileMetadata },
}))
vi.mock('@cascadia/api/vault/storage/storage-factory', () => ({
  StorageFactory: {
    createFromSettings: () =>
      Promise.resolve({
        type: 'local',
        retrieve: () => Promise.resolve(Buffer.from('ISO-10303-21;')),
        store: () => Promise.resolve(),
      }),
  },
}))

const { ConversionChildError } = await import('./conversion-child')
const { cadConversionHandler } = await import('./conversion')

const JOB_ID = '22222222-2222-4222-8222-222222222222'
const MB = 1024 * 1024

const payload: CadConversionPayload = {
  vaultFileId: '33333333-3333-4333-8333-333333333333',
  itemId: '44444444-4444-4444-8444-444444444444',
  userId: '55555555-5555-4555-8555-555555555555',
  meshQuality: 'standard',
  outputFormat: 'glb',
  outputFormats: ['glb'],
  decompose: false,
}

function context(signal = new AbortController().signal): JobContext {
  const log = () => Promise.resolve()
  return {
    jobId: JOB_ID,
    attempt: 1,
    updateProgress: () => Promise.resolve(),
    log: { debug: log, info: log, warn: log, error: log },
    signal,
  }
}

/** The source file the vault reports; a 5 MB STEP unless a test says otherwise. */
function sourceFile(fileSize = 5 * MB) {
  mocks.getFileMetadata.mockResolvedValue({
    id: payload.vaultFileId,
    itemId: payload.itemId,
    fileName: 'bracket.step',
    originalFileName: 'bracket.step',
    storagePath: 'files/bracket.step',
    fileSize,
    applicability: null,
    deletedAt: null,
  })
}

/** How one execution ended, in the terms the worker acts on. */
type Ending = 'retried' | 'failed for good' | 'handed to Python' | 'parked'

async function run(
  jobPayload: CadConversionPayload = payload,
  jobContext = context(),
): Promise<Ending> {
  try {
    const result = await cadConversionHandler.execute(jobPayload, jobContext)
    if (!(result instanceof JobReleased)) {
      throw new Error('the stand-in converter cannot complete a conversion')
    }
    return result.asType === CAD_PYTHON_FALLBACK_JOB_TYPE
      ? 'handed to Python'
      : 'parked'
  } catch (error) {
    return error instanceof NonRetryableJobError ? 'failed for good' : 'retried'
  }
}

describe('cadConversionHandler', () => {
  let releaseSlot: Mock<() => Promise<void>>
  let releaseClaimedJob: MockInstance<typeof JobService.releaseClaimedJob>
  let findWaitingAhead: MockInstance<typeof JobService.findWaitingAhead>
  let deliverOldestWaiting: MockInstance<typeof JobService.deliverOldestWaiting>

  beforeEach(() => {
    sourceFile()
    mocks.findConverter.mockResolvedValue({
      dir: '/occt',
      childScript: '/occt/occt-convert-child.js',
      release: 'test',
    })
    mocks.readMemorySnapshot.mockResolvedValue(null)
    mocks.isConversionRunning.mockResolvedValue(false)
    releaseSlot = vi.fn(() => Promise.resolve())
    mocks.tryAcquireConversionSlot.mockResolvedValue(releaseSlot)
    mocks.runConverterInChild.mockRejectedValue(
      new ConversionChildError('converter', 'OCCT could not read the file'),
    )

    releaseClaimedJob = vi
      .spyOn(JobService, 'releaseClaimedJob')
      .mockImplementation((jobId, options) =>
        Promise.resolve(new JobReleased(jobId, options.asType ?? null)),
      )
    findWaitingAhead = vi
      .spyOn(JobService, 'findWaitingAhead')
      .mockResolvedValue(null)
    deliverOldestWaiting = vi
      .spyOn(JobService, 'deliverOldestWaiting')
      .mockResolvedValue(null)
  })

  afterEach(() => {
    vi.unstubAllEnvs()
    vi.restoreAllMocks()
    vi.clearAllMocks()
  })

  // ==========================================================================
  // What stopping means
  // ==========================================================================

  /** Arrange one way of not finishing; returns the payload to run. */
  const stops: Record<string, () => CadConversionPayload> = {
    'a decomposition request': () => ({ ...payload, decompose: true }),
    'a file over the size limit': () => {
      sourceFile(500 * MB)
      return payload
    },
    'a conversion killed at the memory ceiling': () => childFails('memory'),
    'a conversion that ran out the clock': () => childFails('timeout'),
    'a converter process that vanished': () => childFails('crashed'),
    'a file the converter refused': () => childFails('converter'),
    'a host short of memory right now': () => {
      mocks.readMemorySnapshot.mockResolvedValue({
        availableBytes: 64 * MB,
        source: 'test',
      })
      return payload
    },
    'a worker with no converter installed': () => {
      mocks.findConverter.mockResolvedValue(null)
      return payload
    },
  }

  function childFails(kind: ConversionChildFailure): CadConversionPayload {
    mocks.runConverterInChild.mockRejectedValue(
      new ConversionChildError(kind, `stopped: ${kind}`),
    )
    return payload
  }

  describe.each([
    {
      mode: 'node',
      endings: {
        'a decomposition request': 'failed for good',
        'a file over the size limit': 'failed for good',
        'a conversion killed at the memory ceiling': 'failed for good',
        'a conversion that ran out the clock': 'retried',
        'a converter process that vanished': 'retried',
        'a file the converter refused': 'failed for good',
        'a host short of memory right now': 'retried',
        'a worker with no converter installed': 'failed for good',
      },
    },
    {
      mode: 'multi',
      endings: {
        // What the wasm converter cannot do and the Python converter can.
        'a decomposition request': 'handed to Python',
        'a file over the size limit': 'handed to Python',
        'a conversion killed at the memory ceiling': 'handed to Python',
        // Everything else stays here: the Python converter would do no better.
        'a conversion that ran out the clock': 'retried',
        'a converter process that vanished': 'retried',
        'a file the converter refused': 'failed for good',
        'a host short of memory right now': 'retried',
        'a worker with no converter installed': 'failed for good',
      },
    },
  ] satisfies Array<{ mode: string; endings: Record<string, Ending> }>)(
    'with CAD_CONVERTER=$mode',
    ({ mode, endings }) => {
      beforeEach(() => {
        vi.stubEnv('CAD_CONVERTER', mode)
      })

      it.each(Object.entries(endings))('%s is %s', async (stop, ending) => {
        const arrange = stops[stop]
        if (!arrange) throw new Error(`no arrangement for: ${stop}`)

        expect(await run(arrange())).toBe(ending)
      })
    },
  )

  it('never hands a cancelled conversion to the Python converter', async () => {
    vi.stubEnv('CAD_CONVERTER', 'multi')
    const cancelled = new AbortController()
    cancelled.abort()
    // A cancel landing as the memory ceiling trips: the one give-up that
    // would otherwise change converter.
    childFails('memory')

    expect(await run(payload, context(cancelled.signal))).not.toBe(
      'handed to Python',
    )
    expect(releaseClaimedJob).not.toHaveBeenCalled()
  })

  // ==========================================================================
  // Whose turn it is
  // ==========================================================================

  describe('one at a time, oldest first', () => {
    it('gives its claim back, un-converted, when another conversion holds the slot', async () => {
      mocks.tryAcquireConversionSlot.mockResolvedValue(null)
      mocks.isConversionRunning.mockResolvedValue(true)

      expect(await run()).toBe('parked')

      expect(mocks.runConverterInChild).not.toHaveBeenCalled()
      // The holder delivers the next job when it finishes; nothing to do here.
      expect(deliverOldestWaiting).not.toHaveBeenCalled()
    })

    it('starts the line itself when the slot was freed while it parked', async () => {
      // Taken when it tried, free by the time its row was parked: the
      // conversion that just finished looked for a waiting job too early to
      // see this one, so nobody else will deliver it.
      mocks.tryAcquireConversionSlot.mockResolvedValue(null)
      mocks.isConversionRunning.mockResolvedValue(false)

      expect(await run()).toBe('parked')

      expect(deliverOldestWaiting).toHaveBeenCalledWith(
        cadConversionConfig.type,
      )
      expect(releaseClaimedJob.mock.invocationCallOrder[0]).toBeLessThan(
        deliverOldestWaiting.mock.invocationCallOrder[0] ?? 0,
      )
    })

    it('gives a free slot back when an older conversion is still waiting', async () => {
      findWaitingAhead.mockResolvedValue('an-older-job')

      expect(await run()).toBe('parked')

      expect(mocks.runConverterInChild).not.toHaveBeenCalled()
      expect(releaseSlot).toHaveBeenCalled()
      // Slot freed first, then the older job delivered into it.
      expect(releaseSlot.mock.invocationCallOrder[0]).toBeLessThan(
        deliverOldestWaiting.mock.invocationCallOrder[0] ?? 0,
      )
    })

    it('converts when it is the oldest conversion waiting', async () => {
      await run()

      expect(mocks.runConverterInChild).toHaveBeenCalledTimes(1)
      expect(releaseClaimedJob).not.toHaveBeenCalled()
    })

    it('does not ask for a turn it will never use', async () => {
      // Refused before the slot: a file this converter will not run must not
      // take the slot from, or wait behind, one that it will.
      sourceFile(500 * MB)

      await run()

      expect(mocks.tryAcquireConversionSlot).not.toHaveBeenCalled()
    })

    it.each([
      ['fails', () => childFails('converter')],
      ['is retried', () => childFails('timeout')],
      [
        'is handed to Python',
        () => {
          vi.stubEnv('CAD_CONVERTER', 'multi')
          return childFails('memory')
        },
      ],
    ])(
      'frees the slot and delivers the next conversion when one %s',
      async (_ending, arrange) => {
        await run(arrange())

        expect(releaseSlot).toHaveBeenCalledTimes(1)
        expect(deliverOldestWaiting).toHaveBeenCalledWith(
          cadConversionConfig.type,
        )
        expect(releaseSlot.mock.invocationCallOrder[0]).toBeLessThan(
          deliverOldestWaiting.mock.invocationCallOrder[0] ?? 0,
        )
      },
    )

    it('frees the slot when it cannot tell whose turn it is', async () => {
      findWaitingAhead.mockRejectedValue(new Error('database unavailable'))

      expect(await run()).toBe('retried')

      expect(releaseSlot).toHaveBeenCalledTimes(1)
      expect(mocks.runConverterInChild).not.toHaveBeenCalled()
    })

    it('keeps its own outcome when the next conversion cannot be delivered', async () => {
      // The hand-over is best effort: a parked job is delivered by the retry
      // sweep regardless, so a broker fault here must not turn a conversion
      // that already ended one way into a different failure.
      deliverOldestWaiting.mockRejectedValue(new Error('broker unavailable'))
      childFails('converter')

      expect(await run()).toBe('failed for good')
    })
  })
})
