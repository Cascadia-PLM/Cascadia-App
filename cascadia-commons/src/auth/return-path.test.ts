// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Cascadia PLM LLC

/**
 * Where signing in may send somebody. The value comes from an address anybody
 * can write, so the invariant is that a browser given the answer stays on this
 * site, however the value is spelled.
 */

import { describe, expect, it } from 'vitest'
import { safeReturnPath } from './return-path'

const SITE = 'https://plm.example.com'

describe('safeReturnPath', () => {
  it('keeps a path on this site, query and all', () => {
    const path = '/oauth/authorize?request=eyJhIjoxfQ&x=%2F%2Fy#z'
    expect(safeReturnPath(path)).toBe(path)
  })

  it.each([
    'https://evil.example',
    '//evil.example',
    '/\\evil.example',
    '\\\\evil.example',
    '/\t/evil.example',
    '\t//evil.example',
    '/\n/evil.example',
    ' //evil.example',
    '/x\\..\\..//evil.example',
    'javascript:alert(1)',
    'evil.example',
    '',
    null,
    undefined,
  ])('never leaves this site for %j', (value) => {
    expect(new URL(safeReturnPath(value), SITE).origin).toBe(SITE)
    expect(safeReturnPath(value)).toBe('/')
  })
})
