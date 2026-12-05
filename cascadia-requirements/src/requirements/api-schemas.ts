// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Cascadia PLM LLC

/**
 * Request schemas for this module's item types: what `POST /requirements`
 * and `PUT /items/:id` accept for a requirement, a test plan and a test case.
 * The update schemas are registered with core's in `register.server.ts`.
 */

import { z } from 'zod'
import { itemUpdateBaseFields } from '@/api/schemas'
import { clearableDate } from '@/api/wire-date'
import {
  requirementPrioritySchema,
  verificationMethodSchema,
  verificationStatusSchema,
} from '@/items/types/requirement'
import { testStepSchema } from '@/items/types/testcase'

// The shared enums, never copies. This file once declared its own lowercase
// `priority` and `verificationMethod` sets, which no stored requirement can
// hold: the column, the create path and the detail page all use the commons
// values, so saving any requirement that had either field set answered 400.
export {
  requirementPrioritySchema,
  verificationMethodSchema,
  verificationStatusSchema,
}

/**
 * Schema for creating a new requirement.
 */
export const requirementCreateSchema = z.object({
  itemNumber: z.string().min(1, 'Item number is required').max(100),
  // Server-assigned when omitted: an item has no revision until a release
  // assigns one. See `baseItemSchema.revision`.
  revision: z.string().min(1).max(10).optional(),
  name: z.string().max(500).optional(),
  designId: z.string().uuid('Design is required'),
  requirementType: z.string().max(50).optional(),
  description: z.string().max(10000).optional(),
  priority: requirementPrioritySchema.optional(),
  verificationMethod: verificationMethodSchema.optional(),
  acceptanceCriteria: z.string().max(10000).optional(),
  branchId: z.string().uuid().optional(),
})

/**
 * Schema for updating a requirement.
 *
 * Follows the convention `partUpdateSchema` documents: every field optional,
 * and `null` accepted wherever the column is nullable, because the detail page
 * echoes back the whole item it read. Without that, saving an item that simply
 * has an empty field 400s.
 */
export const requirementUpdateSchema = z.object({
  ...itemUpdateBaseFields,
  // The column is `type`; `requirementType` is the older API spelling and is
  // kept as an alias, resolved in items/type-handlers/requirement.ts. Neither
  // is narrowed to an enum - the column is a plain varchar(50).
  type: z.string().max(50).nullable().optional(),
  requirementType: z.string().max(50).nullable().optional(),
  description: z.string().max(10000).nullable().optional(),
  priority: requirementPrioritySchema.nullable().optional(),
  verificationMethod: verificationMethodSchema.nullable().optional(),
  // No `verificationStatus`: it is derived from the verifying tests'
  // executions (services/verification-rollup.ts) and a waiver is its own
  // request (`POST /requirements/:id/waive`). A page that echoes the item it
  // read sends the key; the route ignores it as a read echo (see
  // `itemReadEchoFields`), which is the intent.
  acceptanceCriteria: z.string().max(10000).nullable().optional(),
  // Both edited on the detail page and written by the type handler, and both
  // dropped until update bodies were strict.
  source: z.string().max(200).nullable().optional(),
  category: z.string().max(100).nullable().optional(),
})

export type RequirementCreate = z.infer<typeof requirementCreateSchema>
export type RequirementUpdate = z.infer<typeof requirementUpdateSchema>

export const testPlanUpdateSchema = z.object({
  ...itemUpdateBaseFields,
  scope: z.string().max(5000).nullable().optional(),
  environment: z.string().max(100).nullable().optional(),
  entryCriteria: z.string().max(5000).nullable().optional(),
  exitCriteria: z.string().max(5000).nullable().optional(),
})

export const testCaseUpdateSchema = z.object({
  ...itemUpdateBaseFields,
  testPlanId: z.string().uuid().nullable().optional(),
  testType: z
    .enum(['Unit', 'Integration', 'System', 'Acceptance'])
    .nullable()
    .optional(),
  preconditions: z.string().max(5000).nullable().optional(),
  steps: z.array(testStepSchema).nullable().optional(),
  executionStatus: z
    .enum(['NotRun', 'Passed', 'Failed', 'Blocked'])
    .nullable()
    .optional(),
  lastExecutedAt: clearableDate().optional(),
  lastExecutedBy: z.string().uuid().nullable().optional(),
  environment: z.string().max(100).nullable().optional(),
})
