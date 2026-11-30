// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Cascadia PLM LLC

import { z } from 'zod'

const vector3Schema = z.object({
  x: z.number(),
  y: z.number(),
  z: z.number(),
})

/**
 * The composed STEP is registered against the assembly's item (`itemId` +
 * `branchId`) or against a design session's BOM node (`sessionId` +
 * `nodeTempId`). A `checkOnly` run stores nothing and needs neither.
 *
 * A placement's `stepFileKey` may name a vault file or a session file: the
 * worker looks in both, so an unmaterialized session's sub-assemblies compose
 * from staged parts.
 */
export const assemblyComposePayloadSchema = z
  .object({
    assemblyTempId: z.string(),
    assemblyName: z.string(),
    itemId: z.string().uuid().optional(),
    branchId: z.string().uuid().optional(),
    sessionId: z.string().uuid().optional(),
    nodeTempId: z.string().optional(),
    userId: z.string().uuid(),
    placements: z
      .array(
        z.object({
          tempId: z.string(),
          partName: z.string(),
          stepFileKey: z.string().uuid(),
          transform: z.object({
            // Euler angles in degrees, applied rotateX → rotateY → rotateZ
            // about the global origin, then translated — matching
            // assembly-script.ts.
            translation: vector3Schema,
            rotation: vector3Schema,
          }),
          quantity: z.number().int().min(1),
        }),
      )
      .min(1),
    /**
     * Place the parts and report where they landed and what collides, without
     * storing anything. The planner checks a candidate plan this way before
     * the run that stores the file.
     */
    checkOnly: z.boolean().optional(),
  })
  .refine(
    (payload) =>
      payload.checkOnly === true ||
      (payload.itemId !== undefined && payload.branchId !== undefined) ||
      (payload.sessionId !== undefined && payload.nodeTempId !== undefined),
    {
      message:
        'itemId with branchId, or sessionId with nodeTempId, is required unless checkOnly',
      path: ['itemId'],
    },
  )

export type AssemblyComposePayload = z.infer<
  typeof assemblyComposePayloadSchema
>

const boundingBoxSchema = z.object({
  minX: z.number(),
  minY: z.number(),
  minZ: z.number(),
  maxX: z.number(),
  maxY: z.number(),
  maxZ: z.number(),
})

/** Two placed parts that occupy the same space, measured on the real solids. */
export const assemblyInterferenceSchema = z.object({
  aTempId: z.string(),
  aName: z.string(),
  bTempId: z.string(),
  bName: z.string(),
  volumeMm3: z.number(),
  /** Share of the smaller part's volume that is inside the other part. */
  fractionOfSmaller: z.number(),
  boundingBox: boundingBoxSchema.nullish(),
})

export type AssemblyInterference = z.infer<typeof assemblyInterferenceSchema>

export const assemblyPlacedPartSchema = z.object({
  tempId: z.string(),
  partName: z.string(),
  boundingBox: boundingBoxSchema,
  volumeMm3: z.number(),
})

export type AssemblyPlacedPart = z.infer<typeof assemblyPlacedPartSchema>

export const assemblyComposeResultSchema = z.object({
  assemblyTempId: z.string(),
  /**
   * Absent on a `checkOnly` run, which stores nothing. A
   * `design_session_files` id when the job was session-targeted.
   */
  vaultFileId: z.string().uuid().nullish(),
  fileName: z.string().nullish(),
  generationTimeMs: z.number(),
  boundingBox: boundingBoxSchema.nullish(),
  placedParts: z.array(assemblyPlacedPartSchema).optional(),
  interferences: z.array(assemblyInterferenceSchema).optional(),
  uncheckedPairs: z.array(z.string()).optional(),
})

export type AssemblyComposeResult = z.infer<typeof assemblyComposeResultSchema>
