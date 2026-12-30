// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Cascadia PLM LLC

/**
 * What main holds of an item. The one answer to that question for the writers
 * that compare a branch with main, or start a branch's copy from it.
 */

import {
  and,
  eq,
  getTableColumns,
  inArray,
  like,
  ne,
  not,
  notExists,
  or,
  sql,
} from 'drizzle-orm'
import { alias } from 'drizzle-orm/pg-core'
import { BRANCH_TYPES } from '@cascadia/commons/versioning/branch-types'
import { db } from '../db'
import { notDeleted } from '../db/filters'
import { branchItems, branches, commits, items } from '../db/schema'
import { ConflictError, ResourceLockedError, ValidationError } from '../errors'
import { RevisionService } from './RevisionService'
import type { SQL } from 'drizzle-orm'
import type { TransactionClient } from '../db'

type Client = TransactionClient | typeof db
type ItemRow = typeof items.$inferSelect

/** Values per query, well under Postgres's 65,535 bind parameters. */
const LOOKUP_CHUNK = 10_000

const addedElsewhere = alias(branchItems, 'added_elsewhere')
const released = alias(items, 'released')

/**
 * Rows of `items` that are main's current versions.
 *
 * `isCurrent` alone does not say so: an item created on a branch is current
 * from the start. Until its branch merges, it is told from main's by the
 * branch's working revision, or by the branch that still tracks it as added.
 * One created on the branch `main` itself carries that branch's working
 * revision, also in a design it was moved to, and is main's.
 */
export function currentOnMain(client: Client = db): SQL {
  return and(
    eq(items.isCurrent, true),
    or(
      not(like(items.revision, '-_%')),
      inArray(
        items.revision,
        client
          .select({
            revision: sql<string>`'-' || left(${branches.id}::text, 8)`,
          })
          .from(branches)
          .where(eq(branches.branchType, BRANCH_TYPES.main)),
      ),
    ),
    or(
      ne(items.revision, RevisionService.getUnreleasedRevision()),
      notExists(
        client
          .select({ id: addedElsewhere.id })
          .from(addedElsewhere)
          .innerJoin(branches, eq(addedElsewhere.branchId, branches.id))
          .where(
            and(
              eq(addedElsewhere.currentItemId, items.id),
              eq(addedElsewhere.changeType, 'added'),
              ne(branches.branchType, BRANCH_TYPES.main),
            ),
          ),
      ),
    ),
  )!
}

/**
 * The version main holds of each of these items, by master. One main does not
 * hold is absent: it is deleted, belongs to another design now, or exists only
 * on a branch.
 *
 * Main tracks what a release or a copy put there. An item created straight
 * under the design it may never have tracked, and then the item's own current
 * version is main's. Nor does it track an item that was moved here, and one
 * that an earlier version saved on main has a second draft, which is not the
 * current version and is the one worked on. That one is told by the commit that
 * moved it. Once the item has been released, in whichever design, such a draft
 * is only what the release left behind.
 */
export async function mainVersions(
  designId: string,
  masterIds: Iterable<string>,
  client: Client = db,
): Promise<Map<string, ItemRow>> {
  const wanted = [...new Set(masterIds)]
  const found = new Map<string, ItemRow>()
  for (let i = 0; i < wanted.length; i += LOOKUP_CHUNK) {
    const chunk = wanted.slice(i, i + LOOKUP_CHUNK)
    const tracked = await client
      .select({
        masterId: branchItems.itemMasterId,
        item: getTableColumns(items),
      })
      .from(branchItems)
      .innerJoin(branches, eq(branchItems.branchId, branches.id))
      .leftJoin(
        items,
        and(
          eq(items.id, branchItems.currentItemId),
          // An item moved to another design leaves its row on main behind
          eq(items.designId, branches.designId),
          notDeleted(),
        ),
      )
      .where(
        and(
          eq(branches.designId, designId),
          eq(branches.branchType, BRANCH_TYPES.main),
          inArray(branchItems.itemMasterId, chunk),
        ),
      )
    for (const { masterId, item } of tracked) {
      if (item) found.set(masterId, item)
    }

    const known = new Set(tracked.map((row) => row.masterId))
    const untracked = chunk.filter((masterId) => !known.has(masterId))
    if (untracked.length === 0) continue
    const current = await client
      .select()
      .from(items)
      .where(
        and(
          inArray(items.masterId, untracked),
          eq(items.designId, designId),
          notDeleted(),
          currentOnMain(client),
        ),
      )
    for (const item of current) found.set(item.masterId, item)

    const movedHere = untracked.filter((masterId) => !found.has(masterId))
    if (movedHere.length === 0) continue
    const moved = await client
      .select(getTableColumns(items))
      .from(items)
      .innerJoin(commits, eq(commits.id, items.commitId))
      .innerJoin(branches, eq(branches.id, commits.branchId))
      .where(
        and(
          inArray(items.masterId, movedHere),
          eq(items.designId, designId),
          notDeleted(),
          eq(branches.branchType, BRANCH_TYPES.main),
          notExists(
            client
              .select({ id: released.id })
              .from(released)
              .where(
                and(
                  eq(released.masterId, items.masterId),
                  not(like(released.revision, '-%')),
                ),
              ),
          ),
        ),
      )
    for (const item of moved) found.set(item.masterId, item)
  }
  return found
}

/**
 * Those of these versions that main tracks. Whatever a branch says about such
 * a row, it is main's: only a release writes to it, and only main's own rules
 * mark it deleted.
 */
export async function trackedByMain(
  itemIds: Iterable<string>,
  client: Client = db,
): Promise<Set<string>> {
  const wanted = [...new Set(itemIds)]
  const tracked = new Set<string>()
  for (let i = 0; i < wanted.length; i += LOOKUP_CHUNK) {
    const rows = await client
      .select({ itemId: branchItems.currentItemId })
      .from(branchItems)
      .innerJoin(branches, eq(branchItems.branchId, branches.id))
      .where(
        and(
          eq(branches.branchType, BRANCH_TYPES.main),
          inArray(branchItems.currentItemId, wanted.slice(i, i + LOOKUP_CHUNK)),
        ),
      )
    for (const { itemId } of rows) if (itemId) tracked.add(itemId)
  }
  return tracked
}

/**
 * Whether a branch item may take `mainItemId` in, as a rebase and a pull do.
 *
 * Both rewrite the branch's working copy from a version the caller names by
 * id, so the id is held to what the operation says it takes: the version that
 * main holds of this same item, now.
 *
 * - Another item, or another design's: `ValidationError`. So is a row of the
 *   main branch itself, where the working copy would be written past the
 *   protection main has.
 * - The same item, but no longer main's version: `ConflictError`. What the
 *   caller compared is out of date, so the comparison has to be made again.
 * - A checkout somebody else holds on the branch item: `ResourceLockedError`,
 *   as every other write to a working copy gives.
 *
 * Asked before either item is read, so a refusal repeats nothing of the
 * version named.
 *
 * A branch item or a version that does not exist is left to the caller, which
 * has its own answer for a missing row.
 */
export async function assertMainsCurrentVersion(
  branchItemId: string,
  mainItemId: string,
  userId: string,
  tx?: TransactionClient,
): Promise<void> {
  const client = tx ?? db
  const branchItem = (
    await client
      .select({
        itemMasterId: branchItems.itemMasterId,
        checkedOutBy: branchItems.checkedOutBy,
        designId: branches.designId,
        branchType: branches.branchType,
      })
      .from(branchItems)
      .innerJoin(branches, eq(branchItems.branchId, branches.id))
      .where(eq(branchItems.id, branchItemId))
  ).at(0)
  if (!branchItem) return

  if (branchItem.branchType === BRANCH_TYPES.main) {
    throw new ValidationError(
      'Main has nothing to take in: a rebase and a pull work on a branch',
    )
  }

  if (branchItem.checkedOutBy && branchItem.checkedOutBy !== userId) {
    throw new ResourceLockedError('Item', 'checked out by another user')
  }

  const onMain = (
    await mainVersions(branchItem.designId, [branchItem.itemMasterId], client)
  ).get(branchItem.itemMasterId)
  if (onMain?.id === mainItemId) return

  const named = (
    await client
      .select({ masterId: items.masterId, designId: items.designId })
      .from(items)
      .where(eq(items.id, mainItemId))
  ).at(0)
  if (!named) return

  if (
    named.masterId !== branchItem.itemMasterId ||
    named.designId !== branchItem.designId
  ) {
    throw new ValidationError(
      'Only the version of this same item on main can be taken into the branch',
    )
  }
  throw new ConflictError(
    'This is not the version main holds now. Reload the conflicts and compare again.',
  )
}
