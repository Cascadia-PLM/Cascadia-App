// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Cascadia PLM LLC

/**
 * CAD conversion in the Node.js jobs worker: STEP/IGES to GLB (and STL)
 * through the OCCT WebAssembly converter.
 *
 * It serves the same job type (`conversion.cad.step-to-stl`), payload and
 * vault result shape as the Python `cad-converter` worker
 * (`cascadia-workers-cad`), so `POST /api/v1/files/:id/convert`, the jobs API
 * and the viewer are the same whichever converter a deployment runs
 * (`CAD_CONVERTER` — see `definitions/conversion/mode`). The converter ships
 * inside this worker's own image, so the default stack needs no pythonocc
 * container.
 *
 * One execution, in order:
 *
 * 1. Decide whether this converter should run the file at all: a supported
 *    format, not a decomposition, inside the size and time policy
 *    (`conversion-limits.ts`).
 * 2. Take the conversion slot (`conversion-single-flight.ts`) — one conversion
 *    per process and per deployment — and only in turn: the oldest waiting
 *    conversion goes first. A job that finds the slot taken, or an older job
 *    waiting, goes back to the queue un-attempted; nothing waits here. See
 *    {@link waitForTurn}.
 * 3. With the slot held, check the host has the memory free.
 * 4. Run the converter in a child process (`conversion-child.ts`) the parent
 *    can SIGKILL on a deadline, a memory ceiling or a cancel.
 * 5. Store the outputs under `cad-output/<jobId>/`, insert their `vault_files`
 *    rows, make the GLB the item's primary CAD model and link the preview.
 *
 * What happens to a conversion this converter will not finish depends on why
 * — see {@link ConversionGiveUp} — and, for one reason only, on the mode.
 *
 * Deliberate limits against the Python worker:
 * - `decompose: true` (one mesh per solid) is not supported;
 * - the wasm binding takes one linear deflection, so the quality presets map
 *   to 1.0 / 0.5 / 0.25 mm and there is no angular deflection.
 */

import { createHash } from 'node:crypto'
import fs from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'
import { and, eq, inArray, isNull, or } from 'drizzle-orm'
import { db } from '@cascadia/api/db'
import { takeFirst } from '@cascadia/api/db/take-first'
import { items } from '@cascadia/api/db/schema/items'
import { vaultFileHistory, vaultFiles } from '@cascadia/api/db/schema/vault'
import { JobService } from '@cascadia/api/jobs/JobService'
import { NonRetryableJobError } from '@cascadia/api/jobs/execution-errors'
import { cadConversionConfig } from '@cascadia/api/jobs/definitions/conversion/config'
import {
  CAD_PYTHON_FALLBACK_JOB_TYPE,
  cadConverterModeFromEnv,
} from '@cascadia/api/jobs/definitions/conversion/mode'
import { workerLogger } from '@cascadia/api/logging/logger'
import {
  ConversionChildError,
  converterSearchPath,
  findConverter,
  runConverterInChild,
} from './conversion-child'
import {
  cadConversionLimitsFromEnv,
  checkCadConversionMemory,
  checkCadConversionPolicy,
  conversionDeadlineMs,
  deflectionForQuality,
  projectCadConversion,
} from './conversion-limits'
import { megabytes, readMemorySnapshot } from './conversion-memory'
import {
  isConversionRunning,
  tryAcquireConversionSlot,
} from './conversion-single-flight'
import { supersedeEarlierMeshes } from './conversion-supersede'
import { rewriteConverterGlb } from './glb-nodes'
import type {
  ConversionChildFailure,
  ConverterInstall,
} from './conversion-child'
import type {
  CadConversionLimits,
  CadConversionProjection,
  CadFormat,
} from './conversion-limits'
import type { CadNodeManifestEntry, GlbNodeStats } from './glb-nodes'
import type { OptionApplicability } from '@cascadia/commons/types/variants'
import type { FileRecord } from '@cascadia/commons/vault/types'
import type {
  CadConversionPayload,
  CadConversionResult,
  CadOutputFormat,
} from '@cascadia/api/jobs/definitions/conversion/types'
import type {
  JobContext,
  JobHandler,
  JobReleased,
} from '@cascadia/api/jobs/types'
import type { VaultStorage } from '@cascadia/api/vault/storage/types'

/** Matches the size the Python worker's thumbnail renderer used. */
const THUMBNAIL_SIZE_PX = 512

/**
 * How long a conversion waiting for its turn stays parked before the retry
 * sweep delivers it anyway.
 *
 * Normally it never gets that far: the conversion ahead of it delivers it the
 * moment the slot is free ({@link deliverNextConversion}). This is what picks
 * the line back up when that hand-over is lost — the worker died between
 * freeing the slot and publishing, or the broker dropped the message — at the
 * price of one claim-and-release per waiting job per interval while a long
 * conversion runs.
 */
const TURN_FALLBACK_DELAY_MS = 60_000

/**
 * How often progress is reported while the converter runs. Each report is
 * also the job's cancellation poll (`createJobContext`), so this is how long
 * a cancelled conversion keeps its memory and the fleet-wide slot.
 */
const PROGRESS_HEARTBEAT_MS = 5_000

/** The cadMetadata shape the schema accepts, including the node manifest. */
type VaultCadMetadata = NonNullable<
  (typeof vaultFiles.$inferInsert)['cadMetadata']
>

type ConversionOutcome = CadConversionResult | JobReleased

/**
 * Why this converter stops short of finishing a conversion, and what that
 * means for the job:
 *
 * - `retry` — the same file may well convert here next time: the host was
 *   short of memory, the converter process vanished, or the conversion ran
 *   out the clock. The job fails through the ordinary retry schedule.
 * - `final` — no converter would do better: OCCT read the file and refused
 *   it, or this worker has no converter installed. The job fails for good.
 * - `beyond-this-converter` — the file is outside what the wasm converter can
 *   do at all, and inside what the Python converter can: a decomposition, a
 *   file over the size or time policy, one that hit the wasm memory ceiling.
 *   In `CAD_CONVERTER=multi` the job is handed to the Python converter;
 *   anywhere else it fails for good.
 *
 * Only the last one ever changes converter. A hand-over costs the Python
 * worker minutes and gigabytes, so it is for work that worker can finish, not
 * for every way this one can fail.
 */
interface ConversionGiveUp {
  message: string
  outcome: 'retry' | 'final' | 'beyond-this-converter'
  /** Extra context for the job log; never shown to the user. */
  detail?: string
}

/** Thrown from inside the conversion slot to end the attempt via {@link giveUp}. */
class ConversionStopped extends Error {
  constructor(readonly reason: ConversionGiveUp) {
    super(reason.message)
    this.name = 'ConversionStopped'
  }
}

/**
 * What a child failure means for the job.
 *
 * - `timeout`: retried. How long a conversion takes depends on what else the
 *   host was doing, and the deadline is a guard against a wedged native call,
 *   not a verdict on the file.
 * - `crashed`: retried. The child vanished without an answer — killed from
 *   outside, or it never started.
 * - `converter`: final. OCCT read the file and said no; it will say no again,
 *   and the Python converter runs the same kernel.
 * - `memory`: beyond this converter. The ceiling is the wasm address space,
 *   so the file will hit it again here; a native converter has no such limit.
 */
const CHILD_FAILURE_OUTCOME: Record<
  Exclude<ConversionChildFailure, 'cancelled'>,
  ConversionGiveUp['outcome']
> = {
  timeout: 'retry',
  crashed: 'retry',
  converter: 'final',
  memory: 'beyond-this-converter',
}

/**
 * The give-up an error stands for, or `null` when it is not one: a storage or
 * database fault, or a cancel. Those are not something another converter
 * would do better, so they go to the worker like any other handler error.
 */
function giveUpReasonFor(error: unknown): ConversionGiveUp | null {
  if (error instanceof ConversionStopped) return error.reason
  if (error instanceof ConversionChildError && error.kind !== 'cancelled') {
    return {
      message: error.message,
      outcome: CHILD_FAILURE_OUTCOME[error.kind],
      detail: error.detail,
    }
  }
  return null
}

/**
 * Stop working on this job, as its {@link ConversionGiveUp} says.
 *
 * A hand-over re-types the row to the fallback job type and re-publishes it,
 * un-attempted: the Python worker gets the full retry budget, and nothing
 * routes the job back here while the deployment stays in `multi`.
 *
 * A cancelled job is never handed over: a cancel is the operator's decision,
 * not a reason to try the file elsewhere.
 */
async function giveUp(
  context: JobContext,
  reason: ConversionGiveUp,
): Promise<JobReleased> {
  if (
    reason.outcome === 'beyond-this-converter' &&
    cadConverterModeFromEnv() === 'multi' &&
    !context.signal.aborted
  ) {
    await context.log.warn('Handing the conversion to the Python converter', {
      reason: reason.message,
      detail: reason.detail,
    })
    return JobService.releaseClaimedJob(context.jobId, {
      delayMs: 0,
      asType: CAD_PYTHON_FALLBACK_JOB_TYPE,
      message: 'Handed to the Python CAD converter',
    })
  }
  if (reason.detail) {
    await context.log.error(reason.message, { detail: reason.detail })
  }
  throw reason.outcome === 'retry'
    ? new Error(reason.message)
    : new NonRetryableJobError(reason.message)
}

// ============================================================================
// The line
// ============================================================================

/**
 * Deliver the oldest waiting conversion, if nobody is converting.
 *
 * Called by whoever just changed the answer to "can the next one start?": the
 * conversion that freed the slot, and every job that parked itself. The second
 * is what makes the hand-over safe to lose a race. A job that found the slot
 * taken parks, and only then looks again: either the slot is still held, and
 * its holder will find this job parked when it finishes, or it has been freed
 * in between and this call is the delivery the holder was too early to make.
 *
 * Never throws. It runs after a conversion has already stored its files, and
 * a parked job's `nextRetryAt` is the delivery that happens regardless.
 */
async function deliverNextConversion(): Promise<void> {
  try {
    if (await isConversionRunning()) return
    await JobService.deliverOldestWaiting(cadConversionConfig.type)
  } catch (error) {
    workerLogger.warn(
      { err: error },
      'Could not deliver the next waiting CAD conversion; the retry sweep ' +
        'will',
    )
  }
}

/**
 * Give this job back to wait for its turn.
 *
 * Not a failure and not an attempt: the row is parked un-counted, where
 * `JobService.findWaitingAhead` and `deliverOldestWaiting` see it as part of
 * the line, ordered by when the conversion was requested. No job log line — a
 * conversion queued behind a long one comes through here once a minute.
 */
async function waitForTurn(context: JobContext): Promise<JobReleased> {
  const released = await JobService.releaseClaimedJob(context.jobId, {
    delayMs: TURN_FALLBACK_DELAY_MS,
    message: 'Waiting for its turn: another CAD conversion goes first',
  })
  await deliverNextConversion()
  return released
}

function sha256(data: Buffer): string {
  return createHash('sha256').update(data).digest('hex')
}

/** Triangle count from a binary STL header (80-byte preamble + uint32 count). */
function readBinaryStlTriangleCount(stl: Buffer): number {
  return stl.length < 84 ? 0 : stl.readUInt32LE(80)
}

/**
 * Report progress on a timer while `run` is in flight.
 *
 * The converter is one opaque call, so the percentage is elapsed time against
 * the projection, held short of the 90% the storing step reports. The reports
 * matter more than the number: each one is where the worker notices that the
 * job was cancelled from another process, and aborting is what kills the
 * child. Without them a cancelled conversion would run to completion.
 */
async function withProgressHeartbeat<T>(
  context: JobContext,
  projectedDurationMs: number,
  message: string,
  run: () => Promise<T>,
): Promise<T> {
  const startedAt = Date.now()
  let reporting = false
  const timer = setInterval(() => {
    if (reporting || context.signal.aborted) return
    reporting = true
    const fraction = Math.min(
      (Date.now() - startedAt) / Math.max(projectedDurationMs, 1),
      1,
    )
    void context
      .updateProgress(Math.round(10 + fraction * 75), message)
      // A progress write lost to a database blip must not fail a conversion
      // that is otherwise going fine; the next tick tries again.
      .catch(() => undefined)
      .finally(() => {
        reporting = false
      })
  }, PROGRESS_HEARTBEAT_MS)
  try {
    return await run()
  } finally {
    clearInterval(timer)
  }
}

// ============================================================================
// Vault writes
// ============================================================================

/**
 * The source a converted derivative was generated from.
 *
 * The row's provenance columns record all four: which file, its version at
 * conversion time, and which converter release wrote the bytes. The version
 * matters as much as the id — the source may be uploaded again later, and the
 * derivative was still generated from the older bytes.
 */
export interface DerivativeSource {
  sourceFileId: string
  sourceFileVersion: number
  converter: string
  converterVersion: string | null
}

/** `id@version` for a log line; `unknown` when the source cannot be named. */
export function derivativeSourceLabel(
  sourceFileId: string | null,
  sourceFileVersion: number | null,
): string {
  return sourceFileId
    ? `${sourceFileId}@${sourceFileVersion ?? 'unknown'}`
    : 'unknown'
}

export interface StoredFile {
  fileId: string
  reused: boolean
  /** False for a mesh a newer conversion has already replaced. */
  isCurrent: boolean
  /** The earlier meshes that became history when this one was inserted. */
  supersededIds: Array<string>
}

/**
 * Store one generated file and insert its vault row — or, on a retried
 * attempt, bring the row the earlier attempt wrote up to date.
 *
 * The storage path is keyed on the job id, so it is the same on every
 * attempt: a retry overwrites the bytes and must converge on the existing row
 * rather than hang a second copy of the model on the item. The row's size and
 * hash are rewritten with the bytes they describe, because a retry is a fresh
 * conversion and nothing promises it is byte-identical to the last one.
 *
 * A mesh takes the place of the ones converted from the same file before it
 * (`conversion-supersede.ts`), in the transaction that inserts it. So a retry
 * has nothing left to supersede, and leaves alone what has happened since: a
 * newer conversion may have replaced its row, or somebody chosen another
 * primary model.
 */
export async function storeGeneratedFile(options: {
  itemId: string
  branchId: string | null
  storagePath: string
  fileName: string
  mimeType: string
  fileCategory: 'cad_model' | 'thumbnail'
  data: Buffer
  uploadedBy: string
  applicability: OptionApplicability | null
  metadata: Record<string, unknown>
  cadMetadata?: VaultCadMetadata
  /** Present for a converted derivative: what it was generated from. */
  derivative?: DerivativeSource
  /** Make this mesh its item's primary model, if it is current. */
  makePrimary?: boolean
  storage: VaultStorage
}): Promise<StoredFile> {
  await options.storage.store(options.storagePath, options.data)

  const described = {
    fileSize: options.data.length,
    fileHash: sha256(options.data),
    mimeType: options.mimeType,
    metadata: options.metadata,
    cadMetadata: options.cadMetadata ?? null,
    // A retry is a fresh conversion of the same source, so the provenance is
    // rewritten with the bytes it describes rather than left stale.
    derivativeSourceFileId: options.derivative?.sourceFileId ?? null,
    derivativeSourceFileVersion: options.derivative?.sourceFileVersion ?? null,
    derivativeConverter: options.derivative?.converter ?? null,
    derivativeConverterVersion: options.derivative?.converterVersion ?? null,
  }

  return db.transaction(async (tx) => {
    // One output at a time per item: two conversions deciding side by side
    // would each miss the other's row and both insert a current one.
    await tx
      .select({ id: items.id })
      .from(items)
      .where(eq(items.id, options.itemId))
      .for('no key update')

    const existing = (
      await tx
        .update(vaultFiles)
        .set(described)
        .where(
          and(
            eq(vaultFiles.itemId, options.itemId),
            eq(vaultFiles.storagePath, options.storagePath),
            isNull(vaultFiles.deletedAt),
          ),
        )
        .returning({
          id: vaultFiles.id,
          isCurrent: vaultFiles.isLatestVersion,
        })
    ).at(0)
    if (existing) {
      return {
        fileId: existing.id,
        reused: true,
        isCurrent: existing.isCurrent,
        supersededIds: [],
      }
    }

    const placement = options.derivative
      ? await supersedeEarlierMeshes(tx, {
          itemId: options.itemId,
          branchId: options.branchId,
          fileName: options.fileName,
          storagePath: options.storagePath,
          sourceFileId: options.derivative.sourceFileId,
          applicability: options.applicability,
          makePrimary: options.makePrimary ?? false,
        })
      : {
          fileVersion: 1,
          isCurrent: true,
          supersededIds: [],
          isPrimaryModel: false,
        }

    const row = takeFirst(
      await tx
        .insert(vaultFiles)
        .values({
          ...described,
          itemId: options.itemId,
          branchId: options.branchId,
          fileName: options.fileName,
          originalFileName: options.fileName,
          storageType: options.storage.type,
          storagePath: options.storagePath,
          fileVersion: placement.fileVersion,
          isLatestVersion: placement.isCurrent,
          isPrimaryModel: placement.isPrimaryModel,
          uploadedBy: options.uploadedBy,
          applicability: options.applicability,
          fileCategory: options.fileCategory,
        })
        .returning({ id: vaultFiles.id }),
      'vault_files row',
    )
    if (placement.isPrimaryModel) {
      await tx.insert(vaultFileHistory).values({
        fileId: row.id,
        action: 'set_primary',
        performedBy: options.uploadedBy,
        details: { itemId: options.itemId, fileName: options.fileName },
      })
    }
    return {
      fileId: row.id,
      reused: false,
      isCurrent: placement.isCurrent,
      supersededIds: placement.supersededIds,
    }
  })
}

// ============================================================================
// Convert and store
// ============================================================================

/** Everything step 1 worked out, for the steps that run inside the slot. */
interface ConversionPlan {
  payload: CadConversionPayload
  context: JobContext
  source: FileRecord
  operation: CadFormat
  converter: ConverterInstall
  limits: CadConversionLimits
  projection: CadConversionProjection
  deadlineMs: number
  startedAt: number
}

/**
 * Check the host has the memory free. Asked only with the slot held, so the
 * answer is never "no, because another conversion is using it".
 */
async function assertMemoryAvailable(plan: ConversionPlan): Promise<void> {
  const { context, projection, limits } = plan
  const memory = await readMemorySnapshot()
  const availableBytes = memory?.availableBytes ?? null
  await context.log.info('CAD conversion capacity check', {
    format: projection.format,
    fileMb: megabytes(projection.fileBytes),
    limitMb: megabytes(projection.limitBytes),
    projectedPeakMb: megabytes(projection.projectedPeakBytes),
    requiredMb: megabytes(projection.requiredBytes),
    projectedDurationMs: projection.projectedDurationMs,
    availableMb: availableBytes === null ? null : megabytes(availableBytes),
    // null where the platform has no memory accounting to read (a non-Linux
    // development machine): the pre-flight is skipped and the child's memory
    // ceiling is the only guard.
    memorySource: memory?.source ?? null,
  })
  const refusal = checkCadConversionMemory(projection, availableBytes, limits)
  if (refusal) {
    // The host may have room in a minute: worth the retry schedule.
    throw new ConversionStopped({ message: refusal.message, outcome: 'retry' })
  }
}

async function convertAndStore(
  plan: ConversionPlan,
): Promise<CadConversionResult> {
  const { payload, context, source, operation, converter, limits } = plan
  const { StorageFactory } =
    await import('@cascadia/api/vault/storage/storage-factory')

  // Rows queued before `outputFormats` existed carry none and mean both,
  // exactly as the Python worker reads them.
  const requestedFormats = new Set<CadOutputFormat>(
    payload.outputFormats ?? ['glb', 'stl'],
  )
  const deflectionMm = deflectionForQuality(payload.meshQuality)
  const software = converter.release
    ? `occt-wasm ${converter.release}`
    : 'occt-wasm'

  // A derived file on the same Part keeps the source's configuration (the
  // Python worker's rule). Output directed at another item cannot assume
  // that item's option vocabulary is compatible, so it stays common.
  const applicability =
    payload.itemId === source.itemId ? source.applicability : null
  const branchId = payload.outputBranchId ?? null

  const storage = await StorageFactory.createFromSettings()
  const temporaryDir = await fs.mkdtemp(
    path.join(os.tmpdir(), 'cad-wasm-conv-'),
  )
  try {
    // The child reads the source from a real path. It always comes through
    // the storage adapter — whichever backend holds it, and with the
    // adapter's own path checks — into this job's scratch directory.
    const inputPath = path.join(temporaryDir, `input.${operation}`)
    await fs.writeFile(inputPath, await storage.retrieve(source.storagePath))

    const glbFileName = `${source.fileName}.glb`
    const stlFileName = `${source.fileName}.stl`
    const glbPath = path.join(temporaryDir, 'output.glb')
    const stlPath = path.join(temporaryDir, 'output.stl')
    const thumbnailPath = path.join(temporaryDir, 'thumbnail.png')

    await context.log.info('CAD conversion started', {
      vaultFileId: payload.vaultFileId,
      fileName: source.originalFileName,
      fileSize: source.fileSize,
      operation,
      converter: software,
      requestedFormats: [...requestedFormats],
      requestedQuality: payload.meshQuality,
      deflectionMm,
      deadlineMs: plan.deadlineMs,
      maxRssMb: megabytes(limits.maxRssBytes),
    })
    const converting = `Converting ${source.originalFileName}...`
    await context.updateProgress(10, converting)

    const run = await withProgressHeartbeat(
      context,
      plan.projection.projectedDurationMs,
      converting,
      () =>
        runConverterInChild({
          childScript: converter.childScript,
          signal: context.signal,
          timeoutMs: plan.deadlineMs,
          maxRssBytes: limits.maxRssBytes,
          job: {
            converterDir: converter.dir,
            operation,
            inputPath,
            glbPath,
            thumbnailPath,
            // The STL is a second full pass over the source: only when it
            // was asked for.
            stlPath: requestedFormats.has('stl') ? stlPath : null,
            binaryStl: true,
            thumbnailWidth: THUMBNAIL_SIZE_PX,
            thumbnailHeight: THUMBNAIL_SIZE_PX,
            deflectionMm,
          },
        }),
    )
    await context.log.info('CAD converter finished', {
      childPid: run.childPid,
      peakRssMb: run.peakRssBytes === null ? null : megabytes(run.peakRssBytes),
      glbBytes: run.glbBytes,
      stlBytes: run.stlBytes,
      withThumbnail: run.withThumbnail,
      timings: run.timings,
    })

    if (!requestedFormats.has('glb') && !run.withStl) {
      // An STL-only request against a converter build with no STL export:
      // there is nothing to store, and no retry changes that. The Python
      // converter writes STL.
      throw new ConversionStopped({
        message:
          'The built-in CAD converter cannot export STL, the only format ' +
          'this conversion asked for.',
        outcome: 'beyond-this-converter',
      })
    }

    // A job cancelled or timed out in the instant the converter finished is
    // already settled; do not attach files to the item on its behalf.
    context.signal.throwIfAborted()
    await context.updateProgress(90, 'Storing output files...')

    const vaultDir = `cad-output/${context.jobId}`
    const storedFormats: Array<CadOutputFormat> = []
    const storedFileIds: Array<string> = []
    // False when a newer conversion's result was there first.
    let isCurrent = true
    const commonMetadata = {
      software,
      conversionJobId: context.jobId,
      deflectionMm,
      requestedQuality: payload.meshQuality,
    }

    // The GLB is read even when only STL was asked for: its node tree and
    // triangle count describe the model either way.
    let glb: Buffer = await fs.readFile(glbPath)
    let glbStats: GlbNodeStats | null = null
    let nodeManifest: Array<CadNodeManifestEntry> = []
    try {
      // The wasm writer leaves glTF nodes as raw CAD names with no PLM
      // identity, in metres with the CAD's own axes; rewrite it into what
      // the viewer and /cad-nodes expect — unique part keys, and the frame
      // the Python converter stores. It changes the bytes, so what is
      // hashed and stored is the rewritten file.
      const rewritten = rewriteConverterGlb(glb)
      glb = rewritten.glb
      glbStats = rewritten.stats
      nodeManifest = rewritten.nodes
    } catch (error) {
      await context.log.warn(
        'GLB rewrite failed; storing the converter output as-is: no part ' +
          'tree, and in the frame the converter writes (metres, CAD axes) ' +
          'rather than the one the viewer reads',
        { error: error instanceof Error ? error.message : String(error) },
      )
    }

    let glbFileId: string | null = null
    if (requestedFormats.has('glb')) {
      const stored = await storeGeneratedFile({
        itemId: payload.itemId,
        branchId,
        storagePath: `${vaultDir}/${glbFileName}`,
        fileName: glbFileName,
        mimeType: 'model/gltf-binary',
        fileCategory: 'cad_model',
        data: glb,
        uploadedBy: payload.userId,
        applicability,
        metadata: commonMetadata,
        cadMetadata: {
          software,
          ...(glbStats
            ? {
                polygonCount: glbStats.polygonCount,
                hasColors: glbStats.hasColors,
              }
            : {}),
          ...(nodeManifest.length > 0 ? { nodes: nodeManifest } : {}),
        },
        derivative: {
          sourceFileId: source.id,
          sourceFileVersion: source.fileVersion,
          converter: 'occt-wasm',
          converterVersion: converter.release,
        },
        // The generated mesh is what the item's 3D view should open by
        // default.
        makePrimary: true,
        storage,
      })
      glbFileId = stored.fileId
      isCurrent &&= stored.isCurrent
      storedFileIds.push(stored.fileId)
      storedFormats.push('glb')

      await context.log.info('GLB stored', {
        glbFileId: stored.fileId,
        fileName: glbFileName,
        size: glb.length,
        polygonCount: glbStats?.polygonCount ?? null,
        parts: nodeManifest.length,
        reused: stored.reused,
        current: stored.isCurrent,
        superseded: stored.supersededIds,
      })
    }

    let stlFileId: string | null = null
    let stlTriangles: number | null = null
    if (requestedFormats.has('stl')) {
      if (!run.withStl) {
        await context.log.warn(
          'This converter build has no STL export; no STL was stored',
        )
      } else {
        const stl = await fs.readFile(stlPath)
        stlTriangles = readBinaryStlTriangleCount(stl)
        const stored = await storeGeneratedFile({
          itemId: payload.itemId,
          branchId,
          storagePath: `${vaultDir}/${stlFileName}`,
          fileName: stlFileName,
          mimeType: 'model/stl',
          fileCategory: 'cad_model',
          data: stl,
          uploadedBy: payload.userId,
          applicability,
          metadata: { ...commonMetadata, format: 'stl' },
          cadMetadata: { software, polygonCount: stlTriangles },
          derivative: {
            sourceFileId: source.id,
            sourceFileVersion: source.fileVersion,
            converter: 'occt-wasm',
            converterVersion: converter.release,
          },
          storage,
        })
        stlFileId = stored.fileId
        isCurrent &&= stored.isCurrent
        storedFileIds.push(stored.fileId)
        storedFormats.push('stl')
        await context.log.info('STL stored', {
          stlFileId: stored.fileId,
          fileName: stlFileName,
          size: stl.length,
          polygonCount: stlTriangles,
          reused: stored.reused,
          current: stored.isCurrent,
          superseded: stored.supersededIds,
        })
      }
    }

    // Preview: a 'thumbnail' row under cad-output/<jobId>/, linked from every
    // stored output and from the source when it is on this item — the
    // convention the Python worker established.
    let thumbnailFileId: string | undefined
    if (run.withThumbnail) {
      const thumbnail = await fs.readFile(thumbnailPath)
      const stored = await storeGeneratedFile({
        itemId: payload.itemId,
        branchId,
        storagePath: `${vaultDir}/thumbnail.png`,
        fileName: 'thumbnail.png',
        mimeType: 'image/png',
        fileCategory: 'thumbnail',
        data: thumbnail,
        uploadedBy: payload.userId,
        applicability,
        metadata: { software, conversionJobId: context.jobId },
        storage,
      })
      thumbnailFileId = stored.fileId
      await db
        .update(vaultFiles)
        .set({ thumbnailFileId })
        .where(
          or(
            inArray(vaultFiles.id, storedFileIds),
            source.itemId === payload.itemId
              ? and(
                  eq(vaultFiles.id, payload.vaultFileId),
                  // A newer conversion's preview stays on the source.
                  isCurrent ? undefined : isNull(vaultFiles.thumbnailFileId),
                )
              : undefined,
          ),
        )
      await context.log.info('Thumbnail stored', {
        thumbnailFileId,
        size: thumbnail.length,
      })
    } else {
      await context.log.warn(
        'The converter produced no preview image; the item keeps the ' +
          'thumbnail it had',
      )
    }

    const conversionTimeMs = Date.now() - plan.startedAt
    const polygonCount = glbStats?.polygonCount ?? stlTriangles ?? 0
    await context.updateProgress(100, 'Conversion complete')
    await context.log.info('CAD conversion completed', {
      glbFileId,
      stlFileId,
      storedFormats,
      polygonCount,
      conversionTimeMs,
      thumbnailFileId: thumbnailFileId ?? null,
    })

    return {
      // The Python worker's contract: STL ids in `outputFileIds`, the
      // viewer's GLB in `glbFileIds`.
      outputFileIds: stlFileId ? [stlFileId] : [],
      // One component per named node of an assembly; a model with no node
      // manifest is one body.
      totalParts: nodeManifest.length > 0 ? nodeManifest.length : 1,
      polygonCount,
      conversionTimeMs,
      glbFileIds: glbFileId ? [glbFileId] : [],
      storedFormats,
      ...(thumbnailFileId ? { thumbnailFileId } : {}),
    }
  } finally {
    await fs.rm(temporaryDir, { recursive: true, force: true })
  }
}

// ============================================================================
// The handler
// ============================================================================

export const cadConversionHandler: JobHandler<
  CadConversionPayload,
  ConversionOutcome
> = {
  type: cadConversionConfig.type,

  async execute(
    payload: CadConversionPayload,
    context: JobContext,
  ): Promise<ConversionOutcome> {
    const startedAt = Date.now()
    const { FileService } =
      await import('@cascadia/api/vault/services/FileService')

    // 1. Should this converter run the file at all?
    //
    // A source that is gone, or is not CAD, is not a conversion any converter
    // can do: fail it outright, in every mode.
    const source = await FileService.getFileMetadata(payload.vaultFileId)
    if (!source || source.deletedAt) {
      throw new NonRetryableJobError(
        'The file to convert no longer exists in the vault.',
      )
    }

    const extension = path.extname(source.originalFileName).toLowerCase()
    const operation: CadFormat | null = ['.step', '.stp'].includes(extension)
      ? 'step'
      : ['.iges', '.igs'].includes(extension)
        ? 'iges'
        : null
    if (!operation) {
      throw new NonRetryableJobError(
        `Unsupported CAD format: ${extension || '(none)'}. Supported formats: ` +
          'STEP (.step/.stp), IGES (.iges/.igs)',
      )
    }

    if (payload.decompose) {
      return giveUp(context, {
        message:
          'Decomposing an assembly into separate parts is not supported by ' +
          'the built-in CAD converter. It needs the Python converter ' +
          '(CAD_CONVERTER=python or multi).',
        outcome: 'beyond-this-converter',
      })
    }

    const converter = await findConverter()
    if (!converter) {
      const searched = converterSearchPath()
      workerLogger.error(
        { jobId: context.jobId, searched },
        'OCCT wasm converter assets not found; set OCCT_WASM_DIR, or run ' +
          '`npm run occt:fetch` in a source checkout',
      )
      // A broken install, not a file this converter cannot do: it is fixed
      // on the worker, and handing every upload to the fallback would hide it.
      return giveUp(context, {
        message:
          'CAD conversion is unavailable: the converter is not installed on ' +
          "the jobs worker. The worker's log has the detail.",
        outcome: 'final',
        detail: `searched: ${searched.join(', ')}`,
      })
    }

    const limits = cadConversionLimitsFromEnv()
    const deadlineMs = conversionDeadlineMs(cadConversionConfig.timeout)
    const projection = projectCadConversion(
      operation,
      source.fileSize,
      limits,
      payload.meshQuality,
    )
    const policyRefusal = checkCadConversionPolicy(projection, deadlineMs)
    if (policyRefusal) {
      return giveUp(context, {
        message: policyRefusal.message,
        outcome: 'beyond-this-converter',
      })
    }

    // 2. One conversion at a time, oldest first.
    const releaseSlot = await tryAcquireConversionSlot()
    if (!releaseSlot) return waitForTurn(context)
    // The slot being free does not make it this job's turn: a conversion
    // requested earlier may be parked, or on its way from the broker. Asked
    // with the slot held, so the answer cannot be undone by a job that takes
    // the slot in between; given up at once, so the older job finds it free.
    let isNext: boolean
    try {
      isNext = (await JobService.findWaitingAhead(context.jobId)) === null
    } catch (error) {
      await releaseSlot()
      throw error
    }
    if (!isNext) {
      await releaseSlot()
      return waitForTurn(context)
    }

    // 3 to 5, with the slot held.
    const plan: ConversionPlan = {
      payload,
      context,
      source,
      operation,
      converter,
      limits,
      projection,
      deadlineMs,
      startedAt,
    }
    let stopped: ConversionGiveUp
    try {
      await assertMemoryAvailable(plan)
      return await convertAndStore(plan)
    } catch (error) {
      const reason = giveUpReasonFor(error)
      if (!reason) throw error
      stopped = reason
    } finally {
      await releaseSlot()
      await deliverNextConversion()
    }
    // The slot is already free here, and the next conversion already on its
    // way: neither a hand-over nor a failure holds the line back.
    return giveUp(context, stopped)
  },
}
