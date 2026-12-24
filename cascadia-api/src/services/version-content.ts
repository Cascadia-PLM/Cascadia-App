// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Cascadia PLM LLC

/**
 * What an item version says, for whoever compares two of them: the columns of
 * its row and of its type's extension row, and which of them count.
 *
 * Its files and its relationship lines hang off the version as well and show
 * on no column; `vault/services/file-merge.ts` and `line-merge.ts` compare
 * those.
 */

import { inArray } from 'drizzle-orm'
import { db } from '../db'
import { getTypeHandler } from '../items/type-handlers'
import '../items/type-handlers/init'
import type { TransactionClient } from '../db'
import type { items } from '../db/schema'

/** One item version, as `ItemService.findById` returns it. */
export type VersionContent = Record<string, unknown>

/**
 * Fields to ignore when comparing item versions.
 * These are metadata fields that naturally differ between versions
 * and should not trigger conflict detection:
 * - id, masterId: Different records have different IDs
 * - designId, commitId: Version context fields
 * - timestamps and user tracking: createdAt/By, modifiedAt/By
 * - state tracking: isCurrent, lockedBy/At, isDeleted, deletedAt/By
 * - revision: Managed by the merge process, not user-editable
 * - itemId: Foreign key from type-specific tables (parts, documents, etc.)
 */
const IGNORED_COMPARISON_FIELDS: ReadonlySet<string> = new Set([
  'id',
  'masterId',
  'designId',
  'commitId',
  'createdAt',
  'createdBy',
  'modifiedAt',
  'modifiedBy',
  'isCurrent',
  'lockedBy',
  'lockedAt',
  'isDeleted',
  'deletedAt',
  'deletedBy',
  'revision',
  'itemId',
  'state', // Lifecycle state changes are managed by workflow, not user-editable
  'draftManifestId', // Uncommitted editor state - only committed manifests conflict
])

/**
 * Whether versions of this item are compared in a column: not in the ones
 * above, nor in what the item's type says is derived (`derivedFields`).
 */
export function comparedFieldsOf(
  version: VersionContent,
): (field: string) => boolean {
  const derived = getTypeHandler(String(version.itemType))?.derivedFields
  return (field) =>
    !IGNORED_COMPARISON_FIELDS.has(field) && !derived?.includes(field)
}

/**
 * The compared columns two versions differ in. An absent extension row and
 * one whose columns are all null say the same thing.
 *
 * `withDerived` adds the derived ones, for whoever tells what main will say
 * after a release: they are published with the version like the others.
 */
export function fieldsThatDiffer(
  one: VersionContent | null,
  other: VersionContent,
  { withDerived = false }: { withDerived?: boolean } = {},
): Array<string> {
  const isCompared = comparedFieldsOf(withDerived ? {} : other)
  return [
    ...new Set([...Object.keys(one ?? {}), ...Object.keys(other)]),
  ].filter(
    (field) =>
      isCompared(field) &&
      JSON.stringify(one?.[field] ?? null) !==
        JSON.stringify(other[field] ?? null),
  )
}

/**
 * Each of these rows with its type's own columns, by id: a query for each item
 * type among them, however many rows there are.
 */
export async function contentOf(
  rows: Array<typeof items.$inferSelect>,
  client: TransactionClient | typeof db = db,
): Promise<Map<string, VersionContent>> {
  const content = new Map<string, VersionContent>(
    rows.map((row) => [row.id, row]),
  )
  for (const itemType of new Set(rows.map((row) => row.itemType))) {
    const table = getTypeHandler(itemType)?.table
    if (!table) continue
    const extensions: Array<VersionContent> = await client
      .select()
      .from(table)
      .where(
        inArray(
          table.itemId,
          rows.filter((row) => row.itemType === itemType).map((row) => row.id),
        ),
      )
    for (const extension of extensions) {
      const id = String(extension.itemId)
      content.set(id, { ...content.get(id), ...extension })
    }
  }
  return content
}
