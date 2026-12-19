// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Cascadia PLM LLC

import { inArray } from 'drizzle-orm'
import { remapCadFileStructureReferenceFileIds } from '@cascadia/commons/vault/file-structure'
import { cadFileStructures } from '../../db/schema'
import type { DbInstance, TransactionClient } from '../../db'

/**
 * Copy CAD structure snapshots for a set of copied vault file rows.
 *
 * The one place that knows how a snapshot follows a file copy. Callers that
 * mint new `vault_files` rows by copying existing ones — `FileService.
 * copyFilesToItem` (change-order working copies, part revisions, file merges)
 * and the design-clone job (which inserts file rows directly) — pass the
 * source→target row pairs and the full old→new file id map for the copy set.
 * References inside the snapshot whose `fileId` is part of the copy set are
 * rewritten to the copy, the same way `derivativeSourceFileId` follows a
 * copy; a reference outside the set keeps its recorded id so the chain still
 * reaches a row that exists.
 *
 * Audit columns are carried from the source snapshot: a copied snapshot was
 * authored when and by whom the original was (like `uploadedBy`/`uploadedAt`
 * on copied file rows), not by whoever released the change.
 *
 * Runs inside the caller's transaction; idempotent via the primary key.
 */
export async function copyFileStructuresForRows(args: {
  pairs: ReadonlyArray<{ sourceFileId: string; targetFileId: string }>
  oldToNew: ReadonlyMap<string, string>
  tx: TransactionClient | DbInstance
}): Promise<number> {
  const { pairs, oldToNew, tx } = args
  if (pairs.length === 0) return 0

  const targetBySource = new Map<string, string>()
  for (const pair of pairs) {
    if (pair.sourceFileId !== pair.targetFileId) {
      targetBySource.set(pair.sourceFileId, pair.targetFileId)
    }
  }
  if (targetBySource.size === 0) return 0

  const rows = await tx
    .select()
    .from(cadFileStructures)
    .where(inArray(cadFileStructures.vaultFileId, [...targetBySource.keys()]))
  if (rows.length === 0) return 0

  const values = rows.flatMap((row) => {
    const target = targetBySource.get(row.vaultFileId)
    if (!target) return []
    return [
      {
        vaultFileId: target,
        snapshot: remapCadFileStructureReferenceFileIds(row.snapshot, oldToNew),
        createdBy: row.createdBy,
        createdAt: row.createdAt,
        updatedBy: row.updatedBy,
        updatedAt: row.updatedAt,
      },
    ]
  })
  if (values.length === 0) return 0

  await tx
    .insert(cadFileStructures)
    .values(values)
    .onConflictDoNothing({ target: cadFileStructures.vaultFileId })
  return values.length
}
