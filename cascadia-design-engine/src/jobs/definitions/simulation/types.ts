// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Cascadia PLM LLC

/**
 * `sim.*` — engineering simulations run by the Python simulation worker
 * (`cascadia-workers-sim/`). Five job types share these conventions:
 *
 * - A simulation that runs and finds a problem, or an input the solver
 *   rejects, is a *completed* job with `ok: false` (or failed assertions) and
 *   detail the agent can act on. A failed job means the infrastructure broke.
 * - Results are stored with `exclude_none`, so an optional field is absent,
 *   never null. The one exception is `sim.motion`'s `clearRange`, whose null
 *   is itself the answer.
 * - Units: millimetres, newtons, megapascals, kilograms, degrees.
 * - A placement `transform` rotates about the GLOBAL X, then Y, then Z axes
 *   through the origin (degrees), then translates — the same convention as
 *   `assembly-composition/types.ts`.
 *
 * The Python mirror of every schema here is
 * `cascadia-workers-sim/src/sim_worker/models.py`; the two must agree.
 */

import { z } from 'zod'

const vector3Schema = z.object({
  x: z.number(),
  y: z.number(),
  z: z.number(),
})

const point2Schema = z.object({
  x: z.number(),
  y: z.number(),
})

const placementTransformSchema = z.object({
  translation: vector3Schema,
  rotation: vector3Schema,
})

const boundingBoxSchema = z.object({
  minX: z.number(),
  minY: z.number(),
  minZ: z.number(),
  maxX: z.number(),
  maxY: z.number(),
  maxZ: z.number(),
})

// ============================================================================
// sim.spice
// ============================================================================

export const simSpicePayloadSchema = z.object({
  /**
   * An ngspice netlist: components, sources, `.model`/`.subckt`/`.param`
   * cards and analysis cards (`.op`, `.dc`, `.ac`, `.tran` — at most one of
   * each). Every line is netlist: the first line is NOT a title, so start
   * titles and notes with `*`. No `.control` block, `.include` or `.lib`.
   */
  deck: z.string().min(1).max(200_000),
  /**
   * What to read off the run. `statement` is either the body of a `.meas`
   * card — `tran vout_max MAX v(out)`, `ac f3db WHEN vdb(out)=-3` — or, for
   * the operating point, `op <expression>`: `op v(out)`, `op i(vsense)`,
   * `op v(a)-v(b)`. Branch currents are those of voltage sources; put a 0 V
   * source in series to measure one.
   */
  measures: z
    .array(
      z.object({
        name: z.string().min(1).max(100),
        statement: z.string().min(1).max(500),
      }),
    )
    .max(100),
  assertions: z
    .array(
      z.object({
        measure: z.string(),
        min: z.number().optional(),
        max: z.number().optional(),
      }),
    )
    .optional(),
  /** Wall-clock budget for ngspice; the worker clamps it (default 30 s). */
  timeoutMs: z.number().int().min(1_000).max(120_000).optional(),
})

export type SimSpicePayload = z.infer<typeof simSpicePayloadSchema>

export const simSpiceResultSchema = z.object({
  /** The deck ran, every measure resolved and every assertion passed. */
  ok: z.boolean(),
  /** Resolved measures by `name`. An unresolved measure is absent. */
  measures: z.record(z.string(), z.number()),
  assertions: z.array(
    z.object({
      measure: z.string(),
      /** Absent when the measure did not resolve (the assertion then fails). */
      value: z.number().optional(),
      min: z.number().optional(),
      max: z.number().optional(),
      pass: z.boolean(),
    }),
  ),
  errorMessage: z.string().optional(),
  /** The end of ngspice's own output. */
  logTail: z.string(),
})

export type SimSpiceResult = z.infer<typeof simSpiceResultSchema>

// ============================================================================
// sim.fea
// ============================================================================

export const simFeaPayloadSchema = z.object({
  sessionId: z.string().uuid(),
  nodeTempId: z.string(),
  userId: z.string().uuid(),
  /** Store the JSON report as a session file (kind `simulation_report`). */
  persist: z.boolean(),
  /** A `vault_files` or `design_session_files` id of one solid's STEP. */
  stepFileId: z.string().uuid(),
  material: z.object({
    name: z.string(),
    youngsModulusMPa: z.number().positive(),
    poissonRatio: z.number().min(0).max(0.499),
    densityKgM3: z.number().positive(),
    yieldStrengthMPa: z.number().positive(),
  }),
  /**
   * Fully fixed faces. Each is the face nearest `point` (in the part's own
   * coordinates), or every face within `radiusMm` of it when given.
   */
  fixtures: z
    .array(
      z.object({
        point: vector3Schema,
        radiusMm: z.number().positive().optional(),
      }),
    )
    .min(1),
  /** `force` is the TOTAL force in newtons, spread evenly over the face(s). */
  loads: z.array(
    z.object({
      point: vector3Schema,
      force: vector3Schema,
      radiusMm: z.number().positive().optional(),
    }),
  ),
  /** Self-weight along -Z of the part's own frame. */
  gravity: z.boolean().optional(),
  /** Target element size. Auto from the bounding box when absent. */
  meshSizeMm: z.number().positive().optional(),
})

export type SimFeaPayload = z.infer<typeof simFeaPayloadSchema>

export const simFeaResultSchema = z.object({
  /**
   * The model solved, every fixture and load found a face, and the peak
   * stress is below yield.
   */
  ok: z.boolean(),
  issues: z.array(z.string()),
  /**
   * The numbers below are absent when the run stopped before a solution
   * existed — a fixture point off the part, a mesh failure, a solver failure.
   */
  maxVonMisesMPa: z.number().optional(),
  maxDisplacementMm: z.number().optional(),
  /** Yield strength / peak von Mises. */
  safetyFactor: z.number().optional(),
  /** False when the solid itself cannot be meshed: a finding about the part. */
  meshable: z.boolean().optional(),
  meshDefectAt: z
    .object({ x: z.number(), y: z.number(), z: z.number() })
    .optional(),
  nodeCount: z.number().int().optional(),
  elementCount: z.number().int().optional(),
  fixedFaces: z.number().int(),
  loadedFaces: z.number().int(),
  /** Sum of the reactions at the fixed faces; balances the applied load. */
  reactionForceN: vector3Schema.optional(),
  /** Where the peaks are, in the part's own coordinates. */
  maxVonMisesAt: vector3Schema.optional(),
  maxDisplacementAt: vector3Schema.optional(),
  /** The element size actually meshed with, after the node cap. */
  meshSizeMm: z.number().optional(),
  runSeconds: z.number(),
  /** Set when `persist` was true: the report's `design_session_files` id. */
  files: z.object({ report: z.string() }).optional(),
})

export type SimFeaResult = z.infer<typeof simFeaResultSchema>

// ============================================================================
// sim.motion
// ============================================================================

export const simMotionPayloadSchema = z.object({
  parts: z
    .array(
      z.object({
        tempId: z.string(),
        name: z.string(),
        stepFileId: z.string().uuid(),
        transform: placementTransformSchema,
        /** Moving parts follow the joint; the rest stay where placed. */
        moving: z.boolean(),
      }),
    )
    .min(2)
    .max(60),
  /**
   * The moving parts are displaced from the pose their transforms give,
   * which is value 0: degrees about `axis` through `origin` (revolute) or
   * millimetres along `axis` (prismatic).
   */
  joint: z.object({
    type: z.enum(['revolute', 'prismatic']),
    origin: vector3Schema,
    axis: vector3Schema,
    min: z.number(),
    max: z.number(),
    /** Evenly spaced sample positions from min to max, both included. */
    steps: z.number().int().min(2).max(361),
  }),
  /** Pairs that overlap by design (a shaft in its bore). Order-insensitive. */
  ignorePairs: z.array(z.tuple([z.string(), z.string()])).optional(),
  /** Overlap below this is contact, not collision. Default 1. */
  minVolumeMm3: z.number().min(0).optional(),
})

export type SimMotionPayload = z.infer<typeof simMotionPayloadSchema>

const motionInterferenceSchema = z.object({
  aTempId: z.string(),
  aName: z.string(),
  bTempId: z.string(),
  bName: z.string(),
  volumeMm3: z.number(),
})

export const simMotionResultSchema = z.object({
  /** No sampled position in [min, max] has interference above the threshold. */
  ok: z.boolean(),
  steps: z.array(
    z.object({
      value: z.number(),
      interferences: z.array(motionInterferenceSchema),
    }),
  ),
  /**
   * The largest collision-free interval containing 0 (or, when 0 is outside
   * [min, max], the sample nearest it). Null when that position collides.
   */
  clearRange: z.object({ min: z.number(), max: z.number() }).nullish(),
  /** The collision that ends the clear range, nearest the reference first. */
  firstCollision: z
    .object({
      value: z.number(),
      aName: z.string(),
      bName: z.string(),
      volumeMm3: z.number(),
    })
    .optional(),
  /** What could not be checked: a missing STEP, a failed boolean, the budget. */
  issues: z.array(z.string()).optional(),
})

export type SimMotionResult = z.infer<typeof simMotionResultSchema>

// ============================================================================
// sim.mass
// ============================================================================

export const simMassPayloadSchema = z.object({
  parts: z
    .array(
      z.object({
        tempId: z.string(),
        name: z.string(),
        stepFileId: z.string().uuid(),
        transform: placementTransformSchema,
        /** Used with the measured volume when `massKg` is absent. */
        densityKgM3: z.number().positive().optional(),
        /** A known mass (a purchased motor); wins over density. */
        massKg: z.number().positive().optional(),
      }),
    )
    .min(1)
    .max(200),
  /**
   * Where the assembly rests, in global XY (gravity is -Z). When absent, the
   * convex hull of the geometry within 0.5 mm of the lowest Z.
   */
  supportPolygon: z.array(point2Schema).min(3).optional(),
})

export type SimMassPayload = z.infer<typeof simMassPayloadSchema>

export const simMassResultSchema = z.object({
  /** Every part has a mass and, if assessed, the assembly does not tip. */
  ok: z.boolean(),
  /** Includes every part given neither `massKg` nor `densityKgM3`. */
  issues: z.array(z.string()),
  /** Over the parts whose mass is known. */
  totalMassKg: z.number(),
  centerOfMass: vector3Schema.optional(),
  parts: z.array(
    z.object({
      tempId: z.string(),
      name: z.string(),
      volumeMm3: z.number(),
      /** Absent for a part given neither mass nor density. */
      massKg: z.number().optional(),
      centerOfMass: vector3Schema,
    }),
  ),
  boundingBox: boundingBoxSchema.optional(),
  tipOver: z
    .object({
      stable: z.boolean(),
      /**
       * Horizontal distance from the centre of mass to the nearest edge of
       * the support polygon; negative outside it.
       */
      marginMm: z.number(),
      /** Tilt about the nearest edge at which it topples. */
      tipAngleDeg: z.number(),
      /** The polygon measured against (convex, counter-clockwise). */
      supportPolygon: z.array(point2Schema).optional(),
    })
    .optional(),
})

export type SimMassResult = z.infer<typeof simMassResultSchema>

// ============================================================================
// sim.script
// ============================================================================

export const simScriptPayloadSchema = z.object({
  /**
   * Python. May import only math, statistics, itertools, functools,
   * fractions, decimal and numpy, and must assign a dict `results` of
   * name -> finite number. No file, network, process, eval/exec or dunder
   * access.
   */
  script: z.string().min(1).max(100_000),
  assertions: z
    .array(
      z.object({
        name: z.string(),
        min: z.number().optional(),
        max: z.number().optional(),
      }),
    )
    .optional(),
  /** Wall-clock budget for the script; the worker clamps it (default 10 s). */
  timeoutMs: z.number().int().min(1_000).max(60_000).optional(),
})

export type SimScriptPayload = z.infer<typeof simScriptPayloadSchema>

export const simScriptResultSchema = z.object({
  /** The script ran, `results` was valid and every assertion passed. */
  ok: z.boolean(),
  results: z.record(z.string(), z.number()),
  assertions: z.array(
    z.object({
      name: z.string(),
      /** Absent when `results` has no such name (the assertion then fails). */
      value: z.number().optional(),
      min: z.number().optional(),
      max: z.number().optional(),
      pass: z.boolean(),
    }),
  ),
  stdout: z.string(),
  errorMessage: z.string().optional(),
  /** Python traceback with the harness's own frames removed. */
  traceback: z.string().optional(),
})

export type SimScriptResult = z.infer<typeof simScriptResultSchema>
