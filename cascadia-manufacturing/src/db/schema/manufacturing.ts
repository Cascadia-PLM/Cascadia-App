// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Cascadia PLM LLC

/**
 * The manufacturing module's item tables: work instructions and what hangs
 * off them, tools, and physical parts. They were core's (`db/schema/items.ts`)
 * and keep their table names, so moving them minted no migration.
 */

import {
  boolean,
  check,
  foreignKey,
  index,
  integer,
  jsonb,
  pgTable,
  text,
  timestamp,
  unique,
  uniqueIndex,
  uuid,
  varchar,
} from 'drizzle-orm/pg-core'
import { relations, sql } from 'drizzle-orm'
import type { StepContent } from '@cascadia/commons/items/types/work-instruction-content'
import { items } from '@/db/schema/items'
import { manufacturerParts } from '@/db/schema/manufacturer-parts'
import { users } from '@/db/schema/users'

// Wire types live in commons so the web can name them; re-exported so
// server callers keep importing them from here.
export type {
  StepBlockType,
  StepContentBlock,
  StepContent,
} from '@cascadia/commons/items/types/work-instruction-content'

/**
 * Work Instructions - type-specific table following two-table pattern
 * Extends items table with WorkInstruction-specific fields
 */
export const workInstructions = pgTable('work_instructions', {
  itemId: uuid('item_id')
    .primaryKey()
    .references(() => items.id, { onDelete: 'cascade' }),
  description: text('description'),
  // Estimated time to complete (in minutes)
  estimatedTime: integer('estimated_time'),
  // Difficulty level
  difficulty: varchar('difficulty', { length: 20 }), // 'Easy' | 'Medium' | 'Hard'
  // Safety considerations
  safetyNotes: text('safety_notes'),
  // Required tools/equipment
  requiredTools: text('required_tools'),
})

/**
 * Work Instruction Operations - named groupings of steps (e.g., "Assembly", "Inspection", "Test")
 */
export const workInstructionOperations = pgTable(
  'work_instruction_operations',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    // FK named in the table extras below — see the note there.
    workInstructionId: uuid('work_instruction_id').notNull(),
    orderIndex: integer('order_index').notNull(),
    title: varchar('title', { length: 500 }).notNull(),
    description: text('description'),
    estimatedTime: integer('estimated_time'), // in minutes
    createdAt: timestamp('created_at', { withTimezone: true })
      .defaultNow()
      .notNull(),
    updatedAt: timestamp('updated_at', { withTimezone: true })
      .defaultNow()
      .notNull(),
  },
  (table) => [
    // Named explicitly: the implicit name is 76 bytes, past Postgres's 63.
    foreignKey({
      name: 'fk_wi_operation_wi',
      columns: [table.workInstructionId],
      foreignColumns: [workInstructions.itemId],
    }).onDelete('cascade'),
    index('idx_wi_operation_order').on(
      table.workInstructionId,
      table.orderIndex,
    ),
  ],
)

/**
 * Work Instruction Steps - ordered collection of steps within a WI
 */
export const workInstructionSteps = pgTable(
  'work_instruction_steps',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    // Both FKs named in the table extras below — see the note there.
    workInstructionId: uuid('work_instruction_id').notNull(),
    operationId: uuid('operation_id'),
    orderIndex: integer('order_index').notNull(),
    title: varchar('title', { length: 500 }),
    // Content blocks stored as JSONB
    content: jsonb('content').$type<StepContent>().default({ blocks: [] }),
    createdAt: timestamp('created_at', { withTimezone: true })
      .defaultNow()
      .notNull(),
    updatedAt: timestamp('updated_at', { withTimezone: true })
      .defaultNow()
      .notNull(),
  },
  (table) => [
    // Named explicitly: the implicit names are 71 and 69 bytes, past
    // Postgres's 63.
    foreignKey({
      name: 'fk_wi_step_wi',
      columns: [table.workInstructionId],
      foreignColumns: [workInstructions.itemId],
    }).onDelete('cascade'),
    foreignKey({
      name: 'fk_wi_step_operation',
      columns: [table.operationId],
      foreignColumns: [workInstructionOperations.id],
    }).onDelete('set null'),
    index('idx_wi_step_order').on(table.workInstructionId, table.orderIndex),
    index('idx_wi_step_operation').on(table.operationId),
  ],
)

/**
 * Work Instruction Part Attachments - many-to-many junction table
 * Links Work Instructions to Parts (typically MBOM parts)
 *
 * Exactly one attachment per work instruction is the **output part** — the part
 * the procedure builds. It is the anchor for the WI's `items.designId`: a work
 * instruction has no design of its own, it borrows the one its output part
 * lives in. The remaining attachments are the parts the procedure also applies
 * to (MBOM twins, shared subassemblies) and carry no design meaning.
 */
export const workInstructionPartAttachments = pgTable(
  'work_instruction_part_attachments',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    // FK named in the table extras below — see the note there.
    workInstructionId: uuid('work_instruction_id').notNull(),
    partId: uuid('part_id')
      .notNull()
      .references(() => items.id, { onDelete: 'cascade' }),
    // The part this procedure builds. Source of the WI's designId.
    isOutput: boolean('is_output').default(false).notNull(),
    // If attached to EBOM part, auto-attach to derived MBOMs
    inheritToMBOM: boolean('inherit_to_mbom').default(false),
    // Tracks which source attachment this was inherited from (EBOM → MBOM)
    inheritedFromId: uuid('inherited_from_id'),
    createdAt: timestamp('created_at', { withTimezone: true })
      .defaultNow()
      .notNull(),
    createdBy: uuid('created_by')
      .notNull()
      .references(() => users.id),
  },
  (table) => [
    // Named explicitly: the implicit name is 82 bytes — the longest in the
    // schema — past Postgres's 63.
    foreignKey({
      name: 'fk_wi_part_attach_wi',
      columns: [table.workInstructionId],
      foreignColumns: [workInstructions.itemId],
    }).onDelete('cascade'),
    unique('wi_part_attachment_unique').on(
      table.workInstructionId,
      table.partId,
    ),
    // At most one output part per work instruction. Partial, so the many
    // non-output attachments are unconstrained.
    uniqueIndex('wi_output_part_unique')
      .on(table.workInstructionId)
      .where(sql`${table.isOutput}`),
    index('idx_wi_part_wi').on(table.workInstructionId),
    index('idx_wi_part_part').on(table.partId),
  ],
)

/**
 * Work Instruction Change Alerts - notify WI authors when linked parts change
 */
export const workInstructionChangeAlerts = pgTable(
  'work_instruction_change_alerts',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    // FK named in the table extras below — see the note there.
    workInstructionId: uuid('work_instruction_id').notNull(),
    partId: uuid('part_id')
      .notNull()
      .references(() => items.id, { onDelete: 'cascade' }),
    ecoId: uuid('eco_id').references(() => items.id, { onDelete: 'set null' }),
    changeType: varchar('change_type', { length: 50 }).notNull(), // 'part_modified' | 'part_obsoleted' | 'parametric_stale'
    changedFields: jsonb('changed_fields').$type<Array<string>>(),
    previousValues: jsonb('previous_values').$type<Record<string, unknown>>(),
    newValues: jsonb('new_values').$type<Record<string, unknown>>(),
    status: varchar('status', { length: 20 }).notNull().default('pending'), // 'pending' | 'acknowledged' | 'dismissed'
    acknowledgedBy: uuid('acknowledged_by').references(() => users.id),
    acknowledgedAt: timestamp('acknowledged_at', { withTimezone: true }),
    notes: text('notes'),
    createdAt: timestamp('created_at', { withTimezone: true })
      .defaultNow()
      .notNull(),
  },
  (table) => [
    // Named explicitly: the implicit name is 79 bytes, past Postgres's 63.
    foreignKey({
      name: 'fk_wi_alert_wi',
      columns: [table.workInstructionId],
      foreignColumns: [workInstructions.itemId],
    }).onDelete('cascade'),
    index('idx_wi_alert_wi').on(table.workInstructionId),
    index('idx_wi_alert_part').on(table.partId),
    index('idx_wi_alert_status').on(table.status),
    index('idx_wi_alert_eco').on(table.ecoId),
  ],
)

// Work Instructions relations
export const workInstructionsRelations = relations(
  workInstructions,
  ({ one, many }) => ({
    item: one(items, {
      fields: [workInstructions.itemId],
      references: [items.id],
    }),
    operations: many(workInstructionOperations),
    steps: many(workInstructionSteps),
    partAttachments: many(workInstructionPartAttachments),
    changeAlerts: many(workInstructionChangeAlerts),
  }),
)

export const workInstructionOperationsRelations = relations(
  workInstructionOperations,
  ({ one, many }) => ({
    workInstruction: one(workInstructions, {
      fields: [workInstructionOperations.workInstructionId],
      references: [workInstructions.itemId],
    }),
    steps: many(workInstructionSteps),
  }),
)

export const workInstructionStepsRelations = relations(
  workInstructionSteps,
  ({ one }) => ({
    workInstruction: one(workInstructions, {
      fields: [workInstructionSteps.workInstructionId],
      references: [workInstructions.itemId],
    }),
    operation: one(workInstructionOperations, {
      fields: [workInstructionSteps.operationId],
      references: [workInstructionOperations.id],
    }),
  }),
)

export const workInstructionPartAttachmentsRelations = relations(
  workInstructionPartAttachments,
  ({ one }) => ({
    workInstruction: one(workInstructions, {
      fields: [workInstructionPartAttachments.workInstructionId],
      references: [workInstructions.itemId],
    }),
    part: one(items, {
      fields: [workInstructionPartAttachments.partId],
      references: [items.id],
    }),
    creator: one(users, {
      fields: [workInstructionPartAttachments.createdBy],
      references: [users.id],
    }),
  }),
)

export const workInstructionChangeAlertsRelations = relations(
  workInstructionChangeAlerts,
  ({ one }) => ({
    workInstruction: one(workInstructions, {
      fields: [workInstructionChangeAlerts.workInstructionId],
      references: [workInstructions.itemId],
    }),
    part: one(items, {
      fields: [workInstructionChangeAlerts.partId],
      references: [items.id],
      relationName: 'alertPart',
    }),
    eco: one(items, {
      fields: [workInstructionChangeAlerts.ecoId],
      references: [items.id],
      relationName: 'alertEco',
    }),
    acknowledger: one(users, {
      fields: [workInstructionChangeAlerts.acknowledgedBy],
      references: [users.id],
    }),
  }),
)

// ============================================================================
// Tools - Manufacturing equipment, quality instruments, utility devices
// ============================================================================

/**
 * Tools - type-specific table following two-table pattern
 * Extends items table with Tool-specific fields for manufacturing equipment
 */
export const tools = pgTable('tools', {
  itemId: uuid('item_id')
    .primaryKey()
    .references(() => items.id, { onDelete: 'cascade' }),
  // Tool classification
  toolType: varchar('tool_type', { length: 50 }), // 'manufacturing' | 'quality' | 'utility'
  toolSubtype: varchar('tool_subtype', { length: 50 }), // 'fdm_printer', 'cnc_mill', 'laser_cutter', etc.
  // Equipment identity
  manufacturer: varchar('manufacturer', { length: 200 }),
  model: varchar('model', { length: 200 }),
  // Structured capabilities — schema varies by toolSubtype
  capabilities: jsonb('capabilities').$type<Record<string, unknown>>(),
  // Current status
  // The flow position (Draft/Available/In Use/Maintenance/Retired in the
  // default lifecycle) lives on items.state; the old parallel `toolStatus`
  // machine is absorbed into it
  // Physical location
  location: varchar('location', { length: 500 }),
  // Free-form notes
  notes: text('notes'),
})

// Tool relations
export const toolsRelations = relations(tools, ({ one }) => ({
  item: one(items, {
    fields: [tools.itemId],
    references: [items.id],
  }),
}))

// ============================================================================
// Physical Parts — physical instances of Parts (serialized units and lots)
// Non-versioned items (Tool pattern: no designId, Free lifecycle).
// See docs/features/physical-parts-and-traceability.md §4.4.
// ============================================================================

export const physicalParts = pgTable(
  'physical_parts',
  {
    itemId: uuid('item_id')
      .primaryKey()
      .references(() => items.id, { onDelete: 'cascade' }),
    instanceKind: varchar('instance_kind', { length: 10 }).notNull(), // 'unit' | 'lot'
    // items.masterId of the Part — lineage reference, deliberately not an FK
    // to a single version row.
    partMasterId: uuid('part_master_id').notNull(),
    serialNumber: varchar('serial_number', { length: 200 }),
    lotNumber: varchar('lot_number', { length: 200 }),
    manufacturerPartId: uuid('manufacturer_part_id').references(
      () => manufacturerParts.id,
      { onDelete: 'set null' },
    ),
    // Exact part version row this unit was built as (as-built pin).
    asBuiltItemId: uuid('as_built_item_id').references(() => items.id, {
      onDelete: 'set null',
    }),
    // Work order item that produced this instance (set from Phase 4 on).
    producingWorkOrderId: uuid('producing_work_order_id').references(
      () => items.id,
      { onDelete: 'set null' },
    ),
    erpRef: varchar('erp_ref', { length: 200 }),
    notes: text('notes'),
  },
  (table) => [
    // Serials/lots are unique per part lineage, not globally — real-world
    // serial numbers collide across manufacturers.
    unique('uq_physical_parts_serial').on(
      table.partMasterId,
      table.serialNumber,
    ),
    unique('uq_physical_parts_lot').on(table.partMasterId, table.lotNumber),
    check(
      'ck_physical_parts_kind_identity',
      sql`(instance_kind = 'unit' AND serial_number IS NOT NULL AND lot_number IS NULL)
          OR (instance_kind = 'lot' AND lot_number IS NOT NULL AND serial_number IS NULL)`,
    ),
    index('idx_physical_parts_part_master').on(table.partMasterId),
    index('idx_physical_parts_serial').on(table.serialNumber),
    index('idx_physical_parts_lot').on(table.lotNumber),
    index('idx_physical_parts_producing_wo').on(table.producingWorkOrderId),
  ],
)

export const physicalPartsRelations = relations(physicalParts, ({ one }) => ({
  item: one(items, {
    fields: [physicalParts.itemId],
    references: [items.id],
  }),
  manufacturerPart: one(manufacturerParts, {
    fields: [physicalParts.manufacturerPartId],
    references: [manufacturerParts.id],
  }),
  asBuiltItem: one(items, {
    fields: [physicalParts.asBuiltItemId],
    references: [items.id],
    relationName: 'physicalPartAsBuilt',
  }),
}))
