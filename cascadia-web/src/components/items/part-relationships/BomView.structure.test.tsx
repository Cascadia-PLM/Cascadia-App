// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Cascadia PLM LLC

/**
 * The BOM tab's CAD STRUCTURE section in the DOM:
 *  - a snapshot renders beside the linked-tree area, all rows in pre-order,
 *    with nesting indentation, class, quantity + unit and properties;
 *  - the columns menu controls the optional columns (CAD name, Line, Item #,
 *    Item name and non-default property keys);
 *  - a legacy item with no snapshot renders exactly the old BOM view, with no
 *    CAD section at all;
 *  - the drawing selector appears only when there is more than one native
 *    candidate, and a selected candidate without a snapshot keeps the section
 *    and the selector with a clear note.
 *
 * Run: npx vitest run cascadia-web/src/components/items/part-relationships/BomView.structure.test.tsx
 */

import React from 'react'
import { fireEvent, render, screen } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'
import type { CadFileStructure } from '@cascadia/commons/vault/file-structure'
import { BomView } from './BomView'
import type { BomStructureView } from './BomView'

vi.mock('@tanstack/react-router', () => ({
  useNavigate: () => vi.fn(),
}))

const snapshot: CadFileStructure = {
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
    },
    {
      rowKey: 'r2',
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
        Material: '1.4307',
      },
    },
    {
      rowKey: 'r3',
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
      },
    },
    {
      rowKey: 'r4',
      cadLine: '31',
      parentRowKey: 'r3',
      class: 'local',
      name: 'Body_3',
      label: 'Body 3 3.0 mm 1.4307',
      quantity: 1,
      unit: 'pcs',
      occurrencePaths: [['8A5', '5B2C']],
      properties: {
        Type: 'Solid',
        Thickness: '3.000000',
      },
    },
  ],
  references: [],
}

function structureView(over: Partial<BomStructureView> = {}): BomStructureView {
  return {
    snapshot,
    anySnapshot: true,
    fileName: '10272.dwg',
    fileVersion: 1,
    candidates: [
      { id: 'file-1', originalFileName: '10272.dwg', fileVersion: 1 },
    ],
    selectedFileId: 'file-1',
    onSelectFile: vi.fn(),
    loading: false,
    error: false,
    ...over,
  }
}

function view(over: Partial<React.ComponentProps<typeof BomView>> = {}) {
  return (
    <BomView
      nodes={[]}
      loading={false}
      expandedNodes={new Set()}
      onToggle={vi.fn()}
      onRefresh={vi.fn()}
      optionModel={null}
      {...over}
    />
  )
}

describe('BomView — CAD structure section', () => {
  it('renders the drawing rows in pre-order with nesting, class, qty+unit and properties', () => {
    render(view({ structure: structureView() }))

    expect(screen.getByTestId('bom-linked-section')).toBeTruthy()
    expect(screen.getByTestId('bom-linked-empty').textContent).toContain(
      'No linked parts in this BOM tree',
    )
    const section = screen.getByTestId('cad-structure-section')
    expect(section.textContent).toContain('CAD structure')
    expect(
      screen.getByTestId('cad-structure-file-label').textContent,
    ).toContain('10272.dwg')
    expect(
      screen.getByTestId('cad-structure-file-label').textContent,
    ).toContain('v1')

    const table = screen.getByTestId('cad-structure-table')
    const names = Array.from(table.querySelectorAll('[data-row-key]')).map(
      (node) => node.getAttribute('data-row-key'),
    )
    // Pre-order: r3 (parent) before its child r4.
    expect(names).toEqual(['r1', 'r2', 'r3', 'r4'])
    const depth = (key: string) =>
      table.querySelector(`[data-row-key="${key}"]`)?.getAttribute('data-depth')
    expect(depth('r1')).toBe('0')
    expect(depth('r4')).toBe('1')

    const text = table.textContent ?? ''
    expect(text).toContain('Flange EN 1092-1 type 11 DN80 PN16 1.4307')
    expect(text).toContain('External')
    expect(text).toContain('Library')
    expect(text).toContain('Local')
    expect(text).toContain('2')
    expect(text).toContain('1 pcs')
    expect(text).toContain('DN80')
    expect(text).toContain('SheetMetal')
    // Default columns: identity, class, qty, type and the well-known
    // properties; optional connector fields stay in the Columns menu.
    const headers = Array.from(table.querySelectorAll('thead th')).map((th) =>
      th.textContent?.trim(),
    )
    expect(headers).toEqual([
      'Name',
      'Class',
      'Qty',
      'Type',
      'Size',
      'Thickness',
      'Standard',
      'Material',
    ])
    expect(text).not.toContain('10273')
    expect(text).toContain('Body 3 3.0 mm 1.4307')

    expect(screen.getByTestId('cad-structure-caption').textContent).toContain(
      'Linked PDM items stay in the BOM tree',
    )
  })

  it('opens the columns menu and toggles a hidden optional column', () => {
    render(view({ structure: structureView() }))
    const table = screen.getByTestId('cad-structure-table')
    expect(table.textContent).not.toContain('CAD name')
    expect(table.textContent).not.toContain('10273')

    const trigger = screen.getByTestId('cad-structure-columns')
    fireEvent.pointerDown(trigger, { button: 0, ctrlKey: false })
    fireEvent.click(trigger)
    const checkbox = screen.getByRole('menuitemcheckbox', { name: 'Item #' })
    fireEvent.click(checkbox)
    expect(screen.getByTestId('cad-structure-table').textContent).toContain(
      '10273',
    )
  })

  it('renders the legacy BOM view unchanged when no native file has a snapshot', () => {
    render(
      view({
        structure: structureView({
          snapshot: null,
          anySnapshot: false,
        }),
      }),
    )
    expect(screen.queryByTestId('cad-structure-section')).toBeNull()
    expect(screen.queryByTestId('cad-structure-table')).toBeNull()
    expect(screen.getByText('No BOM structure found')).toBeTruthy()
    expect(
      screen.getByText('Add BOM relationships to see the hierarchy'),
    ).toBeTruthy()
  })

  it('shows the drawing selector for multiple native candidates and reports selection', () => {
    const onSelectFile = vi.fn()
    render(
      view({
        structure: structureView({
          candidates: [
            { id: 'file-1', originalFileName: '10272.dwg', fileVersion: 1 },
            { id: 'file-2', originalFileName: '10272-b.dwg', fileVersion: 2 },
          ],
          selectedFileId: 'file-1',
          onSelectFile,
        }),
      }),
    )
    const select = screen.getByTestId('cad-structure-file') as HTMLSelectElement
    expect(select.value).toBe('file-1')
    expect(
      Array.from(select.options).map((option) => option.textContent),
    ).toEqual(['10272.dwg v1', '10272-b.dwg v2'])
    fireEvent.change(select, { target: { value: 'file-2' } })
    expect(onSelectFile).toHaveBeenCalledWith('file-2')
  })

  it('keeps the section and selector when another drawing has a snapshot but the selected one does not', () => {
    render(
      view({
        structure: structureView({
          snapshot: null,
          anySnapshot: true,
          candidates: [
            { id: 'file-1', originalFileName: '10272.dwg', fileVersion: 1 },
            { id: 'file-2', originalFileName: '10272-b.dwg', fileVersion: 2 },
          ],
          selectedFileId: 'file-2',
        }),
      }),
    )
    expect(screen.getByTestId('cad-structure-section')).toBeTruthy()
    expect(screen.getByTestId('cad-structure-file')).toBeTruthy()
    expect(screen.getByTestId('cad-structure-absent').textContent).toContain(
      'No CAD structure has been sent for this drawing yet',
    )
    expect(screen.queryByTestId('cad-structure-table')).toBeNull()
  })

  it('shows a loading note while a candidate snapshot is pending', () => {
    render(
      view({
        structure: structureView({
          snapshot: null,
          anySnapshot: true,
          loading: true,
        }),
      }),
    )
    expect(screen.getByTestId('cad-structure-loading').textContent).toContain(
      'Loading CAD structure',
    )
  })
})
