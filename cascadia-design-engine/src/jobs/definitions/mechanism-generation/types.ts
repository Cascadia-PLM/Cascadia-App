// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Cascadia PLM LLC

import { z } from 'zod'

/**
 * Each role's STEP is registered against that role's item (`itemId` on every
 * mapping, plus `branchId`) or, for a design session, against the role's BOM
 * node (`sessionId`; the node is the mapping's `tempId`). One of the two is
 * required.
 */
export const mechanismGenerationPayloadSchema = z
  .object({
    assemblyTempId: z.string(),
    assemblyName: z.string(),
    mechanismType: z.string(),
    parameters: z.record(z.string(), z.number()),
    units: z.enum(['mm', 'in']),
    partMapping: z.array(
      z.object({
        role: z.string(),
        tempId: z.string(),
        itemId: z.string().uuid().optional(),
      }),
    ),
    branchId: z.string().uuid().optional(),
    sessionId: z.string().uuid().optional(),
    userId: z.string().uuid(),
  })
  .refine(
    (payload) =>
      payload.sessionId !== undefined ||
      (payload.branchId !== undefined &&
        payload.partMapping.every((mapping) => mapping.itemId !== undefined)),
    {
      message:
        'sessionId, or branchId with an itemId on every mapping, is required',
      path: ['sessionId'],
    },
  )

export type MechanismGenerationPayload = z.infer<
  typeof mechanismGenerationPayloadSchema
>

const mechanismPartOutputSchema = z.object({
  /** A `design_session_files` id when the job was session-targeted. */
  vaultFileId: z.string().uuid(),
  fileName: z.string(),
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

export const mechanismGenerationResultSchema = z.object({
  assemblyTempId: z.string(),
  mechanismType: z.string(),
  generationTimeMs: z.number(),
  outputs: z.record(z.string(), mechanismPartOutputSchema),
  metadata: z.record(z.string(), z.unknown()),
})

export type MechanismGenerationResult = z.infer<
  typeof mechanismGenerationResultSchema
>
