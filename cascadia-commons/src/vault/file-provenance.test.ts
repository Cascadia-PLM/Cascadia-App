// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Cascadia PLM LLC

import { describe, expect, it } from 'vitest'
import { primarySourceFileId, provenanceDepthByFileId } from './file-provenance'

/**
 * Derivative provenance ordering.
 *
 * The rule that matters is CAD-neutral: a native DWG exported to STEP and
 * converted to GLB is a chain of three files, and whichever format the source
 * happens to have, it is the source. The old hardcoded "DWG first, else the
 * flag" rule breaks as soon as the native format is not DWG — and the row that
 * carries `isPrimaryModel` is usually the GLB the viewer renders, not the file
 * the workshop opens.
 */
const row = (
  id: string,
  overrides: Partial<{
    derivativeSourceFileId: string | null
    fileVersion: number
    isLatestVersion: boolean
  }> = {},
) => ({ id, ...overrides })

describe('provenanceDepthByFileId', () => {
  it('counts the steps from the root of the chain', () => {
    const files = [
      row('dwg'),
      row('step', { derivativeSourceFileId: 'dwg' }),
      row('glb', { derivativeSourceFileId: 'step' }),
    ]
    expect(Object.fromEntries(provenanceDepthByFileId(files))).toEqual({
      dwg: 0,
      step: 1,
      glb: 2,
    })
  })

  it('does not inherit a depth from a source that is not in the list', () => {
    const files = [
      row('glb', { derivativeSourceFileId: 'deleted-source' }),
      row('pdf'),
    ]
    expect(Object.fromEntries(provenanceDepthByFileId(files))).toEqual({
      glb: 0,
      pdf: 0,
    })
  })

  it('stops at a cycle instead of recursing', () => {
    const files = [
      row('a', { derivativeSourceFileId: 'b' }),
      row('b', { derivativeSourceFileId: 'a' }),
    ]
    expect(provenanceDepthByFileId(files).get('a')).toBe(1)
    expect(provenanceDepthByFileId(files).get('b')).toBe(1)
  })
})

describe('primarySourceFileId', () => {
  it('answers the root of a chain, not the row the flag happens to be on', () => {
    const files = [
      row('glb', { derivativeSourceFileId: 'step', fileVersion: 1 }),
      row('step', { derivativeSourceFileId: 'dwg', fileVersion: 1 }),
      row('dwg', { fileVersion: 2 }),
    ]
    expect(primarySourceFileId(files)).toBe('dwg')
  })

  it('works with a non-DWG native format', () => {
    const files = [
      row('glb', { derivativeSourceFileId: 'sldprt', fileVersion: 1 }),
      row('sldprt', { fileVersion: 1 }),
    ]
    expect(primarySourceFileId(files)).toBe('sldprt')
  })

  it('answers null when nothing in the list is a source', () => {
    expect(primarySourceFileId([row('dwg'), row('pdf')])).toBeNull()
  })

  it('picks the newest current root when a list holds two chains', () => {
    const files = [
      row('glb-a', { derivativeSourceFileId: 'dwg-a', fileVersion: 1 }),
      row('dwg-a', { fileVersion: 1 }),
      row('glb-b', { derivativeSourceFileId: 'dwg-b', fileVersion: 1 }),
      row('dwg-b', { fileVersion: 2 }),
    ]
    expect(primarySourceFileId(files)).toBe('dwg-b')
  })
})
