// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Cascadia PLM LLC

/**
 * Step text rendering — security gate.
 *
 * A text block is authored by one user and shown to others, on the shop floor
 * and in presentation mode. Whatever it contains, nothing it carries may
 * execute or load: no script, no handler attribute, no URL-bearing element.
 */

import { render } from '@testing-library/react'
import { describe, expect, it } from 'vitest'
import { StepText } from './step-text'

function rendered(content: string): HTMLElement {
  return render(<StepText content={content} />).container
}

describe('StepText', () => {
  it('keeps plain text as text, angle brackets and line breaks included', () => {
    const container = rendered('Torque < 25 Nm\nthen check a > b')
    expect(container.textContent).toBe('Torque < 25 Nm\nthen check a > b')
    expect(container.querySelector('*:not(div)')).toBeNull()
  })

  it('renders allowlisted formatting', () => {
    const container = rendered(
      '<p>Apply <strong>thread locker</strong></p><ul><li>M6</li></ul>',
    )
    expect(container.querySelector('p strong')?.textContent).toBe(
      'thread locker',
    )
    expect(container.querySelectorAll('li')).toHaveLength(1)
  })

  it('never emits script, handlers, or URL-bearing elements', () => {
    const container = rendered(
      [
        '<p onclick="alert(1)" style="position:fixed">Fit the cover</p>',
        '<script>window.__pwned = true</script>',
        '<img src="x" onerror="window.__pwned = true">',
        '<a href="javascript:alert(1)">read me</a>',
        '<iframe src="https://example.invalid"></iframe>',
        '<svg><script>window.__pwned = true</script></svg>',
      ].join(''),
    )

    expect(
      container.querySelector('script, img, a, iframe, svg, style'),
    ).toBeNull()
    for (const element of container.querySelectorAll('*')) {
      const attributes = element.getAttributeNames()
      expect(attributes.filter((name) => name !== 'class')).toEqual([])
    }
    // The prose survives; the payloads do not.
    expect(container.textContent).toContain('Fit the cover')
    expect(container.textContent).toContain('read me')
    expect(container.textContent).not.toContain('__pwned')
    expect((window as { __pwned?: boolean }).__pwned).toBeUndefined()
  })
})
