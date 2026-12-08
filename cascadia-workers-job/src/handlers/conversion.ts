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
 * (`CAD_CONVERTER` â€” see `definitions/conversion/mode`). The converter ships
 * inside this worker's own image, so the default stack needs no pythonocc
 * container.
 *
 * One execution, in order:
 *
 * 1. Decide whether this converter should run the file at all: a supported
 *    format, not a decomposition, inside the size and time policy
 *    (`conversion-limits.ts`).
 * 2. Take the conversion slot (`conversion-single-flight.ts`) â€” one conversion
 *    per process and per deployment â€” and only in turn: the oldest waiting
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
 * â€” see {@link ConversionGiveUp} â€” and, for one reason only, on the mode.
 *
 * Deliberate limits against the Python worker:
 * - `decompose: true` (one mesh per solid) is not supported;
 * - the wasm binding takes one linear deflection, so the quality presets map
 *   to 1.0 / 0.5 / 0.25 mm and there is no angular deflection.
 */

import { execFile } from 'node:child_process'
import { createHash } from 'node:crypto'
import fs from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'
import { promisify } from 'node:util'
import { and, desc, eq, inArray, isNull, sql } from 'drizzle-orm'
import { db } from '@cascadia/api/db'
import { takeFirst } from '@cascadia/api/db/take-first'
import { items, itemRelationships } from '@cascadia/api/db/schema/items'
import { vaultFiles } from '@cascadia/api/db/schema/vault'
import { JobService } from '@cascadia/api/jobs/JobService'
import { NonRetryableJobError } from '@cascadia/api/jobs/execution-errors'
import { cadConversionConfig } from '@cascadia/api/jobs/definitions/conversion/config'
import {
  CAD_DWG_CONVERTER_ENV_VAR,
  cadDwgConversionEnabled,
  cadDwgConverterModeFromEnv,
} from '@cascadia/api/jobs/definitions/conversion/dwg'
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

const execFileAsync = promisify(execFile)

/** The native converter release bundled in this test image. */
const DWG_CONVERTER_VERSION = 'acadrust 0.6.9'

/** Matches the size the Python worker's thumbnail renderer used. */
const THUMBNAIL_SIZE_PX = 512

/**
 * How long a conversion waiting for its turn stays parked before the retry
 * sweep delivers it anyway.
 *
 * Normally it never gets that far: the conversion ahead of it delivers it the
 * moment the slot is free ({@link deliverNextConversion}). This is what picks
 * the line back up when that hand-over is lost â€” the worker died between
 * freeing the slot and publishing, or the broker dropped the message â€” at the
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
 * - `retry` â€” the same file may well convert here next time: the host was
 *   short of memory, the converter process vanished, or the conversion ran
 *   out the clock. The job fails through the ordinary retry schedule.
 * - `final` â€” no converter would do better: OCCT read the file and refused
 *   it, or this worker has no converter installed. The job fails for good.
 * - `beyond-this-converter` â€” the file is outside what the wasm converter can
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
 * - `crashed`: retried. The child vanished without an answer â€” killed from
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
 * the line, ordered by when the conversion was requested. No job log line â€” a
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
 * Store one generated file and insert its vault row â€” or, on a retried
 * attempt, bring the row the earlier attempt wrote up to date.
 *
 * The storage path is keyed on the job id, so it is the same on every
 * attempt: a retry overwrites the bytes and must converge on the existing row
 * rather than hang a second copy of the model on the item. The row's size and
 * hash are rewritten with the bytes they describe, because a retry is a fresh
 * conversion and nothing promises it is byte-identical to the last one.
 *
 * A *fresh* conversion of a file the item already has a derivative of â€” the
 * "convert again" flow, a refreshed GLB/STL, a re-run after a converter
 * upgrade â€” is a new version of that derivative, not a second head. Migration
 * 0017 (`uq_vault_files_one_latest_main_head`) permits exactly one branchless
 * latest row per (item, lowercased original file name, applicability): the
 * insert here would otherwise fail the whole job with a duplicate-key error,
 * because it always writes `is_latest_version = true`. So the previous
 * main-head row for the same item/name/variant is demoted in the same
 * transaction as the insert â€” atomic, so a failed insert cannot leave the
 * file with no latest row. Branch output (`branchId` set) is exempt: a branch
 * row legitimately sits alongside the main head, and the index only covers
 * branchless rows.
 *
 * Exported for its regression test (`conversion.store.test.ts`); the handler
 * is the only production caller.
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
  storage: VaultStorage
}): Promise<{ fileId: string; reused: boolean }> {
  await options.storage.store(options.storagePath, options.data)

  const described = {
    fileSize: options.data.length,
    fileHash: sha256(options.data),
    mimeType: options.mimeType,
    metadata: options.metadata,
    cadMetadata: options.cadMetadata ?? null,
  }

  const existing = await db
    .update(vaultFiles)
    .set(described)
    .where(
      and(
        eq(vaultFiles.itemId, options.itemId),
        eq(vaultFiles.storagePath, options.storagePath),
        isNull(vaultFiles.deletedAt),
      ),
    )
    .returning({ id: vaultFiles.id })
  const existingId = existing[0]?.id
  if (existingId) return { fileId: existingId, reused: true }

  // Demote the previous main head and insert the new one as one unit. Two
  // statements were the failure: a fresh conversion inserted a second
  // `is_latest_version = true, branch_id IS NULL` row for a file that already
  // had one, and 0017's partial unique index rejected the insert â€” the
  // conversion job failed after the mesh had already been written to storage.
  // The demote only touches branchless rows: a branch conversion keeps its
  // behaviour (its row sits beside the main head, which the index exempts).
  const row = await db.transaction(async (tx) => {
    if (options.branchId === null) {
      await tx
        .update(vaultFiles)
        .set({
          isLatestVersion: false,
          // A superseded row is nobody's to edit or to show as the item's
          // scope default; 0017's own dedupe cleared the same flags.
          isCheckedOut: false,
          checkedOutBy: null,
          checkedOutAt: null,
          isItemThumbnail: false,
          isPrimaryModel: false,
        })
        .where(
          and(
            eq(vaultFiles.itemId, options.itemId),
            sql`lower(${vaultFiles.originalFileName}) = lower(${options.fileName})`,
            options.applicability
              ? eq(vaultFiles.applicability, options.applicability)
              : isNull(vaultFiles.applicability),
            eq(vaultFiles.isLatestVersion, true),
            isNull(vaultFiles.branchId),
            isNull(vaultFiles.deletedAt),
          ),
        )
    }

    return takeFirst(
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
          fileVersion: 1,
          isLatestVersion: true,
          uploadedBy: options.uploadedBy,
          applicability: options.applicability,
          fileCategory: options.fileCategory,
        })
        .returning({ id: vaultFiles.id }),
      'vault_files row',
    )
  })
  return { fileId: row.id, reused: false }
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

const DWG_XREF_DEPTH_ENV_VAR = 'CAD_DWG_XREF_DEPTH'

function xrefDepthFromEnv(): number {
  const raw = Number.parseInt(process.env[DWG_XREF_DEPTH_ENV_VAR] ?? '1', 10)
  if (!Number.isFinite(raw)) return 1
  return Math.min(4, Math.max(1, raw))
}

interface BomXrefRecord {
  path?: string
  blockName?: string
  basename?: string
  targetItemNumber?: string | null
  sha256?: string | null
}

interface BomSnapshot {
  xrefs?: Array<BomXrefRecord>
  sourceFileSha256?: string
}

interface XrefCounters {
  // Every counter is numeric; the index signature is what lets the object be
  // logged as structured fields (Record<string, unknown>) without a cast.
  [key: string]: number
  xrefDepth: number
  xrefRecords: number
  xrefStaged: number
  xrefUnresolved: number
  xrefReadFailed: number
  xrefShaMismatch: number
  xrefStagedBytes: number
  xrefSnapshotSource: number
  xrefFallbackBomChildren: number
  xrefFallbackFailed: number
}

interface StagedXrefs {
  mapPath: string | null
  counters: XrefCounters
  warnings: Array<string>
}

function firstRow<T>(rows: Array<T>): T | undefined {
  return rows[0]
}

function sha256Hex(data: Buffer): string {
  return createHash('sha256').update(data).digest('hex').toUpperCase()
}

/** Mirror the drawing's expected relative layout under the temp xref stage. */
function xrefLayoutPath(xrefPath: string, fallbackName: string): string {
  const normalized = xrefPath.replace(/\\/g, '/')
  if (/^[A-Za-z]:/.test(normalized) || normalized.startsWith('/')) {
    return path.join('abs', path.basename(normalized) || fallbackName)
  }
  const stripped = normalized.replace(/^(\.\.\/)+/, '').replace(/^\.\//, '')
  return stripped.length > 0 ? stripped : path.basename(fallbackName)
}

/**
 * Stage every xref the PDM knows for this drawing and write a converter map.
 *
 * The requirement is that all xrefs come from the PDM: the BOM snapshot on the
 * item names the targets, their item numbers and the expected DRAWING sha256;
 * the current DWG of each target item is copied out of the vault into a temp
 * root mirroring the drawing's relative layout. Nothing is written to the
 * vault, and a target that cannot be resolved is simply left out of the map â€”
 * the converter turns that into a placeholder node, so the job still completes.
 */
async function stageXrefs(options: {
  itemId: string
  temporaryDir: string
  storage: { retrieve: (storagePath: string) => Promise<Buffer> }
}): Promise<StagedXrefs> {
  const { itemId, temporaryDir, storage } = options
  const counters: XrefCounters = {
    xrefDepth: xrefDepthFromEnv(),
    xrefRecords: 0,
    xrefStaged: 0,
    xrefUnresolved: 0,
    xrefReadFailed: 0,
    xrefShaMismatch: 0,
    xrefStagedBytes: 0,
    xrefSnapshotSource: 0,
    xrefFallbackBomChildren: 0,
    xrefFallbackFailed: 0,
  }
  const warnings: Array<string> = []
  const snapshotRow = firstRow(
    await db
      .select()
      .from(vaultFiles)
      .where(
        and(
          eq(vaultFiles.itemId, itemId),
          sql`${vaultFiles.fileName} ilike '%bom.json'`,
          isNull(vaultFiles.deletedAt),
        ),
      )
      .orderBy(desc(vaultFiles.uploadedAt))
      .limit(1),
  )

  let records: Array<BomXrefRecord> = []
  if (snapshotRow) {
    const snapshotBytes = await storage.retrieve(snapshotRow.storagePath)
    const snapshot = JSON.parse(snapshotBytes.toString('utf8')) as BomSnapshot
    records = Array.isArray(snapshot.xrefs) ? snapshot.xrefs : []
    if (snapshot.sourceFileSha256) {
      // Informational only: the source file itself is verified elsewhere.
      counters.xrefSnapshotSource = snapshot.sourceFileSha256.length
    }
  } else {
    // Fallback without a snapshot: the item's own BOM children by item number,
    // each mapped to its current DWG (basename = item number + .dwg). A failure
    // here must never fail the conversion: without a snapshot the drawing
    // converts exactly like B1, xrefs simply stay placeholders.
    try {
      const edges = await db
        .select({ targetItemId: itemRelationships.targetId })
        .from(itemRelationships)
        .where(
          and(
            eq(itemRelationships.sourceId, itemId),
            eq(itemRelationships.relationshipType, 'BOM'),
          ),
        )
      const targetIds = edges
        .map((edge) => edge.targetItemId)
        .filter((id): id is string => typeof id === 'string')
      if (targetIds.length > 0) {
        const targetRows = await db
          .select({ itemNumber: items.itemNumber })
          .from(items)
          .where(inArray(items.id, targetIds))
        for (const row of targetRows) {
          if (!row.itemNumber) continue
          records.push({
            blockName: row.itemNumber,
            basename: `${row.itemNumber}.dwg`,
            targetItemNumber: row.itemNumber,
            path: `${row.itemNumber}.dwg`,
            sha256: null,
          })
        }
        counters.xrefFallbackBomChildren = records.length
      }
    } catch (error) {
      counters.xrefFallbackFailed = 1
      warnings.push(
        `no BOM snapshot and the BOM-children fallback failed (${error instanceof Error ? error.message : String(error)}); converting without staged xrefs`,
      )
      records = []
    }
  }
  counters.xrefRecords = records.length

  const stageRoot = path.join(temporaryDir, 'xrefs')
  const map: Record<string, string> = {}
  const targetCache = new Map<string, string | null>()
  const itemIdForNumber = async (number: string): Promise<string | null> => {
    const key = number.trim().toLowerCase()
    if (targetCache.has(key)) return targetCache.get(key) ?? null
    try {
      const row = firstRow(
        await db
          .select({ id: items.id })
          .from(items)
          .where(sql`lower(${items.itemNumber}) = ${key}`)
          .limit(1),
      )
      const id = row?.id ?? null
      targetCache.set(key, id)
      return id
    } catch {
      targetCache.set(key, null)
      return null
    }
  }

  for (const record of records) {
    const label = record.blockName ?? record.basename ?? record.path ?? 'xref'
    let targetItemId: string | null = null
    if (record.targetItemNumber)
      targetItemId = await itemIdForNumber(record.targetItemNumber)
    if (!targetItemId && record.basename) {
      targetItemId = await itemIdForNumber(
        record.basename.replace(/\.dwg$/i, ''),
      )
    }
    if (!targetItemId) {
      counters.xrefUnresolved++
      warnings.push(
        `xref ${label}: no PDM target item; the conversion will show a placeholder`,
      )
      continue
    }
    const dwgRow = firstRow(
      await db
        .select()
        .from(vaultFiles)
        .where(
          and(
            eq(vaultFiles.itemId, targetItemId),
            sql`${vaultFiles.originalFileName} ilike '%.dwg'`,
            isNull(vaultFiles.deletedAt),
          ),
        )
        .orderBy(desc(vaultFiles.uploadedAt))
        .limit(1),
    )
    if (!dwgRow) {
      counters.xrefUnresolved++
      warnings.push(
        `xref ${label}: target item has no DWG; the conversion will show a placeholder`,
      )
      continue
    }
    let bytes: Buffer
    try {
      bytes = await storage.retrieve(dwgRow.storagePath)
    } catch (error) {
      counters.xrefReadFailed++
      warnings.push(
        `xref ${label}: vault read failed (${error instanceof Error ? error.message : String(error)}); placeholder`,
      )
      continue
    }
    if (record.sha256) {
      const actual = sha256Hex(bytes)
      if (actual !== record.sha256.toUpperCase()) {
        counters.xrefShaMismatch++
        warnings.push(
          `xref ${label}: sha256 ${actual} differs from the snapshot ${record.sha256.toUpperCase()}; staging the current DWG anyway`,
        )
      }
    }
    const relative = xrefLayoutPath(
      record.path ?? record.basename ?? `${targetItemId}.dwg`,
      dwgRow.originalFileName ?? 'xref.dwg',
    )
    const staged = path.join(stageRoot, relative)
    await fs.mkdir(path.dirname(staged), { recursive: true })
    await fs.writeFile(staged, bytes)
    counters.xrefStaged++
    counters.xrefStagedBytes += bytes.length
    for (const key of [
      record.path,
      record.basename,
      record.blockName,
      record.targetItemNumber,
      path.basename(relative),
    ]) {
      if (key) map[key] = staged
    }
  }

  if (Object.keys(map).length === 0) {
    return { mapPath: null, counters, warnings }
  }
  const mapPath = path.join(temporaryDir, 'xref-map.json')
  await fs.writeFile(mapPath, JSON.stringify(map))
  return { mapPath, counters, warnings }
}

async function runDwgConverter(
  inputPath: string,
  outputDir: string,
  deflectionMm: number,
  timeoutMs: number,
  xref: { mapPath: string | null; depth: number },
): Promise<{
  childPid: number | null
  peakRssBytes: number | null
  glbBytes: number
  stlBytes: number
  withThumbnail: boolean
  withStl: boolean
  xref: Record<string, unknown> | null
  timings: {
    loadMs: number
    readMs: number
    convertMs: number
    totalMs: number
  }
}> {
  const binary = process.env.DWG_CONVERTER_PATH ?? '/app/dwg-converter'
  const startedAt = Date.now()
  try {
    await fs.access(binary)
  } catch {
    throw new Error(
      `The native DWG converter is not installed at ${binary}. ` +
        'Rebuild the jobs worker image with the acadrust stage.',
    )
  }
  try {
    const args = [
      inputPath,
      outputDir,
      '--tolerance',
      String(deflectionMm),
      '--xref-depth',
      String(xref.depth),
    ]
    if (xref.mapPath) {
      args.push('--xref-map', xref.mapPath)
    }
    await execFileAsync(binary, args, {
      timeout: timeoutMs,
      maxBuffer: 64 * 1024 * 1024,
    })
  } catch (error) {
    const text = error instanceof Error ? error.message : String(error)
    throw new Error(`acadrust conversion failed: ${text}`)
  }
  const glbPath = path.join(outputDir, 'input.glb')
  const glbBytes = (await fs.stat(glbPath)).size
  // The converter's report carries the xref counters; the worker logs them and
  // treats missing xrefs as warnings only (placeholders keep the job complete).
  let xrefReport: Record<string, unknown> | null = null
  try {
    const report = JSON.parse(
      await fs.readFile(path.join(outputDir, 'input.report.json'), 'utf8'),
    ) as Record<string, unknown>
    xrefReport = {
      xrefDepth: report.xrefDepth,
      xrefResolved: report.xrefResolved,
      xrefMissing: report.xrefMissing,
      xrefUnresolved: report.xrefUnresolved,
      xrefPlaceholders: report.xrefPlaceholders,
      xrefDepthTruncated: report.xrefDepthTruncated,
      xrefDepthTruncatedInstances: report.xrefDepthTruncatedInstances,
      xrefSkipped: report.xrefSkipped,
      xrefDocuments: report.xrefDocuments,
    }
  } catch {
    xrefReport = null
  }
  const elapsedMs = Date.now() - startedAt
  return {
    childPid: null,
    peakRssBytes: null,
    glbBytes,
    stlBytes: 0,
    withThumbnail: false,
    withStl: false,
    xref: xrefReport,
    timings: {
      loadMs: 0,
      readMs: 0,
      convertMs: elapsedMs,
      totalMs: elapsedMs,
    },
  }
}

/** Triangle/material counts from a native GLB, without rewriting its frame. */
function readNativeGlbStats(glb: Buffer): GlbNodeStats | null {
  try {
    const jsonLength = glb.readUInt32LE(12)
    const json = JSON.parse(
      glb.subarray(20, 20 + jsonLength).toString('utf8'),
    ) as {
      accessors?: Array<{ count?: number }>
      meshes?: Array<{
        primitives?: Array<{
          indices?: number
          attributes?: { POSITION?: number }
        }>
      }>
      nodes?: Array<unknown>
      materials?: Array<unknown>
    }
    let polygonCount = 0
    for (const mesh of json.meshes ?? []) {
      for (const primitive of mesh.primitives ?? []) {
        const accessor = primitive.indices ?? primitive.attributes?.POSITION
        if (accessor === undefined) continue
        polygonCount += Math.floor((json.accessors?.[accessor]?.count ?? 0) / 3)
      }
    }
    return {
      polygonCount,
      meshes: json.meshes?.length ?? 0,
      nodes: json.nodes?.length ?? 0,
      materials: json.materials?.length ?? 0,
      hasColors: false,
    }
  } catch {
    return null
  }
}

async function convertAndStore(
  plan: ConversionPlan,
): Promise<CadConversionResult> {
  const { payload, context, source, operation, converter, limits } = plan
  const [{ FileService }, { StorageFactory }] = await Promise.all([
    import('@cascadia/api/vault/services/FileService'),
    import('@cascadia/api/vault/storage/storage-factory'),
  ])

  // Rows queued before `outputFormats` existed carry none and mean both,
  // exactly as the Python worker reads them.
  const requestedFormats = new Set<CadOutputFormat>(
    payload.outputFormats ?? ['glb', 'stl'],
  )
  const deflectionMm = deflectionForQuality(payload.meshQuality)
  const software =
    operation === 'dwg'
      ? DWG_CONVERTER_VERSION
      : converter.release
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
    // the storage adapter â€” whichever backend holds it, and with the
    // adapter's own path checks â€” into this job's scratch directory.
    const inputPath = path.join(temporaryDir, `input.${operation}`)
    await fs.writeFile(inputPath, await storage.retrieve(source.storagePath))

    // All xrefs come from the PDM: stage the targets named by the item's BOM
    // snapshot (or its BOM children) before the converter runs. Missing targets
    // are warnings; the converter writes placeholder nodes for them.
    let xrefStage: StagedXrefs | null = null
    if (operation === 'dwg') {
      try {
        xrefStage = await stageXrefs({
          itemId: source.itemId,
          temporaryDir,
          storage,
        })
        await context.log.info('DWG xref staging', xrefStage.counters)
        for (const warning of xrefStage.warnings) {
          await context.log.warn(warning)
        }
      } catch (error) {
        // Staging is an enhancement: an item without a usable snapshot must
        // convert exactly like B1, not fail the job.
        xrefStage = null
        await context.log.warn(
          'DWG xref staging failed; converting without staged xrefs (placeholders)',
          { error: error instanceof Error ? error.message : String(error) },
        )
      }
    }

    const glbFileName = `${source.fileName}.glb`
    const stlFileName = `${source.fileName}.stl`
    // The native DWG converter writes its GLB beside the input it was given
    // (`input.glb`); the OCCT child writes `output.glb`.
    const glbPath = path.join(
      temporaryDir,
      operation === 'dwg' ? 'input.glb' : 'output.glb',
    )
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
      () => {
        if (operation === 'dwg') {
          return runDwgConverter(
            inputPath,
            temporaryDir,
            deflectionMm,
            plan.deadlineMs,
            {
              mapPath: xrefStage?.mapPath ?? null,
              depth: xrefStage?.counters.xrefDepth ?? xrefDepthFromEnv(),
            },
          )
        }
        return runConverterInChild({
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
        })
      },
    )
    await context.log.info('CAD converter finished', {
      childPid: run.childPid,
      peakRssMb: run.peakRssBytes === null ? null : megabytes(run.peakRssBytes),
      glbBytes: run.glbBytes,
      stlBytes: run.stlBytes,
      withThumbnail: run.withThumbnail,
      timings: run.timings,
      ...(run.xref ? { xref: run.xref } : {}),
    })
    if (run.xref) {
      const placeholders = Number(run.xref.xrefPlaceholders ?? 0)
      if (placeholders > 0) {
        await context.log.warn(
          `DWG xref placeholders: ${placeholders} reference(s) had no staged target; ` +
            'the conversion completed and those parts show as placeholders',
        )
      }
    }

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
    if (operation === 'dwg') {
      // The native converter writes the drawing's own frame and, in Phase B1, a
      // recursive node tree whose leaves carry their DWG handle chains. The GLB
      // is stored as written (its scene root is already the canonical
      // millimetre frame); the manifest sidecar becomes `cad_metadata.nodes`.
      glbStats = readNativeGlbStats(glb)
      const nodesPath = glbPath.replace(/\.glb$/i, '.nodes.json')
      try {
        const parsed: unknown = JSON.parse(await fs.readFile(nodesPath, 'utf8'))
        if (Array.isArray(parsed)) {
          nodeManifest = parsed as Array<CadNodeManifestEntry>
        } else {
          await context.log.warn('Native DWG node manifest was not an array', {
            nodesPath,
          })
        }
      } catch (error) {
        await context.log.warn(
          'Native DWG node manifest missing or unreadable; the GLB is stored ' +
            'without a part tree',
          {
            nodesPath,
            error: error instanceof Error ? error.message : String(error),
          },
        )
      }
    } else {
      try {
        // The wasm writer leaves glTF nodes as raw CAD names with no PLM
        // identity, in metres with the CAD's own axes; rewrite it into what
        // the viewer and /cad-nodes expect â€” unique part keys, and the frame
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
        storage,
      })
      glbFileId = stored.fileId
      storedFileIds.push(stored.fileId)
      storedFormats.push('glb')

      // The generated mesh is what the item's 3D view should open by
      // default. Idempotent, so safe on a retried attempt.
      await FileService.setPrimaryModel(stored.fileId, payload.userId)

      await context.log.info('GLB stored', {
        glbFileId: stored.fileId,
        fileName: glbFileName,
        size: glb.length,
        polygonCount: glbStats?.polygonCount ?? null,
        parts: nodeManifest.length,
        reused: stored.reused,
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
          storage,
        })
        stlFileId = stored.fileId
        storedFileIds.push(stored.fileId)
        storedFormats.push('stl')
        await context.log.info('STL stored', {
          stlFileId: stored.fileId,
          fileName: stlFileName,
          size: stl.length,
          polygonCount: stlTriangles,
          reused: stored.reused,
        })
      }
    }

    // Preview: a 'thumbnail' row under cad-output/<jobId>/, linked from every
    // stored output and from the source when it is on this item â€” the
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
          inArray(vaultFiles.id, [
            ...storedFileIds,
            ...(source.itemId === payload.itemId ? [payload.vaultFileId] : []),
          ]),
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
        : extension === '.dwg'
          ? 'dwg'
          : null
    if (!operation) {
      throw new NonRetryableJobError(
        `Unsupported CAD format: ${extension || '(none)'}. Supported formats: ` +
          'STEP (.step/.stp), IGES (.iges/.igs), DWG (.dwg)',
      )
    }

    if (
      operation === 'dwg' &&
      !cadDwgConversionEnabled(cadDwgConverterModeFromEnv())
    ) {
      throw new NonRetryableJobError(
        `DWG conversion is disabled on this deployment. ` +
          `Set ${CAD_DWG_CONVERTER_ENV_VAR}=acadrust on the jobs worker to enable it.`,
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

    // The native DWG converter has no OCCT assets: it is a single static
    // binary in this image, so the OCCT installation check does not apply.
    const converter =
      operation === 'dwg'
        ? { dir: '', childScript: '', release: DWG_CONVERTER_VERSION }
        : await findConverter()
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
