// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Cascadia PLM LLC

/**
 * What manufacturing keeps of an item's row id, when that item is released for
 * the first time: the part an order builds, the parts an instruction is for and
 * shows, the unit that was built, the part a manufacturing BOM took over
 * (`services/first-release.ts`).
 */

import { and, eq, exists, inArray, notExists, sql } from 'drizzle-orm'
import { alias } from 'drizzle-orm/pg-core'
import { EBOM_SOURCE_RELATIONSHIP } from './MbomService'
import type { AnyPgColumn } from 'drizzle-orm/pg-core'
import type { SQL } from 'drizzle-orm'
import type { DraftFollower, FirstRelease } from '@/services/first-release'
import type { TransactionClient } from '@/db'
import { itemRelationships } from '@/db/schema'
import {
  physicalParts,
  workInstructionChangeAlerts,
  workInstructionPartAttachments,
  workInstructionSteps,
} from '@/db/schema/manufacturing'
import { workOrderInstructions, workOrders } from '@/db/schema/work-orders'
import { namesDraft, successorOf } from '@/services/first-release'

/** Rows of instruction content per statement; one can be a long document. */
const CONTENT_CHUNK = 200

export const followManufacturedDrafts: DraftFollower = async (tx, release) => {
  await tx
    .update(workOrders)
    .set({ partId: successorOf(workOrders.partId, release) })
    .where(namesDraft(workOrders.partId, release))
  await tx
    .update(physicalParts)
    .set({ asBuiltItemId: successorOf(physicalParts.asBuiltItemId, release) })
    .where(namesDraft(physicalParts.asBuiltItemId, release))
  await tx
    .update(workInstructionChangeAlerts)
    .set({ partId: successorOf(workInstructionChangeAlerts.partId, release) })
    .where(namesDraft(workInstructionChangeAlerts.partId, release))

  // A traveler line names the part it is for and the instruction it was made
  // from. Both decide whether "populate" has this line already.
  await tx
    .update(workOrderInstructions)
    .set({ partId: successorOf(workOrderInstructions.partId, release) })
    .where(namesDraft(workOrderInstructions.partId, release))
  await tx
    .update(workOrderInstructions)
    .set({
      workInstructionId: successorOf(
        workOrderInstructions.workInstructionId,
        release,
      ),
    })
    .where(namesDraft(workOrderInstructions.workInstructionId, release))

  await followDerivations(tx, release)
  await followAttachments(tx, release)
  await followContent(tx, release)
}

/**
 * The part a manufacturing part was derived from is the source of that link,
 * and a released version has only the lines its change order's copy had. One
 * derived while the copy stood open is linked from the draft alone.
 */
async function followDerivations(
  tx: TransactionClient,
  release: FirstRelease,
): Promise<void> {
  const { sourceId, targetId, relationshipType } = itemRelationships
  const other = alias(itemRelationships, 'other')
  await tx
    .update(itemRelationships)
    .set({ sourceId: successorOf(sourceId, release) })
    .where(
      and(
        eq(relationshipType, EBOM_SOURCE_RELATIONSHIP),
        namesDraft(sourceId, release),
        notExists(
          tx
            .select({ id: other.id })
            .from(other)
            .where(
              and(
                eq(other.sourceId, successorOf(sourceId, release)),
                eq(other.targetId, targetId),
                eq(other.relationshipType, relationshipType),
              ),
            ),
        ),
      ),
    )
}

/**
 * The parts an instruction is attached to. One attached to both the draft and
 * its successor keeps the row that says which part it builds, and otherwise the
 * one that names the successor.
 */
async function followAttachments(
  tx: TransactionClient,
  release: FirstRelease,
): Promise<void> {
  const { workInstructionId, partId } = workInstructionPartAttachments
  const other = alias(workInstructionPartAttachments, 'other')
  await tx.delete(workInstructionPartAttachments).where(
    and(
      inArray(partId, [...release.successors.values()]),
      exists(
        tx
          .select({ id: other.id })
          .from(other)
          .where(
            and(
              eq(other.workInstructionId, workInstructionId),
              eq(other.isOutput, true),
              namesDraft(other.partId, release),
              eq(successorOf(other.partId, release), partId),
            ),
          ),
      ),
    ),
  )
  await tx.delete(workInstructionPartAttachments).where(
    and(
      namesDraft(partId, release),
      exists(
        tx
          .select({ id: other.id })
          .from(other)
          .where(
            and(
              eq(other.workInstructionId, workInstructionId),
              eq(other.partId, successorOf(partId, release)),
            ),
          ),
      ),
    ),
  )
  await tx
    .update(workInstructionPartAttachments)
    .set({ partId: successorOf(partId, release) })
    .where(namesDraft(partId, release))
}

/**
 * The parts a step shows, in an instruction and in the copy a traveler took of
 * it. The copy is frozen in what it tells the floor to do, and that does not
 * change: the part it shows is the same one, and only its row is another.
 */
async function followContent(
  tx: TransactionClient,
  release: FirstRelease,
): Promise<void> {
  const steps = await tx
    .select()
    .from(workInstructionSteps)
    .where(showsDraft(workInstructionSteps.content, release))
    .orderBy(workInstructionSteps.id)
    .for('update')
  for (let i = 0; i < steps.length; i += CONTENT_CHUNK) {
    // One statement for many rows: every one of them is there, and locked
    await tx
      .insert(workInstructionSteps)
      .values(
        steps.slice(i, i + CONTENT_CHUNK).map((step) => ({
          ...step,
          content: showing(step.content, release),
        })),
      )
      .onConflictDoUpdate({
        target: workInstructionSteps.id,
        set: { content: sql`excluded.content` },
      })
  }

  const lines = await tx
    .select()
    .from(workOrderInstructions)
    .where(showsDraft(workOrderInstructions.snapshot, release))
    .orderBy(workOrderInstructions.id)
    .for('update')
  for (let i = 0; i < lines.length; i += CONTENT_CHUNK) {
    await tx
      .insert(workOrderInstructions)
      .values(
        lines.slice(i, i + CONTENT_CHUNK).map((line) => ({
          ...line,
          snapshot: showing(line.snapshot, release),
        })),
      )
      .onConflictDoUpdate({
        target: workOrderInstructions.id,
        set: { snapshot: sql`excluded.snapshot` },
      })
  }
}

/** Whether a block anywhere in this content names one of the drafts. */
function showsDraft(
  content: AnyPgColumn,
  { successors }: Pick<FirstRelease, 'successors'>,
): SQL {
  return sql`exists (
    select 1 from jsonb_path_query(${content}, '$.**.partId') as shown
    where ${inArray(sql`shown #>> '{}'`, [...successors.keys()])}
  )`
}

/** The content, with every part it shows named by the version it has now. */
function showing<T>(
  content: T,
  { successors }: Pick<FirstRelease, 'successors'>,
): T {
  return JSON.parse(JSON.stringify(content), (key, value: unknown) =>
    key === 'partId' && typeof value === 'string'
      ? (successors.get(value) ?? value)
      : value,
  )
}
