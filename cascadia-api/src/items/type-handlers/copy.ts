// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Cascadia PLM LLC

import { eq } from 'drizzle-orm'
import { getTypeHandler } from './index'
import './init'
import type { TransactionClient } from '@/db'
import { db } from '@/db'

/**
 * Columns that hold what somebody is still editing, and no content yet.
 *
 * `draftManifestId` is the uncommitted editor state of a software item's source
 * tree. A new version, such as the next revision of a released one or a usage
 * in another design, starts from the committed manifest, never from someone's
 * in-progress edits. A change order's own row of a draft is no new version: it
 * goes on where main's row stands, and main's cannot be edited any more.
 */
const EDITOR_STATE = new Set(['draftManifestId'])

interface CopyOptions {
  /** The copy is another row of the same draft, so editor state goes along. */
  isSameDraft?: boolean
}

/**
 * The values that make `targetItemId`'s extension row a copy of `source`:
 * every column but the key and, for a new version, the editor state. Shared
 * with `UsageService`, whose usage creation starts from this same copy and then
 * applies its per-field inheritance policy on top of it.
 */
export function extensionRowCopy(
  source: Record<string, unknown>,
  targetItemId: string,
  { isSameDraft }: CopyOptions = {},
): Record<string, unknown> {
  const values: Record<string, unknown> = { itemId: targetItemId }
  for (const [column, value] of Object.entries(source)) {
    if (column === 'itemId') continue
    if (EDITOR_STATE.has(column) && !isSameDraft) continue
    values[column] = value
  }
  return values
}

/**
 * Copy an item's type-specific data from one item version to another.
 *
 * Every item type stores its own fields in an extension table keyed by
 * `itemId`, so this copies **the whole row** rather than a hand-maintained
 * field list. That is the point: the two hand-written copies this replaced had
 * already drifted from the schema in opposite directions — one dropped a Part's
 * `trackingMode`, the other dropped the (since-removed) inventory columns —
 * and every column added since would have had to be remembered in both.
 * Copying by row means a new column is carried forward the day it exists.
 *
 * Types whose content spills into child tables (WorkInstruction: operations,
 * steps, attachments) declare a `copyChildren` on their handler; it runs even
 * when there is no extension row, since the children are keyed independently.
 */
export async function copyTypeSpecificData(
  itemType: string,
  sourceItemId: string,
  targetItemId: string,
  tx?: TransactionClient,
  options?: CopyOptions,
): Promise<void> {
  const handler = getTypeHandler(itemType)
  if (!handler) return

  const run = tx ?? db
  const table = handler.table

  const source = await run
    .select()
    .from(table)
    .where(eq(table.itemId, sourceItemId))
    .limit(1)
    .then((rows: Array<Record<string, unknown>>) => rows.at(0))

  if (source) {
    await run
      .insert(table)
      .values(extensionRowCopy(source, targetItemId, options))
      .onConflictDoNothing()
  }

  await handler.copyChildren?.(sourceItemId, targetItemId, tx)
}
