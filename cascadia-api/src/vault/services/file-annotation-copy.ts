// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Cascadia PLM LLC

import { and, eq, inArray, not } from 'drizzle-orm'
import { notWorkingRevision } from '../../db/filters'
import { items, vaultFileAnnotations } from '../../db/schema'
import type { DbInstance, TransactionClient } from '../../db'

/** Rows per statement: a dozen values each, under Postgres's 65,535. */
const WRITE_CHUNK = 1000

/**
 * Carry the markup of copied files onto the copies, where the version they
 * hang under was never released.
 *
 * Such an item is still the one draft under review, whichever row holds it:
 * what a reviewer marked on its drawing has to be there when a change order
 * opens it. A released version's review is over, so a new revision cut from it
 * starts with clean files, and the old one keeps its markup.
 *
 * A mark stays its author's and keeps its dates. Runs inside the caller's
 * transaction.
 */
export async function copyAnnotationsForRows(args: {
  /** Source file row id to the id of its copy. */
  copies: ReadonlyMap<string, string>
  targetItemId: string
  tx: TransactionClient | DbInstance
}): Promise<void> {
  const { copies, targetItemId, tx } = args
  const marks = await tx
    .select({ mark: vaultFileAnnotations })
    .from(vaultFileAnnotations)
    .innerJoin(items, eq(items.id, vaultFileAnnotations.itemId))
    .where(
      and(
        inArray(vaultFileAnnotations.fileId, [...copies.keys()]),
        not(notWorkingRevision()),
      ),
    )
  const values = marks.map(({ mark }) => ({
    ...mark,
    id: crypto.randomUUID(),
    fileId: copies.get(mark.fileId)!,
    itemId: targetItemId,
  }))
  for (let i = 0; i < values.length; i += WRITE_CHUNK) {
    await tx
      .insert(vaultFileAnnotations)
      .values(values.slice(i, i + WRITE_CHUNK))
  }
}
