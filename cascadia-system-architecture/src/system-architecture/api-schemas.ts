// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Cascadia PLM LLC

/**
 * The update schemas of this module's item types: what `PUT /items/:id` and
 * the module's own routes accept. Registered with core's per-type lookup in
 * `register.server.ts`.
 */

import { z } from 'zod'
import { itemUpdateBaseFields } from '@/api/schemas'
import { interfaceKindSchema } from '@/items/types/interface'
import {
  systemElementKindSchema,
  systemPortsSchema,
} from '@/items/types/system-element'

/**
 * SystemElement: the fields of its own. Its tree and its realizing items
 * are edges, written through `/system-elements/:id/children` and
 * `/system-elements/:id/realized-by`, not fields of the row.
 */
export const systemElementUpdateSchema = z.object({
  ...itemUpdateBaseFields,
  elementKind: systemElementKindSchema.nullable().optional(),
  description: z.string().max(10000).nullable().optional(),
  /** Replaces the port list as a whole (null empties it); the port endpoints edit one port. */
  ports: systemPortsSchema.nullable().optional(),
})

/**
 * Interface: the two fields of its own. What it joins is its `CONNECTS`
 * edges, written through the interface's link endpoints, not fields of the
 * row.
 */
export const interfaceUpdateSchema = z.object({
  ...itemUpdateBaseFields,
  interfaceKind: interfaceKindSchema.nullable().optional(),
  description: z.string().max(10000).nullable().optional(),
})
