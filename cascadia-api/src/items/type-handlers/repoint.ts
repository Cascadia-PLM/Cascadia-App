// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Cascadia PLM LLC

import { and, eq, inArray, isNotNull } from 'drizzle-orm'
import type { AnyPgColumn, PgTable } from 'drizzle-orm/pg-core'
import type { CloneMaps, TypeHandler } from './types'

/** `TypeHandler.repointClone` for a column that names one item or one file. */
export function repointColumn<TKey extends string>(
  typeTable: PgTable & Record<'itemId' | TKey, AnyPgColumn>,
  column: TKey,
  to: keyof CloneMaps,
): NonNullable<TypeHandler['repointClone']> {
  const table: PgTable = typeTable
  const { itemId } = typeTable
  const names: AnyPgColumn = typeTable[column]
  return async (itemIds, maps, tx) => {
    const rows = await tx
      .select({ itemId, names })
      .from(table)
      .where(and(inArray(itemId, itemIds), isNotNull(names)))
    for (const row of rows) {
      const cloned = maps[to].get(row.names as string)
      if (cloned === undefined) continue
      await tx
        .update(table)
        .set({ [column]: cloned })
        .where(eq(itemId, row.itemId))
    }
  }
}
