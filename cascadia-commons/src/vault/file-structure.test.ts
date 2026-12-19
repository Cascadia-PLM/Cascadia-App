// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Cascadia PLM LLC

import { describe, expect, it } from 'vitest'
import {
  CAD_FILE_STRUCTURE_LIMITS,
  CAD_FILE_STRUCTURE_SCHEMA_VERSION,
  cadFileStructureSchema,
  isCadFileStructure,
  remapCadFileStructureReferenceFileIds,
  validateCadFileStructure,
} from './file-structure'
import type { CadFileStructure } from './file-structure'

const UUID_A = '11111111-1111-4111-8111-111111111111'
const UUID_B = '22222222-2222-4222-8222-222222222222'

function minimalStructure(
  overrides: Partial<CadFileStructure> = {},
): CadFileStructure {
  return {
    schemaVersion: CAD_FILE_STRUCTURE_SCHEMA_VERSION,
    cadSystem: 'BricsCAD V27.1',
    generator: 'cascadia-bricscad-connector/1.5.15',
    rows: [
      {
        rowKey: 'r1',
        cadLine: '1',
        parentRowKey: null,
        class: 'external',
        name: '10271',
        label: '10271',
        quantity: 1,
        occurrencePaths: [['499']],
        properties: {},
      },
    ],
    references: [
      {
        path: '..\\01 Parts\\10271.dwg',
        fileName: '10271.dwg',
        occurrencePaths: [['499']],
      },
    ],
    ...overrides,
  }
}

describe('CAD file structure contract', () => {
  it('accepts a valid snapshot and keeps numeric quantities and verbatim strings', () => {
    const parsed = cadFileStructureSchema.parse(minimalStructure())
    expect(parsed.schemaVersion).toBe(2)
    expect(parsed.rows[0]!.quantity).toBe(1)
    expect(parsed.rows[0]!.properties).toEqual({})
    expect(validateCadFileStructure(parsed)).toEqual([])
  })

  it('keeps CAD-authored names and labels verbatim (non-blank check only)', () => {
    const structure = minimalStructure({
      rows: [
        {
          rowKey: 'r1',
          class: 'local',
          name: '  Body_3  ',
          label: ' Body 3 3.0 mm 1.4307 ',
          quantity: 1,
          occurrencePaths: [],
        },
      ],
    })
    const parsed = cadFileStructureSchema.parse(structure)
    expect(parsed.rows[0]!.name).toBe('  Body_3  ')
    expect(parsed.rows[0]!.label).toBe(' Body 3 3.0 mm 1.4307 ')
    expect(validateCadFileStructure(parsed)).toEqual([])
  })

  it('rejects legacy and unknown keys instead of stripping them', () => {
    const legacyRow = {
      rowKey: 'r1',
      cadLine: '1',
      level: 1,
      parentRowKey: null,
      class: 'local',
      name: 'X',
      label: 'X',
      quantity: 1,
      occurrencePaths: [],
      paths: [['499']],
      childRowKeys: [],
    }
    expect(
      cadFileStructureSchema.safeParse(
        minimalStructure({ rows: [legacyRow] as never }),
      ).success,
    ).toBe(false)

    const oldReference = {
      pathInDrawing: '..\\10271.dwg',
      fileName: '10271.dwg',
      occurrencePaths: [],
    }
    expect(
      cadFileStructureSchema.safeParse(
        minimalStructure({ references: [oldReference] as never }),
      ).success,
    ).toBe(false)

    expect(
      cadFileStructureSchema.safeParse({
        ...minimalStructure(),
        dwgFileName: '10272.dwg',
      }).success,
    ).toBe(false)
  })

  it('accepts only schemaVersion 2', () => {
    expect(
      cadFileStructureSchema.safeParse({
        ...minimalStructure(),
        schemaVersion: 1,
      }).success,
    ).toBe(false)
    expect(
      cadFileStructureSchema.safeParse({
        ...minimalStructure(),
        schemaVersion: 3,
      }).success,
    ).toBe(false)
    expect(
      cadFileStructureSchema.safeParse({
        ...minimalStructure(),
        schemaVersion: '2',
      }).success,
    ).toBe(false)
  })

  it('accepts external, library and local rows with the optional identity fields', () => {
    const parsed = cadFileStructureSchema.parse(
      minimalStructure({
        rows: [
          {
            rowKey: 'a',
            class: 'external',
            name: '10271',
            label: '10271',
            quantity: 1,
            occurrencePaths: [['499']],
          },
          {
            rowKey: 'b',
            class: 'library',
            name: 'EN 1092-1 TYPE 11 DN80 PN16',
            label: 'Flange EN 1092-1 type 11 DN80 PN16 1.4307',
            quantity: 2,
            occurrencePaths: [['3B1D'], ['3B22']],
            itemNumber: '10273',
            itemName: 'Flange EN 1092-1 type 11 DN80 PN16',
            properties: {
              Size: 'DN80',
              Standard: 'EN 1092-1',
              Pressure: 'PN16',
              Material: '1.4307',
            },
          },
          {
            rowKey: 'c',
            parentRowKey: 'b',
            class: 'local',
            name: 'Body_3',
            label: 'Body 3 3.0 mm 1.4307',
            quantity: 1,
            unit: 'pcs',
            occurrencePaths: [['3B1D', '5B2C']],
            properties: { Type: 'Solid', Thickness: '3.000000' },
          },
        ],
      }),
    )
    expect(parsed.rows.map((row) => row.class)).toEqual([
      'external',
      'library',
      'local',
    ])
    expect(parsed.rows[2]!.unit).toBe('pcs')
    expect(validateCadFileStructure(parsed)).toEqual([])
  })

  it('requires non-blank name and label and a valid class', () => {
    const base = minimalStructure().rows[0]!
    for (const patch of [
      { name: '' },
      { name: '   ' },
      { label: '' },
      { class: 'xref' },
      { class: 'solid' },
    ]) {
      expect(
        cadFileStructureSchema.safeParse({
          ...minimalStructure(),
          rows: [{ ...base, ...patch }],
        }).success,
      ).toBe(false)
    }
  })

  it('rejects malformed quantities and units', () => {
    const base = minimalStructure().rows[0]!
    for (const quantity of [
      '1',
      0,
      -1,
      null,
      Number.NaN,
      Infinity,
      undefined,
    ]) {
      expect(
        cadFileStructureSchema.safeParse({
          ...minimalStructure(),
          rows: [{ ...base, quantity }],
        }).success,
      ).toBe(false)
    }
    expect(
      cadFileStructureSchema.safeParse({
        ...minimalStructure(),
        rows: [{ ...base, quantity: 2.5 }],
      }).success,
    ).toBe(true)
    expect(
      cadFileStructureSchema.safeParse({
        ...minimalStructure(),
        rows: [{ ...base, quantity: 2.5, unit: '' }],
      }).success,
    ).toBe(false)
  })

  it('checks occurrence paths and allows an unplaced row with []', () => {
    const base = minimalStructure().rows[0]!
    expect(
      cadFileStructureSchema.safeParse({
        ...minimalStructure(),
        rows: [{ ...base, occurrencePaths: [] }],
      }).success,
    ).toBe(true)
    for (const occurrencePaths of ['499', [['']], [[1]], [[]]]) {
      expect(
        cadFileStructureSchema.safeParse({
          ...minimalStructure(),
          rows: [{ ...base, occurrencePaths }],
        }).success,
      ).toBe(false)
    }
  })

  it('keeps properties free-form but string-valued and capped', () => {
    const base = minimalStructure().rows[0]!
    expect(
      cadFileStructureSchema.safeParse({
        ...minimalStructure(),
        rows: [
          {
            ...base,
            properties: {
              Type: 'SheetMetal',
              Thickness: '4.000000',
              Custom: 'as captured',
              Material: '1.4307',
            },
          },
        ],
      }).success,
    ).toBe(true)
    expect(
      cadFileStructureSchema.safeParse({
        ...minimalStructure(),
        rows: [{ ...base, properties: { Thickness: 4 } }],
      }).success,
    ).toBe(false)

    const tooMany: Record<string, string> = {}
    for (let i = 0; i <= CAD_FILE_STRUCTURE_LIMITS.maxProperties; i++) {
      tooMany[`k${i}`] = 'v'
    }
    expect(
      cadFileStructureSchema.safeParse({
        ...minimalStructure(),
        rows: [{ ...base, properties: tooMany }],
      }).success,
    ).toBe(false)
  })

  it('validates the single nesting expression: parent must be an earlier row', () => {
    const row = (rowKey: string, parentRowKey?: string | null) => ({
      rowKey,
      parentRowKey,
      class: 'local' as const,
      name: rowKey,
      label: rowKey,
      quantity: 1,
      occurrencePaths: [],
    })

    const valid = minimalStructure({
      rows: [row('a'), row('b', 'a'), row('c', 'b'), row('d')],
    })
    expect(validateCadFileStructure(valid)).toEqual([])

    const missing = minimalStructure({ rows: [row('a'), row('b', 'zzz')] })
    expect(validateCadFileStructure(missing)).toContainEqual(
      expect.objectContaining({
        field: 'rows[1].parentRowKey',
        code: 'PARENT_ROW_NOT_FOUND',
      }),
    )

    const forward = minimalStructure({ rows: [row('a', 'b'), row('b')] })
    expect(validateCadFileStructure(forward)).toContainEqual(
      expect.objectContaining({
        field: 'rows[0].parentRowKey',
        code: 'PARENT_ROW_AFTER_CHILD',
      }),
    )

    const self = minimalStructure({ rows: [row('a', 'a')] })
    expect(validateCadFileStructure(self)).toContainEqual(
      expect.objectContaining({
        field: 'rows[0].parentRowKey',
        code: 'PARENT_ROW_AFTER_CHILD',
      }),
    )

    const duplicate = minimalStructure({ rows: [row('a'), row('a')] })
    expect(validateCadFileStructure(duplicate)).toContainEqual(
      expect.objectContaining({
        field: 'rows[1].rowKey',
        code: 'DUPLICATE_ROW_KEY',
      }),
    )
  })

  it('caps nesting depth', () => {
    const rows = Array.from(
      { length: CAD_FILE_STRUCTURE_LIMITS.maxDepth + 2 },
      (_, i) => ({
        rowKey: `r${i}`,
        parentRowKey: i === 0 ? null : `r${i - 1}`,
        class: 'local' as const,
        name: `r${i}`,
        label: `r${i}`,
        quantity: 1,
        occurrencePaths: [],
      }),
    )
    const issues = validateCadFileStructure(minimalStructure({ rows }))
    expect(issues).toContainEqual(
      expect.objectContaining({ code: 'NESTING_TOO_DEEP' }),
    )
  })

  it('caps rows and references in the shape schema', () => {
    const row = {
      rowKey: 'r',
      class: 'local' as const,
      name: 'x',
      label: 'x',
      quantity: 1,
      occurrencePaths: [],
    }
    expect(
      cadFileStructureSchema.safeParse(
        minimalStructure({
          rows: Array.from(
            { length: CAD_FILE_STRUCTURE_LIMITS.maxRows + 1 },
            (_, i) => ({ ...row, rowKey: `r${i}` }),
          ),
        }),
      ).success,
    ).toBe(false)
    expect(
      cadFileStructureSchema.safeParse(
        minimalStructure({
          references: Array.from(
            { length: CAD_FILE_STRUCTURE_LIMITS.maxReferences + 1 },
            () => ({
              path: 'x.dwg',
              fileName: 'x.dwg',
              occurrencePaths: [],
            }),
          ),
        }),
      ).success,
    ).toBe(false)
  })

  it('reports SNAPSHOT_TOO_LARGE for an oversized serialized snapshot', () => {
    const big = 'x'.repeat(CAD_FILE_STRUCTURE_LIMITS.propertyValue)
    const properties: Record<string, string> = {}
    for (let i = 0; i < CAD_FILE_STRUCTURE_LIMITS.maxProperties; i++) {
      properties[`key_${i}`] = big
    }
    const rows = Array.from({ length: 5 }, (_, i) => ({
      rowKey: `r${i}`,
      class: 'local' as const,
      name: `r${i}`,
      label: `r${i}`,
      quantity: 1,
      occurrencePaths: [],
      properties,
    }))
    const issues = validateCadFileStructure(minimalStructure({ rows }))
    expect(issues).toContainEqual(
      expect.objectContaining({
        field: 'snapshot',
        code: 'SNAPSHOT_TOO_LARGE',
      }),
    )
  })

  it('accepts an empty structure (a drawing with no BOM rows)', () => {
    const parsed = cadFileStructureSchema.parse(
      minimalStructure({ rows: [], references: [] }),
    )
    expect(validateCadFileStructure(parsed)).toEqual([])
    expect(parsed.rows).toEqual([])
  })

  it('isCadFileStructure guards stored JSON without throwing', () => {
    expect(isCadFileStructure(minimalStructure())).toBe(true)
    expect(isCadFileStructure(null)).toBe(false)
    expect(isCadFileStructure({ schemaVersion: 2 })).toBe(false)
  })

  it('remaps reference fileIds that are in the copy set and keeps the rest', () => {
    const snapshot = minimalStructure({
      references: [
        {
          path: 'a.dwg',
          fileName: 'a.dwg',
          occurrencePaths: [['1']],
          fileId: UUID_A,
        },
        {
          path: 'b.dwg',
          fileName: 'b.dwg',
          occurrencePaths: [['2']],
          fileId: UUID_B,
        },
        { path: 'c.dwg', fileName: 'c.dwg', occurrencePaths: [] },
      ],
    })
    const mapped = remapCadFileStructureReferenceFileIds(
      snapshot,
      new Map([[UUID_A, '33333333-3333-4333-8333-333333333333']]),
    )
    expect(mapped.references.map((reference) => reference.fileId)).toEqual([
      '33333333-3333-4333-8333-333333333333',
      UUID_B,
      undefined,
    ])
    // Pure: the input is untouched.
    expect(snapshot.references[0]!.fileId).toBe(UUID_A)
    // Nothing in the map → the same object comes back.
    expect(
      remapCadFileStructureReferenceFileIds(
        snapshot,
        new Map([['44444444-4444-4444-8444-444444444444', UUID_A]]),
      ),
    ).toBe(snapshot)
  })
})
