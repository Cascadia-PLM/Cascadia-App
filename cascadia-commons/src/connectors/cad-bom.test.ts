// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Cascadia PLM LLC

/**
 * The `CAD_BOM` contract shared by the connectors and the web client: parsing,
 * the tolerant treatment of a free-form attribute, and the display-only number
 * formatting.
 *
 * Two properties matter enough to pin separately:
 *
 * - The parsed values are the connector's values. `"2.000000"` is not `2`,
 *   `"10"` is not renumbered, and a blank the connector wrote stays blank —
 *   the table has no business rewriting data that a later export must round-trip.
 * - Nothing throws. The attribute is JSON written by an external program; a
 *   malformed row must lose itself, not the assembly's whole local-parts list.
 */

import {
  CAD_BOM_ATTRIBUTE,
  CAD_BOM_DEFAULT_COLUMNS,
  cadBomNumberText,
  parseCadBom,
} from './cad-bom'
import type { CadBomRow } from './cad-bom'

/** The raw value, as a connector or a test that already parsed the JSON holds it. */
function parseRaw(value: unknown): Array<CadBomRow> {
  return parseCadBom(value as Record<string, unknown>)
}

/** The repo's strict tsconfig has `noUncheckedIndexedAccess`; assert the row. */
function rowAt(rows: Array<CadBomRow>, index: number): CadBomRow {
  const row = rows[index]
  if (!row) throw new Error(`no row ${index}`)
  return row
}

/** The reference implementation's payload, in its own (line 2, 10, 1) order. */
const attributes: Record<string, unknown> = {
  [CAD_BOM_ATTRIBUTE]: [
    {
      Line: '2',
      CadName: 'Flange-EN-1092-1-DN80',
      Type: 'Flange',
      Quantity: '2',
      Properties: { Standard: 'EN 1092-1', Size: 'DN80' },
      Source: 'local',
    },
    {
      Line: '10',
      CadName: 'Elbow-EN-10253-4-90-DN80x2',
      Quantity: '1',
      // The BricsCAD connector also publishes `Type` in the property bag
      // (the bare name of `PartProperties/Type`); the contract keeps both,
      // and the consumer decides whether the duplicate is worth a column.
      Properties: {
        Type: 'Elbow',
        Standard: 'EN 10253-4',
        Size: 'DN80',
        ProfileLength: '1000.00',
      },
      Source: 'local',
    },
    {
      Line: '1',
      CadName: 'Pipe-DN80',
      Quantity: '1',
      Properties: { Size: 'DN80', Material: '1.4404' },
      Source: 'local',
    },
  ],
}

describe('parseCadBom', () => {
  it('reads the CAD_BOM array without rewriting a single value', () => {
    const rows = parseCadBom(attributes)
    expect(rows).toHaveLength(3)
    expect(rowAt(rows, 1)).toEqual({
      Line: '10',
      CadName: 'Elbow-EN-10253-4-90-DN80x2',
      Quantity: '1',
      Properties: {
        Type: 'Elbow',
        Standard: 'EN 10253-4',
        Size: 'DN80',
        ProfileLength: '1000.00',
      },
      Source: 'local',
    })
    // The connector's order is kept, unsorted.
    expect(rows.map((row) => row.CadName)).toEqual([
      'Flange-EN-1092-1-DN80',
      'Elbow-EN-10253-4-90-DN80x2',
      'Pipe-DN80',
    ])
    expect(rows.map((row) => row.Line)).toEqual(['2', '10', '1'])
  })

  it('keeps a blank field the connector wrote blank instead of inventing a value', () => {
    // The BricsCAD connector writes `""` for a line number or quantity it did
    // not read. That is a value the consumer may render as missing; it is not
    // a reason to drop the row, and it is not `0`.
    const rows = parseCadBom({
      [CAD_BOM_ATTRIBUTE]: [{ Line: '', CadName: 'Pipe-DN80', Quantity: '' }],
    })
    expect(rows).toHaveLength(1)
    expect(rowAt(rows, 0)).toEqual({
      Line: '',
      CadName: 'Pipe-DN80',
      Quantity: '',
    })
  })

  it('accepts the raw CAD_BOM value as well as the attributes map', () => {
    const rows = parseRaw(attributes[CAD_BOM_ATTRIBUTE])
    expect(rows.map((row) => row.CadName)).toEqual([
      'Flange-EN-1092-1-DN80',
      'Elbow-EN-10253-4-90-DN80x2',
      'Pipe-DN80',
    ])
  })

  it('accepts a JSON-encoded attribute value', () => {
    // A hand edit can leave JSON text where the connector writes an array.
    // The contract forbids that edit and the web hides the key, but a reader
    // that throws on it would report a broken assembly instead.
    const rows = parseCadBom({
      [CAD_BOM_ATTRIBUTE]: JSON.stringify([
        { Line: '1', CadName: 'Pipe', Quantity: '1', Properties: {} },
      ]),
    })
    expect(rows).toHaveLength(1)
    expect(rowAt(rows, 0).CadName).toBe('Pipe')
    expect(rowAt(rows, 0).Quantity).toBe('1')
  })

  it('returns no rows when the attribute is absent', () => {
    expect(parseCadBom(undefined)).toEqual([])
    expect(parseCadBom(null)).toEqual([])
    expect(parseCadBom({})).toEqual([])
    expect(parseCadBom({ OTHER_ATTRIBUTE: [{ CadName: 'x' }] })).toEqual([])
  })

  it('returns no rows for a malformed attribute value', () => {
    expect(parseCadBom({ [CAD_BOM_ATTRIBUTE]: 'not json' })).toEqual([])
    expect(parseCadBom({ [CAD_BOM_ATTRIBUTE]: '{"Line":"1"}' })).toEqual([])
    expect(parseCadBom({ [CAD_BOM_ATTRIBUTE]: { Line: '1' } })).toEqual([])
    expect(parseCadBom({ [CAD_BOM_ATTRIBUTE]: 7 })).toEqual([])
    expect(parseCadBom({ [CAD_BOM_ATTRIBUTE]: true })).toEqual([])
    expect(parseCadBom({ [CAD_BOM_ATTRIBUTE]: [] })).toEqual([])
  })

  it('skips entries that are not objects and keeps the readable ones', () => {
    const rows = parseCadBom({
      [CAD_BOM_ATTRIBUTE]: [null, 'x', 7, ['nested'], { CadName: 'Bolt M8' }],
    })
    expect(rows).toHaveLength(1)
    expect(rowAt(rows, 0)).toEqual({ CadName: 'Bolt M8' })
  })

  it('skips rows without a usable CadName', () => {
    const rows = parseCadBom({
      [CAD_BOM_ATTRIBUTE]: [
        { Line: '1' },
        { CadName: '' },
        { CadName: '   ' },
        { CadName: 42 },
        { CadName: null },
        { CadName: 'Bolt M8' },
      ],
    })
    expect(rows).toHaveLength(1)
    expect(rowAt(rows, 0).CadName).toBe('Bolt M8')
  })

  it('ignores fields the contract does not define', () => {
    // Additive evolution: a newer connector may add a field. An older reader
    // strips it and keeps the row; a newer reader sees it.
    const rows = parseCadBom({
      [CAD_BOM_ATTRIBUTE]: [
        {
          Line: '1',
          CadName: 'Pipe-DN80',
          Quantity: '1',
          Revision: 'A',
          Properties: { Size: 'DN80' },
          Source: 'local',
        },
      ],
    })
    expect(rows).toEqual([
      {
        Line: '1',
        CadName: 'Pipe-DN80',
        Quantity: '1',
        Properties: { Size: 'DN80' },
        Source: 'local',
      },
    ])
  })

  it('never coerces a non-string value, and keeps the row', () => {
    // The contract says strings. A connector that wrote a number is broken,
    // but dropping the assembly's whole local-parts list over it is worse.
    const rows = parseCadBom({
      [CAD_BOM_ATTRIBUTE]: [
        {
          Line: 2,
          CadName: 'Pipe-DN80',
          Quantity: 1,
          Type: 5,
          Source: 'xref',
        },
      ],
    })
    expect(rows).toEqual([{ CadName: 'Pipe-DN80' }])
  })

  it('keeps only the string entries of the property bag', () => {
    const rows = parseCadBom({
      [CAD_BOM_ATTRIBUTE]: [
        {
          CadName: 'Pipe-DN80',
          Properties: {
            Size: 'DN80',
            Thickness: 3.6,
            Standard: 'EN 10220',
            Nested: { a: 1 },
            Nothing: null,
          },
        },
      ],
    })
    expect(rowAt(rows, 0).Properties).toEqual({
      Size: 'DN80',
      Standard: 'EN 10220',
    })
  })

  it('omits Properties when it is not an object, and keeps an empty one', () => {
    const rows = parseCadBom({
      [CAD_BOM_ATTRIBUTE]: [
        { CadName: 'A', Properties: 'not a bag' },
        { CadName: 'B', Properties: ['nope'] },
        { CadName: 'C', Properties: 7 },
        { CadName: 'D', Properties: {} },
      ],
    })
    expect(rowAt(rows, 0)).toEqual({ CadName: 'A' })
    expect(rowAt(rows, 1)).toEqual({ CadName: 'B' })
    expect(rowAt(rows, 2)).toEqual({ CadName: 'C' })
    expect(rowAt(rows, 3)).toEqual({ CadName: 'D', Properties: {} })
  })

  it('keeps Source only at its reserved value', () => {
    const rows = parseCadBom({
      [CAD_BOM_ATTRIBUTE]: [
        { CadName: 'A', Source: 'local' },
        { CadName: 'B', Source: 'xref' },
        { CadName: 'C', Source: '' },
        { CadName: 'D' },
      ],
    })
    expect(rowAt(rows, 0).Source).toBe('local')
    expect(rowAt(rows, 1)).toEqual({ CadName: 'B' })
    expect(rowAt(rows, 2)).toEqual({ CadName: 'C' })
    expect(rowAt(rows, 3)).toEqual({ CadName: 'D' })
  })

  it('does not mutate the attributes it reads', () => {
    const input = {
      other: { nested: true },
      [CAD_BOM_ATTRIBUTE]: [
        { CadName: 'Pipe-DN80', Properties: { Size: 'DN80' } },
      ],
    }
    const before = JSON.parse(JSON.stringify(input))
    parseCadBom(input)
    expect(input).toEqual(before)
  })
})

describe('cadBomNumberText', () => {
  it('drops the fraction zeros of a plain decimal', () => {
    expect(cadBomNumberText('2.000000')).toBe('2')
    expect(cadBomNumberText('88.900000')).toBe('88.9')
    expect(cadBomNumberText('114.300000')).toBe('114.3')
    expect(cadBomNumberText('1000.00')).toBe('1000')
    expect(cadBomNumberText('86')).toBe('86')
    expect(cadBomNumberText('-12.500')).toBe('-12.5')
    expect(cadBomNumberText('0.000')).toBe('0')
  })

  it('leaves every non-decimal value verbatim', () => {
    expect(cadBomNumberText('DN80')).toBe('DN80')
    expect(cadBomNumberText('EN 10253-4')).toBe('EN 10253-4')
    // Ends in a non-zero digit, so there is nothing to trim.
    expect(cadBomNumberText('1.4404')).toBe('1.4404')
    expect(cadBomNumberText('2,5')).toBe('2,5')
    expect(cadBomNumberText(' 86 ')).toBe(' 86 ')
    expect(cadBomNumberText('')).toBe('')
  })

  it('formats for display while the parsed row keeps the connector text', () => {
    const rows = parseCadBom(attributes)
    expect(rowAt(rows, 1).Properties?.ProfileLength).toBe('1000.00')
    expect(cadBomNumberText('1000.00')).toBe('1000')
  })
})

describe('CAD_BOM_DEFAULT_COLUMNS', () => {
  it('is Name first, then the workshop properties', () => {
    expect([...CAD_BOM_DEFAULT_COLUMNS]).toEqual([
      'Name',
      'Type',
      'Qty',
      'Subcategory',
      'Size',
      'Thickness',
      'Standard',
      'Material',
    ])
    // `Name` is the row's identity; a consumer may not hide it.
    expect(CAD_BOM_DEFAULT_COLUMNS[0]).toBe('Name')
  })
})
