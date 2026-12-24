// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Cascadia PLM LLC

import type { PgColumn, PgTable } from 'drizzle-orm/pg-core'
import type { TransactionClient } from '@/db'

/**
 * An extension table: the type's own columns, keyed one-to-one on `itemId`.
 *
 * Typed structurally rather than per-table so generic machinery (see
 * `copyTypeSpecificData`) can work off the columns without a switch. Drizzle's
 * per-table types do not survive that generalisation, which is why the row
 * shape here is `any` — every use site reads columns by name.
 */
export type ExtensionTable = PgTable & { itemId: PgColumn }

/**
 * Interface for type-specific database operations.
 * Each item type implements this to handle its own table.
 */
/**
 * Who is performing the write. Passed to `insert` so a type whose creation
 * also writes an attributed child row (work instructions and their output part
 * attachment) can do it inside the caller's transaction rather than as a
 * follow-up call that could leave the item half-built.
 */
export interface TypeHandlerContext {
  userId: string
}

/**
 * Where what a cloned design's items name is found in the clone. Null is what
 * the source has and the clone does not. What is not listed is not the
 * source's: another design's, or nobody's.
 */
export interface CloneMaps {
  /** Row id of an item, whichever version it is of, to its clone's row id. */
  itemIds: ReadonlyMap<string, string | null>
  /** Master id of an item to its clone's. */
  masterIds: ReadonlyMap<string, string | null>
  /** Row id of a file, whichever version it is of, to the copy of the file. */
  fileIds: ReadonlyMap<string, string | null>
}

export interface TypeHandler {
  /** The type's extension table, for column-driven operations. */
  table: ExtensionTable
  /**
   * The extension columns a list may filter and sort on, by the field name a
   * request uses. Item search reads these for a type it has no entry of its
   * own for — which is every type a module package brings.
   */
  filterColumns?: Record<string, PgColumn>
  /**
   * The names a report's field path may call this type's table by
   * (`requirements.priority`). A type that declares them can be reported on;
   * core's own are listed in the report service.
   */
  reportTableNames?: Array<string>
  /** The SysML v2 types an item of this type is, as a definition and a usage. */
  sysml?: { definition: string; usage: string }
  /**
   * How each of the type's own fields behaves on a usage of a definition:
   * read from the definition, copied at creation, or the usage's alone. A
   * field not listed is copied.
   */
  usageFields?: Array<{
    fieldName: string
    mode: 'inherit' | 'copy' | 'usage-only'
  }>
  /**
   * The type's columns that are worked out from other records and that no edit
   * of the item writes. Two versions are not compared in them: what is recorded
   * on main meanwhile is nobody's change to the item, and no conflict.
   */
  derivedFields?: Array<string>
  insert: (
    itemId: string,
    data: any,
    tx?: TransactionClient,
    ctx?: TypeHandlerContext,
  ) => Promise<void>
  get: (itemId: string, tx?: TransactionClient) => Promise<any>
  update: (itemId: string, data: any, tx?: TransactionClient) => Promise<void>
  /**
   * Copy content this type keeps outside its extension row (child tables) from
   * one item version to another. Only types with such tables declare it.
   */
  copyChildren?: (
    sourceItemId: string,
    targetItemId: string,
    tx?: TransactionClient,
  ) => Promise<void>
  /**
   * Re-point what this type's own tables name — another item, a file — after a
   * design has been cloned row for row. `itemIds` are the clone's rows (of
   * every type). What was cloned is named by its clone from here on. A column
   * that names what only the source has is cleared, and one that names another
   * design's item stays, as lines to one do. Only types with such columns
   * declare it, and for a plain column `repointColumn` writes it.
   */
  repointClone?: (
    itemIds: Array<string>,
    maps: CloneMaps,
    tx: TransactionClient,
  ) => Promise<void>
}
