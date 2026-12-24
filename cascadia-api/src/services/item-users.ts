// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Cascadia PLM LLC

/**
 * What still uses an item somebody is about to delete.
 *
 * A line names the row of the version it was drawn to, and goes with that row.
 * Deleting an item therefore changes every item with a line or link to it, and
 * that is not the deleting person's to do where those items are out of reach:
 *
 * - a released item changes by a release and by nothing else;
 * - what a change order or a workspace has open is its own to change;
 * - a draft of a branch leaves with the branch's own lines, not with anybody
 *   else's.
 *
 * Such a deletion is refused, with the users named, as it is while another
 * design references the item (`CrossDesignReferenceService`).
 *
 * The link a derivation writes from a definition to the usage it made of it is
 * no use of that usage: it records where the usage came from, and goes with it.
 */

import { and, eq, inArray, notInArray } from 'drizzle-orm'
import { alias } from 'drizzle-orm/pg-core'
import { BRANCH_TYPES } from '@cascadia/commons/versioning/branch-types'
import { db } from '../db'
import { notDeleted } from '../db/filters'
import { branchItems, branches, itemRelationships, items } from '../db/schema'
import { LifecycleService } from './LifecycleService'
import { RevisionService } from './RevisionService'
import type { TransactionClient } from '../db'

type Client = TransactionClient | typeof db
type ItemRow = typeof items.$inferSelect
type Line = typeof itemRelationships.$inferSelect

/** Users a refusal names; the rest are counted. */
const NAMED = 5

/** One line that names an item, with the version that has it. */
interface Use {
  line: Line
  source: ItemRow
  /** The item is a usage of the source, by the link that says so. */
  isOrigin: boolean
  /** Main or a branch that is still open has this very version. */
  heldBy: Array<{ branchId: string; onMain: boolean; hasChange: boolean }>
}

async function usesOf(
  itemIds: Array<string>,
  client: Client,
): Promise<Array<Use>> {
  if (itemIds.length === 0) return []
  const target = alias(items, 'target')
  const definition = alias(items, 'definition')
  const lines = await client
    .select({
      line: itemRelationships,
      source: items,
      definitionMasterId: definition.masterId,
    })
    .from(itemRelationships)
    .innerJoin(items, eq(items.id, itemRelationships.sourceId))
    .innerJoin(target, eq(target.id, itemRelationships.targetId))
    .leftJoin(definition, eq(definition.id, target.usageOf))
    .where(
      and(
        inArray(itemRelationships.targetId, itemIds),
        notInArray(itemRelationships.sourceId, itemIds),
        notDeleted(),
      ),
    )
    .orderBy(items.itemNumber, itemRelationships.id)
  if (lines.length === 0) return []

  const holding = await client
    .select({
      itemId: branchItems.currentItemId,
      changeType: branchItems.changeType,
      branchId: branches.id,
      branchType: branches.branchType,
    })
    .from(branchItems)
    .innerJoin(branches, eq(branches.id, branchItems.branchId))
    .where(
      and(
        inArray(branchItems.currentItemId, [
          ...new Set(lines.map(({ source }) => source.id)),
        ]),
        eq(branches.isArchived, false),
      ),
    )
  return lines.map(({ line, source, definitionMasterId }) => ({
    line,
    source,
    isOrigin: source.masterId === definitionMasterId,
    heldBy: holding
      .filter((row) => row.itemId === source.id)
      .map(({ branchId, branchType, changeType }) => ({
        branchId,
        onMain: branchType === BRANCH_TYPES.main,
        hasChange: changeType !== null,
      })),
  }))
}

const usersIn = (uses: Array<Use>): Array<ItemRow> => [
  ...new Map(uses.map(({ source }) => [source.id, source])).values(),
]

/**
 * For the deletion of an item on main: the users it must not be taken from,
 * and the lines that go with it.
 */
export async function usersOnDelete(
  itemId: string,
  client: Client = db,
): Promise<{ users: Array<ItemRow>; lines: Array<Line> }> {
  const kept: Array<Use> = []
  const lines: Array<Line> = []
  for (const use of await usesOf([itemId], client)) {
    const { source, heldBy } = use
    const isOpenCopy =
      !heldBy.some((held) => held.onMain) &&
      heldBy.some((held) => held.hasChange)
    const isKept =
      !use.isOrigin &&
      (isOpenCopy ||
        (await LifecycleService.isReleasedFamilyState(
          source.itemType,
          source.state,
        )))
    if (isKept) kept.push(use)
    else lines.push(use.line)
  }
  return { users: usersIn(kept), lines }
}

/**
 * For drafts a branch gives up: the users of them outside the branch. A copy
 * that a closed change order or workspace left behind is not one of them; it
 * is history, and nobody could take the line out of it.
 */
export async function usersOutside(
  branchId: string,
  itemIds: Array<string>,
  client: Client = db,
): Promise<Array<ItemRow>> {
  return usersIn(
    (await usesOf(itemIds, client)).filter(
      (use) =>
        !use.isOrigin &&
        !use.heldBy.some((held) => held.branchId === branchId) &&
        (!RevisionService.isBranchRevision(use.source.revision) ||
          use.heldBy.length > 0),
    ),
  )
}

/**
 * The users of an item as a refusal names them. One the reader may not open is
 * counted and not named, so a refusal tells nothing across that boundary.
 * `unnamed` says which those are.
 */
export function describeUsers(
  users: Array<ItemRow>,
  mayOpen: (user: ItemRow) => boolean,
  unnamed = 'you cannot open',
): string {
  const open = users.filter(mayOpen)
  const names = open
    .slice(0, NAMED)
    .map(({ itemNumber, revision }) =>
      revision === '-' || revision === ''
        ? itemNumber
        : RevisionService.isBranchRevision(revision)
          ? `${itemNumber} on an open change order or workspace`
          : `${itemNumber} revision ${revision}`,
    )
  const more = open.length - names.length
  if (more > 0) names.push(`${more} more`)
  const hidden = users.length - open.length
  if (hidden > 0) {
    names.push(`${hidden} ${hidden === 1 ? 'item' : 'items'} ${unnamed}`)
  }
  return new Intl.ListFormat('en', { type: 'conjunction' }).format(names)
}
