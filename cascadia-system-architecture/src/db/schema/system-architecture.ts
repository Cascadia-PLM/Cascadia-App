// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Cascadia PLM LLC

/**
 * The tables this module owns. Re-exported from
 * `cascadia-app/src/modules.schema.ts` so drizzle-kit manages them; they were
 * core's until the module became a package, and the definitions are unchanged,
 * so the move mints no migration.
 */

import { relations } from 'drizzle-orm'
import {
  index,
  jsonb,
  pgTable,
  text,
  timestamp,
  uuid,
  varchar,
} from 'drizzle-orm/pg-core'
import type { SystemPort } from '@/items/types/system-element'
import type { ArchitectureLayout } from '@/services/types/architecture'
import { designs, items, users } from '@/db/schema'

/**
 * System elements: the logical architecture a requirement is allocated to
 * before any part exists (systems-engineering Phase 5). One row per item
 * version, like every type-specific table; the tree is the `DECOMPOSES`
 * edge in `item_relationships` and the hop to the physical item is
 * `REALIZED_BY`, so an element has no structural columns of its own.
 */
export const systemElements = pgTable(
  'system_elements',
  {
    itemId: uuid('item_id')
      .primaryKey()
      .references(() => items.id, { onDelete: 'cascade' }),
    // system | segment | subsystem | module — a label for the reader, not a
    // constraint on the tree
    elementKind: varchar('element_kind', { length: 20 }),
    description: text('description'),
    // The element's ports — its named connection points, which interfaces
    // attach to. A column of the version row on purpose: the port list
    // revises with the element and is branch-isolated like any other field.
    ports: jsonb('ports').$type<Array<SystemPort>>().notNull().default([]),
  },
  (table) => [index('idx_system_elements_kind').on(table.elementKind)],
)

/**
 * Interfaces: what joins system elements — a 28 V bus, a CAN network — as
 * an item in its own right. One row per item version, like every
 * type-specific table; what an interface joins is its `CONNECTS` edges in
 * `item_relationships`, so it has no structural columns of its own.
 */
export const interfaces = pgTable(
  'interfaces',
  {
    itemId: uuid('item_id')
      .primaryKey()
      .references(() => items.id, { onDelete: 'cascade' }),
    // power | data | mechanical | fluid | thermal | other — a label for the
    // reader, not a constraint on what the interface may join
    interfaceKind: varchar('interface_kind', { length: 20 }),
    description: text('description'),
  },
  (table) => [index('idx_interfaces_kind').on(table.interfaceKind)],
)

export const systemElementsRelations = relations(systemElements, ({ one }) => ({
  item: one(items, {
    fields: [systemElements.itemId],
    references: [items.id],
  }),
}))

export const interfacesRelations = relations(interfaces, ({ one }) => ({
  item: one(items, {
    fields: [interfaces.itemId],
    references: [items.id],
  }),
}))

/**
 * Where the blocks of a design's architecture diagram sit: one row per
 * design, positions keyed by system-element master id.
 *
 * Deliberately outside the versioned model. A block's position is how the
 * diagram is drawn, not what the architecture is, so moving one is not an
 * engineering change: it needs no checkout, joins no change order, and the
 * same layout serves main, every branch and every tag. Keying by master id
 * is what lets one position follow an element across its revisions.
 */
export const architectureLayouts = pgTable('architecture_layouts', {
  designId: uuid('design_id')
    .primaryKey()
    .references(() => designs.id, { onDelete: 'cascade' }),
  positions: jsonb('positions').$type<ArchitectureLayout>().notNull(),
  updatedAt: timestamp('updated_at', { withTimezone: true })
    .defaultNow()
    .notNull(),
  // SET NULL: who last arranged the diagram is a courtesy, not ownership.
  updatedBy: uuid('updated_by').references(() => users.id, {
    onDelete: 'set null',
  }),
})
