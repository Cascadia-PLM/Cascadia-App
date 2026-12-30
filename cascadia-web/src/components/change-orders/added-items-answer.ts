// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Cascadia PLM LLC

/** The part of the answer to adding affected items that every dialog tells. */
export interface AddedItemsAnswer {
  data: { hasRestricted?: boolean }
}

/**
 * What to say after "added to the change order". Designs holding copies of the
 * items join the change order by themselves, except those the user or its
 * creator has no access to; the answer says that there are some.
 */
export function leftOutDesignsNote({ data }: AddedItemsAnswer): string {
  return data.hasRestricted
    ? ' Some designs that use copies of these items were left out, because you or the creator of this change order has no access to them. Their copies stay as they are.'
    : ''
}
