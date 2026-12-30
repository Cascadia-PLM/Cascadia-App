// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Cascadia PLM LLC

/**
 * What names an item before its first release names the version that release
 * makes of it.
 *
 * A change order that opens a draft works on a row of its own, and a release
 * puts that row on main. Everybody else has been pointing at the draft: an
 * assembly's line, a test, an issue, a work order. There was never a version
 * to pin, so none of them means "the draft and not what became of it". They
 * follow it here, in the transaction that retires the draft, and nothing is
 * left naming a row nobody can work with.
 *
 * Only a first release. What names revision A goes on naming A when B comes:
 * that is history, and which version was meant is the point of it.
 *
 * Core moves its own columns. A module that keeps an item's row id in a table
 * of its own registers a follower for it. Not an extension on the release's
 * event: those run after the fact or under a savepoint of their own, and a
 * collision with a second release in there would no longer be retried.
 */

import { and, eq, exists, inArray, sql } from 'drizzle-orm'
import { alias } from 'drizzle-orm/pg-core'
import {
  designCrossReferences,
  issueAffectedItems,
  itemRelationships,
  items,
  tasks,
} from '../db/schema'
import { RELATIONSHIP_REMOVED } from '../events'
import { ItemRelationshipService } from '../items/services/ItemRelationshipService'
import { publishStructureEdges } from '../items/structure-events'
import { carryAffirmation } from '../items/trace-affirmation'
import type { AnyPgColumn } from 'drizzle-orm/pg-core'
import type { SQL } from 'drizzle-orm'
import type { TransactionClient } from '../db'

export interface FirstRelease {
  /** Row id of each retired draft to the row id that stands in its place. */
  successors: ReadonlyMap<string, string>
  userId: string
}

/**
 * Point a module's own columns at the successors. All of a release's drafts
 * come at once, however many they are, so a follower asks each table once.
 */
export type DraftFollower = (
  tx: TransactionClient,
  release: FirstRelease,
) => Promise<void>

const followers = new Set<DraftFollower>()

/** Register a follower. Called from a module's data-layer registration. */
export function registerDraftFollower(follower: DraftFollower): void {
  followers.add(follower)
}

/** Drop everything registered. Tests only. */
export function clearDraftFollowers(): void {
  followers.clear()
}

/** Drafts per statement, well under Postgres's 65,535 bind parameters. */
const DRAFT_CHUNK = 10_000

/** Lines per statement: some 25 values each. */
const LINE_CHUNK = 1000

/** Point whatever names these drafts at the rows that stand in their place. */
export async function followDrafts(
  tx: TransactionClient,
  { successors, userId }: FirstRelease,
): Promise<void> {
  // A draft released where it stands keeps its row, and what names it
  const pairs = [...successors].filter(
    ([draft, successor]) => draft !== successor,
  )
  for (let i = 0; i < pairs.length; i += DRAFT_CHUNK) {
    const release: FirstRelease = {
      successors: new Map(pairs.slice(i, i + DRAFT_CHUNK)),
      userId,
    }
    await followLines(tx, release)
    await followColumns(tx, release)
    for (const follow of followers) await follow(tx, release)
  }
}

/** Whether `column` names one of the drafts. */
export function namesDraft(
  column: AnyPgColumn,
  { successors }: Pick<FirstRelease, 'successors'>,
): SQL {
  return inArray(column, [...successors.keys()])
}

/**
 * The successor of the draft `column` names. One parameter for all of them, so
 * one statement moves a table's rows whatever the number of drafts.
 */
export function successorOf(
  column: AnyPgColumn,
  { successors }: Pick<FirstRelease, 'successors'>,
): SQL<string> {
  const byDraft = JSON.stringify(Object.fromEntries(successors))
  return sql`(${byDraft}::jsonb ->> ${column}::text)::uuid`
}

/**
 * The lines and links of every item that names a draft: main's, those on other
 * open branches, and those of versions that are history by now. The row a trace
 * claim was checked against goes with them: a draft is changed where it stands
 * until its first release, and no claim on it goes stale by that.
 *
 * An assembly may name the successor in that very place already, if somebody
 * put the change order's own version on it. Then that line stays, whatever the
 * other one says, and the other is taken off.
 */
async function followLines(
  tx: TransactionClient,
  release: FirstRelease,
): Promise<void> {
  const naming = await tx
    .select()
    .from(itemRelationships)
    .where(namesDraft(itemRelationships.targetId, release))
    .orderBy(itemRelationships.id)
    .for('update')
  if (naming.length === 0) return

  const resolveTarget = (id: string) => release.successors.get(id) ?? id
  const targetIds = [
    ...new Set(naming.map((line) => resolveTarget(line.targetId))),
  ]
  const sourceIds = [...new Set(naming.map((line) => line.sourceId))]
  const inPlace = new Set<string>()
  for (let i = 0; i < sourceIds.length; i += DRAFT_CHUNK) {
    const there = await tx
      .select()
      .from(itemRelationships)
      .where(
        and(
          inArray(
            itemRelationships.sourceId,
            sourceIds.slice(i, i + DRAFT_CHUNK),
          ),
          inArray(itemRelationships.targetId, targetIds),
        ),
      )
    for (const line of there) {
      inPlace.add(ItemRelationshipService.edgeKey(line))
    }
  }

  const moved: typeof naming = []
  const superfluous: typeof naming = []
  for (const line of naming) {
    const to = {
      ...line,
      targetId: resolveTarget(line.targetId),
      metadata: carryAffirmation(line.metadata, {
        fromSourceId: line.sourceId,
        toSourceId: line.sourceId,
        resolveTarget,
      }),
    }
    const key = ItemRelationshipService.edgeKey(to)
    if (inPlace.has(key)) superfluous.push(line)
    else moved.push(to)
    inPlace.add(key)
  }
  await removeLines(tx, superfluous, release.userId)
  await rewriteLines(tx, moved)
}

/**
 * Write lines the caller has read and locked back, naming another version of
 * their child.
 */
export async function rewriteLines(
  tx: TransactionClient,
  lines: Array<typeof itemRelationships.$inferSelect>,
): Promise<void> {
  for (let i = 0; i < lines.length; i += LINE_CHUNK) {
    // One statement for many rows: every one of them is there
    await tx
      .insert(itemRelationships)
      .values(lines.slice(i, i + LINE_CHUNK))
      .onConflictDoUpdate({
        target: itemRelationships.id,
        set: {
          targetId: sql`excluded.target_id`,
          metadata: sql`excluded.metadata`,
          modifiedAt: sql`excluded.modified_at`,
          modifiedBy: sql`excluded.modified_by`,
        },
      })
  }
}

/** Take lines off their items, and record it. */
export async function removeLines(
  tx: TransactionClient,
  lines: Array<typeof itemRelationships.$inferSelect>,
  userId: string,
): Promise<void> {
  for (let i = 0; i < lines.length; i += DRAFT_CHUNK) {
    const chunk = lines.slice(i, i + DRAFT_CHUNK)
    await tx.delete(itemRelationships).where(
      inArray(
        itemRelationships.id,
        chunk.map((line) => line.id),
      ),
    )
    await publishStructureEdges(
      tx,
      RELATIONSHIP_REMOVED,
      chunk.map((edge) => ({ edge, actorId: userId })),
    )
  }
}

/** The other columns of core that name an item by its row. */
async function followColumns(
  tx: TransactionClient,
  release: FirstRelease,
): Promise<void> {
  // The definition a part in another design was brought in from
  await tx
    .update(items)
    .set({ usageOf: successorOf(items.usageOf, release) })
    .where(namesDraft(items.usageOf, release))
  await tx
    .update(tasks)
    .set({ parentTaskId: successorOf(tasks.parentTaskId, release) })
    .where(namesDraft(tasks.parentTaskId, release))

  // An issue can list both, and a design refer to both. The row that names the
  // successor stays then.
  const listed = alias(issueAffectedItems, 'listed')
  await tx.delete(issueAffectedItems).where(
    and(
      namesDraft(issueAffectedItems.affectedItemId, release),
      exists(
        tx
          .select({ id: listed.id })
          .from(listed)
          .where(
            and(
              eq(listed.issueItemId, issueAffectedItems.issueItemId),
              eq(
                listed.affectedItemId,
                successorOf(issueAffectedItems.affectedItemId, release),
              ),
            ),
          ),
      ),
    ),
  )
  await tx
    .update(issueAffectedItems)
    .set({
      affectedItemId: successorOf(issueAffectedItems.affectedItemId, release),
    })
    .where(namesDraft(issueAffectedItems.affectedItemId, release))

  const { referencedItemId, referencingDesignId, branchId } =
    designCrossReferences
  const referred = alias(designCrossReferences, 'referred')
  await tx.delete(designCrossReferences).where(
    and(
      namesDraft(referencedItemId, release),
      exists(
        tx
          .select({ id: referred.id })
          .from(referred)
          .where(
            and(
              eq(referred.referencingDesignId, referencingDesignId),
              eq(
                referred.referencedItemId,
                successorOf(referencedItemId, release),
              ),
              sql`${referred.branchId} is not distinct from ${branchId}`,
            ),
          ),
      ),
    ),
  )
  await tx
    .update(designCrossReferences)
    .set({ referencedItemId: successorOf(referencedItemId, release) })
    .where(namesDraft(referencedItemId, release))
}
