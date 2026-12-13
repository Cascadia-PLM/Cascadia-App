// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Cascadia PLM LLC

import {
  foreignKey,
  index,
  pgTable,
  primaryKey,
  timestamp,
  uuid,
  varchar,
} from 'drizzle-orm/pg-core'
import { designs } from './designs'
import { lifecycleDefinitions } from './lifecycles'
import { users } from './users'

/**
 * Design-scoped change-order workflow policy: one row per (design, change type).
 *
 * A row replaces the ChangeOrder type's global `lifecyclesByChangeType` default
 * for change orders of that type whose scope includes the design. A design with
 * no row for a change type falls back to the global mapping, so "use default"
 * is the absence of a row rather than a sentinel value.
 *
 * A map table rather than five columns on `designs`: the set of change types is
 * a v1 API contract and columns can never be removed from it, while a change
 * type added later needs no schema change here. `workflow_definition_id` is a
 * real FK with ON DELETE RESTRICT so a workflow a design still points at cannot
 * be deleted; the design FK cascades so an archived/deleted design carries no
 * policy.
 *
 * Served through `designs.workflowPolicies` on the wire:
 * `{ ECO?: workflowDefinitionId | null, ... }` (`DesignWorkflowPolicies` in
 * commons) — the service reads and writes the rows, callers never see them.
 */
export const designWorkflowPolicies = pgTable(
  'design_workflow_policies',
  {
    designId: uuid('design_id').notNull(),
    changeType: varchar('change_type', { length: 20 }).notNull(),
    workflowDefinitionId: uuid('workflow_definition_id').notNull(),
    createdAt: timestamp('created_at', { withTimezone: true })
      .defaultNow()
      .notNull(),
    createdBy: uuid('created_by').notNull(),
    updatedAt: timestamp('updated_at', { withTimezone: true })
      .defaultNow()
      .notNull(),
    updatedBy: uuid('updated_by'),
  },
  (table) => [
    primaryKey({
      name: 'design_workflow_policies_pk',
      columns: [table.designId, table.changeType],
    }),
    // Every constraint is named explicitly: drizzle's implicit FK name for
    // workflow_definition_id is 74 bytes, past Postgres's 63-byte limit,
    // and the truncation is silent (constraint-name-length.test.ts).
    foreignKey({
      name: 'fk_design_wf_policies_design',
      columns: [table.designId],
      foreignColumns: [designs.id],
    }).onDelete('cascade'),
    foreignKey({
      name: 'fk_design_wf_policies_workflow',
      columns: [table.workflowDefinitionId],
      foreignColumns: [lifecycleDefinitions.id],
    }).onDelete('restrict'),
    foreignKey({
      name: 'fk_design_wf_policies_created_by',
      columns: [table.createdBy],
      foreignColumns: [users.id],
    }),
    foreignKey({
      name: 'fk_design_wf_policies_updated_by',
      columns: [table.updatedBy],
      foreignColumns: [users.id],
    }),
    // The FK's ON DELETE RESTRICT check and "which designs use this workflow"
    // both scan by workflow; the design side is served by the primary key.
    index('idx_design_workflow_policies_workflow').on(
      table.workflowDefinitionId,
    ),
  ],
)
