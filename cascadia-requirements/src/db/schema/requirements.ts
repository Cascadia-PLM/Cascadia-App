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
  integer,
  jsonb,
  pgTable,
  text,
  timestamp,
  uuid,
  varchar,
} from 'drizzle-orm/pg-core'
import { items, users } from '@/db/schema'

export const requirements = pgTable(
  'requirements',
  {
    itemId: uuid('item_id')
      .primaryKey()
      .references(() => items.id, { onDelete: 'cascade' }),
    description: text('description'),
    type: varchar('type', { length: 50 }),
    priority: varchar('priority', { length: 20 }),
    // Review progress (Proposed/Approved/Rejected) is the lifecycle state now;
    // the old parallel `status` column is gone
    acceptanceCriteria: text('acceptance_criteria'),
    source: varchar('source', { length: 200 }),
    category: varchar('category', { length: 100 }),
    verificationMethod: varchar('verification_method', { length: 50 }), // Analysis | Inspection | Demonstration | Test | Documentation
    /**
     * Derived, never hand-set: the rollup of the latest execution of every
     * test case that verifies this requirement (services/verification-rollup.ts).
     * NotStarted | InProgress | Passed | Failed, or Waived while a waiver is
     * recorded below.
     */
    verificationStatus: varchar('verification_status', { length: 50 }),
    /**
     * The manual exception to the derivation: who waived verification, when,
     * and why. Set by `POST /requirements/:id/waive`; while present the
     * status reads `Waived` and the rollup leaves it alone.
     */
    verificationWaiver: jsonb(
      'verification_waiver',
    ).$type<VerificationWaiver>(),
    // Allocation is the ALLOCATED_TO edge; the `allocated_design_id` column
    // that once duplicated it (written at create, read by nothing) is gone.
    // Parent requirement for derived requirements hierarchy (DERIVES_FROM relationship)
    parentRequirementId: uuid('parent_requirement_id').references(
      () => items.id,
    ),
  },
  (table) => [
    index('idx_req_parent').on(table.parentRequirementId),
    index('idx_req_verification_status').on(table.verificationStatus),
  ],
)

/**
 * Test step structure for test_cases.steps JSONB field
 */
/**
 * A requirement's verification waiver: who waived it, when, and why. The
 * column is `requirements.verification_waiver`; the wire type is the same
 * shape in `@cascadia/commons/items/types/requirement`.
 */
export interface VerificationWaiver {
  note: string
  waivedBy: string | null
  waivedAt: string
}

export interface TestStep {
  stepNumber: number
  action: string
  expectedResult: string
}

/**
 * Phase 3: Test Plans - container for organizing test cases
 */
export const testPlans = pgTable(
  'test_plans',
  {
    itemId: uuid('item_id')
      .primaryKey()
      .references(() => items.id, { onDelete: 'cascade' }),
    scope: text('scope'),
    environment: varchar('environment', { length: 100 }),
    entryCriteria: text('entry_criteria'),
    exitCriteria: text('exit_criteria'),
    // The flow position lives on items.state (TestPlan Free lifecycle);
    // the old duplicate `status` column is gone
  },
  () => [],
)

/**
 * Phase 3: Test Cases - individual test cases linked to test plans
 */
export const testCases = pgTable(
  'test_cases',
  {
    itemId: uuid('item_id')
      .primaryKey()
      .references(() => items.id, { onDelete: 'cascade' }),
    // items.masterId of the parent TestPlan — a lineage reference like
    // physical_parts.part_master_id, deliberately not an FK to one version
    // row, so membership survives whatever revises either side and a clone
    // can re-point it at the clone's own plan. Replaced `test_plan_id`, which
    // named one version row and broke on both.
    testPlanMasterId: uuid('test_plan_master_id'),
    testType: varchar('test_type', { length: 50 }), // 'Unit' | 'Integration' | 'System' | 'Acceptance'
    preconditions: text('preconditions'),
    steps: jsonb('steps').$type<Array<TestStep>>(),
    executionStatus: varchar('execution_status', { length: 50 }), // latest result: 'Passed' | 'Failed' | 'Blocked'; null until the first run
    lastExecutedAt: timestamp('last_executed_at', { withTimezone: true }),
    lastExecutedBy: uuid('last_executed_by').references(() => users.id),
    environment: varchar('environment', { length: 100 }),
  },
  (table) => [
    index('idx_test_case_plan_master').on(table.testPlanMasterId),
    index('idx_test_execution_status').on(table.executionStatus),
  ],
)

/**
 * Phase 3: Test Executions - history of test case runs
 */
export const testExecutions = pgTable(
  'test_executions',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    testCaseId: uuid('test_case_id')
      .notNull()
      .references(() => items.id, { onDelete: 'cascade' }),
    executorId: uuid('executor_id')
      .notNull()
      .references(() => users.id),
    executedAt: timestamp('executed_at', { withTimezone: true })
      .notNull()
      .defaultNow(),
    status: varchar('status', { length: 50 }).notNull(), // 'Passed' | 'Failed' | 'Blocked'
    duration: integer('duration'), // seconds
    environment: varchar('environment', { length: 100 }),
    actualResults: text('actual_results'),
    notes: text('notes'),
  },
  (table) => [
    index('idx_test_exec_test_case').on(table.testCaseId),
    index('idx_test_exec_date').on(table.executedAt),
  ],
)

export const requirementsRelations = relations(requirements, ({ one }) => ({
  item: one(items, {
    fields: [requirements.itemId],
    references: [items.id],
  }),
  // Phase 2: Parent requirement for derived requirements hierarchy
  parentRequirement: one(items, {
    fields: [requirements.parentRequirementId],
    references: [items.id],
    relationName: 'derivedFromRequirement',
  }),
}))

// Phase 3: Test Plan relations
export const testPlansRelations = relations(testPlans, ({ one, many }) => ({
  item: one(items, {
    fields: [testPlans.itemId],
    references: [items.id],
  }),
  testCases: many(testCases),
}))

// Phase 3: Test Case relations
export const testCasesRelations = relations(testCases, ({ one, many }) => ({
  item: one(items, {
    fields: [testCases.itemId],
    references: [items.id],
  }),
  // No `testPlan` relation: the pointer is a master id, which no single row
  // answers for — resolve it through `VerificationService.getTestCasesForPlan`
  // or the type handler's read, which names the plan's current row.
  lastExecutor: one(users, {
    fields: [testCases.lastExecutedBy],
    references: [users.id],
  }),
  executions: many(testExecutions),
}))

// Phase 3: Test Execution relations
export const testExecutionsRelations = relations(testExecutions, ({ one }) => ({
  testCase: one(testCases, {
    fields: [testExecutions.testCaseId],
    references: [testCases.itemId],
  }),
  executor: one(users, {
    fields: [testExecutions.executorId],
    references: [users.id],
  }),
}))
