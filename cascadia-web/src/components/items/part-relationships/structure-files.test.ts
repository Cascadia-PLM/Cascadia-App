// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Cascadia PLM LLC

/**
 * Candidate selection and row flattening for the BOM tab's CAD STRUCTURE
 * section. Pure functions: no DOM, no query client.
 *
 * Run: npx vitest run cascadia-web/src/components/items/part-relationships/structure-files.test.ts
 */

import { describe, expect, it } from 'vitest'
import {
  flattenStructureRows,
  pickStructureCandidates,
} from './structure-files'
import type { CadFileStructure } from '@cascadia/commons/vault/file-structure'
import type { StructureFileRow } from './structure-files'

function file(
  over: Partial<StructureFileRow> & { id: string },
): StructureFileRow {
  return {
    itemId: 'item-1',
    fileName: over.originalFileName ?? 'file.dwg',
    originalFileName: 'file.dwg',
    fileVersion: 1,
    isLatestVersion: true,
    uploadedAt: '2026-12-01T10:00:00.000Z',
    ...over,
  }
}

describe('pickStructureCandidates', () => {
  it('keeps only current, undeleted native CAD files', () => {
    const rows = pickStructureCandidates([
      file({ id: 'dwg', originalFileName: '10272.dwg' }),
      file({ id: 'step', originalFileName: '10272.step' }),
      file({ id: 'pdf', originalFileName: '10272.pdf' }),
      file({
        id: 'old',
        originalFileName: '10272-old.dwg',
        isLatestVersion: false,
      }),
      file({
        id: 'deleted',
        originalFileName: '10272-deleted.dwg',
        deletedAt: '2026-12-02T00:00:00.000Z',
      }),
    ])
    expect(rows.map((row) => row.id)).toEqual(['dwg'])
  })

  it('leads with the primary file, then newest upload, whatever the format', () => {
    const rows = pickStructureCandidates([
      file({
        id: 'newer-dxf',
        originalFileName: 'later.dxf',
        uploadedAt: '2026-12-10T10:00:00.000Z',
      }),
      file({
        id: 'primary-fcstd',
        originalFileName: 'model.FCStd',
        isPrimaryModel: true,
        uploadedAt: '2026-12-01T10:00:00.000Z',
      }),
      file({
        id: 'older-dwg',
        originalFileName: 'older.dwg',
        uploadedAt: '2026-12-05T10:00:00.000Z',
      }),
      file({
        id: 'newest-dwg',
        originalFileName: 'newest.dwg',
        uploadedAt: '2026-12-09T10:00:00.000Z',
      }),
    ])
    expect(rows.map((row) => row.id)).toEqual([
      'primary-fcstd',
      'newer-dxf',
      'newest-dwg',
      'older-dwg',
    ])
  })

  it('ignores derived files when choosing the primary candidate', () => {
    const rows = pickStructureCandidates([
      file({ id: 'native', originalFileName: 'part.dwg' }),
      file({
        id: 'derived',
        originalFileName: 'part.step',
        isPrimaryModel: true,
        derivativeSourceFileId: 'native',
      }),
    ])
    expect(rows.map((row) => row.id)).toEqual(['native'])
  })
})

describe('flattenStructureRows', () => {
  function makeRow(
    rowKey: string,
    parentRowKey: string | null = null,
  ): CadFileStructure['rows'][number] {
    return {
      rowKey,
      class: 'local',
      name: rowKey,
      label: rowKey,
      quantity: 1,
      occurrencePaths: [],
      parentRowKey,
    }
  }

  it('keeps snapshot order and derives depth from parentRowKey', () => {
    const snapshot: CadFileStructure = {
      schemaVersion: 2,
      cadSystem: 'BricsCAD V27.1',
      generator: 'test',
      rows: [
        makeRow('r1'),
        makeRow('r2'),
        makeRow('r3', 'r2'),
        makeRow('r4', 'r3'),
        makeRow('r5'),
      ],
      references: [],
    }
    expect(
      flattenStructureRows(snapshot).map(({ row, depth }) => [
        row.rowKey,
        depth,
      ]),
    ).toEqual([
      ['r1', 0],
      ['r2', 0],
      ['r3', 1],
      ['r4', 2],
      ['r5', 0],
    ])
  })

  it('falls back to depth 0 for a defensive missing or forward parent', () => {
    const snapshot: CadFileStructure = {
      schemaVersion: 2,
      cadSystem: 'BricsCAD V27.1',
      generator: 'test',
      rows: [makeRow('child', 'parent'), makeRow('parent')],
      references: [],
    }
    expect(
      flattenStructureRows(snapshot).map(({ row, depth }) => [
        row.rowKey,
        depth,
      ]),
    ).toEqual([
      ['child', 0],
      ['parent', 0],
    ])
  })
})
