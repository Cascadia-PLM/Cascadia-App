// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Cascadia PLM LLC

/**
 * Whether a key event's target is something inside a step that uses keys
 * itself, so the page-turning shortcuts of presentation mode and the traveler
 * runner should stand down.
 *
 * Form fields are the obvious case. The other is anything marked
 * `data-step-interactive` — the 3D assembly view, whose play button takes
 * Space and whose scrubber takes the arrow keys. Both pages listen on
 * `window`, so without this a key meant for the control also changed step.
 */
export function isStepInteractiveTarget(target: EventTarget | null): boolean {
  if (!(target instanceof Element)) return false
  if (target instanceof HTMLElement && target.isContentEditable) return true
  return (
    target.closest('input, textarea, select, [data-step-interactive]') !== null
  )
}
