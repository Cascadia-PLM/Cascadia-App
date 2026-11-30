// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Cascadia PLM LLC

/**
 * `ecad.*` — the three jobs the KiCad worker (`cascadia-workers-kicad/`)
 * runs: a library search, a circuit rendered to a real schematic with ERC,
 * and a draft board with placement, an autoroute attempt, DRC and a STEP.
 *
 * The same two rules as `generation.cad.freecad` shape these schemas:
 *
 * - A bad input — an unknown symbol, ERC errors, a board that will not route
 *   — is a *completed* job with `ok: false` and `issues` the model can fix
 *   from. Job failure is for infrastructure faults only.
 * - Optional result fields are absent, never `null`: the worker stores its
 *   result with `exclude_none`.
 *
 * The pydantic mirror is `cascadia-workers-kicad/src/kicad_worker/models.py`;
 * the two must agree field for field.
 */

import { z } from 'zod'

// ---------------------------------------------------------------------------
// ecad.library.search
// ---------------------------------------------------------------------------

export const ecadLibrarySearchPayloadSchema = z.object({
  /** Words matched against libId, name, description and keywords. */
  query: z.string().min(1).max(200),
  kind: z.enum(['symbol', 'footprint']),
  /** Default 10. Symbol results carry full `pins` when this is 5 or less. */
  limit: z.number().int().min(1).max(50).optional(),
})

export type EcadLibrarySearchPayload = z.infer<
  typeof ecadLibrarySearchPayloadSchema
>

export const ecadPinSchema = z.object({
  number: z.string(),
  name: z.string(),
  /** KiCad's electrical type: `input`, `power_in`, `passive`, `no_connect`, … */
  electricalType: z.string(),
})

export const ecadLibraryEntrySchema = z.object({
  /** `Library:Name`, e.g. `Device:R` — what `symbol` / `footprint` take. */
  libId: z.string(),
  name: z.string(),
  description: z.string(),
  keywords: z.string(),
  /** Symbols only. */
  pinCount: z.number().int().optional(),
  /** Symbols only, and only when `limit <= 5`. */
  pins: z.array(ecadPinSchema).optional(),
  /** Symbols only: KiCad footprint filter globs, e.g. `SOT?223*`. */
  footprintFilters: z.array(z.string()).optional(),
  /** Footprints only: distinct numbered pads. */
  padCount: z.number().int().optional(),
})

export const ecadLibrarySearchResultSchema = z.object({
  ok: z.boolean(),
  results: z.array(ecadLibraryEntrySchema),
})

export type EcadLibrarySearchResult = z.infer<
  typeof ecadLibrarySearchResultSchema
>

// ---------------------------------------------------------------------------
// The circuit both other jobs take
// ---------------------------------------------------------------------------

const ecadPinRefSchema = z.object({
  ref: z.string().min(1),
  /** A pin number or a pin name; the worker resolves names to numbers. */
  pin: z.string().min(1),
})

export const ecadComponentSchema = z.object({
  /** Reference designator, e.g. `U1`. Unique in the circuit. */
  ref: z.string().min(1).max(32),
  value: z.string().max(200),
  /** Symbol libId, e.g. `Device:R`. */
  symbol: z.string().min(1),
  /** Footprint libId, e.g. `Resistor_SMD:R_0603_1608Metric`. */
  footprint: z.string().min(1),
  description: z.string().max(500).optional(),
  /** Extra schematic fields (MPN, Manufacturer, …). */
  fields: z.record(z.string(), z.string()).optional(),
  /** Do not populate. */
  dnp: z.boolean().optional(),
})

export const ecadNetSchema = z.object({
  name: z.string().min(1).max(100),
  connections: z.array(ecadPinRefSchema),
})

export const ecadCircuitSchema = z.object({
  name: z.string().min(1).max(200),
  components: z.array(ecadComponentSchema).min(1).max(500),
  nets: z.array(ecadNetSchema),
  /** Pins deliberately left open; each gets a no-connect marker. */
  noConnects: z.array(ecadPinRefSchema).optional(),
  /** Net names that get a PWR_FLAG (a power net no power-output pin drives). */
  powerFlags: z.array(z.string()).optional(),
})

export type EcadCircuit = z.infer<typeof ecadCircuitSchema>

// ---------------------------------------------------------------------------
// ecad.circuit.render
// ---------------------------------------------------------------------------

export const ecadCircuitRenderPayloadSchema = z.object({
  sessionId: z.string().uuid(),
  nodeTempId: z.string(),
  userId: z.string().uuid(),
  /** Store the files as session files. False while the model iterates. */
  persist: z.boolean(),
  circuit: ecadCircuitSchema,
})

export type EcadCircuitRenderPayload = z.infer<
  typeof ecadCircuitRenderPayloadSchema
>

export const ecadErcItemSchema = z.object({
  /** KiCad's violation id, e.g. `pin_not_connected`, `power_pin_not_driven`. */
  type: z.string(),
  message: z.string(),
  /** What it is about, e.g. `Symbol U1 Pin 3 [GND, Power input, Line]`. */
  items: z.array(z.string()),
})

export const ecadCircuitComponentSchema = z.object({
  ref: z.string(),
  symbol: z.string(),
  footprint: z.string(),
  pins: z.array(
    ecadPinSchema.extend({
      /** The net the pin actually landed on in the schematic; null when open. */
      net: z.string().nullish(),
    }),
  ),
})

export const ecadCircuitRenderResultSchema = z.object({
  /** Validation passed and ERC reported no errors (warnings are allowed). */
  ok: z.boolean(),
  /** What to fix: every validation problem and one line per ERC error. */
  issues: z.array(z.string()),
  erc: z.object({
    errors: z.array(ecadErcItemSchema),
    warnings: z.array(ecadErcItemSchema),
  }),
  components: z.array(ecadCircuitComponentSchema),
  /** Session file ids. Present only when `persist` was true and files exist. */
  files: z
    .object({
      schematic: z.string().optional(),
      netlist: z.string().optional(),
      pdf: z.string().optional(),
      svg: z.string().optional(),
    })
    .optional(),
})

export type EcadCircuitRenderResult = z.infer<
  typeof ecadCircuitRenderResultSchema
>

// ---------------------------------------------------------------------------
// ecad.board.build
// ---------------------------------------------------------------------------

const ecadSideSchema = z.enum(['top', 'bottom'])

/**
 * Millimetres, origin at the board's lower-left corner, +X right, +Y up.
 * (KiCad's own Y axis points down; the worker converts.)
 */
export const ecadBoardSpecSchema = z.object({
  widthMm: z.number().positive().max(1000),
  heightMm: z.number().positive().max(1000),
  /** Default 1.6. */
  thicknessMm: z.number().positive().max(10).optional(),
  cornerRadiusMm: z.number().min(0).optional(),
  mountingHoles: z.array(
    z.object({
      x: z.number(),
      y: z.number(),
      /** Drill diameter: 3.2 for an M3 clearance hole. */
      diameterMm: z.number().positive(),
    }),
  ),
  /** Where the footprint's own origin goes. Anything not listed is auto-placed. */
  placements: z
    .array(
      z.object({
        ref: z.string(),
        x: z.number(),
        y: z.number(),
        /** Counter-clockwise, seen from the top. */
        rotationDeg: z.number(),
        side: ecadSideSchema,
      }),
    )
    .optional(),
  /** Attempt an autoroute (Freerouting, time-limited). Default false. */
  route: z.boolean().optional(),
  designRules: z
    .object({
      trackWidthMm: z.number().positive(),
      clearanceMm: z.number().positive(),
      viaDiameterMm: z.number().positive(),
      viaDrillMm: z.number().positive(),
    })
    .optional(),
})

export type EcadBoardSpec = z.infer<typeof ecadBoardSpecSchema>

export const ecadBoardBuildPayloadSchema = z.object({
  sessionId: z.string().uuid(),
  nodeTempId: z.string(),
  userId: z.string().uuid(),
  persist: z.boolean(),
  circuit: ecadCircuitSchema,
  board: ecadBoardSpecSchema,
})

export type EcadBoardBuildPayload = z.infer<typeof ecadBoardBuildPayloadSchema>

const ecadDrcItemSchema = z.object({
  type: z.string(),
  message: z.string(),
})

const ecadBoundingBoxSchema = z.object({
  minX: z.number(),
  minY: z.number(),
  minZ: z.number(),
  maxX: z.number(),
  maxY: z.number(),
  maxZ: z.number(),
})

export const ecadBoardBuildResultSchema = z.object({
  /**
   * The board was built and every component is on it. DRC errors and
   * incomplete routing do not clear this — the layout is a draft.
   */
  ok: z.boolean(),
  issues: z.array(z.string()),
  placements: z.array(
    z.object({
      ref: z.string(),
      /** Footprint origin, board coordinates. */
      x: z.number(),
      y: z.number(),
      rotationDeg: z.number(),
      side: ecadSideSchema,
      /** Courtyard extent as placed (after rotation). */
      widthMm: z.number(),
      heightMm: z.number(),
    }),
  ),
  /** Components that did not fit inside the outline. */
  unplaced: z.array(z.string()),
  drc: z.object({
    errors: z.array(ecadDrcItemSchema),
    warnings: z.array(ecadDrcItemSchema),
    unconnectedCount: z.number().int(),
  }),
  routing: z.object({
    attempted: z.boolean(),
    completed: z.boolean(),
    /** Nets with two or more pads that are fully connected. */
    routedNets: z.number().int(),
    totalNets: z.number().int(),
    note: z.string().optional(),
  }),
  /**
   * Measured on the exported, populated board: origin at the board's
   * lower-left corner, Z = 0 at the bottom face of the PCB. Through-hole
   * leads and bottom-side parts reach below zero.
   */
  boundingBox: ecadBoundingBoxSchema,
  /** The same measurement on the bare PCB (no components). Worker addition. */
  boardBoundingBox: ecadBoundingBoxSchema.optional(),
  files: z
    .object({
      pcb: z.string().optional(),
      step: z.string().optional(),
      render: z.string().optional(),
    })
    .optional(),
})

export type EcadBoardBuildResult = z.infer<typeof ecadBoardBuildResultSchema>
