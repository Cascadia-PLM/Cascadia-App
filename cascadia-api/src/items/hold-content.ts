// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Cascadia PLM LLC

/**
 * Holding rows, so that a write and a release at the same moment do not pass
 * each other by.
 *
 * Whether an item may be edited is judged on the pool, ahead of the write
 * (`ItemEditPolicy.requireContentEditable`). A release can come in between.
 * So every write of an item's content — its fields, lines, files, source,
 * instruction steps — begins its transaction with `holdContent`, which makes
 * sure the judgement still stands and keeps it standing until the end. The
 * write is then part of what is released, or it is refused.
 *
 * A change order that opens a draft does the same with main's version before it
 * copies it. From then on its own is the one that will be released, so an edit
 * of main's is either in that copy or refused.
 *
 * **The order rows are taken in.** Two transactions that take the same rows in
 * a different order wait for each other, and one of them fails. Everybody
 * takes them in this one, and may leave out what it does not need:
 *
 *   1. `workflow_instances` — a change order's workflow. Whoever brings an
 *      item onto its branch holds it shared; a submit, a release and a delete
 *      of the change order wait for that
 *   2. `branch_items`, by id — what a branch tracks
 *   3. `items`, by id
 *   4. `branches`, by id — a commit takes its branch's row, so whatever a
 *      write changes on items it changes before it commits
 *
 * All but the first `for no key update`. The stronger `for update` also waits for
 * everyone who is adding a row that points at the one held: on a branch or a
 * design, where colleagues never stop doing that, it may never be granted.
 * The one exception is an item that is about to get another revision. That
 * write needs the stronger lock whatever was asked for first, and has to wait
 * for it before it holds a branch (`revising` below).
 *
 * A first save on a branch (`CheckoutService.saveChanges`) needs none of this:
 * it takes the item's tracking row itself, and its commit, which it does not do
 * without, refuses a branch that is archived or locked. A save on main holds
 * the item as any other edit there does.
 */

import { and, asc, eq, inArray, sql } from 'drizzle-orm'
import { BRANCH_TYPES } from '@cascadia/commons/versioning/branch-types'
import { notDeleted } from '../db/filters'
import { branchItems, branches, items, lifecycleInstances } from '../db/schema'
import { BranchProtectionError, ConflictError } from '../errors'
import { RevisionService } from '../services/RevisionService'
import { isBranchProtectionExempt, unlessHeld } from './branch-protection'
import type { SQL } from 'drizzle-orm'
import type { TransactionClient } from '../db'

/** Postgres takes 65,535 parameters in one statement. */
const IDS_PER_STATEMENT = 10_000

/** An item as an edit gate saw it, and the branch it found holding it. */
export interface JudgedContent {
  item: {
    id: string
    masterId: string
    itemType: string
    itemNumber: string
    designId?: string | null
    revision: string
    state: string
    isCurrent?: boolean | null
  }
  /** What the gate returned: null when the item is main's. */
  branch: { branchId: string } | null
  /**
   * The write names or copies the item and changes nothing about it, so it may
   * do so while a change order has a version of its own.
   */
  isOnlyRead?: boolean
}

/**
 * The first step of a transaction that writes the content of these items.
 *
 * Refuses (`ConflictError`) when one of them has been released, replaced, moved
 * to another design or deleted since it was judged, or its branch closed, and
 * (`BranchProtectionError`) when a change order has opened main's since. From
 * here on a release waits for this transaction. It is also told of it: each row
 * is written, not only locked, because a release that finds a row merely
 * unlocked again goes on with what it read before it waited, and would miss a
 * line or a file added here. Nothing a reader sees changes by that.
 *
 * Items no release touches — change orders, and types outside every design —
 * are not held, as they are not judged. Nor is there anything to hold for a
 * system's own write (a conversion's output, the mark a release puts on what
 * it replaced), which passes `undefined`.
 *
 * `also` is for items the write touches without editing them: a part that a
 * line nests loses its place at the top of the design. They are taken here
 * because of the order, and not judged.
 */
export async function holdContent(
  tx: TransactionClient,
  judged: ReadonlyArray<JudgedContent | undefined>,
  also?: Pick<RowsToHold, 'items' | 'named'>,
): Promise<void> {
  const byId = new Map<string, JudgedContent>()
  for (const entry of judged) {
    if (!entry) continue
    const { id, designId, itemType } = entry.item
    if (designId && itemType !== 'ChangeOrder') byId.set(id, entry)
  }

  if (also?.items?.length || also?.named?.length) {
    await holdInOrder(tx, {
      ...also,
      items: [...byId.keys(), ...(also.items ?? [])],
    })
  }
  for (const [id, { item }] of [...byId].sort(([a], [b]) => (a < b ? -1 : 1))) {
    const held = await tx
      .update(items)
      .set({ modifiedAt: sql`${items.modifiedAt}` })
      .where(
        and(
          eq(items.id, id),
          eq(items.revision, item.revision),
          eq(items.state, item.state),
          eq(items.designId, item.designId!),
          item.isCurrent == null
            ? undefined
            : eq(items.isCurrent, item.isCurrent),
          notDeleted(),
        ),
      )
      .returning({ id: items.id })
    if (held.length === 0) throw overtaken(item)
  }

  // After the rows are held, not with them: a statement that had to wait sees
  // the row it waited for as it is now, and every other table as it was
  for (const [id, { item, branch, isOnlyRead }] of byId) {
    if (!branch) {
      if (isOnlyRead) continue
      const { reason } = await unlessHeld(item.masterId, item.designId!, tx)
      if (reason && !(await isBranchProtectionExempt(item.itemType))) {
        throw new BranchProtectionError(
          `Cannot modify item directly: ${reason}`,
          { operation: 'holdContent', itemId: id },
        )
      }
      continue
    }
    const [onBranch] = await tx
      .select({ isArchived: branches.isArchived, isLocked: branches.isLocked })
      .from(branchItems)
      .innerJoin(branches, eq(branches.id, branchItems.branchId))
      .where(
        and(
          eq(branchItems.branchId, branch.branchId),
          eq(branchItems.currentItemId, id),
        ),
      )
      .limit(1)
    if (!onBranch || onBranch.isArchived || onBranch.isLocked) {
      throw overtaken(item)
    }
  }
}

/**
 * Of the items a write is going to name, those without a revision yet, for
 * `holdContent` to hold with the ones it edits.
 *
 * The first release of such an item can put another row in its place, and takes
 * along what names it (`services/first-release.ts`). It has to find the new
 * line or usage among that, or the new one is refused: one accepted and left
 * out would name a row nobody can work with.
 */
export function draftsNamed(
  named: ReadonlyArray<JudgedContent['item'] | null>,
): Array<JudgedContent> {
  return named.flatMap((item) =>
    item && RevisionService.isWorkingRevision(item.revision)
      ? [{ item, branch: null, isOnlyRead: true }]
      : [],
  )
}

function overtaken(item: JudgedContent['item']): ConflictError {
  return new ConflictError(
    `${item.itemNumber} was released, replaced or moved while it was being changed. Reload it and try again.`,
    { itemId: item.id },
  )
}

/**
 * Hold the workflow of the change order a branch belongs to, for a write that
 * puts something new on the branch: a submit, a release or a delete of the
 * change order waits until it has ended. A main and a workspace have none.
 *
 * The first of the rows in the order above. A write that comes to the question
 * with a branch or an item in its hands calls this before it takes them.
 */
export async function holdWorkflow(
  tx: TransactionClient,
  branchId: string,
): Promise<void> {
  await tx
    .select({ id: lifecycleInstances.id })
    .from(lifecycleInstances)
    .innerJoin(
      branches,
      and(
        eq(branches.changeOrderItemId, lifecycleInstances.itemId),
        eq(branches.branchType, BRANCH_TYPES.changeOrder),
      ),
    )
    .where(eq(branches.id, branchId))
    .for('share', { of: lifecycleInstances })
}

/**
 * Hold a branch for a write that adds to it or takes from it without making a
 * commit there, and answer its row as it is now. Written for the reason
 * `holdContent` writes: a release that waited for this must read the branch
 * again.
 */
export async function holdBranch(
  tx: TransactionClient,
  branchId: string,
): Promise<typeof branches.$inferSelect | null> {
  const held = await tx
    .update(branches)
    .set({ isArchived: sql`${branches.isArchived}` })
    .where(eq(branches.id, branchId))
    .returning()
  return held.at(0) ?? null
}

export interface RowsToHold {
  /** Tracking rows, by what they satisfy. */
  tracking?: SQL
  items?: ReadonlyArray<string>
  /**
   * Items a new line is going to name: the lock the line takes on them itself,
   * for a write that would otherwise take it with a branch in its hands.
   */
  named?: ReadonlyArray<string>
  /** Those of `items` that are about to get another revision. */
  revising?: ReadonlyArray<string>
  branches?: ReadonlyArray<string>
}

/** Take several rows, of any of the three kinds, in the order above. */
export async function holdInOrder(
  tx: TransactionClient,
  rows: RowsToHold,
): Promise<void> {
  if (rows.tracking) {
    await tx
      .select({ id: branchItems.id })
      .from(branchItems)
      .where(rows.tracking)
      .orderBy(asc(branchItems.id))
      .for('no key update')
  }
  for (const [ids, strength] of [
    [rows.items, 'no key update'],
    [rows.named, 'key share'],
    [rows.revising, 'update'],
  ] as const) {
    for (const wanted of inSteps(ids)) {
      await tx
        .select({ id: items.id })
        .from(items)
        .where(inArray(items.id, wanted))
        .orderBy(asc(items.id))
        .for(strength)
    }
  }
  for (const wanted of inSteps(rows.branches)) {
    await tx
      .select({ id: branches.id })
      .from(branches)
      .where(inArray(branches.id, wanted))
      .orderBy(asc(branches.id))
      .for('no key update')
  }
}

/** Each id once and in order, as many to a statement as Postgres takes. */
function inSteps(ids: ReadonlyArray<string> = []): Array<Array<string>> {
  const ordered = [...new Set(ids)].sort()
  const steps: Array<Array<string>> = []
  for (let i = 0; i < ordered.length; i += IDS_PER_STATEMENT) {
    steps.push(ordered.slice(i, i + IDS_PER_STATEMENT))
  }
  return steps
}
