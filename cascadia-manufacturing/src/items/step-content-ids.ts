// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Cascadia PLM LLC

/** What to name instead of a part or a file, by the id a block has now. */
export interface StepContentIds {
  partId?: ReadonlyMap<string, string | null>
  fileId?: ReadonlyMap<string, string | null>
}

/**
 * Work instruction content with the parts and files its blocks show named
 * anew, wherever in it they stand. What `ids` has nothing for stays as it is.
 */
export function withStepContentIds<T>(content: T, ids: StepContentIds): T {
  return JSON.parse(JSON.stringify(content), (key, value: unknown) =>
    (key === 'partId' || key === 'fileId') && typeof value === 'string'
      ? (ids[key]?.get(value) ?? value)
      : value,
  )
}
