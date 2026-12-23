// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Cascadia PLM LLC

/**
 * How the pool's two settings are read
 *
 * Data-integrity gate, one step removed: a pool of a size nobody asked for is
 * found out when every write has stopped. A setting is right or refused; what
 * an installed `DATABASE_URL` already says is made good and reported.
 *
 * Run: npx vitest run cascadia-api/src/db/connection-settings.test.ts
 */

import { describe, expect, it, vi } from 'vitest'
import {
  resolveIdleTransactionTimeoutMs,
  resolvePoolMax,
} from './connection-settings'

describe('the pool size', () => {
  it.each([
    // [DATABASE_POOL_MAX, ?max=, size, whether it is worth a warning]
    [undefined, undefined, 10, false],
    ['', undefined, 10, false],
    ['25', undefined, 25, false],
    ['25', '40', 25, false],
    ['', '40', 40, false],
    ['2', '1', 2, false],
    [undefined, '1', 2, true],
    [undefined, '0', 10, true],
    [undefined, 'many', 10, true],
    [undefined, '4.5', 10, true],
    [undefined, '', 10, true],
  ])('%s with ?max=%s is %s', (setting, urlMax, size, warned) => {
    const warn = vi.fn()

    expect(resolvePoolMax({ setting, urlMax, warn })).toBe(size)
    expect(warn).toHaveBeenCalledTimes(warned ? 1 : 0)
  })

  it.each(['1', '0', '-5', '4.5', '1e3', 'ten', '10 connections'])(
    'is not %s',
    (setting) => {
      expect(() =>
        resolvePoolMax({ setting, urlMax: '40', warn: vi.fn() }),
      ).toThrow('DATABASE_POOL_MAX')
    },
  )
})

describe('the limit on an idle transaction', () => {
  it.each([
    [undefined, 60_000],
    ['', 60_000],
    ['5000', 5_000],
    ['0', 0],
  ])('%s is %s ms', (setting, limit) => {
    expect(resolveIdleTransactionTimeoutMs(setting)).toBe(limit)
  })

  it.each(['-1', '1min', '0.5', '2147483648'])('is not %s', (setting) => {
    expect(() => resolveIdleTransactionTimeoutMs(setting)).toThrow(
      'DATABASE_IDLE_TRANSACTION_TIMEOUT_MS',
    )
  })
})
