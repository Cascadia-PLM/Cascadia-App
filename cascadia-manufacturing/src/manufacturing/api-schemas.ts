// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Cascadia PLM LLC

/**
 * What `PUT /api/v1/items/:id` accepts for this module's item types.
 * Registered with core's own in `register.server.ts`.
 */

import { z } from 'zod'
import { itemUpdateBaseFields } from '@/api/schemas'
import { workOrderUpdateSchema } from '@/items/types/work-order'

export const workInstructionUpdateSchema = z.object({
  ...itemUpdateBaseFields,
  description: z.string().max(10000).nullable().optional(),
  estimatedTime: z.number().int().min(0).nullable().optional(),
  difficulty: z.enum(['Easy', 'Medium', 'Hard']).nullable().optional(),
  safetyNotes: z.string().max(10000).nullable().optional(),
  requiredTools: z.string().max(5000).nullable().optional(),
})

export const toolUpdateSchema = z.object({
  ...itemUpdateBaseFields,
  toolType: z.string().max(50).nullable().optional(),
  toolSubtype: z.string().max(50).nullable().optional(),
  manufacturer: z.string().max(200).nullable().optional(),
  model: z.string().max(200).nullable().optional(),
  // Structured per-subtype capabilities; shape varies, validated on use.
  capabilities: z.record(z.string(), z.unknown()).nullable().optional(),
  location: z.string().max(500).nullable().optional(),
  notes: z.string().max(5000).nullable().optional(),
})

/**
 * WorkOrder: the type-route's own schema plus the base-item fields. completedAt
 * is deliberately absent — completion is a flow, not a field edit.
 */
export const workOrderItemUpdateSchema = workOrderUpdateSchema.extend({
  ...itemUpdateBaseFields,
})

/**
 * PhysicalPart: mirrors the physical-parts route's update contract. Identity
 * (serial/lot/kind/part lineage) and the produce-flow pins (asBuiltItemId,
 * producingWorkOrderId) are deliberately absent.
 */
export const physicalPartItemUpdateSchema = z.object({
  ...itemUpdateBaseFields,
  manufacturerPartId: z.string().uuid().nullable().optional(),
  erpRef: z.string().max(200).nullable().optional(),
  notes: z.string().max(5000).nullable().optional(),
})
