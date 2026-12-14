// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Cascadia PLM LLC

import { describe, expect, it } from 'vitest'
import { orderFilesForDisplay } from './file-order'

let uploads = 0
const file = (
  name: string,
  fileCategory: string,
  overrides: {
    id?: string
    fileVersion?: number
    isLatestVersion?: boolean
    isPrimaryModel?: boolean
    derivativeSourceFileId?: string
  } = {},
) => ({
  id: name,
  itemId: 'item',
  fileName: name,
  originalFileName: name,
  fileCategory,
  fileVersion: 1,
  isLatestVersion: true,
  uploadedAt: new Date(Date.UTC(2026, 0, 1, 0, uploads++)).toISOString(),
  ...overrides,
})

const shown = (...files: Array<ReturnType<typeof file>>) => {
  const { files: ordered, primaryIds } = orderFilesForDisplay(files)
  return ordered.map((f) => (primaryIds.has(f.id) ? `${f.id} *` : f.id))
}

describe('orderFilesForDisplay', () => {
  it('leads with the flagged file, not with the drawing formats', () => {
    expect(
      shown(
        file('bracket.sldprt', 'cad_model', { isPrimaryModel: true }),
        file('flat-pattern.dxf', 'drawing'),
        file('bracket.pdf', 'other'),
      ),
    ).toEqual(['bracket.sldprt *', 'flat-pattern.dxf', 'bracket.pdf'])
  })

  it('leads with the flagged file among files of one category', () => {
    expect(
      shown(
        file('housing.sldprt', 'cad_model', { isPrimaryModel: true }),
        file('supplier.step', 'cad_model', { fileVersion: 3 }),
      ),
    ).toEqual(['housing.sldprt *', 'supplier.step'])
  })

  it('puts a source before what was derived from it', () => {
    expect(
      shown(
        file('bracket.glb', 'cad_model', {
          derivativeSourceFileId: 'bracket.step',
          isPrimaryModel: true,
        }),
        file('bracket.step', 'cad_model', {
          derivativeSourceFileId: 'bracket.FCStd',
        }),
        file('notes.txt', 'other'),
        file('bracket.FCStd', 'cad_model'),
      ),
    ).toEqual(['bracket.FCStd *', 'notes.txt', 'bracket.step', 'bracket.glb'])
  })

  it('keeps category order for files nothing links', () => {
    expect(
      shown(
        file('photo.png', 'other'),
        file('spec.docx', 'specification'),
        file('a.slddrw', 'drawing'),
      ),
    ).toEqual(['a.slddrw', 'spec.docx', 'photo.png'])
  })

  it('leads with the DWG of an item that has nothing flagged', () => {
    expect(
      shown(file('spec.docx', 'specification'), file('plan.dwg', 'drawing')),
    ).toEqual(['plan.dwg *', 'spec.docx'])
  })
})
