// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Cascadia PLM LLC

import type { CadFileStructure } from '@cascadia/commons/vault/file-structure'

/**
 * The canonical 10272 structure snapshot, adapted from the real BricsCAD
 * capture quoted in issue #201 to the accepted contract: numeric quantities,
 * `external` instead of `xref`, `parentRowKey` + row order as the only nesting
 * expression (no `level`/`childRowKeys`), `path` instead of `pathInDrawing`,
 * and an optional exact `fileId` on the first reference.
 *
 * `rowKey` order is display order and every parent appears before its child
 * (r5 before r6), which is the contract's pre-order rule. `REFERENCE_FILE_ID`
 * is a placeholder: tests replace it with a real seeded vault row; the second
 * reference exercises the path-only resolution path.
 */
export const REFERENCE_FILE_ID = '00000000-0000-4000-8000-000000000000'

export const structure10272Fixture: CadFileStructure = {
  schemaVersion: 2,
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
    {
      rowKey: 'r2',
      cadLine: '4',
      parentRowKey: null,
      class: 'external',
      name: '10292',
      label: '10292',
      quantity: 5,
      occurrencePaths: [['1EC17'], ['1EC5A'], ['1EC66'], ['1EC72'], ['1EC7E']],
      properties: {},
    },
    {
      rowKey: 'r3',
      cadLine: '20',
      parentRowKey: null,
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
      rowKey: 'r4',
      cadLine: '6',
      parentRowKey: null,
      class: 'local',
      name: 'Bukket Bundplade v. Indløb',
      label: 'Bukket bundplade v. indløb 4.0 mm 1.4307',
      quantity: 1,
      occurrencePaths: [['206B9']],
      properties: {
        Type: 'SheetMetal',
        Thickness: '4.000000',
        ThicknessUnit: 'mm',
        Material: '1.4307',
      },
    },
    {
      rowKey: 'r5',
      cadLine: '30',
      parentRowKey: null,
      class: 'local',
      name: 'Cyklon Krop',
      label: 'Cyklon krop 3.0 mm 1.4307',
      quantity: 1,
      occurrencePaths: [['8A5']],
      properties: {
        Type: 'SheetMetal',
        Thickness: '3.000000',
        ThicknessUnit: 'mm',
        Material: '1.4307',
      },
    },
    {
      rowKey: 'r6',
      cadLine: '31',
      parentRowKey: 'r5',
      class: 'local',
      name: 'Body_3',
      label: 'Body 3 3.0 mm 1.4307',
      quantity: 1,
      occurrencePaths: [['8A5', '5B2C']],
      properties: {
        Type: 'Solid',
        Thickness: '3.000000',
        ThicknessUnit: 'mm',
        Material: '1.4307',
      },
    },
  ],
  references: [
    {
      path: '..\\01 Parts\\10271.dwg',
      fileName: '10271.dwg',
      occurrencePaths: [['499']],
      fileId: REFERENCE_FILE_ID,
    },
    {
      path: '..\\01 Parts\\10292.dwg',
      fileName: '10292.dwg',
      occurrencePaths: [['1EC17'], ['1EC5A'], ['1EC66'], ['1EC72'], ['1EC7E']],
    },
  ],
}

/**
 * The real capture's minimal 8-row shape (BricsCAD `bom-structure-10272`,
 * 2026-12-08), mapped to the contract: its top-level xref-named rows become
 * `external`, quantities become numbers. Used to prove the real row order
 * already satisfies parent-before-child and that a real capture round-trips.
 */
export const captured10272RowsFixture: CadFileStructure = {
  schemaVersion: 2,
  cadSystem: 'BricsCAD V27.1',
  generator: 'cascadia-bricscad-connector/1.3.29',
  rows: [
    {
      rowKey: 'r0',
      cadLine: '1',
      parentRowKey: null,
      class: 'external',
      name: '3454_overgang_Indløb_3',
      label: '3454_overgang_Indløb_3',
      quantity: 1,
      occurrencePaths: [['2DDB3']],
    },
    {
      rowKey: 'r1',
      cadLine: '2',
      parentRowKey: null,
      class: 'external',
      name: '10271',
      label: '10271',
      quantity: 1,
      occurrencePaths: [['499']],
    },
    {
      rowKey: 'r2',
      cadLine: '3',
      parentRowKey: null,
      class: 'external',
      name: '10284',
      label: '10284',
      quantity: 1,
      occurrencePaths: [['1EEDF']],
    },
    {
      rowKey: 'r3',
      cadLine: '4',
      parentRowKey: null,
      class: 'external',
      name: '10290',
      label: '10290',
      quantity: 1,
      occurrencePaths: [['1EF5A']],
    },
    {
      rowKey: 'r4',
      cadLine: '5',
      parentRowKey: null,
      class: 'external',
      name: '10292',
      label: '10292',
      quantity: 5,
      occurrencePaths: [['1EC17'], ['1EC5A'], ['1EC66'], ['1EC72'], ['1EC7E']],
    },
    {
      rowKey: 'r5',
      cadLine: '6',
      parentRowKey: null,
      class: 'external',
      name: '10293',
      label: '10293',
      quantity: 5,
      occurrencePaths: [['1EC9E'], ['1ECA1'], ['1ECA4'], ['1ECA7'], ['1ECAA']],
    },
    {
      rowKey: 'r6',
      cadLine: '7',
      parentRowKey: null,
      class: 'external',
      name: 'Overgang_Udløb',
      label: 'Overgang_Udløb',
      quantity: 1,
      occurrencePaths: [['20556']],
    },
    {
      rowKey: 'r7',
      cadLine: '8',
      parentRowKey: null,
      class: 'external',
      name: 'PN-010331',
      label: 'PN-010331',
      quantity: 1,
      occurrencePaths: [['2ECB0']],
    },
  ],
  references: [
    {
      path: '10271.dwg',
      fileName: '10271.dwg',
      occurrencePaths: [['499']],
    },
  ],
}
