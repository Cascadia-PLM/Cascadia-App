// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Cascadia PLM LLC

/**
 * Runs one OCCT conversion in a child process and reports exactly one outcome.
 *
 * The conversion is a single synchronous native call that can hold gigabytes
 * for minutes, so the parent owns the boundary: a deadline, a resident-memory
 * ceiling polled once a second, and the job's abort signal. Any of the three
 * SIGKILLs the child — a wedged native call cannot outlive its deadline, and
 * when the process is gone every byte of its wasm heap is returned. The
 * child's one IPC reply is the only success path.
 *
 * Each way of not succeeding has a `kind`, because the handler has to decide
 * what a failure means (fail the job for good, retry it, hand it to another
 * converter) and must not do that by reading error text.
 */

import { fork } from 'node:child_process'
import fs from 'node:fs/promises'
import path from 'node:path'
import { megabytes, readProcessRssBytes } from './conversion-memory'

// ============================================================================
// The converter installation
// ============================================================================

export interface ConverterInstall {
  /** Directory holding the Emscripten factory and its `.wasm`. */
  dir: string
  /** The child entry point beside them. */
  childScript: string
  /**
   * The pinned release the assets were fetched from, read from the pin file
   * that ships beside them (`v8.0.2-wasm.2-cascadia.3`). `null` when a
   * hand-assembled directory has no pin file.
   */
  release: string | null
}

const CONVERTER_FILES = [
  'occt-convert.js',
  'occt-convert.wasm',
  'occt-convert-child.js',
]

/**
 * Where the converter may be, in order: `OCCT_WASM_DIR` (the image sets it to
 * `/app/occt`), then the workspace copy a source checkout fills with
 * `npm run occt:fetch` — the worker runs from the repository root there.
 */
export function converterSearchPath(): Array<string> {
  return [
    process.env.OCCT_WASM_DIR,
    path.resolve(process.cwd(), 'cascadia-workers-job/occt'),
  ].filter((candidate): candidate is string => Boolean(candidate))
}

/**
 * Locate the converter, or `null` when no candidate directory holds all of
 * it. The `.wasm` is not in the repository, so a checkout that never ran
 * `npm run occt:fetch` is the ordinary way to get `null`.
 */
export async function findConverter(): Promise<ConverterInstall | null> {
  for (const dir of converterSearchPath()) {
    try {
      await Promise.all(
        CONVERTER_FILES.map((file) => fs.access(path.join(dir, file))),
      )
    } catch {
      continue
    }
    let release: string | null = null
    try {
      const pins = await fs.readFile(
        path.join(dir, 'converter-release.env'),
        'utf8',
      )
      release = /^OCCT_WASM_VERSION=(\S+)$/m.exec(pins)?.[1] ?? null
    } catch {
      // no pin file beside the assets
    }
    return {
      dir,
      childScript: path.join(dir, 'occt-convert-child.js'),
      release,
    }
  }
  return null
}

// ============================================================================
// One conversion
// ============================================================================

/**
 * - `cancelled` — the job's signal aborted: an admin cancelled it, the job
 *   type's timeout fired, or the worker is shutting down. Not the converter's
 *   failure, and never a reason to try the file elsewhere.
 * - `timeout` — the deadline passed and the child was killed.
 * - `memory` — the child crossed its resident-memory ceiling and was killed.
 * - `converter` — the converter ran and said no: OCCT could not read or mesh
 *   the file.
 * - `crashed` — the child went away without replying (killed from outside, a
 *   wasm abort, a failure to start).
 */
export type ConversionChildFailure =
  'cancelled' | 'timeout' | 'memory' | 'converter' | 'crashed'

export class ConversionChildError extends Error {
  constructor(
    readonly kind: ConversionChildFailure,
    message: string,
    /** The child's stack or stderr tail: for the job log, not the user. */
    readonly detail?: string,
  ) {
    super(message)
    this.name = 'ConversionChildError'
  }
}

/** What the child is asked to do. JSON-serialisable: it travels in the env. */
export interface ConversionChildJob {
  /** Directory holding `occt-convert.js` and its `.wasm`. */
  converterDir: string
  operation: 'step' | 'iges'
  inputPath: string
  glbPath: string
  /** `null` skips the preview raster. */
  thumbnailPath: string | null
  /** `null` skips the STL, which is a second full pass over the source. */
  stlPath: string | null
  binaryStl: boolean
  thumbnailWidth: number
  thumbnailHeight: number
  deflectionMm: number
}

/** The child's single IPC message. */
interface ConverterReply {
  ok: boolean
  error?: string
  stack?: string
  withThumbnail?: boolean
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

export interface ConversionChildResult {
  withThumbnail: boolean
  withStl: boolean
  glbBytes: number | null
  stlBytes: number | null
  timings: ConverterReply['timings'] | null
  childPid: number | null
  /** Highest resident size seen by the poller; `null` where procfs is absent. */
  peakRssBytes: number | null
  /**
   * Xref staging counters from a native DWG conversion; absent for the OCCT
   * child, which has no xref concept.
   */
  xref?: Record<string, unknown> | null
}

const RSS_POLL_MS = 1000

/**
 * The child gets only the variables it needs. It is single-purpose code that
 * loads one wasm module and writes a few files: handing it the worker's whole
 * environment (DATABASE_URL, RABBITMQ_URL, S3 credentials, …) would give a
 * memory-corruption bug in native OCCT code a credential store it never
 * needed. Windows needs a few names of its own to resolve a DLL and a temp
 * directory; everything else is dropped.
 */
function childEnvironment(job: ConversionChildJob): NodeJS.ProcessEnv {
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

export function runConverterInChild(options: {
  /** The CommonJS entry point to fork (`occt/occt-convert-child.js`). */
  childScript: string
  job: ConversionChildJob
  signal: AbortSignal
  timeoutMs: number
  maxRssBytes: number
}): Promise<ConversionChildResult> {
  const { childScript, job, signal, timeoutMs, maxRssBytes } = options

  return new Promise<ConversionChildResult>((resolve, reject) => {
    const child = fork(childScript, [], {
      env: childEnvironment(job),
      // Not the parent's: the worker may run under a TypeScript loader, an
      // inspector or a heap flag, and none of those belong in a process whose
      // whole job is one wasm call.
      execArgv: [],
      // stdin/stdout are unused; stderr is kept for a failure's detail.
      stdio: ['ignore', 'ignore', 'pipe', 'ipc'],
    })

    let settled = false
    let stderrTail = ''
    let peakRssBytes: number | null = null
    let deadline: NodeJS.Timeout | undefined
    const childPid = child.pid ?? null

    const kill = () => {
      try {
        child.kill('SIGKILL')
      } catch {
        // already gone
      }
    }

    const settle = (outcome: () => void) => {
      if (settled) return
      settled = true
      if (deadline !== undefined) clearTimeout(deadline)
      clearInterval(rssMonitor)
      signal.removeEventListener('abort', onAbort)
      outcome()
    }

    const fail = (
      kind: ConversionChildFailure,
      message: string,
      detail?: string,
    ) => {
      kill()
      settle(() => reject(new ConversionChildError(kind, message, detail)))
    }

    child.stderr?.on('data', (chunk: Buffer) => {
      stderrTail = `${stderrTail}${chunk.toString()}`.slice(-4000)
    })

    const rssMonitor = setInterval(() => {
      if (child.pid === undefined) return
      const rss = readProcessRssBytes(child.pid)
      if (rss === null) return
      peakRssBytes = peakRssBytes === null ? rss : Math.max(peakRssBytes, rss)
      if (rss > maxRssBytes) {
        fail(
          'memory',
          `CAD conversion stopped: the converter used ${megabytes(rss)} MB, ` +
            `over its ${megabytes(maxRssBytes)} MB limit`,
        )
      }
    }, RSS_POLL_MS)

    const onAbort = () => fail('cancelled', 'CAD conversion cancelled')

    // The clock starts when the child exists, not when the fork is asked for:
    // waiting for a PID is not conversion time.
    child.once('spawn', () => {
      deadline = setTimeout(() => {
        fail(
          'timeout',
          `CAD conversion stopped: the converter was still running after ` +
            `${Math.round(timeoutMs / 1000)} s`,
        )
      }, timeoutMs)
    })

    signal.addEventListener('abort', onAbort, { once: true })
    if (signal.aborted) {
      onAbort()
      return
    }

    child.once('message', (message: ConverterReply) => {
      if (!message.ok) {
        fail(
          'converter',
          message.error ?? 'The CAD converter could not convert this file',
          message.stack,
        )
        return
      }
      // The child exits by itself once its reply is flushed.
      settle(() =>
        resolve({
          withThumbnail: message.withThumbnail ?? false,
          withStl: message.withStl ?? false,
          glbBytes: message.glbBytes ?? null,
          stlBytes: message.stlBytes ?? null,
          timings: message.timings ?? null,
          childPid,
          peakRssBytes,
        }),
      )
    })
    child.once('error', (error) => {
      fail('crashed', `CAD converter could not start: ${error.message}`)
    })
    // 'close', not 'exit': it is emitted once the IPC channel and stderr have
    // both drained, so a child that replied and exited in the same instant
    // has had its reply delivered before this runs (and settled already), and
    // one that died has its whole stderr in the tail.
    child.once('close', (code, exitSignal) => {
      fail(
        'crashed',
        'CAD converter exited before finishing ' +
          `(${exitSignal ? `signal ${exitSignal}` : `code ${code}`})`,
        stderrTail || undefined,
      )
    })
  })
}
