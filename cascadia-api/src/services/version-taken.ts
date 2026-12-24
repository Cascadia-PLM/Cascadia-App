// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Cascadia PLM LLC

/**
 * What main's row of an item said when a branch took its copy of it.
 *
 * A branch remembers the row it started from, and main can go on changing that
 * very row: an item that was never released is edited where it stands, and
 * released there. While main still holds it, base and main are one row, and
 * comparing it with itself says that nothing happened, whatever somebody wrote
 * into it since. Once another change order has released the item, main's new
 * version has those changes from that row, and the branch reads as the one that
 * undid them.
 *
 * So what was taken is worked out from the row as it is now, by undoing what
 * the history records about it after the copy was taken: its columns here, its
 * lines in `item-structure.ts`, its files in `vault/services/file-merge.ts`.
 */

import { desc, eq, inArray } from 'drizzle-orm'
import { db } from '../db'
import { commits, itemFieldChanges, itemVersions, items } from '../db/schema'
import { comparedFieldsOf, fieldsThatDiffer } from './version-content'
import type { TransactionClient } from '../db'
import type { FieldChange } from './CommitService'
import type { VersionContent } from './version-content'

/** Values per query, well under Postgres's 65,535 bind parameters. */
const LOOKUP_CHUNK = 10_000

/** What became of main's row after a branch took its copy. */
export interface ChangesInPlace {
  /** What the history records, the latest first. */
  recorded: Array<FieldChange>
  /** The row was written to since, which not every writer records. */
  writtenTo: boolean
  /** What the history records about the copy. */
  onCopy: Array<FieldChange>
}

/** What is on record about some item rows, by the row's id. */
interface OnRecord {
  versions: Map<
    string,
    Array<{
      id: string
      madeFrom: string | null
      at: Date
      mergedFrom: string | null
    }>
  >
  rows: Map<string, { createdAt: Date; modifiedAt: Date }>
}

async function onRecord(
  itemIds: Array<string>,
  tx?: TransactionClient,
): Promise<OnRecord> {
  const client = tx ?? db
  const wanted = [...new Set(itemIds)]
  const found: OnRecord = { versions: new Map(), rows: new Map() }
  for (let i = 0; i < wanted.length; i += LOOKUP_CHUNK) {
    const chunk = wanted.slice(i, i + LOOKUP_CHUNK)
    const history = await client
      .select({
        id: itemVersions.id,
        itemId: itemVersions.itemId,
        madeFrom: itemVersions.previousItemId,
        at: commits.createdAt,
        mergedFrom: commits.mergeParentId,
      })
      .from(itemVersions)
      .innerJoin(commits, eq(itemVersions.commitId, commits.id))
      .where(inArray(itemVersions.itemId, chunk))
      .orderBy(desc(commits.createdAt))
    for (const { itemId, ...version } of history) {
      const ofItem = found.versions.get(itemId) ?? []
      ofItem.push(version)
      found.versions.set(itemId, ofItem)
    }
    const rows = await client
      .select({
        id: items.id,
        createdAt: items.createdAt,
        modifiedAt: items.modifiedAt,
      })
      .from(items)
      .where(inArray(items.id, chunk))
    for (const row of rows) found.rows.set(row.id, row)
  }
  return found
}

/**
 * What was done to `baseItemId` since `copyItemId` was copied from it, as far
 * as the dates tell; null if nothing was.
 *
 * The copy was taken with the latest commit that names the version it was made
 * from: the one that minted it, or a rebase or a pull after that. A row that a
 * release put on main was a copy itself before, and what was done to it as
 * such is no change on main.
 */
function doneSince(
  baseItemId: string,
  copyItemId: string,
  { versions, rows }: OnRecord,
) {
  if (baseItemId === copyItemId) return null
  const ofMain = versions.get(baseItemId) ?? []
  const ofCopy = versions.get(copyItemId) ?? []

  const taken =
    (ofCopy.find((version) => version.madeFrom !== null) ?? ofCopy.at(-1))
      ?.at ?? rows.get(copyItemId)?.createdAt
  const released = ofMain.find((version) => version.mergedFrom !== null)?.at
  const from = Math.max(taken?.getTime() ?? 0, released?.getTime() ?? 0)
  const since = ofMain.filter((version) => version.at.getTime() > from)
  // A release dates the row as well, a moment after its own commit
  const writtenTo =
    from > (released?.getTime() ?? 0) &&
    (rows.get(baseItemId)?.modifiedAt.getTime() ?? 0) > from
  return since.length === 0 && !writtenTo ? null : { since, writtenTo, ofCopy }
}

/**
 * Those of these copies whose base nobody changed since, any number of them
 * with the same few queries. What `changesInPlace` answers null to.
 */
export async function leftInPlace<
  T extends { baseItemId: string; ourItemId: string },
>(copies: Array<T>, tx?: TransactionClient): Promise<Array<T>> {
  const record = await onRecord(
    copies.flatMap(({ baseItemId, ourItemId }) => [baseItemId, ourItemId]),
    tx,
  )
  return copies.filter(
    ({ baseItemId, ourItemId }) =>
      doneSince(baseItemId, ourItemId, record) === null,
  )
}

/** Undone last to first, a line taken out goes back after its successor left. */
const undoOrder = ({ fieldName }: FieldChange) =>
  fieldName.endsWith('_added') ? 0 : fieldName.endsWith('_removed') ? 2 : 1

/**
 * What happened to `baseItemId`, the row `copyItemId` was copied from, since
 * then (`doneSince`); null if nothing did.
 */
export async function changesInPlace(
  baseItemId: string,
  copyItemId: string,
  tx?: TransactionClient,
): Promise<ChangesInPlace | null> {
  if (baseItemId === copyItemId) return null
  const done = doneSince(
    baseItemId,
    copyItemId,
    await onRecord([baseItemId, copyItemId], tx),
  )
  if (!done) return null
  const { since, writtenTo, ofCopy } = done

  const changes = await (tx ?? db)
    .select()
    .from(itemFieldChanges)
    .where(
      inArray(
        itemFieldChanges.itemVersionId,
        [...since, ...ofCopy].map((version) => version.id),
      ),
    )
  const recordedIn = (versions: typeof since) =>
    versions.flatMap((version) =>
      changes
        .filter((change) => change.itemVersionId === version.id)
        .map((change) => ({
          fieldName: change.fieldName,
          fieldPath: change.fieldPath ?? undefined,
          oldValue: change.oldValue,
          newValue: change.newValue,
          fieldCategory: change.fieldCategory as FieldChange['fieldCategory'],
        }))
        .sort((one, other) => undoOrder(one) - undoOrder(other)),
    )
  return {
    recorded: recordedIn(since),
    writtenTo,
    onCopy: recordedIn(ofCopy),
  }
}

/** `jsonb` keeps no key order of its own, so two documents are told by content. */
function sameDocument(one: unknown, other: unknown): boolean {
  const sorted = (_key: string, value: unknown) =>
    value !== null && typeof value === 'object' && !Array.isArray(value)
      ? Object.fromEntries(
          Object.entries(value).sort(([a], [b]) => (a < b ? -1 : 1)),
        )
      : value
  return (
    JSON.stringify(one ?? null, sorted) ===
    JSON.stringify(other ?? null, sorted)
  )
}

/** Which attribute a change is about, or null for a column of the item. */
const attributeOf = ({ fieldName, fieldPath }: FieldChange) =>
  fieldPath?.startsWith('attributes.') ? fieldName : null

/** Stands for a value the history does not say; neither side has it. */
const NOT_RECORDED = 'not recorded'

/**
 * The columns of main's row as the branch took them.
 *
 * Where the history does not say what they were, either side can have changed
 * them. Both then read as changed, and somebody is asked which one to keep.
 */
export function contentAsTaken(
  main: VersionContent,
  copy: VersionContent,
  since: ChangesInPlace | null,
): VersionContent {
  if (!since) return main
  const { recorded, writtenTo, onCopy } = since
  const taken: VersionContent = { ...main }
  const attributes = { ...(main.attributes as VersionContent | null) }
  const copied = (copy.attributes ?? {}) as VersionContent
  const isCompared = comparedFieldsOf(main)

  for (const change of recorded) {
    const { fieldName, fieldPath, oldValue, fieldCategory } = change
    const attribute = attributeOf(change)
    if (attribute !== null) {
      if (oldValue == null && !(attribute in copied)) {
        delete attributes[attribute]
      } else {
        attributes[attribute] = oldValue
      }
    } else if (fieldCategory === 'source') {
      // Recorded file by file, which does not name the manifest that was there
      taken.manifestId = onCopy.some((one) => one.fieldCategory === 'source')
        ? null
        : copy.manifestId
    } else if (!fieldPath && isCompared(fieldName)) {
      // Anything else with a path is a line or a file, and no column
      taken[fieldName] = oldValue
    }
  }
  taken.attributes =
    [copy.attributes, main.attributes].find((document) =>
      sameDocument(document, attributes),
    ) ?? attributes

  if (writtenTo) {
    for (const field of fieldsThatDiffer(copy, taken)) {
      // Follows from where a line nests the part, and nobody writes it down
      if (field === 'inDesignStructure') continue
      const isAbout = (change: FieldChange) =>
        field === 'attributes'
          ? attributeOf(change) !== null
          : field === 'manifestId'
            ? change.fieldCategory === 'source'
            : change.fieldName === field
      // Undone above, or the copy's own doing, if it had this value and
      // changed it
      const isExplained =
        recorded.some(isAbout) ||
        onCopy.some(
          (change) =>
            isAbout(change) &&
            (change.fieldName !== field ||
              sameDocument(change.oldValue, taken[field])),
        )
      if (isExplained) continue
      taken[field] = field === 'manifestId' ? null : NOT_RECORDED
    }
  }
  return taken
}
