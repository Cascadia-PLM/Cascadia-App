// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Cascadia PLM LLC

import { describe, expect, it } from 'vitest'
import {
  currentVersionOf,
  primaryFileIds,
  provenanceDepthByFileId,
} from './file-provenance'
import type { FileProvenanceRow } from './file-provenance'

/**
 * Derivative provenance: what a list shows as primary, and what it calls a
 * source.
 *
 * Two facts shape every case. A link names one *version* of its source while a
 * list holds them all, and `isPrimaryModel` usually sits on the GLB, because
 * the converter puts it there for the viewer.
 */
const row = (
  id: string,
  overrides: Partial<FileProvenanceRow> = {},
): FileProvenanceRow => ({
  id,
  itemId: 'item',
  fileName: id,
  originalFileName: overrides.fileName ?? id,
  fileVersion: 1,
  isLatestVersion: true,
  uploadedAt: '2026-01-01T00:00:00Z',
  ...overrides,
})

const from = (derivativeSourceFileId: string) => ({ derivativeSourceFileId })
const primary = (...files: Array<FileProvenanceRow>) => [
  ...primaryFileIds(files),
]

describe('provenanceDepthByFileId', () => {
  const depths = (...files: Array<FileProvenanceRow>) =>
    Object.fromEntries(provenanceDepthByFileId(files))

  it('counts the steps from the root of the chain', () => {
    expect(
      depths(row('dwg'), row('step', from('dwg')), row('glb', from('step'))),
    ).toEqual({ dwg: 0, step: 1, glb: 2 })
  })

  it('still calls a file derived when its source is not in the list', () => {
    expect(depths(row('glb', from('deleted-source')), row('pdf'))).toEqual({
      glb: 1,
      pdf: 0,
    })
  })

  it('stops at a cycle instead of recursing', () => {
    expect(depths(row('a', from('b')), row('b', from('a')))).toEqual({
      a: 1,
      b: 1,
    })
  })
})

describe('currentVersionOf', () => {
  const old = row('old', { fileName: 'a.step', isLatestVersion: false })

  it('finds the version that replaced an older one', () => {
    const next = row('new', { fileName: 'a.step', fileVersion: 2 })
    expect(currentVersionOf([old, next], old)).toBe(next)
  })

  it('finds a fresh upload that replaced it, which starts at version 1 again', () => {
    const v3 = { ...old, fileVersion: 3 }
    const fresh = row('new', { fileName: 'A.step' })
    expect(currentVersionOf([v3, fresh], v3)).toBe(fresh)
  })

  it('stays with the same executions when two files share a name', () => {
    const forLong = { any: [{ option: 'length', value: 'long' }] }
    const other = row('other', { fileName: 'a.step', fileVersion: 9 })
    const same = row('same', {
      fileName: 'a.step',
      fileVersion: 2,
      applicability: forLong,
    })
    const oldLong = { ...old, applicability: forLong }
    expect(currentVersionOf([oldLong, other, same], oldLong)).toBe(same)
  })

  it('answers null when there is none', () => {
    expect(currentVersionOf([old, row('b.step')], old)).toBeNull()
  })
})

describe('primaryFileIds', () => {
  it('follows the flagged GLB back to the native file, whatever its format', () => {
    for (const native of ['a.dwg', 'a.sldprt', 'a.FCStd']) {
      expect(
        primary(
          row('glb', { ...from('step'), isPrimaryModel: true }),
          row('step', from(native)),
          row(native),
        ),
      ).toEqual([native])
    }
  })

  it('answers the current version of a source that was checked in again', () => {
    expect(
      primary(
        row('glb', { ...from('v1'), isPrimaryModel: true }),
        row('v1', { fileName: 'a.sldprt', isLatestVersion: false }),
        row('v2', { fileName: 'a.sldprt', fileVersion: 2 }),
      ),
    ).toEqual(['v2'])
  })

  it('answers the current version when the flag stayed on an older one', () => {
    expect(
      primary(
        row('v1', {
          fileName: 'a.sldprt',
          isLatestVersion: false,
          isPrimaryModel: true,
        }),
        row('v2', { fileName: 'a.sldprt', fileVersion: 2 }),
        row('flat.dxf'),
      ),
    ).toEqual(['v2'])
  })

  it('stops at the last file it can still see', () => {
    expect(
      primary(
        row('glb', { ...from('step'), isPrimaryModel: true }),
        row('step', from('deleted-native')),
      ),
    ).toEqual(['step'])
  })

  it('never picks an old version when the current one is gone', () => {
    expect(
      primary(
        row('glb', { ...from('v1'), isPrimaryModel: true }),
        row('v1', { fileName: 'a.sldprt', isLatestVersion: false }),
      ),
    ).toEqual(['glb'])
  })

  it('follows the flagged chain, not the one with the higher version', () => {
    expect(
      primary(
        row('glb', { ...from('a.sldprt'), isPrimaryModel: true }),
        row('a.sldprt'),
        row('a.pdf', from('a.slddrw')),
        row('a.slddrw', { fileVersion: 7 }),
      ),
    ).toEqual(['a.sldprt'])
  })

  it('answers one file per flagged set of executions', () => {
    expect(
      primary(
        row('short', { isPrimaryModel: true }),
        row('long.glb', { ...from('long'), isPrimaryModel: true }),
        row('long'),
      ).sort(),
    ).toEqual(['long', 'short'])
  })

  it('ends on a cycle', () => {
    expect(
      primary(
        row('a', { ...from('b'), isPrimaryModel: true }),
        row('b', from('a')),
      ),
    ).toHaveLength(1)
  })

  describe('a drawing format', () => {
    it('does not outrank a flagged file', () => {
      expect(
        primary(
          row('a.sldprt', { isPrimaryModel: true }),
          row('flat.dxf', { fileVersion: 5 }),
          row('a.dwg'),
        ),
      ).toEqual(['a.sldprt'])
    })

    it('is primary when nothing is flagged, DWG before DXF', () => {
      expect(primary(row('a.pdf'), row('a.dxf'), row('a.DWG'))).toEqual([
        'a.DWG',
      ])
      expect(primary(row('a.pdf'), row('a.dxf'))).toEqual(['a.dxf'])
    })

    it('is taken at its current version', () => {
      expect(
        primary(
          row('v1', { fileName: 'a.dwg', isLatestVersion: false }),
          row('v2', { fileName: 'a.dwg', fileVersion: 2 }),
        ),
      ).toEqual(['v2'])
    })
  })

  it('answers nothing for a list with no model and no drawing', () => {
    expect(primary(row('spec.docx'), row('spec.pdf'))).toEqual([])
  })
})
