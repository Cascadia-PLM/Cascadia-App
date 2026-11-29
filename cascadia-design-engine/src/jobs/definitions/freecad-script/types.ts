// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Cascadia PLM LLC

/**
 * `generation.cad.freecad` — run one FreeCAD Python script in the FreeCAD
 * worker (`cascadia-workers-freecad-runner/`) and report what it built.
 *
 * The job is the unit the AI agent iterates on: it submits a script, reads
 * the report, and submits a corrected one. Two consequences shape these
 * schemas:
 *
 * - A script that fails is a *completed* job with `ok: false`, never a failed
 *   one. The worker's retry ledger exists for infrastructure faults — a lost
 *   database connection, a missing FreeCAD — and re-running a broken script
 *   would only burn a worker slot to reach the same traceback.
 * - `persist` is false while the agent iterates, so a dozen attempts leave
 *   nothing in the vault. The accepted script is run once more with
 *   `persist: true`, which is the only run that registers a file.
 *
 * Where a persisted STEP is registered depends on who asked. A design session
 * has no items until it is materialized, so it names itself and the BOM node
 * (`sessionId` + `nodeTempId`) and the worker writes a `design_session_files`
 * row; a part page names the item (`itemId`, with its `branchId`) and gets a
 * `vault_files` row, as it always has. The bytes are stored the same way.
 */

import { z } from 'zod'

const boundingBoxSchema = z.object({
  minX: z.number(),
  minY: z.number(),
  minZ: z.number(),
  maxX: z.number(),
  maxY: z.number(),
  maxZ: z.number(),
})

const vector3Schema = z.object({
  x: z.number(),
  y: z.number(),
  z: z.number(),
})

export const freecadScriptPayloadSchema = z
  .object({
    /** The script. The worker's static guard rejects GUI, file and network use. */
    script: z.string().min(1).max(200_000),
    /** Used for the STEP file name and the job log. */
    partName: z.string().min(1).max(200),
    userId: z.string().uuid(),
    /**
     * Store the STEP and register it — against `itemId`, or against
     * `sessionId` + `nodeTempId`. False while iterating.
     */
    persist: z.boolean(),
    itemId: z.string().uuid().optional(),
    branchId: z.string().uuid().optional(),
    sessionId: z.string().uuid().optional(),
    nodeTempId: z.string().optional(),
    partTempId: z.string().optional(),
    /** Wall-clock budget for the script process; the worker clamps it. */
    timeoutMs: z.number().int().min(10_000).max(600_000).optional(),
  })
  .refine(
    (payload) =>
      !payload.persist ||
      payload.itemId !== undefined ||
      (payload.sessionId !== undefined && payload.nodeTempId !== undefined),
    {
      message:
        'itemId, or sessionId with nodeTempId, is required when persist is true',
      path: ['itemId'],
    },
  )

export type FreecadScriptPayload = z.infer<typeof freecadScriptPayloadSchema>

/** Cylindrical faces sharing a diameter and an axis direction. */
export const cylinderGroupSchema = z.object({
  diameterMm: z.number(),
  axis: vector3Schema,
  /** Distinct axis lines in the group: four for a 4-hole pattern. */
  count: z.number().int(),
  /** One point per axis line (its foot on the plane through the origin). */
  axisPoints: z.array(vector3Schema),
})

export type CylinderGroup = z.infer<typeof cylinderGroupSchema>

/**
 * Where one declared interface sits, in the part's own coordinates: a point
 * on the mating feature and the direction the feature faces (out of the
 * part). The script declares these; the harness validates them and measures
 * how far each origin is from the part's surface.
 */
export const interfaceFrameSchema = z.object({
  id: z.string(),
  origin: vector3Schema,
  axis: vector3Schema,
  /** Optional in-plane reference direction, fixing rotation about `axis`. */
  xAxis: vector3Schema.nullish(),
  distanceToSurfaceMm: z.number().nullish(),
})

export type InterfaceFrame = z.infer<typeof interfaceFrameSchema>

/** What the harness measured on the `result` shape. */
export const freecadGeometrySummarySchema = z.object({
  solidCount: z.number().int(),
  faceCount: z.number().int(),
  edgeCount: z.number().int(),
  volumeMm3: z.number(),
  surfaceAreaMm2: z.number(),
  isValid: z.boolean(),
  boundingBox: boundingBoxSchema,
  centerOfMass: vector3Schema.optional(),
  /**
   * Cylindrical faces grouped by diameter and axis direction — the part's
   * hole and boss patterns as measured on the geometry. Absent from reports
   * written by a worker older than this field.
   */
  cylinders: z.array(cylinderGroupSchema).optional(),
})

export type FreecadGeometrySummary = z.infer<
  typeof freecadGeometrySummarySchema
>

export const freecadScriptResultSchema = z.object({
  /** The script ran and `result` passed validation (and, if asked, was stored). */
  ok: z.boolean(),
  freecadVersion: z.string().optional(),
  executionTimeMs: z.number(),
  /** Captured process output, truncated by the worker. */
  stdout: z.string(),
  stderr: z.string(),
  /** Why `ok` is false: the exception message, or the first validation issue. */
  errorMessage: z.string().optional(),
  /** Python traceback with the harness's own frames removed. */
  traceback: z.string().optional(),
  /** Validation findings — fatal ones when `ok` is false, advisory otherwise. */
  issues: z.array(z.string()),
  geometry: freecadGeometrySummarySchema.optional(),
  /** The script's `interfaces` declaration, validated. Empty when it made none. */
  interfaceFrames: z.array(interfaceFrameSchema).optional(),
  /**
   * Set only when `persist` was true and the STEP was stored. A `vault_files`
   * id for an item-targeted run and a `design_session_files` id for a
   * session-targeted one; the name predates the second and is kept so reports
   * and sessions already stored still read.
   */
  vaultFileId: z.string().uuid().optional(),
  fileName: z.string().optional(),
})

export type FreecadScriptResult = z.infer<typeof freecadScriptResultSchema>
