// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Cascadia PLM LLC

import { describe, expect, it } from 'vitest'
import { placementConflicts } from '../electronics/board-agent'
import { PIN_HEADER_PATH, workspacePathError } from './firmware-agent'

describe('workspacePathError', () => {
  // The paths are written to disk by the build worker: nothing a model
  // writes may land outside the project it is building.
  it('accepts files inside the project tree', () => {
    for (const path of [
      'src/main.cpp',
      'include/config.h',
      'lib/motion/motion.cpp',
      'test/test_motion/test_main.cpp',
    ]) {
      expect(workspacePathError(path)).toBeNull()
    }
  })

  it('refuses anything that could leave the project', () => {
    for (const path of [
      '',
      '/etc/passwd',
      '@/design-engine/outside.cpp',
      'src/../../outside.cpp',
      'src//main.cpp',
      'src/./main.cpp',
      'src\\main.cpp',
      'platformio.ini',
      'extra_script.py',
      '.pio/build/x',
    ]) {
      expect(workspacePathError(path)).not.toBeNull()
    }
  })

  it('refuses the generated pin header', () => {
    expect(workspacePathError(PIN_HEADER_PATH)).not.toBeNull()
  })
})

describe('placementConflicts', () => {
  it('reports each overlapping pair of parts once, shorts included', () => {
    const conflicts = placementConflicts([
      {
        type: 'clearance',
        message:
          'Clearance violation ( clearance 0.2000 mm; actual 0.0000 mm) (PTH pad 1 [<no net>] of J1; PTH pad 1 [<no net>] of U1)',
      },
      {
        type: 'clearance',
        message:
          'Clearance violation ( clearance 0.2000 mm; actual 0.0000 mm) (PTH pad 2 [<no net>] of U1; PTH pad 2 [<no net>] of J1)',
      },
      {
        type: 'shorting_items',
        message:
          'Items shorting two nets (nets +5V and GND) (PTH pad 1 [+5V] of R8; PTH pad MP [GND] of SW1)',
      },
      // Not about placement: left out.
      {
        type: 'solder_mask_bridge',
        message: 'bridge (pad 1 of C1; pad 2 of C2)',
      },
      {
        type: 'clearance',
        message: 'Clearance violation (track; pad 1 of C3)',
      },
    ])
    expect(conflicts).toHaveLength(2)
    expect(conflicts.some((c) => c.includes('J1 and U1'))).toBe(true)
    expect(conflicts.some((c) => c.includes('R8 and SW1'))).toBe(true)
  })

  it('finds none on a board whose parts are clear of one another', () => {
    expect(placementConflicts([], ['routing incomplete'])).toEqual([])
  })
})
