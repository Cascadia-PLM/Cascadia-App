// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Cascadia PLM LLC

/**
 * How much memory a CAD conversion could actually use right now, and how much
 * its child process is using.
 *
 * Both read Linux's own accounting files and report `null` anywhere those do
 * not exist (Windows and macOS development machines). `null` means "cannot
 * tell", never zero: the caller skips the pre-flight and relies on the child's
 * memory ceiling instead of guessing.
 */

import { readFileSync } from 'node:fs'
import fs from 'node:fs/promises'

export interface MemorySnapshot {
  availableBytes: number
  /** Which accounting the number came from, for the job log. */
  source: string
}

/** The raw text of each accounting file, or `null` where it does not exist. */
export interface MemoryReadings {
  cgroupV2Max: string | null
  cgroupV2Current: string | null
  cgroupV2Stat: string | null
  cgroupV1Limit: string | null
  cgroupV1Usage: string | null
  cgroupV1Stat: string | null
  meminfo: string | null
}

/**
 * A cgroup v1 hierarchy with no limit reports one anyway: the page-rounded
 * maximum of a signed 64-bit integer. Anything this large is "unlimited".
 */
const CGROUP_V1_UNLIMITED_BYTES = 2 ** 60

function nonNegativeNumber(raw: string | null | undefined): number | null {
  if (raw === null || raw === undefined) return null
  const text = raw.trim()
  if (text === '') return null
  const value = Number(text)
  return Number.isFinite(value) && value >= 0 ? value : null
}

/** One `name value` line out of a cgroup `memory.stat` file. */
function statValue(stat: string | null, name: string): number | null {
  if (stat === null) return null
  const match = new RegExp(`^${name}\\s+(\\d+)$`, 'm').exec(stat)
  return nonNegativeNumber(match?.[1])
}

/**
 * What a cgroup has left: its limit, less what it is charged for, plus the
 * part of that charge the kernel gives back on demand.
 *
 * The last term is the one that matters. A cgroup is charged for the page
 * cache its processes fill, and a worker that has just read and written a few
 * large files carries hundreds of megabytes of it. `limit - usage` counts all
 * of that as taken, and a host with gigabytes to spare then refuses
 * conversions for want of memory. `inactive_file` is the cache the kernel
 * reclaims first, and subtracting it is how `docker stats` reports usage too.
 */
function cgroupAvailableBytes(
  limit: number | null,
  usage: number | null,
  reclaimable: number | null,
): number | null {
  if (limit === null || usage === null) return null
  return Math.max(limit - Math.max(usage - (reclaimable ?? 0), 0), 0)
}

/**
 * Free memory this process could use, from the accounting files' contents.
 *
 * The answer is the tightest of two views. The cgroup says what the container
 * is still allowed; `/proc/meminfo` says what the machine still has. Either
 * can be the real constraint — a container allowed 8 GB on a host with 1 GB
 * free cannot have 8 GB — so both are read and the smaller wins. A cgroup with
 * no limit contributes nothing, and the host's figure stands alone.
 */
export function availableMemoryFrom(
  readings: MemoryReadings,
): MemorySnapshot | null {
  const candidates: Array<MemorySnapshot> = []

  // cgroup v2 writes the literal `max` for "no limit", which is not a number
  // and so drops out here.
  const v2 = cgroupAvailableBytes(
    nonNegativeNumber(readings.cgroupV2Max),
    nonNegativeNumber(readings.cgroupV2Current),
    statValue(readings.cgroupV2Stat, 'inactive_file'),
  )
  if (v2 !== null) candidates.push({ availableBytes: v2, source: 'cgroup-v2' })

  const v1Limit = nonNegativeNumber(readings.cgroupV1Limit)
  const v1 = cgroupAvailableBytes(
    v1Limit !== null && v1Limit < CGROUP_V1_UNLIMITED_BYTES ? v1Limit : null,
    nonNegativeNumber(readings.cgroupV1Usage),
    statValue(readings.cgroupV1Stat, 'total_inactive_file'),
  )
  if (v1 !== null) candidates.push({ availableBytes: v1, source: 'cgroup-v1' })

  const memAvailableKb = nonNegativeNumber(
    /^MemAvailable:\s+(\d+)\s+kB$/m.exec(readings.meminfo ?? '')?.[1],
  )
  if (memAvailableKb !== null) {
    candidates.push({
      availableBytes: memAvailableKb * 1024,
      source: 'proc-meminfo',
    })
  }

  let tightest: MemorySnapshot | null = null
  for (const candidate of candidates) {
    if (tightest === null || candidate.availableBytes < tightest.availableBytes)
      tightest = candidate
  }
  return tightest
}

async function readTextFile(filePath: string): Promise<string | null> {
  try {
    return await fs.readFile(filePath, 'utf8')
  } catch {
    return null
  }
}

/** Read the accounting files and report the memory free right now. */
export async function readMemorySnapshot(): Promise<MemorySnapshot | null> {
  const [
    cgroupV2Max,
    cgroupV2Current,
    cgroupV2Stat,
    cgroupV1Limit,
    cgroupV1Usage,
    cgroupV1Stat,
    meminfo,
  ] = await Promise.all([
    readTextFile('/sys/fs/cgroup/memory.max'),
    readTextFile('/sys/fs/cgroup/memory.current'),
    readTextFile('/sys/fs/cgroup/memory.stat'),
    readTextFile('/sys/fs/cgroup/memory/memory.limit_in_bytes'),
    readTextFile('/sys/fs/cgroup/memory/memory.usage_in_bytes'),
    readTextFile('/sys/fs/cgroup/memory/memory.stat'),
    readTextFile('/proc/meminfo'),
  ])
  return availableMemoryFrom({
    cgroupV2Max,
    cgroupV2Current,
    cgroupV2Stat,
    cgroupV1Limit,
    cgroupV1Usage,
    cgroupV1Stat,
    meminfo,
  })
}

/**
 * Resident set size of another process, from procfs.
 *
 * Synchronous on purpose: it runs on a one-second timer next to a child that
 * may be within a poll of its ceiling, and one small procfs read is cheaper
 * than the bookkeeping for overlapping asynchronous ones.
 */
export function readProcessRssBytes(pid: number): number | null {
  if (process.platform !== 'linux') return null
  try {
    const status = readFileSync(`/proc/${pid}/status`, 'utf8')
    const kilobytes = nonNegativeNumber(
      /^VmRSS:\s+(\d+)\s+kB$/m.exec(status)?.[1],
    )
    return kilobytes === null ? null : kilobytes * 1024
  } catch {
    return null
  }
}

export function megabytes(bytes: number): number {
  return Math.round((bytes / (1024 * 1024)) * 10) / 10
}
