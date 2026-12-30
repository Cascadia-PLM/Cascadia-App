// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Cascadia PLM LLC

/**
 * What a release changes, in words a person can decide on.
 *
 * The list is there to be read before the release is approved. The id of a
 * stored record tells the reader nothing, so a field that holds one is named
 * and its values are left out.
 *
 * Run: npx vitest run cascadia-web/src/components/lifecycles/ReleaseFieldChanges.test.tsx
 */

import { cleanup, render } from '@testing-library/react'
import { afterEach, describe, expect, it } from 'vitest'
import { ReleaseFieldChanges } from './ReleaseFieldChanges'
import type { ReleasePreviewItem } from '@/query/options/change-orders'

const BEFORE = '339ed38d-b16e-444f-8ba9-7ab0a97ddbc6'
const AFTER = 'ccdaff1a-afd9-4fdf-b750-724fb977c553'

function lines(
  fieldChanges: NonNullable<ReleasePreviewItem['fieldChanges']>,
): Array<string> {
  const item = { itemNumber: 'FW-1', fieldChanges } as ReleasePreviewItem
  const { container } = render(<ReleaseFieldChanges items={[item]} />)
  return [...container.querySelectorAll('li')].map((li) => li.textContent)
}

describe('the fields a release changes', () => {
  afterEach(cleanup)

  it('names a field that holds an id, without the id', () => {
    const shown = lines([
      { field: 'manifestId', before: BEFORE, after: AFTER },
      { field: 'parentRequirementId', before: null, after: AFTER },
      { field: 'fileId', before: BEFORE.toUpperCase(), after: null },
    ])

    expect(shown).toHaveLength(3)
    expect(shown.join('\n')).not.toMatch(/[0-9a-f]{8}-/i)
    expect(shown[0]).toBe('FW-1: Source files')
  })

  it('says what every other field had and gets', () => {
    expect(
      lines([
        { field: 'version', before: '1.0', after: '1.1' },
        { field: 'material', before: null, after: 'Steel' },
      ]),
    ).toEqual(['FW-1: Version, 1.0 → 1.1', 'FW-1: Material, empty → Steel'])
  })
})
