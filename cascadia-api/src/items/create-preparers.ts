// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Cascadia PLM LLC

/**
 * What an item type needs settled about a create request before anyone is
 * asked whether the caller may make it.
 *
 * `POST /api/v1/items` checks access against the design the request names. A
 * type whose design is not the caller's to choose — a work instruction takes
 * the design of the part it builds — has to resolve it first, or permission
 * is evaluated against a design the item will not land in. The type's module
 * registers that step here; core runs it and knows nothing of the type.
 *
 * A preparer may fill or correct fields of the request and may refuse it by
 * throwing. It runs before every access check, so it must not write.
 */

export type ItemCreatePreparer = (
  itemData: Record<string, any>,
) => Promise<void>

const preparers = new Map<string, ItemCreatePreparer>()

/** Register the step an item type's create requests go through first. */
export function registerItemCreatePreparer(
  itemType: string,
  preparer: ItemCreatePreparer,
): void {
  preparers.set(itemType, preparer)
}

/** Run the type's preparer over a create request, when it has one. */
export async function prepareItemCreate(
  itemType: string,
  itemData: Record<string, any>,
): Promise<void> {
  await preparers.get(itemType)?.(itemData)
}
