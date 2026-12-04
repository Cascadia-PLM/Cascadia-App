// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Cascadia PLM LLC

/**
 * CAD conversion, Node.js side: STEP/IGES to GLB through the OCCT 8.0.2
 * WebAssembly converter.
 *
 * This is the wasm replacement for the Python `cad-converter` worker
 * (`cascadia-workers-cad`). It keeps the same job type
 * (`conversion.cad.step-to-stl`), payload and vault result shape the Python
 * worker uses, so `POST /api/v1/files/:id/convert`, the jobs API and the
 * viewer need no change:
 *
 * - wait for the conversion lane (one conversion per process, and one across
 *   the fleet through a PostgreSQL advisory lock held for the whole job),
 * - check there is enough free memory for the converter,
 * - read the source file through the vault storage adapter,
 * - run the converter in a child process (`occt/occt-convert-child.js`) that
 *   the parent can SIGKILL on timeout or memory breach,
 * - write the GLB into the vault under `cad-output/<jobId>/` and insert the
 *   `vault_files` row the Python worker would have inserted,
 * - make it the item's primary CAD model,
 * - link a generated thumbnail when the converter emits one.
 *
 * A fresh stack therefore needs no pythonocc image: the converter runs inside
 * this worker's own image (see `cascadia-workers-job/Dockerfile`).
 *
 * Known deliberate limits versus the Python worker (all follow-ups for the
 * mainline change):
 * - `decompose: true` (one mesh per solid) is not supported yet; the job fails
 *   with a clear message instead of quietly producing a whole-file model,
 * - the wasm binding takes one linear deflection; the job's quality presets
 *   map to 1.0 / 0.5 / 0.25 mm (the Python worker also uses an angular
 *   deflection, which this binding does not expose).
 *
 * Single-flight in detail: a conversion is one native call using ~1.1 GB, so
 * two at once on one host is how a worker gets OOM-killed. There are two
 * gates, because there are two scopes:
 * - a per-process FIFO lane (`conversionLane`) serialises handlers in this
 *   worker, and reports progress while a job waits for it;
 * - a PostgreSQL session advisory lock (`cad-conversion`, held on a dedicated
 *   reserved connection) serialises across worker instances, and is auto-
 *   released by the server if this process dies.
 * Other job types are unaffected: the worker's concurrency pool still runs
 * them, and a waiting conversion reports that it is waiting rather than
 * blocking the event loop.
 */

import { createHash } from 'node:crypto'
import { fork } from 'node:child_process'
import { readFileSync } from 'node:fs'
import fs from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'
import { and, eq, isNull } from 'drizzle-orm'
import { db } from '@cascadia/api/db'
import { takeFirst } from '@cascadia/api/db/take-first'
import { vaultFiles } from '@cascadia/api/db/schema/vault'
import { JobService } from '@cascadia/api/jobs/JobService'
import { NonRetryableJobError } from '@cascadia/api/jobs/execution-errors'
import { cadConverterModeFromEnv } from '@cascadia/api/jobs/definitions/conversion/mode'
import { forwardedJobResult } from '../worker/forwarded'
import {
  cadConversionLimitsFromEnv,
  checkCadConversion,
  deflectionForQuality,
  projectCadConversion,
} from './conversion-limits'
import { rewriteGlbNodeKeys } from './glb-nodes'
import type { CadNodeManifestEntry } from './glb-nodes'
import type { OptionApplicability } from '@cascadia/commons/types/variants'
import type {
  CadConversionPayload,
  CadConversionResult,
  CadOutputFormat,
} from '@cascadia/api/jobs/definitions/conversion/types'
import type { JobContext, JobHandler } from '@cascadia/api/jobs/types'

/** Matches the size the Python worker's thumbnail renderer used. */
const THUMBNAIL_WIDTH = 512
const THUMBNAIL_HEIGHT = 512
/**
 * Hard deadline for one conversion, enforced by SIGKILL from the parent. The
 * job type's own timeout (10 minutes) is the outer bound; this one is the same
 * by default but is the one that actually stops the process.
 */
const CONVERSION_TIMEOUT_MS = Number(
  process.env.OCCT_CONVERT_TIMEOUT_MS ?? 600_000,
)
const RSS_POLL_MS = 1000
/**
 * Fixed key for the cluster-wide CAD conversion advisory lock. Any stable
 * 32-bit value works; `'CADC'` makes it identifiable in pg_locks.
 */
const CONVERSION_ADVISORY_LOCK_KEY = 0x43414443

const GLB_MAGIC = 0x46546c67
const GLB_JSON_CHUNK = 0x4e4f534a

interface ConverterReply {
  ok: boolean
  error?: string
  rc?: number
  withThumbnail?: boolean
  thumbnailBytes?: number
  withStl?: boolean
  stlBytes?: number
  glbBytes?: number
  rssBytes?: number
  timings?: {
    loadMs: number
    readMs: number
    convertMs: number
    totalMs: number
  }
}

interface ConversionJob {
  converterDir: string
  childScript: string
  operation: 'step' | 'iges'
  inputPath: string
  glbPath: string
  thumbnailPath: string | null
  stlPath: string | null
  binaryStl: boolean
  thumbnailWidth: number
  thumbnailHeight: number
  deflectionMm: number
}

interface ChildRunResult {
  reply: ConverterReply
  childPid: number | null
  peakRssBytes: number | null
}

interface MemorySnapshot {
  availableBytes: number
  source: string
}

/**
 * A connection reserved from the pool for the whole job, so the session-level
 * advisory lock is taken and released on the same backend.
 */
interface ReservedDatabaseConnection {
  unsafe: (
    query: string,
    params?: Array<unknown>,
  ) => Promise<Array<Record<string, unknown>>>
  release: () => void
}

interface ReservedDatabaseClient {
  reserve: () => Promise<ReservedDatabaseConnection>
}

/** The cadMetadata shape the schema accepts, including the assembly manifest. */
type VaultCadMetadata = NonNullable<
  (typeof vaultFiles.$inferInsert)['cadMetadata']
>

interface GlbStats {
  polygonCount: number
  meshes: number
  nodes: number
  materials: number
  hasColors: boolean
}

/** The glTF JSON subset this metadata reader needs. */
interface GltfJson {
  meshes?: Array<{ primitives?: Array<Record<string, unknown>> }>
  nodes?: Array<unknown>
  materials?: Array<unknown>
  accessors?: Array<{ count?: number }>
}

/**
 * Locate the converter assets.
 *
 * The image bakes them at `/app/occt` and sets `OCCT_WASM_DIR`. In a source
 * checkout the worker runs from the repo root (`npm run jobs:worker:dev`), so
 * the workspace-relative copy is the second candidate. Failing loudly here is
 * deliberate: without the `.wasm` every conversion fails, and an empty
 * directory would otherwise surface as an Emscripten abort per job.
 */
async function resolveConverterDir(): Promise<string> {
  const candidates = [
    process.env.OCCT_WASM_DIR,
    path.resolve(process.cwd(), 'cascadia-workers-job/occt'),
    '/app/occt',
  ].filter((candidate): candidate is string => Boolean(candidate))

  for (const candidate of candidates) {
    try {
      await fs.access(path.join(candidate, 'occt-convert.js'))
      await fs.access(path.join(candidate, 'occt-convert.wasm'))
      await fs.access(path.join(candidate, 'occt-convert-child.js'))
      return candidate
    } catch {
      // try the next candidate
    }
  }

  throw new Error(
    'OCCT wasm converter assets not found. Set OCCT_WASM_DIR to the directory ' +
      'holding occt-convert.js, occt-convert.wasm and occt-convert-child.js ' +
      `(searched: ${candidates.join(', ')}).`,
  )
}

/**
 * Count what the vault metadata wants to know from the GLB.
 *
 * The numbers come from the glTF document itself — nodes, meshes, materials and
 * triangles — so the app can show and sort a model without parsing a 12 MB
 * binary. A GLB that will not parse is still storable; this returns null and
 * the caller writes the file with the counts it could not derive left off.
 */
function readGlbStats(glb: Buffer): GlbStats | null {
  try {
    if (glb.length < 20 || glb.readUInt32LE(0) !== GLB_MAGIC) return null
    if (glb.readUInt32LE(4) !== 2) return null
    const jsonLength = glb.readUInt32LE(12)
    if (glb.readUInt32LE(16) !== GLB_JSON_CHUNK) return null
    if (20 + jsonLength > glb.length) return null
    const gltf = JSON.parse(
      glb.subarray(20, 20 + jsonLength).toString('utf8'),
    ) as GltfJson

    let polygonCount = 0
    for (const mesh of gltf.meshes ?? []) {
      for (const primitive of mesh.primitives ?? []) {
        const indices = primitive.indices
        const attributes = primitive.attributes as
          Record<string, unknown> | undefined
        const positionAccessor = attributes?.POSITION
        const accessorIndex =
          typeof indices === 'number'
            ? indices
            : typeof positionAccessor === 'number'
              ? positionAccessor
              : undefined
        const count =
          accessorIndex === undefined
            ? 0
            : (gltf.accessors?.[accessorIndex]?.count ?? 0)
        polygonCount += Math.floor(count / 3)
      }
    }

    const materials = gltf.materials?.length ?? 0
    return {
      polygonCount,
      meshes: gltf.meshes?.length ?? 0,
      nodes: gltf.nodes?.length ?? 0,
      materials,
      hasColors: materials > 0,
    }
  } catch {
    return null
  }
}

function sha256(data: Buffer): string {
  return createHash('sha256').update(data).digest('hex')
}

/** Triangle count from a binary STL header (80-byte preamble + uint32 count). */
function readBinaryStlTriangleCount(stl: Buffer): number {
  return stl.length < 84 ? 0 : stl.readUInt32LE(80)
}

// ============================================================================
// Single-flight
// ============================================================================

/**
 * FIFO mutex. One conversion per process: the job type's handler is the only
 * user, and a conversion uses ~1.1 GB, so a second one in the same process is
 * never worth running concurrently.
 */
class ConversionLane {
  private tail: Promise<void> = Promise.resolve()

  async acquire(signal: AbortSignal): Promise<() => void> {
    const previous = this.tail
    let releaseCurrent: () => void = () => {}
    const current = new Promise<void>((resolve) => {
      releaseCurrent = resolve
    })
    this.tail = previous.then(
      () => current,
      () => current,
    )

    await previous
    if (signal.aborted) {
      releaseCurrent()
      throw new Error('CAD conversion cancelled while waiting for the lane')
    }
    return releaseCurrent
  }
}

const conversionLane = new ConversionLane()

function abortableDelay(ms: number, signal: AbortSignal): Promise<void> {
  return new Promise((resolve, reject) => {
    if (signal.aborted) {
      reject(new Error('CAD conversion cancelled while waiting for the lock'))
      return
    }
    const timer = setTimeout(() => {
      signal.removeEventListener('abort', onAbort)
      resolve()
    }, ms)
    const onAbort = () => {
      clearTimeout(timer)
      reject(new Error('CAD conversion cancelled while waiting for the lock'))
    }
    signal.addEventListener('abort', onAbort, { once: true })
  })
}

function lockClientFromDb(): ReservedDatabaseClient {
  const client = (db as unknown as { $client?: ReservedDatabaseClient }).$client
  if (!client || typeof client.reserve !== 'function') {
    throw new Error(
      'CAD conversion advisory lock needs the postgres-js client on db.$client',
    )
  }
  return client
}

/**
 * Take the cluster-wide conversion lock and return its release function.
 *
 * `pg_try_advisory_lock` in a poll rather than a blocking `pg_advisory_lock`
 * so a waiting job can report progress and be cancelled; the lock is a session
 * lock on a reserved connection, so it survives across the job's own queries
 * and is released even if the process dies (the backend goes away with it).
 */
async function acquireConversionLock(
  context: JobContext,
): Promise<() => Promise<void>> {
  const connection = await lockClientFromDb().reserve()
  let held = false
  try {
    for (;;) {
      const rows = await connection.unsafe(
        'SELECT pg_try_advisory_lock($1) AS locked',
        [CONVERSION_ADVISORY_LOCK_KEY],
      )
      if (rows[0]?.locked === true) {
        held = true
        break
      }
      await context.updateProgress(
        2,
        'Waiting for the in-flight CAD conversion to finish...',
      )
      await abortableDelay(1000, context.signal)
    }
  } catch (error) {
    if (!held) connection.release()
    throw error
  }

  return async () => {
    try {
      await connection.unsafe('SELECT pg_advisory_unlock($1)', [
        CONVERSION_ADVISORY_LOCK_KEY,
      ])
    } finally {
      connection.release()
    }
  }
}

// ============================================================================
// Memory
// ============================================================================

async function readTextFile(filePath: string): Promise<string | null> {
  try {
    return (await fs.readFile(filePath, 'utf8')).trim()
  } catch {
    return null
  }
}

function positiveNumber(raw: string | null): number | null {
  if (raw === null) return null
  const value = Number(raw)
  return Number.isFinite(value) && value > 0 ? value : null
}

/**
 * Free memory this process could actually use.
 *
 * cgroup v2 first (the normal case in a container), then cgroup v1, then
 * `/proc/meminfo` for a host process. Returns null where none of those exist
 * (Windows/macOS development), and the caller logs that the pre-flight is
 * unavailable rather than guessing.
 */
async function readMemorySnapshot(): Promise<MemorySnapshot | null> {
  const cgroupV2Limit = await readTextFile('/sys/fs/cgroup/memory.max')
  const cgroupV2Usage = await readTextFile('/sys/fs/cgroup/memory.current')
  if (cgroupV2Limit !== null && cgroupV2Usage !== null) {
    const limit = cgroupV2Limit === 'max' ? null : positiveNumber(cgroupV2Limit)
    const usage = positiveNumber(cgroupV2Usage)
    if (limit !== null && usage !== null) {
      return { availableBytes: limit - usage, source: 'cgroup-v2' }
    }
    // Unlimited cgroup: fall through to the host view below.
  }

  const cgroupV1Limit = await readTextFile(
    '/sys/fs/cgroup/memory/memory.limit_in_bytes',
  )
  const cgroupV1Usage = await readTextFile(
    '/sys/fs/cgroup/memory/memory.usage_in_bytes',
  )
  const v1Limit = positiveNumber(cgroupV1Limit)
  const v1Usage = positiveNumber(cgroupV1Usage)
  if (
    v1Limit !== null &&
    v1Usage !== null &&
    v1Limit < Number.MAX_SAFE_INTEGER
  ) {
    return { availableBytes: v1Limit - v1Usage, source: 'cgroup-v1' }
  }

  const meminfo = await readTextFile('/proc/meminfo')
  if (meminfo) {
    const match = /^MemAvailable:\s+(\d+)\s+kB$/m.exec(meminfo)
    const kilobytes = positiveNumber(match?.[1] ?? null)
    if (kilobytes !== null) {
      return { availableBytes: kilobytes * 1024, source: 'proc-meminfo' }
    }
  }

  return null
}

function megabytes(bytes: number): number {
  return Math.round((bytes / (1024 * 1024)) * 10) / 10
}

/** Resident set size of a child process, read from procfs where available. */
function readProcessRssBytes(pid: number): number | null {
  if (process.platform !== 'linux') return null
  try {
    const status = readFileSync(`/proc/${pid}/status`, 'utf8')
    const match = /^VmRSS:\s+(\d+)\s+kB$/m.exec(status)
    const kilobytes = match?.[1] === undefined ? null : Number(match[1])
    return kilobytes === null || !Number.isFinite(kilobytes)
      ? null
      : kilobytes * 1024
  } catch {
    return null
  }
}

// ============================================================================
// Child process
// ============================================================================

/**
 * Run one conversion in a child process and wait for exactly one outcome.
 *
 * The parent owns the hard boundary the requirement asks for: a 10-minute
 * deadline (`OCCT_CONVERT_TIMEOUT_MS`), a resident-memory ceiling
 * (`OCCT_MAX_RSS_MB`) polled once a second, and job cancellation. Any of the
 * three SIGKILLs the child, so a wedged native call cannot hold gigabytes after
 * its deadline. The child's single IPC reply is the only success path.
 */
/**
 * The child gets only the variables it needs. It is single-purpose code that
 * loads one wasm module and writes a few files: passing the whole worker
 * environment (DATABASE_URL, RABBITMQ_URL, S3 credentials, …) to it would give
 * a memory-corruption bug in native OCCT code a credential store it never
 * needed. Windows needs its own few names to resolve a DLL and a temp dir;
 * everything else is dropped.
 */
function childEnvironment(job: ConversionJob): NodeJS.ProcessEnv {
  const allowed = [
    'PATH',
    'HOME',
    'TMPDIR',
    'TEMP',
    'TMP',
    'LANG',
    'LC_ALL',
    'SYSTEMROOT',
    'WINDIR',
    'PATHEXT',
    'COMSPEC',
  ]
  const env: NodeJS.ProcessEnv = {}
  for (const name of allowed) {
    const value = process.env[name]
    if (value !== undefined) env[name] = value
  }
  env.CASCADIA_OCCT_JOB = JSON.stringify(job)
  return env
}

function runConverterInChild(options: {
  job: ConversionJob
  signal: AbortSignal
  maxRssBytes: number
}): Promise<ChildRunResult> {
  const { job, signal, maxRssBytes } = options

  return new Promise<ChildRunResult>((resolve, reject) => {
    const child = fork(job.childScript, [], {
      env: childEnvironment(job),
      // stdin/stdout are not used; stderr is kept for a failure message.
      stdio: ['ignore', 'ignore', 'pipe', 'ipc'],
    })

    let settled = false
    let stderrTail = ''
    let peakRssBytes: number | null = null
    const childPid = child.pid ?? null

    const stop = () => {
      try {
        child.kill('SIGKILL')
      } catch {
        // already gone
      }
    }

    let deadline: NodeJS.Timeout | undefined

    const settle = (fn: () => void) => {
      if (settled) return
      settled = true
      if (deadline !== undefined) clearTimeout(deadline)
      clearInterval(rssMonitor)
      signal.removeEventListener('abort', onAbort)
      fn()
    }

    child.stderr?.on('data', (chunk: Buffer) => {
      stderrTail = `${stderrTail}${chunk.toString()}`.slice(-4000)
    })

    const rssMonitor = setInterval(() => {
      const pid = child.pid
      if (pid === undefined) return
      const rss = readProcessRssBytes(pid)
      if (rss === null) return
      peakRssBytes = peakRssBytes === null ? rss : Math.max(peakRssBytes, rss)
      if (rss > maxRssBytes) {
        stop()
        settle(() =>
          reject(
            new Error(
              `CAD conversion killed: child process used ${megabytes(rss)} MB ` +
                `(limit ${megabytes(maxRssBytes)} MB)`,
            ),
          ),
        )
      }
    }, RSS_POLL_MS)

    const onAbort = () => {
      stop()
      settle(() => reject(new Error('CAD conversion cancelled')))
    }

    // Start the clock when the child exists, not when the fork is requested.
    // Queueing for a PID, module load and IPC handshake are startup costs; a
    // conversion that never got scheduled must not spend its 10-minute budget
    // before the first instruction runs.
    child.once('spawn', () => {
      deadline = setTimeout(() => {
        stop()
        settle(() =>
          reject(
            new Error(
              `CAD conversion timed out after ${CONVERSION_TIMEOUT_MS} ms ` +
                '(child process killed)',
            ),
          ),
        )
      }, CONVERSION_TIMEOUT_MS)
    })

    signal.addEventListener('abort', onAbort, { once: true })
    if (signal.aborted) {
      onAbort()
      return
    }

    child.once('message', (message: ConverterReply) => {
      if (message.ok) {
        settle(() =>
          resolve({
            reply: message,
            childPid,
            peakRssBytes,
          }),
        )
      } else {
        stop()
        settle(() =>
          reject(new Error(message.error ?? 'CAD conversion failed')),
        )
      }
    })
    child.once('error', (error) => {
      stop()
      settle(() => reject(error))
    })
    child.once('exit', (code) => {
      settle(() =>
        reject(
          new Error(
            `CAD conversion child exited before replying (code ${code})` +
              (stderrTail ? `: ${stderrTail}` : ''),
          ),
        ),
      )
    })
  })
}

// ============================================================================
// Vault writes
// ============================================================================

/**
 * Insert (or, on a retried attempt, reuse) one generated vault row.
 *
 * The storage path is stable across attempts because it is keyed on the job id,
 * so looking it up first makes a retry converge on the row the failed attempt
 * wrote instead of duplicating the model on the item.
 */
async function storeGeneratedFile(options: {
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
  storage: { store: (path: string, data: Buffer) => Promise<void> }
  /** The backend that actually stored the bytes, for the vault_files row. */
  storageType: 'local' | 's3'
}): Promise<{ fileId: string; reused: boolean }> {
  const existing = await db
    .select({ id: vaultFiles.id })
    .from(vaultFiles)
    .where(
      and(
        eq(vaultFiles.itemId, options.itemId),
        eq(vaultFiles.storagePath, options.storagePath),
        isNull(vaultFiles.deletedAt),
      ),
    )
    .limit(1)

  await options.storage.store(options.storagePath, options.data)

  const existingId = existing[0]?.id
  if (existingId) return { fileId: existingId, reused: true }

  const row = takeFirst(
    await db
      .insert(vaultFiles)
      .values({
        itemId: options.itemId,
        branchId: options.branchId,
        fileName: options.fileName,
        originalFileName: options.fileName,
        fileSize: options.data.length,
        mimeType: options.mimeType,
        fileHash: sha256(options.data),
        storageType: options.storageType,
        storagePath: options.storagePath,
        fileVersion: 1,
        isLatestVersion: true,
        uploadedBy: options.uploadedBy,
        metadata: options.metadata,
        applicability: options.applicability,
        fileCategory: options.fileCategory,
        cadMetadata: options.cadMetadata,
      })
      .returning(),
    'vault_files row',
  )

  return { fileId: row.id, reused: false }
}

/**
 * Hand this job to the Python converter (`CAD_CONVERTER=multi` only).
 *
 * The handler returns the worker's forwarded signal: the job row is back to
 * 'queued' and published on the fallback key, so the worker acknowledges the
 * delivery without completing or failing the row.
 */
async function forwardToPythonConverter(
  context: JobContext,
  reason: string,
): Promise<CadConversionResult> {
  await context.log.warn('Forwarding CAD conversion to the Python converter', {
    reason,
  })
  await context.updateProgress(5, 'Forwarding to the Python CAD converter...')
  await JobService.forwardToPythonCadConverter(context.jobId)
  return forwardedJobResult() as unknown as CadConversionResult
}

export const cadConversionHandler: JobHandler<
  CadConversionPayload,
  CadConversionResult
> = {
  type: 'conversion.cad.step-to-stl',

  async execute(
    payload: CadConversionPayload,
    context: JobContext,
  ): Promise<CadConversionResult> {
    const startedAt = Date.now()

    const [{ FileService }, { StorageFactory }] = await Promise.all([
      import('@cascadia/api/vault/services/FileService'),
      import('@cascadia/api/vault/storage/storage-factory'),
    ])

    const source = await FileService.getFileMetadata(payload.vaultFileId)
    if (!source || source.deletedAt) {
      throw new Error(`Vault file not found: ${payload.vaultFileId}`)
    }

    const extension = path.extname(source.originalFileName).toLowerCase()
    const operation = ['.step', '.stp'].includes(extension)
      ? 'step'
      : ['.iges', '.igs'].includes(extension)
        ? 'iges'
        : null
    if (!operation) {
      throw new Error(
        `Unsupported CAD format: ${extension || '(none)'}. Supported formats: STEP (.step/.stp), IGES (.iges/.igs)`,
      )
    }

    if (payload.decompose) {
      if (cadConverterModeFromEnv() === 'multi') {
        return await forwardToPythonConverter(
          context,
          'decompose is not supported by the OCCT wasm converter',
        )
      }
      throw new NonRetryableJobError(
        'decompose is not supported by the OCCT wasm converter path; ' +
          'run CAD_CONVERTER=python or multi to decompose assemblies',
      )
    }

    // A derived file on the same Part keeps the source's configuration (the
    // Python worker's rule). Output directed at another item cannot assume
    // that item's option vocabulary is compatible, so it stays common.
    const outputApplicability =
      payload.itemId === source.itemId ? source.applicability : null
    const branchId = payload.outputBranchId ?? null

    // Pre-flight before the lane and before any child process: a file the
    // wasm32 converter cannot finish must never be started at all. The size
    // limits, memory factors and time factors live in `conversion-limits.ts`;
    // the projection and available RAM are logged on the job so an operator can
    // see why a file was refused.
    const limits = cadConversionLimitsFromEnv()
    const deflectionMm = deflectionForQuality(payload.meshQuality)
    const projection = projectCadConversion(
      operation,
      source.fileSize,
      limits,
      payload.meshQuality,
    )
    await context.updateProgress(2, 'Checking conversion capacity...')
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
      memorySource: memory?.source ?? null,
    })
    if (memory === null) {
      await context.log.warn(
        'Free-memory pre-flight unavailable on this platform; relying on the ' +
          'child process memory ceiling',
      )
    }
    const gate = checkCadConversion(
      projection,
      availableBytes,
      limits,
      CONVERSION_TIMEOUT_MS,
    )
    if (!gate.ok) {
      await context.log.error(
        'CAD conversion rejected by the size/memory policy',
        { message: gate.message },
      )
      if (cadConverterModeFromEnv() === 'multi') {
        return await forwardToPythonConverter(
          context,
          gate.message ?? 'size/memory policy refused the file',
        )
      }
      // The message is user-facing: it is what the job's error/status shows
      // the person who uploaded the file. No retry can change a size verdict.
      throw new NonRetryableJobError(
        gate.message ?? 'File exceeds conversion limits',
      )
    }

    // One conversion per process first, then one across the fleet.
    const releaseLane = await conversionLane.acquire(context.signal)
    try {
      const releaseConversionLock = await acquireConversionLock(context)
      try {
        const converterDir = await resolveConverterDir()
        const storage = await StorageFactory.createFromSettings()
        const temporaryDir = await fs.mkdtemp(
          path.join(os.tmpdir(), 'cad-wasm-conv-'),
        )

        try {
          // Resolve the source into a real path the child process can read.
          // Local vault storage means the bytes are already on this
          // filesystem; another adapter (S3) hands them back as bytes for a
          // temp copy instead.
          const normalizedStoragePath = source.storagePath.replace(/\\/g, '/')
          let inputPath = path.resolve(
            await StorageFactory.getVaultRoot(),
            normalizedStoragePath,
          )
          try {
            await fs.access(inputPath)
          } catch {
            inputPath = path.join(temporaryDir, 'input')
            await fs.writeFile(
              inputPath,
              await storage.retrieve(normalizedStoragePath),
            )
          }

          await context.log.info('CAD conversion started', {
            vaultFileId: payload.vaultFileId,
            fileName: source.originalFileName,
            fileSize: source.fileSize,
            operation,
            converter: 'occt-wasm',
            deflectionMm,
            requestedQuality: payload.meshQuality,
            timeoutMs: CONVERSION_TIMEOUT_MS,
            maxRssMb: megabytes(limits.maxRssBytes),
          })
          await context.updateProgress(
            10,
            `Converting ${source.originalFileName} to GLB (OCCT wasm)...`,
          )

          const glbFileName = `${source.fileName}.glb`
          const glbPath = path.join(temporaryDir, glbFileName)
          const stlFileName = `${source.fileName}.stl`
          const stlPath = path.join(temporaryDir, stlFileName)
          const thumbnailPath = path.join(temporaryDir, 'thumbnail.png')

          let conversionRun: ChildRunResult
          try {
            conversionRun = await runConverterInChild({
              maxRssBytes: limits.maxRssBytes,
              signal: context.signal,
              job: {
                converterDir,
                childScript: path.join(converterDir, 'occt-convert-child.js'),
                operation,
                inputPath,
                glbPath,
                // The converter emits a JPEG-free PNG raster in-process (no
                // Xvfb/browser); the handler links it to the source and outputs.
                thumbnailPath,
                stlPath,
                binaryStl: true,
                thumbnailWidth: THUMBNAIL_WIDTH,
                thumbnailHeight: THUMBNAIL_HEIGHT,
                deflectionMm,
              },
            })
          } catch (error) {
            const message =
              error instanceof Error ? error.message : String(error)
            // A cancel is the operator's decision, not a converter failure.
            if (
              cadConverterModeFromEnv() === 'multi' &&
              !/cancelled/i.test(message)
            ) {
              return await forwardToPythonConverter(context, message)
            }
            throw error
          }
          const { reply, childPid, peakRssBytes } = conversionRun

          await context.log.info('CAD conversion child finished', {
            childPid,
            peakRssMb: peakRssBytes === null ? null : megabytes(peakRssBytes),
            withThumbnail: reply.withThumbnail ?? false,
            withStl: reply.withStl ?? false,
            stlBytes: reply.stlBytes ?? null,
            timings: reply.timings,
          })
          if (!reply.withThumbnail) {
            await context.log.warn(
              'Converter produced no thumbnail (this converter build has no ' +
                'WithThumbnail binding); the item keeps its existing or no preview',
            )
          }

          // The formats this job was asked to store. Rows queued before the
          // field existed carry none and mean both, exactly as the Python
          // worker reads them; the core route always sends it.
          const requestedFormats = new Set<CadOutputFormat>(
            payload.outputFormats ?? ['glb', 'stl'],
          )

          const vaultDir = `cad-output/${context.jobId}`
          const storedFormats: Array<CadOutputFormat> = []
          let stlFallback = false

          let glb: Buffer | null = null
          let glbStats: GlbStats | null = null
          let nodeManifest: Array<CadNodeManifestEntry> = []
          if (requestedFormats.has('glb')) {
            try {
              const rawGlb = await fs.readFile(glbPath)
              // The wasm writer leaves glTF nodes as raw CAD names with no
              // PLM identity; rewrite them into the unique-key form the viewer
              // and /cad-nodes expect (raises the file size by a few KB, so
              // hash and store the rewritten bytes, never the raw ones).
              let jsonChunkBytesBefore = 0
              let jsonChunkBytesAfter = 0
              try {
                const rewritten = rewriteGlbNodeKeys(rawGlb)
                glb = rewritten.glb
                glbStats = rewritten.stats
                nodeManifest = rewritten.nodes
                jsonChunkBytesBefore = rewritten.jsonBytesBefore
                jsonChunkBytesAfter = rewritten.jsonBytesAfter
              } catch (error) {
                await context.log.warn(
                  'GLB node-key rewrite failed; storing the converter output as-is',
                  {
                    error:
                      error instanceof Error ? error.message : String(error),
                  },
                )
                glb = rawGlb
                glbStats = readGlbStats(rawGlb)
              }
              const uniqueNodeKeys = new Set(
                nodeManifest.map((entry) => entry.nodeKey),
              ).size
              await context.log.info('GLB node structure', {
                nodeManifestEntries: nodeManifest.length,
                uniqueNodeKeys,
                jsonChunkBytesBefore,
                jsonChunkBytesAfter,
                glbBytesBefore: rawGlb.length,
                glbBytesAfter: glb.length,
              })
            } catch (error) {
              await context.log.warn(
                'The converter produced no GLB for this source; falling back to STL',
                {
                  error: error instanceof Error ? error.message : String(error),
                },
              )
            }
          }
          await context.updateProgress(90, 'Storing output files...')

          let glbStored: { fileId: string; reused: boolean } | null = null
          if (glb !== null) {
            glbStored = await storeGeneratedFile({
              itemId: payload.itemId,
              branchId,
              storagePath: `${vaultDir}/${glbFileName}`,
              fileName: glbFileName,
              mimeType: 'model/gltf-binary',
              fileCategory: 'cad_model',
              data: glb,
              uploadedBy: payload.userId,
              applicability: outputApplicability,
              metadata: {
                software: 'occt-wasm (OCCT 8.0.2)',
                conversionJobId: context.jobId,
                deflectionMm,
                requestedQuality: payload.meshQuality,
              },
              cadMetadata: glbStats
                ? {
                    software: 'occt-wasm (OCCT 8.0.2)',
                    polygonCount: glbStats.polygonCount,
                    hasColors: glbStats.hasColors,
                    ...(nodeManifest.length > 0 ? { nodes: nodeManifest } : {}),
                  }
                : {
                    software: 'occt-wasm (OCCT 8.0.2)',
                    ...(nodeManifest.length > 0 ? { nodes: nodeManifest } : {}),
                  },
              storage,
              storageType: storage.type,
            })
            storedFormats.push('glb')

            // The generated mesh is what the item's 3D view should open by
            // default. Go through the service, not a pair of raw updates: it
            // keeps the previous-primary clear and the file action log in one
            // place. Safe on a retried attempt that reused the row.
            await FileService.setPrimaryModel(glbStored.fileId, payload.userId)

            await context.log.info('GLB stored', {
              glbFileId: glbStored.fileId,
              fileName: glbFileName,
              size: glb.length,
              polygonCount: glbStats?.polygonCount ?? null,
              meshes: glbStats?.meshes ?? null,
              materials: glbStats?.materials ?? null,
              hasColors: glbStats?.hasColors ?? null,
              reused: glbStored.reused,
            })
          }

          // STL goes through the same vault convention the Python worker used,
          // and is what `outputFileIds` carries for contract parity. It is
          // stored when asked for, and as the fallback when none of the
          // requested formats could be produced (GLB-only asked of a source
          // with no GLB, say) — never silently dropping a conversion's output.
          const stlFileIds: Array<string> = []
          let stlTriangles: number | null = null
          const shouldStoreStl =
            requestedFormats.has('stl') || storedFormats.length === 0
          if (shouldStoreStl) {
            if (!reply.withStl) {
              await context.log.warn(
                'The converter produced no STL for this source; nothing to fall back to',
              )
            } else {
              const stl = await fs.readFile(stlPath)
              stlTriangles = readBinaryStlTriangleCount(stl)
              const stlStored = await storeGeneratedFile({
                itemId: payload.itemId,
                branchId,
                storagePath: `${vaultDir}/${stlFileName}`,
                fileName: stlFileName,
                mimeType: 'model/stl',
                fileCategory: 'cad_model',
                data: stl,
                uploadedBy: payload.userId,
                applicability: outputApplicability,
                metadata: {
                  software: 'occt-wasm (OCCT 8.0.2)',
                  conversionJobId: context.jobId,
                  deflectionMm,
                  requestedQuality: payload.meshQuality,
                  format: 'stl',
                },
                cadMetadata: {
                  software: 'occt-wasm (OCCT 8.0.2)',
                  polygonCount: stlTriangles,
                },
                storage,
                storageType: storage.type,
              })
              stlFileIds.push(stlStored.fileId)
              stlFallback = !requestedFormats.has('stl')
              storedFormats.push('stl')
              await context.log.info('STL stored', {
                stlFileId: stlStored.fileId,
                fileName: stlFileName,
                size: stl.length,
                polygonCount: stlTriangles,
                reused: stlStored.reused,
                fallback: stlFallback,
              })
            }
          }

          if (storedFormats.length === 0) {
            throw new Error(
              'CAD conversion produced none of the requested output formats' +
                ` (requested: ${[...requestedFormats].join(', ')})`,
            )
          }

          // Thumbnail: same vault convention the Python worker used — a
          // 'thumbnail' category row under cad-output/<jobId>/, linked from
          // the source file and every stored output through thumbnail_file_id.
          let thumbnailFileId: string | undefined
          if (reply.withThumbnail) {
            const thumbnail = await fs.readFile(thumbnailPath)
            const thumbnailStored = await storeGeneratedFile({
              itemId: payload.itemId,
              branchId,
              storagePath: `${vaultDir}/thumbnail.png`,
              fileName: 'thumbnail.png',
              mimeType: 'image/png',
              fileCategory: 'thumbnail',
              data: thumbnail,
              uploadedBy: payload.userId,
              applicability: outputApplicability,
              metadata: { software: 'occt-wasm (OCCT 8.0.2)' },
              storage,
              storageType: storage.type,
            })
            thumbnailFileId = thumbnailStored.fileId
            const linkedFileIds = [
              ...(glbStored ? [glbStored.fileId] : []),
              ...stlFileIds,
            ]

            if (source.itemId === payload.itemId) {
              await db
                .update(vaultFiles)
                .set({ thumbnailFileId })
                .where(eq(vaultFiles.id, payload.vaultFileId))
            }
            for (const fileId of linkedFileIds) {
              await db
                .update(vaultFiles)
                .set({ thumbnailFileId })
                .where(eq(vaultFiles.id, fileId))
            }

            await context.log.info('Thumbnail stored', {
              thumbnailFileId,
              size: thumbnail.length,
            })
          }

          const conversionTimeMs = Date.now() - startedAt
          const polygonCount = glbStats?.polygonCount ?? stlTriangles ?? 0
          // One component per named node for an assembly; a flat model has no
          // manifest and is one body. The Python worker's decomposition count
          // is the only place this has previously been more than 1.
          const totalParts = nodeManifest.length > 0 ? nodeManifest.length : 1
          await context.updateProgress(100, 'Conversion complete')
          await context.log.info('CAD conversion completed', {
            glbFileIds: glbStored ? [glbStored.fileId] : [],
            outputFileIds: stlFileIds,
            storedFormats,
            stlFallback,
            polygonCount,
            conversionTimeMs,
            thumbnailFileId: thumbnailFileId ?? null,
          })

          return {
            // Contract parity with the Python worker: STL ids in
            // `outputFileIds`, the viewer's GLB in `glbFileIds`.
            outputFileIds: stlFileIds,
            totalParts,
            polygonCount,
            conversionTimeMs,
            glbFileIds: glbStored ? [glbStored.fileId] : [],
            storedFormats,
            ...(stlFallback ? { stlFallback: true } : {}),
            ...(thumbnailFileId ? { thumbnailFileId } : {}),
          }
        } finally {
          await fs.rm(temporaryDir, { recursive: true, force: true })
        }
      } finally {
        await releaseConversionLock()
      }
    } finally {
      releaseLane()
    }
  },
}
