// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Cascadia PLM LLC

import { z } from 'zod'
import { CAPABILITY_SCHEMAS } from '@cascadia/commons/items/tool-subtypes'
import type { BaseItem, RelationshipConfig } from '@/items/types/base'
import { baseItemSchema } from '@/items/types/base'

// ============================================================================
// Tool-specific interface
// ============================================================================

export interface Tool extends BaseItem {
  itemType: 'Tool'
  toolType: 'manufacturing' | 'quality' | 'utility'
  toolSubtype: string
  manufacturer?: string
  model?: string
  capabilities?: Record<string, unknown>
  location?: string
  notes?: string
  // Free-form metadata (inherited from BaseItem; declared for clarity)
  attributes?: Record<string, unknown>
}

// The subtype catalog and the per-subtype capability schemas are shared
// vocabulary — the design engine plans manufacturing processes around them
// without depending on this package — so they live in commons. Re-exported
// so this module's callers keep one import.
export * from '@cascadia/commons/items/tool-subtypes'

// ============================================================================
// Tool Zod schema with conditional capabilities validation
// ============================================================================

export const toolSchema = baseItemSchema
  .extend({
    itemType: z.literal('Tool'),
    toolType: z.enum(['manufacturing', 'quality', 'utility']),
    toolSubtype: z.string().min(1).max(50),
    manufacturer: z.string().max(200).optional(),
    model: z.string().max(200).optional(),
    capabilities: z.record(z.string(), z.unknown()).optional(),
    location: z.string().max(500).optional(),
    notes: z.string().max(5000).optional(),
  })
  .superRefine((data, ctx) => {
    // Validate capabilities against known subtype schemas
    if (data.capabilities && data.toolSubtype) {
      const schema = CAPABILITY_SCHEMAS[data.toolSubtype]
      if (schema) {
        const result = schema.safeParse(data.capabilities)
        if (!result.success) {
          for (const issue of result.error.issues) {
            ctx.addIssue({
              code: z.ZodIssueCode.custom,
              path: ['capabilities', ...issue.path],
              message: issue.message,
            })
          }
        }
      }
      // Unknown subtypes: freeform capabilities are accepted as-is
    }
  })

// ============================================================================
// Tool states (free lifecycle)
// ============================================================================

// ============================================================================
// Tool relationships (none — tools are standalone)
// ============================================================================

export const toolRelationships: Array<RelationshipConfig> = []

// ============================================================================
// Export type
// ============================================================================

export type ToolInput = z.infer<typeof toolSchema>
