// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Cascadia PLM LLC

/**
 * How much memory a conversion may count on
 *
 * Complex-algorithm gate. The number this produces decides whether a
 * conversion starts, and both ways of getting it wrong are quiet: counting
 * reclaimable page cache as used refuses files on a host with gigabytes to
 * spare, and trusting a container limit the machine cannot honour starts a
 * conversion that gets the worker OOM-killed. The inputs are the literal
 * contents of the kernel's accounting files, so every case here is one a real
 * host produces.
 *
 * Run: npx vitest run cascadia-workers-job/src/handlers/conversion-memory.test.ts
 */

import { describe, expect, it } from 'vitest'
import { availableMemoryFrom } from './conversion-memory'
import type { MemoryReadings } from './conversion-memory'

const MB = 1024 * 1024
const GB = 1024 * MB

const NOTHING: MemoryReadings = {
  cgroupV2Max: null,
  cgroupV2Current: null,
  cgroupV2Stat: null,
  cgroupV1Limit: null,
  cgroupV1Usage: null,
  cgroupV1Stat: null,
  meminfo: null,
}

function meminfo(availableBytes: number): string {
  return [
    'MemTotal:       32768000 kB',
    'MemFree:          812000 kB',
    `MemAvailable:   ${availableBytes / 1024} kB`,
    'Buffers:          204800 kB',
  ].join('\n')
}

function v2Stat(inactiveFileBytes: number): string {
  return [
    'anon 734003200',
    'file 1610612736',
    `inactive_file ${inactiveFileBytes}`,
    'active_file 104857600',
  ].join('\n')
}

describe('availableMemoryFrom', () => {
  it('reports nothing where no accounting file exists', () => {
    // Windows and macOS. `null` is "cannot tell" and must not become zero,
    // which would refuse every conversion on a development machine.
    expect(availableMemoryFrom(NOTHING)).toBeNull()
  })

  it('does not count reclaimable page cache against a cgroup v2 limit', () => {
    // A 4 GB container charged for 3 GB, of which 2 GB is cache the kernel
    // drops on demand: 3 GB is available, not 1 GB.
    const snapshot = availableMemoryFrom({
      ...NOTHING,
      cgroupV2Max: `${4 * GB}\n`,
      cgroupV2Current: `${3 * GB}\n`,
      cgroupV2Stat: v2Stat(2 * GB),
    })
    expect(snapshot).toEqual({ availableBytes: 3 * GB, source: 'cgroup-v2' })
  })

  it('counts the whole charge when the cgroup reports no reclaimable cache', () => {
    const snapshot = availableMemoryFrom({
      ...NOTHING,
      cgroupV2Max: `${4 * GB}\n`,
      cgroupV2Current: `${3 * GB}\n`,
    })
    expect(snapshot?.availableBytes).toBe(1 * GB)
  })

  it('never reports more than the limit, or less than nothing', () => {
    const cacheLargerThanCharge = availableMemoryFrom({
      ...NOTHING,
      cgroupV2Max: `${4 * GB}\n`,
      cgroupV2Current: `${1 * GB}\n`,
      cgroupV2Stat: v2Stat(2 * GB),
    })
    expect(cacheLargerThanCharge?.availableBytes).toBe(4 * GB)

    const overLimit = availableMemoryFrom({
      ...NOTHING,
      cgroupV2Max: `${1 * GB}\n`,
      cgroupV2Current: `${2 * GB}\n`,
    })
    expect(overLimit?.availableBytes).toBe(0)
  })

  it('takes the host figure when the container limit is the larger promise', () => {
    // Allowed 8 GB by its cgroup, on a machine with 1 GB left.
    const snapshot = availableMemoryFrom({
      ...NOTHING,
      cgroupV2Max: `${8 * GB}\n`,
      cgroupV2Current: `${512 * MB}\n`,
      meminfo: meminfo(1 * GB),
    })
    expect(snapshot).toEqual({ availableBytes: 1 * GB, source: 'proc-meminfo' })
  })

  it('takes the container figure when the host has more than the container may use', () => {
    const snapshot = availableMemoryFrom({
      ...NOTHING,
      cgroupV2Max: `${2 * GB}\n`,
      cgroupV2Current: `${1 * GB}\n`,
      meminfo: meminfo(24 * GB),
    })
    expect(snapshot).toEqual({ availableBytes: 1 * GB, source: 'cgroup-v2' })
  })

  it('falls back to the host figure for an unlimited cgroup, v2 or v1', () => {
    const v2Unlimited = availableMemoryFrom({
      ...NOTHING,
      cgroupV2Max: 'max\n',
      cgroupV2Current: `${3 * GB}\n`,
      meminfo: meminfo(6 * GB),
    })
    expect(v2Unlimited).toEqual({
      availableBytes: 6 * GB,
      source: 'proc-meminfo',
    })

    // cgroup v1 spells "no limit" as a page-rounded 2^63.
    const v1Unlimited = availableMemoryFrom({
      ...NOTHING,
      cgroupV1Limit: '9223372036854771712\n',
      cgroupV1Usage: `${3 * GB}\n`,
      meminfo: meminfo(6 * GB),
    })
    expect(v1Unlimited).toEqual({
      availableBytes: 6 * GB,
      source: 'proc-meminfo',
    })
  })

  it('reads a cgroup v1 limit with its own name for reclaimable cache', () => {
    const snapshot = availableMemoryFrom({
      ...NOTHING,
      cgroupV1Limit: `${4 * GB}\n`,
      cgroupV1Usage: `${3 * GB}\n`,
      cgroupV1Stat: ['cache 2147483648', `total_inactive_file ${1 * GB}`].join(
        '\n',
      ),
    })
    expect(snapshot).toEqual({ availableBytes: 2 * GB, source: 'cgroup-v1' })
  })
})
