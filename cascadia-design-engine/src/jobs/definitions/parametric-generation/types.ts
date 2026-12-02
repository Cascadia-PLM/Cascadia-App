// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Cascadia PLM LLC

import { z } from 'zod'

/**
 * The STEP is registered against an item (`itemId` + `branchId`, a
 * `vault_files` row) or against a design session's BOM node (`sessionId` +
 * `nodeTempId`, a `design_session_files` row) — a session has no items until
 * it is materialized. One of the two is required.
 */
export const parametricGenerationPayloadSchema = z
  .object({
    partTempId: z.string(),
    partName: z.string(),
    itemId: z.string().uuid().optional(),
    branchId: z.string().uuid().optional(),
    sessionId: z.string().uuid().optional(),
    nodeTempId: z.string().optional(),
    userId: z.string().uuid(),
    spec: z.object({
      shapeTemplate: z.string(),
      parameters: z.record(z.string(), z.number()),
      units: z.enum(['mm', 'in']),
    }),
  })
  .refine(
    (payload) =>
      (payload.itemId !== undefined && payload.branchId !== undefined) ||
      (payload.sessionId !== undefined && payload.nodeTempId !== undefined),
    {
      message:
        'itemId with branchId, or sessionId with nodeTempId, is required',
      path: ['itemId'],
    },
  )

export type ParametricGenerationPayload = z.infer<
  typeof parametricGenerationPayloadSchema
>

export const parametricGenerationResultSchema = z.object({
  partTempId: z.string(),
  /** A `design_session_files` id when the job was session-targeted. */
  vaultFileId: z.string().uuid(),
  fileName: z.string(),
  generationTimeMs: z.number(),
  boundingBox: z
    .object({
      minX: z.number(),
      minY: z.number(),
      minZ: z.number(),
      maxX: z.number(),
      maxY: z.number(),
      maxZ: z.number(),
    })
    .optional(),
})

export type ParametricGenerationResult = z.infer<
  typeof parametricGenerationResultSchema
>
