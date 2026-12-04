// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Cascadia PLM LLC

/**
 * What each kind of simulation check is given, and how it is run.
 *
 * A check's `spec` is authored once, at planning time, and executed many
 * times — after every correction the loop makes. So a spec names the design
 * by reference, never by value: a part by tempId, a load point by the
 * interface it acts on. The coordinates are resolved here, at run time, from
 * the design as it then stands. A spec that carried the hinge's position as
 * numbers would keep testing where the hinge used to be after the part was
 * regenerated around it.
 *
 * Every kind maps to the same outcome: passed, failed, or error. The three
 * are kept strictly apart, because the correction loop acts on `failed` and
 * requirement verification acts on `passed`:
 *
 * - `failed` — the analysis ran and the design does not meet a limit.
 * - `error`  — the analysis could not establish anything: a worker is down,
 *   an input is missing, the emulator does not support the target. Never
 *   `passed`, and never `failed` either — there is no finding to correct.
 *
 * Measurements carry the limit they were held to, which is what lets
 * `shortfall()` tell the loop whether a change moved the number.
 */

import { z } from 'zod'
import {
  PIN_HEADER_PATH,
  checkPinUsage,
  pinHeader,
} from '../firmware/firmware-agent'
import { checkWiring } from '../electronics/wiring'
import { runWorkerJob } from '../worker-job'
import {
  findBomNode,
  flattenWorldPlacements,
  partInterfaceFrame,
  worldInterfaceFrame,
} from './world-placements'
import type { WorldPlacement } from './world-placements'
import type {
  BoardDesign,
  FirmwareUnit,
  PinAssignment,
  SimulationCheck,
  SimulationCheckKind,
  SimulationDiscipline,
  WiringDesign,
} from '../multidomain-types'
import type { BomNodeDraft, DesignArtifacts } from '../types'
import type { RunWorkerJobOptions } from '../worker-job'
import type {
  SimFeaPayload,
  SimFeaResult,
  SimMassPayload,
  SimMassResult,
  SimMotionPayload,
  SimMotionResult,
} from '@/jobs/definitions/simulation/types'
import type { FirmwareBuildStep } from '@/jobs/definitions/firmware/types'
import { unit as unitVector } from '@/cad-generation/mate-solver'
import { ecadCircuitRenderResultSchema } from '@/jobs/definitions/ecad/types'
import {
  firmwareBuildResultSchema,
  firmwareEmulateResultSchema,
  firmwareExpectationSchema,
  firmwareStimulusSchema,
} from '@/jobs/definitions/firmware/types'
import {
  simFeaResultSchema,
  simMassResultSchema,
  simMotionResultSchema,
  simScriptResultSchema,
  simSpiceResultSchema,
} from '@/jobs/definitions/simulation/types'

// ============================================================================
// What a check is
// ============================================================================

export const CHECK_DISCIPLINE: Record<
  SimulationCheckKind,
  SimulationDiscipline
> = {
  mass_properties: 'mechanical',
  motion_interference: 'mechanical',
  structural_fea: 'mechanical',
  engineering_calculation: 'mechanical',
  erc: 'electrical',
  power_budget: 'electrical',
  pin_compatibility: 'electrical',
  spice: 'electrical',
  firmware_build: 'software',
  firmware_unit_tests: 'software',
  firmware_static_analysis: 'software',
  firmware_emulation: 'software',
}

/** Rough run times, so a person can untick the slow ones knowingly. */
export const CHECK_ESTIMATED_SECONDS: Record<SimulationCheckKind, number> = {
  mass_properties: 30,
  motion_interference: 120,
  structural_fea: 180,
  engineering_calculation: 5,
  erc: 30,
  power_budget: 1,
  pin_compatibility: 1,
  spice: 10,
  firmware_build: 90,
  firmware_unit_tests: 60,
  firmware_static_analysis: 45,
  firmware_emulation: 120,
}

/**
 * PlatformIO boards the firmware worker can emulate. It runs AVR targets in
 * simavr and has no emulator for anything else (`BOARDS` in
 * `cascadia-workers-firmware/src/firmware_worker/project.py`): ESP32 and
 * RP2040 builds come back `supported: false`.
 */
export const EMULATED_BOARDS: ReadonlySet<string> = new Set([
  'uno',
  'nanoatmega328',
  'nanoatmega328new',
])

/**
 * Densities used only when a mass check gives a part neither a mass nor a
 * density of its own. Deliberately short: a guessed density for an unknown
 * material would make the total look established when it is not.
 */
const MATERIAL_DENSITIES: Array<[RegExp, number]> = [
  [/\bpetg\b/i, 1270],
  [/\bpla\b/i, 1240],
  [/\babs\b/i, 1040],
  [/\balumini?um\b|\b6061\b|\b7075\b/i, 2700],
  [/\bsteel\b/i, 7850],
]

export function densityForMaterial(
  material: string | undefined,
): number | undefined {
  if (!material) return undefined
  return MATERIAL_DENSITIES.find(([pattern]) => pattern.test(material))?.[1]
}

// ============================================================================
// Spec schemas
// ============================================================================

const vec3 = z.object({ x: z.number(), y: z.number(), z: z.number() })
type Vec = z.infer<typeof vec3>

export const massPropertiesSpecSchema = z.object({
  partMasses: z
    .array(
      z.object({
        tempId: z.string(),
        massKg: z
          .number()
          .positive()
          .optional()
          .describe('Known mass of ONE unit, e.g. from a datasheet'),
        densityKgM3: z
          .number()
          .positive()
          .optional()
          .describe('Used with the measured volume when no mass is given'),
      }),
    )
    .describe(
      'A mass or a density for parts whose material name does not settle it. Purchased parts need a mass.',
    ),
  limits: z.object({
    maxMassKg: z.number().positive().optional(),
    minTipMarginMm: z.number().optional(),
    minTipAngleDeg: z.number().optional(),
  }),
})

const jointAtSchema = z
  .object({
    tempId: z.string().optional(),
    interfaceId: z.string().optional(),
    instance: z
      .number()
      .int()
      .min(1)
      .optional()
      .describe('Which instance of the part, when it is placed several times'),
    origin: vec3.optional(),
    axis: vec3.optional(),
  })
  .refine(
    (at) =>
      (at.tempId !== undefined && at.interfaceId !== undefined) !==
      (at.origin !== undefined && at.axis !== undefined),
    {
      message:
        'give either tempId + interfaceId (preferred) or origin + axis in world coordinates',
    },
  )

export const motionInterferenceSpecSchema = z.object({
  movingTempIds: z
    .array(z.string())
    .min(1)
    .describe('Parts or whole sub-assemblies that move with the joint'),
  joint: z
    .object({
      type: z.enum(['revolute', 'prismatic']),
      at: jointAtSchema,
      min: z.number(),
      max: z.number(),
      steps: z.number().int().min(2).max(361),
    })
    .refine((joint) => joint.max > joint.min, {
      message: 'max must be greater than min',
    }),
  ignorePairs: z
    .array(z.object({ a: z.string(), b: z.string() }))
    .optional()
    .describe('Pairs that overlap by design, such as a shaft in its bore'),
})

const feaLocation = {
  interfaceId: z.string().optional(),
  point: vec3.optional(),
}
const exactlyOneLocation = (value: { interfaceId?: string; point?: Vec }) =>
  (value.interfaceId !== undefined) !== (value.point !== undefined)
const LOCATION_MESSAGE =
  'give either interfaceId (preferred) or point in the part’s own coordinates'

export const structuralFeaSpecSchema = z.object({
  partTempId: z.string(),
  material: z.object({
    name: z.string(),
    youngsModulusMPa: z.number().positive(),
    poissonRatio: z.number().min(0).max(0.499),
    densityKgM3: z.number().positive(),
    yieldStrengthMPa: z.number().positive(),
  }),
  fixtures: z
    .array(
      z
        .object({ ...feaLocation, radiusMm: z.number().positive().optional() })
        .refine(exactlyOneLocation, { message: LOCATION_MESSAGE }),
    )
    .min(1),
  loads: z
    .array(
      z
        .object({
          ...feaLocation,
          forceN: vec3.describe(
            'TOTAL force in newtons, in the part’s own coordinates',
          ),
          radiusMm: z.number().positive().optional(),
        })
        .refine(exactlyOneLocation, { message: LOCATION_MESSAGE }),
    )
    .min(1),
  gravity: z.boolean().optional(),
  limits: z.object({
    minSafetyFactor: z.number().positive(),
    maxDisplacementMm: z.number().positive().optional(),
  }),
})

const boundedAssertion = (value: { min?: number; max?: number }) =>
  value.min !== undefined || value.max !== undefined
const BOUND_MESSAGE = 'an assertion needs a min, a max, or both'

export const engineeringCalculationSpecSchema = z.object({
  script: z.string().min(1).max(100_000),
  assertions: z
    .array(
      z
        .object({
          name: z.string(),
          min: z.number().optional(),
          max: z.number().optional(),
        })
        .refine(boundedAssertion, { message: BOUND_MESSAGE }),
    )
    .min(1),
})

export const ercSpecSchema = z.object({ boardTempId: z.string() })

export const powerBudgetSpecSchema = z.object({
  boardTempId: z.string(),
  marginPercent: z.number().min(0).max(200),
})

export const pinCompatibilitySpecSchema = z.object({
  boardTempId: z.string(),
  softwareTempId: z.string(),
})

export const spiceSpecSchema = z.object({
  deck: z.string().min(1).max(200_000),
  measures: z
    .array(
      z.object({
        name: z.string().min(1).max(100),
        statement: z.string().min(1).max(500),
      }),
    )
    .min(1)
    .max(100),
  assertions: z
    .array(
      z
        .object({
          measure: z.string(),
          min: z.number().optional(),
          max: z.number().optional(),
        })
        .refine(boundedAssertion, { message: BOUND_MESSAGE }),
    )
    .min(1),
})

export const firmwareUnitSpecSchema = z.object({ softwareTempId: z.string() })

export const firmwareEmulationSpecSchema = z.object({
  softwareTempId: z.string(),
  durationMs: z.number().int().min(1).max(60_000),
  stimuli: z.array(firmwareStimulusSchema).max(1000).optional(),
  expectations: z.array(firmwareExpectationSchema).min(1).max(200),
})

export const CHECK_SPEC_SCHEMAS = {
  mass_properties: massPropertiesSpecSchema,
  motion_interference: motionInterferenceSpecSchema,
  structural_fea: structuralFeaSpecSchema,
  engineering_calculation: engineeringCalculationSpecSchema,
  erc: ercSpecSchema,
  power_budget: powerBudgetSpecSchema,
  pin_compatibility: pinCompatibilitySpecSchema,
  spice: spiceSpecSchema,
  firmware_build: firmwareUnitSpecSchema,
  firmware_unit_tests: firmwareUnitSpecSchema,
  firmware_static_analysis: firmwareUnitSpecSchema,
  firmware_emulation: firmwareEmulationSpecSchema,
} satisfies Record<SimulationCheckKind, z.ZodType>

export type MassPropertiesSpec = z.infer<typeof massPropertiesSpecSchema>
export type MotionInterferenceSpec = z.infer<
  typeof motionInterferenceSpecSchema
>
export type StructuralFeaSpec = z.infer<typeof structuralFeaSpecSchema>
export type PowerBudgetSpec = z.infer<typeof powerBudgetSpecSchema>
export type PinCompatibilitySpec = z.infer<typeof pinCompatibilitySpecSchema>

// ============================================================================
// Validating a spec against the design
// ============================================================================

function boardOf(
  artifacts: DesignArtifacts,
  tempId: string,
): BoardDesign | undefined {
  return artifacts.electronics?.boards.find((b) => b.boardTempId === tempId)
}

/**
 * What a firmware unit's pins are held to: a designed board, or a bought
 * controller as wired. `tempId` is the board's or the controller's BOM node.
 */
function pinTargetOf(
  artifacts: DesignArtifacts,
  tempId: string,
):
  | { name: string; pinMap: Array<PinAssignment>; wiring?: WiringDesign }
  | undefined {
  const board = boardOf(artifacts, tempId)
  if (board) return { name: board.name, pinMap: board.pinMap }
  const wiring = artifacts.electronics?.wirings?.find(
    (w) => w.controllerTempId === tempId,
  )
  return wiring
    ? { name: wiring.name, pinMap: wiring.pinMap, wiring }
    : undefined
}

function unitOf(
  artifacts: DesignArtifacts,
  tempId: string,
): FirmwareUnit | undefined {
  return artifacts.firmware?.units.find((u) => u.softwareTempId === tempId)
}

function listed(ids: Iterable<string>, limit = 60): string {
  const all = [...ids]
  if (all.length === 0) return '(none)'
  return (
    all.slice(0, limit).join(', ') +
    (all.length > limit ? `, … (${all.length - limit} more)` : '')
  )
}

function frameIds(node: BomNodeDraft): Array<string> {
  return (node.cadGeneration?.interfaceFrames ?? []).map((f) => f.id)
}

function zodMessage(error: z.ZodError): string {
  return error.issues
    .slice(0, 6)
    .map((issue) => `${issue.path.join('.') || 'spec'}: ${issue.message}`)
    .join('; ')
}

/** Every tempId a moving-part or ignore-pair reference may use. */
function placeableIds(placements: Array<WorldPlacement>): Set<string> {
  const ids = new Set<string>()
  for (const p of placements) {
    ids.add(p.tempId)
    for (const ancestor of p.ancestorTempIds) ids.add(ancestor)
  }
  return ids
}

export type SpecValidation =
  | {
      ok: true
      spec: Record<string, unknown>
      /** The BOM nodes the check exercises: what a change must touch to make it stale. */
      nodeTempIds: Array<string>
    }
  | { ok: false; error: string }

/**
 * Hold a spec to its schema and to the design: every tempId and interface id
 * it names must exist. The error says which ids are valid, so the model that
 * proposed the spec can correct it rather than guess again.
 *
 * `extraNodeTempIds` is for the kinds whose spec names no node — a
 * calculation or a SPICE deck — where the proposer says what it is about.
 */
export function validateCheckSpec(
  kind: SimulationCheckKind,
  rawSpec: unknown,
  artifacts: DesignArtifacts,
  extraNodeTempIds: Array<string> = [],
): SpecValidation {
  const parsed = CHECK_SPEC_SCHEMAS[kind].safeParse(rawSpec)
  if (!parsed.success) return { ok: false, error: zodMessage(parsed.error) }
  const root = artifacts.bom?.rootAssembly
  if (!root) return { ok: false, error: 'the design has no BOM' }

  const fail = (error: string): SpecValidation => ({ ok: false, error })
  const pass = (nodeTempIds: Array<string>): SpecValidation => ({
    ok: true,
    spec: parsed.data,
    nodeTempIds: [...new Set(nodeTempIds)],
  })

  for (const tempId of extraNodeTempIds) {
    if (!findBomNode(root, tempId)) {
      return fail(`nodeTempIds: "${tempId}" is not a BOM node.`)
    }
  }

  switch (kind) {
    case 'mass_properties': {
      const spec = parsed.data as MassPropertiesSpec
      const { placements } = flattenWorldPlacements(root)
      if (placements.length === 0) {
        return fail('no part of the design has geometry to weigh')
      }
      const placed = new Set(placements.map((p) => p.tempId))
      for (const entry of spec.partMasses) {
        if (!placed.has(entry.tempId)) {
          return fail(
            `partMasses: "${entry.tempId}" is not a part with geometry. Parts with geometry: ${listed(placed)}.`,
          )
        }
      }
      return pass([root.tempId, ...placed])
    }

    case 'motion_interference': {
      const spec = parsed.data as MotionInterferenceSpec
      const { placements } = flattenWorldPlacements(root)
      const valid = placeableIds(placements)
      const referenced = [
        ...spec.movingTempIds,
        ...(spec.ignorePairs ?? []).flatMap((pair) => [pair.a, pair.b]),
      ]
      for (const tempId of referenced) {
        if (!valid.has(tempId)) {
          return fail(
            `"${tempId}" is not a placed part or an assembly containing one. Valid ids: ${listed(valid)}.`,
          )
        }
      }
      const moving = new Set(spec.movingTempIds)
      const isMoving = (p: WorldPlacement) =>
        moving.has(p.tempId) || p.ancestorTempIds.some((a) => moving.has(a))
      if (placements.every(isMoving) || !placements.some(isMoving)) {
        return fail(
          'a motion check needs at least one moving part and one that stays still',
        )
      }
      const at = spec.joint.at
      if (at.tempId !== undefined && at.interfaceId !== undefined) {
        const node = findBomNode(root, at.tempId)
        if (!node || !placements.some((p) => p.tempId === at.tempId)) {
          return fail(
            `joint.at.tempId "${at.tempId}" is not a placed part. Placed parts: ${listed(new Set(placements.map((p) => p.tempId)))}.`,
          )
        }
        if (!partInterfaceFrame(node, at.interfaceId)) {
          return fail(
            `"${node.name}" has no interface frame "${at.interfaceId}". Its frames: ${listed(frameIds(node))}. Use one of them, or give origin and axis in world coordinates.`,
          )
        }
      } else if (at.axis && !unitVector(at.axis)) {
        return fail('joint.at.axis must not be the zero vector')
      }
      return pass([root.tempId, ...placements.map((p) => p.tempId)])
    }

    case 'structural_fea': {
      const spec = parsed.data as StructuralFeaSpec
      const node = findBomNode(root, spec.partTempId)
      if (!node?.cadGeneration?.stepFileKey) {
        const { placements } = flattenWorldPlacements(root)
        return fail(
          `partTempId "${spec.partTempId}" is not a part with geometry. Parts with geometry: ${listed(new Set(placements.map((p) => p.tempId)))}.`,
        )
      }
      for (const location of [...spec.fixtures, ...spec.loads]) {
        if (
          location.interfaceId !== undefined &&
          !partInterfaceFrame(node, location.interfaceId)
        ) {
          return fail(
            `"${node.name}" has no interface frame "${location.interfaceId}". Its frames: ${listed(frameIds(node))}. Use one of them, or give a point in the part's own coordinates.`,
          )
        }
      }
      return pass([node.tempId])
    }

    case 'engineering_calculation':
    case 'spice':
      return pass(extraNodeTempIds)

    case 'erc':
    case 'power_budget': {
      const { boardTempId } = parsed.data as { boardTempId: string }
      if (!boardOf(artifacts, boardTempId)) {
        return fail(unknownBoard(artifacts, boardTempId))
      }
      return pass([boardTempId])
    }

    case 'pin_compatibility': {
      const spec = parsed.data as PinCompatibilitySpec
      if (!pinTargetOf(artifacts, spec.boardTempId)) {
        return fail(unknownBoard(artifacts, spec.boardTempId))
      }
      if (!unitOf(artifacts, spec.softwareTempId)) {
        return fail(unknownUnit(artifacts, spec.softwareTempId))
      }
      return pass([spec.boardTempId, spec.softwareTempId])
    }

    case 'firmware_build':
    case 'firmware_unit_tests':
    case 'firmware_static_analysis':
    case 'firmware_emulation': {
      const { softwareTempId } = parsed.data as { softwareTempId: string }
      const unit = unitOf(artifacts, softwareTempId)
      if (!unit) return fail(unknownUnit(artifacts, softwareTempId))
      if (
        kind === 'firmware_emulation' &&
        !EMULATED_BOARDS.has(unit.platformBoard)
      ) {
        return fail(
          `"${unit.name}" targets ${unit.platformBoard}, which the emulator does not support. Only AVR boards can be emulated: ${listed(EMULATED_BOARDS)}.`,
        )
      }
      return pass([softwareTempId])
    }
  }
}

function unknownBoard(artifacts: DesignArtifacts, tempId: string): string {
  return `"${tempId}" is not a designed board. Boards: ${listed((artifacts.electronics?.boards ?? []).map((b) => b.boardTempId))}.`
}

function unknownUnit(artifacts: DesignArtifacts, tempId: string): string {
  return `"${tempId}" is not a firmware unit. Units: ${listed((artifacts.firmware?.units ?? []).map((u) => u.softwareTempId))}.`
}

// ============================================================================
// Outcomes
// ============================================================================

export type CheckMeasurement = NonNullable<
  SimulationCheck['measurements']
>[number]

export interface CheckOutcome {
  status: 'passed' | 'failed' | 'error'
  measurements: Array<CheckMeasurement>
  /** One line a person can read: what was found. */
  summary: string
  /** Why it could not run, or the detail behind a failure. */
  detail?: string
  reportFileId?: string
}

/**
 * Whether a script or deck ran far enough to judge: every assertion has a
 * number. The workers report a failed assertion through `errorMessage` too,
 * and a calculation that ran and missed its limit is a finding about the
 * design — not a check that could not be run.
 */
function assertionsEvaluated(
  assertions: Array<{ value?: number | null }>,
): boolean {
  return (
    assertions.length > 0 &&
    assertions.every((a) => typeof a.value === 'number')
  )
}

function errorOutcome(summary: string, detail?: string): CheckOutcome {
  return { status: 'error', measurements: [], summary, detail }
}

/** A measured value held to an optional minimum and maximum. */
function measure(
  name: string,
  value: number,
  limits: { min?: number; max?: number; unit?: string } = {},
): CheckMeasurement {
  const pass =
    (limits.min === undefined || value >= limits.min) &&
    (limits.max === undefined || value <= limits.max)
  return {
    name,
    value,
    ...(limits.unit ? { unit: limits.unit } : {}),
    ...(limits.min !== undefined ? { min: limits.min } : {}),
    ...(limits.max !== undefined ? { max: limits.max } : {}),
    pass,
  }
}

function verdict(
  measurements: Array<CheckMeasurement>,
  summary: (passed: boolean) => string,
  extra: Pick<CheckOutcome, 'detail' | 'reportFileId'> = {},
): CheckOutcome {
  const passed = measurements.every((m) => m.pass)
  return {
    status: passed ? 'passed' : 'failed',
    measurements,
    summary: summary(passed),
    ...extra,
  }
}

const round = (value: number, digits = 2) => {
  const k = 10 ** digits
  return Math.round(value * k) / k
}

function failing(measurements: Array<CheckMeasurement>): string {
  return measurements
    .filter((m) => !m.pass)
    .map((m) => {
      const limit =
        m.min !== undefined && m.value < m.min
          ? `minimum ${m.min}`
          : `maximum ${m.max}`
      return `${m.name} ${round(m.value, 3)}${m.unit ? ` ${m.unit}` : ''} against a ${limit}`
    })
    .join('; ')
}

// ============================================================================
// Spec → worker payload (pure)
// ============================================================================

export type Built<T> = { ok: true; payload: T } | { ok: false; error: string }

function placementIssues(issues: Array<string>): string {
  return `The assembly's placements cannot be trusted: ${issues.join(' ')}`
}

export function buildMassPayload(
  spec: MassPropertiesSpec,
  artifacts: DesignArtifacts,
): Built<SimMassPayload> {
  const root = artifacts.bom?.rootAssembly
  if (!root) return { ok: false, error: 'The design has no BOM.' }
  const { placements, issues } = flattenWorldPlacements(root)
  if (issues.length > 0) return { ok: false, error: placementIssues(issues) }
  if (placements.length === 0) {
    return { ok: false, error: 'No part of the design has geometry.' }
  }
  if (placements.length > 200) {
    return {
      ok: false,
      error: `The design has ${placements.length} placed parts; the mass analysis takes at most 200.`,
    }
  }
  const given = new Map(spec.partMasses.map((entry) => [entry.tempId, entry]))
  return {
    ok: true,
    payload: {
      parts: placements.map((p) => {
        const entry = given.get(p.tempId)
        const massKg = entry?.massKg
        const densityKgM3 = entry?.densityKgM3 ?? densityForMaterial(p.material)
        return {
          tempId: p.instanceId,
          name: p.name,
          stepFileId: p.stepFileKey,
          transform: p.transform,
          ...(massKg !== undefined ? { massKg } : {}),
          ...(massKg === undefined && densityKgM3 !== undefined
            ? { densityKgM3 }
            : {}),
        }
      }),
    },
  }
}

export function buildMotionPayload(
  spec: MotionInterferenceSpec,
  artifacts: DesignArtifacts,
): Built<SimMotionPayload> {
  const root = artifacts.bom?.rootAssembly
  if (!root) return { ok: false, error: 'The design has no BOM.' }
  const { placements, issues } = flattenWorldPlacements(root)
  if (issues.length > 0) return { ok: false, error: placementIssues(issues) }
  if (placements.length < 2) {
    return {
      ok: false,
      error: 'A motion check needs at least two placed parts.',
    }
  }
  if (placements.length > 60) {
    return {
      ok: false,
      error: `The design has ${placements.length} placed parts; the motion analysis takes at most 60.`,
    }
  }

  // The joint, in world coordinates. From an interface frame when the spec
  // names one — so it follows the part when the part is regenerated or moved.
  const at = spec.joint.at
  let origin: Vec
  let axis: Vec
  if (at.tempId !== undefined && at.interfaceId !== undefined) {
    const instances = placements.filter((p) => p.tempId === at.tempId)
    const placement = instances[(at.instance ?? 1) - 1] ?? instances[0]
    if (!placement) {
      return {
        ok: false,
        error: `The joint's part "${at.tempId}" is no longer placed in the assembly.`,
      }
    }
    const frame = worldInterfaceFrame(root, placement, at.interfaceId)
    const direction = frame ? unitVector(frame.axis) : null
    if (!frame || !direction) {
      return {
        ok: false,
        error: `"${placement.name}" no longer declares interface frame "${at.interfaceId}", so the joint axis cannot be located.`,
      }
    }
    origin = frame.origin
    axis = direction
  } else if (at.origin && at.axis) {
    origin = at.origin
    axis = at.axis
  } else {
    return { ok: false, error: 'The joint has no location.' }
  }

  const moving = new Set(spec.movingTempIds)
  const matches = (p: WorldPlacement, id: string) =>
    p.tempId === id || p.ancestorTempIds.includes(id)
  const isMoving = (p: WorldPlacement) =>
    moving.has(p.tempId) || p.ancestorTempIds.some((a) => moving.has(a))

  // A pair named by part or assembly covers every instance under each name.
  const ignorePairs: Array<[string, string]> = []
  for (const pair of spec.ignorePairs ?? []) {
    for (const a of placements.filter((p) => matches(p, pair.a))) {
      for (const b of placements.filter((p) => matches(p, pair.b))) {
        if (a.instanceId !== b.instanceId) {
          ignorePairs.push([a.instanceId, b.instanceId])
        }
      }
    }
  }

  return {
    ok: true,
    payload: {
      parts: placements.map((p) => ({
        tempId: p.instanceId,
        name: p.name,
        stepFileId: p.stepFileKey,
        transform: p.transform,
        moving: isMoving(p),
      })),
      joint: {
        type: spec.joint.type,
        origin,
        axis,
        min: spec.joint.min,
        max: spec.joint.max,
        steps: spec.joint.steps,
      },
      ...(ignorePairs.length > 0 ? { ignorePairs } : {}),
    },
  }
}

export function buildFeaPayload(
  spec: StructuralFeaSpec,
  artifacts: DesignArtifacts,
  ids: { sessionId: string; userId: string },
): Built<SimFeaPayload> {
  const root = artifacts.bom?.rootAssembly
  const node = root ? findBomNode(root, spec.partTempId) : undefined
  const stepFileId = node?.cadGeneration?.stepFileKey
  if (!node || !stepFileId) {
    return {
      ok: false,
      error: `Part "${spec.partTempId}" has no geometry to analyse.`,
    }
  }

  // Fixtures and loads are in the part's own coordinates, which is also the
  // frame its STEP is in — so an interface resolves to its frame's origin
  // with no transform at all.
  const resolve = (location: {
    interfaceId?: string
    point?: Vec
  }): Vec | string => {
    if (location.point) return location.point
    const frame = location.interfaceId
      ? partInterfaceFrame(node, location.interfaceId)
      : null
    return frame
      ? frame.origin
      : `"${node.name}" no longer declares interface frame "${location.interfaceId}".`
  }

  const fixtures: SimFeaPayload['fixtures'] = []
  for (const fixture of spec.fixtures) {
    const point = resolve(fixture)
    if (typeof point === 'string') return { ok: false, error: point }
    fixtures.push({
      point,
      ...(fixture.radiusMm !== undefined ? { radiusMm: fixture.radiusMm } : {}),
    })
  }
  const loads: SimFeaPayload['loads'] = []
  for (const load of spec.loads) {
    const point = resolve(load)
    if (typeof point === 'string') return { ok: false, error: point }
    loads.push({
      point,
      force: load.forceN,
      ...(load.radiusMm !== undefined ? { radiusMm: load.radiusMm } : {}),
    })
  }

  return {
    ok: true,
    payload: {
      sessionId: ids.sessionId,
      nodeTempId: node.tempId,
      userId: ids.userId,
      // The report is the evidence behind a requirement's verdict; keep it.
      persist: true,
      stepFileId,
      material: spec.material,
      fixtures,
      loads,
      ...(spec.gravity !== undefined ? { gravity: spec.gravity } : {}),
    },
  }
}

// ============================================================================
// Checks computed here, with no worker
// ============================================================================

/**
 * Each rail's peak load, plus the margin, against what its source can
 * deliver. The board agent already refuses a rail loaded beyond its source;
 * this holds it to the margin a requirement asks for.
 */
export function evaluatePowerBudget(
  spec: PowerBudgetSpec,
  artifacts: DesignArtifacts,
): CheckOutcome {
  const board = boardOf(artifacts, spec.boardTempId)
  if (!board) {
    return errorOutcome(`Board "${spec.boardTempId}" has not been designed.`)
  }
  if (board.rails.length === 0) {
    return errorOutcome(
      `"${board.name}" declares no supply rails, so there is no budget to check.`,
    )
  }
  const factor = 1 + spec.marginPercent / 100
  const measurements = board.rails.map((rail) => {
    const peak = rail.loads.reduce((sum, load) => sum + load.peakMa, 0)
    return measure(
      `${rail.net} peak load with ${spec.marginPercent}% margin`,
      round(peak * factor),
      { max: rail.maxCurrentMa, unit: 'mA' },
    )
  })
  return verdict(measurements, (passed) =>
    passed
      ? `Every rail of "${board.name}" carries its peak load with ${spec.marginPercent}% to spare.`
      : `"${board.name}" is over budget: ${failing(measurements)}.`,
  )
}

/** ATmega328P boards: what each Arduino pin can do. Other targets are not tabulated. */
const AVR_ADC_PINS = /^(A[0-7]|1[4-9]|2[01])$/i
const AVR_PWM_PINS = /^(3|5|6|9|10|11|D3|D5|D6|D9|D10|D11)$/i

/**
 * Whether the firmware and the board agree about the pins.
 *
 * Checked: every signal of the pin map is used by the firmware and no pin
 * function is called with a literal number (`checkPinUsage`); the firmware's
 * generated pin header is the one the board's current pin map produces — a
 * board revised after the firmware was built leaves a stale header behind,
 * which compiles and drives the wrong pin; no two signals share a framework
 * pin; and, on ATmega328P targets only, that `adc` and `pwm` signals sit on
 * pins that have those functions.
 *
 * Not checked, because it cannot be done reliably from source text: that
 * each pin is *used* in its declared mode (an `adc` signal read with
 * `analogRead`), pin capabilities on ESP32 and RP2040, and electrical
 * levels. Those remain for review and bench test.
 */
export function evaluatePinCompatibility(
  spec: PinCompatibilitySpec,
  artifacts: DesignArtifacts,
): CheckOutcome {
  const board = pinTargetOf(artifacts, spec.boardTempId)
  const unit = unitOf(artifacts, spec.softwareTempId)
  if (!board) {
    return errorOutcome(`Board "${spec.boardTempId}" has not been designed.`)
  }
  if (!unit) {
    return errorOutcome(
      `Firmware "${spec.softwareTempId}" has not been written.`,
    )
  }
  if (board.pinMap.length === 0) {
    return errorOutcome(
      `"${board.name}" has no pin map, so there is nothing to hold the firmware to.`,
    )
  }

  const issues = checkPinUsage(unit.files, board.pinMap)

  const header = unit.files.find((f) => f.path === PIN_HEADER_PATH)
  if (!header) {
    issues.push(
      `The firmware carries no generated pin header (${PIN_HEADER_PATH}).`,
    )
  } else if (header.content !== pinHeader(board.pinMap)) {
    issues.push(
      'The firmware was built against an earlier pin map: its pin header differs from the one the board now generates.',
    )
  }

  // A bought controller's wiring is held to its pinout again here, so a
  // wiring changed after it was accepted cannot pass on its old verdict.
  if (board.wiring) {
    issues.push(
      ...checkWiring({
        controllerRef: board.wiring.controllerRef,
        logicVoltage: board.wiring.logicVoltage,
        modules: board.wiring.modules,
        nets: board.wiring.nets,
        pinMap: board.wiring.pinMap,
        anyPinPeripherals: board.wiring.anyPinPeripherals,
      }),
    )
  }

  const byFrameworkPin = new Map<string, string>()
  for (const pin of board.pinMap) {
    const key = `${pin.mcuRef}:${pin.frameworkPin.toLowerCase()}`
    const other = byFrameworkPin.get(key)
    if (other && other !== pin.signal) {
      issues.push(
        `Signals "${other}" and "${pin.signal}" are both on framework pin ${pin.frameworkPin}.`,
      )
    }
    byFrameworkPin.set(key, pin.signal)
  }

  if (EMULATED_BOARDS.has(unit.platformBoard)) {
    for (const pin of board.pinMap) {
      if (pin.function === 'adc' && !AVR_ADC_PINS.test(pin.frameworkPin)) {
        issues.push(
          `Signal "${pin.signal}" is an ADC input on pin ${pin.frameworkPin}, which has no ADC channel on ${unit.platformBoard} (A0–A7 do).`,
        )
      }
      if (pin.function === 'pwm' && !AVR_PWM_PINS.test(pin.frameworkPin)) {
        issues.push(
          `Signal "${pin.signal}" is a PWM output on pin ${pin.frameworkPin}, which has no timer output on ${unit.platformBoard} (3, 5, 6, 9, 10 and 11 do).`,
        )
      }
    }
  }

  const measurements = [measure('pin issues', issues.length, { max: 0 })]
  return verdict(
    measurements,
    (passed) =>
      passed
        ? `"${unit.name}" uses every signal of "${board.name}" through its pin map (${board.pinMap.length} signals).`
        : `${issues.length} disagreement${issues.length === 1 ? '' : 's'} between "${unit.name}" and the pin map of "${board.name}".`,
    issues.length > 0 ? { detail: issues.join('\n') } : {},
  )
}

// ============================================================================
// Worker results → outcomes (pure)
// ============================================================================

export function massOutcome(
  spec: MassPropertiesSpec,
  result: SimMassResult,
): CheckOutcome {
  const unweighed = result.parts.filter((p) => p.massKg === undefined)
  if (unweighed.length > 0) {
    return errorOutcome(
      `${unweighed.length} part${unweighed.length === 1 ? ' has' : 's have'} neither a mass nor a known density, so the total cannot be established.`,
      `No mass for: ${unweighed.map((p) => `${p.name} (${p.tempId})`).join(', ')}. Give each a massKg or densityKgM3 in the check's partMasses.`,
    )
  }
  const { limits } = spec
  const measurements = [
    measure('total mass', round(result.totalMassKg, 4), {
      max: limits.maxMassKg,
      unit: 'kg',
    }),
  ]
  const wantsTip =
    limits.minTipMarginMm !== undefined || limits.minTipAngleDeg !== undefined
  if (result.tipOver) {
    measurements.push(
      measure('tip-over margin', round(result.tipOver.marginMm), {
        min: limits.minTipMarginMm,
        unit: 'mm',
      }),
      measure('tip-over angle', round(result.tipOver.tipAngleDeg), {
        min: limits.minTipAngleDeg,
        unit: 'deg',
      }),
    )
  } else if (wantsTip) {
    return errorOutcome(
      'Stability could not be assessed.',
      result.issues.join('\n') || 'The analysis returned no tip-over result.',
    )
  }
  return verdict(
    measurements,
    (passed) =>
      passed
        ? `Total mass ${round(result.totalMassKg, 3)} kg over ${result.parts.length} parts${result.tipOver ? `; tips at ${round(result.tipOver.tipAngleDeg, 1)}°` : ''}.`
        : `Mass properties out of limits: ${failing(measurements)}.`,
    result.issues.length > 0 ? { detail: result.issues.join('\n') } : {},
  )
}

export function motionOutcome(
  spec: MotionInterferenceSpec,
  result: SimMotionResult,
): CheckOutcome {
  const unchecked = result.issues ?? []
  if (unchecked.length > 0) {
    return errorOutcome(
      'Part of the motion range could not be checked.',
      unchecked.join('\n'),
    )
  }
  let worst = 0
  let worstAt: { value: number; aName: string; bName: string } | null = null
  const pairs = new Map<string, { volume: number; value: number }>()
  for (const step of result.steps) {
    for (const hit of step.interferences) {
      if (hit.volumeMm3 > worst) {
        worst = hit.volumeMm3
        worstAt = { value: step.value, aName: hit.aName, bName: hit.bName }
      }
      const key = `"${hit.aName}" and "${hit.bName}"`
      const seen = pairs.get(key)
      if (!seen || hit.volumeMm3 > seen.volume) {
        pairs.set(key, { volume: hit.volumeMm3, value: step.value })
      }
    }
  }
  const unitName = spec.joint.type === 'revolute' ? 'deg' : 'mm'
  // Every colliding pair with where it is worst: the first collision alone
  // hides whether the overlap grows or shrinks along the travel, which is
  // what tells a real clash from a joint swept the wrong way.
  const collisionDetail =
    pairs.size > 0
      ? [...pairs.entries()]
          .sort((a, b) => b[1].volume - a[1].volume)
          .slice(0, 8)
          .map(
            ([pair, at]) =>
              `${pair}: up to ${round(at.volume)} mm³, worst at ${round(at.value)} ${unitName}`,
          )
          .join('\n')
      : undefined
  const clear = result.clearRange
  const measurements = [
    // Contact below 1 mm³ is the worker's own threshold for a collision.
    measure('worst interference', round(worst), { max: 1, unit: 'mm³' }),
    measure('clear travel, upper', clear ? clear.max : 0, {
      min: spec.joint.max,
      unit: unitName,
    }),
    measure('clear travel, lower', clear ? clear.min : 0, {
      max: spec.joint.min,
      unit: unitName,
    }),
  ]
  if (!result.ok && measurements.every((m) => m.pass)) {
    // The worker saw a collision the range figures do not show.
    measurements[0] = { ...measurements[0], pass: false } as CheckMeasurement
  }
  const hit = result.firstCollision
  return verdict(
    measurements,
    (passed) =>
      passed
        ? `No interference across ${spec.joint.min} to ${spec.joint.max} ${unitName} (${result.steps.length} positions).`
        : hit
          ? `"${hit.aName}" collides with "${hit.bName}" at ${round(hit.value)} ${unitName} (${round(hit.volumeMm3)} mm³ overlap)${worstAt && worst > hit.volumeMm3 * 1.5 ? `, growing to ${round(worst)} mm³ at ${round(worstAt.value)} ${unitName}` : ''}; clear travel is ${clear ? `${round(clear.min)} to ${round(clear.max)}` : 'nil'} ${unitName}.`
          : `Interference within the range: ${failing(measurements)}.`,
    collisionDetail ? { detail: collisionDetail } : {},
  )
}

export function feaOutcome(
  spec: StructuralFeaSpec,
  result: SimFeaResult,
): CheckOutcome {
  if (result.meshable === false) {
    // Not "could not run": the part as modelled is not a solid a mesher — or
    // a slicer — can fill, and that is the part's fault. Reported as a
    // failure so the correction loop sends it back to be remodelled.
    const at = result.meshDefectAt
    return {
      status: 'failed',
      measurements: [measure('meshable solid', 0, { min: 1 })],
      summary: `The part's geometry is defective${at ? ` near (${round(at.x)}, ${round(at.y)}, ${round(at.z)}) mm` : ''}: it cannot be meshed, so its strength cannot be analysed.`,
      detail: result.issues.join('\n'),
    }
  }
  if (
    result.safetyFactor === undefined ||
    result.maxDisplacementMm === undefined
  ) {
    return errorOutcome(
      'The structural analysis did not reach a solution.',
      result.issues.join('\n') || 'The solver returned no result.',
    )
  }
  const measurements = [
    measure('safety factor', round(result.safetyFactor, 3), {
      min: spec.limits.minSafetyFactor,
    }),
    measure('max displacement', round(result.maxDisplacementMm, 4), {
      max: spec.limits.maxDisplacementMm,
      unit: 'mm',
    }),
  ]
  if (result.maxVonMisesMPa !== undefined) {
    measurements.push(
      measure('peak von Mises stress', round(result.maxVonMisesMPa), {
        unit: 'MPa',
      }),
    )
  }
  const at = result.maxVonMisesAt
  return verdict(
    measurements,
    (passed) =>
      passed
        ? `Safety factor ${round(result.safetyFactor ?? 0)} on ${spec.material.name}, ${round(result.maxDisplacementMm ?? 0, 3)} mm peak deflection.`
        : `Structure out of limits: ${failing(measurements)}${at ? `; peak stress at (${round(at.x, 1)}, ${round(at.y, 1)}, ${round(at.z, 1)}) in the part's coordinates` : ''}.`,
    {
      reportFileId: result.files?.report,
      ...(result.issues.length > 0 ? { detail: result.issues.join('\n') } : {}),
    },
  )
}

/** Assertions as the script and SPICE workers report them, as measurements. */
function assertionOutcome(
  assertions: Array<{
    label: string
    value?: number
    min?: number
    max?: number
  }>,
  what: string,
): CheckOutcome {
  const unresolved = assertions.filter((a) => a.value === undefined)
  if (unresolved.length > 0) {
    return errorOutcome(
      `The ${what} produced no value for ${unresolved.map((a) => a.label).join(', ')}.`,
    )
  }
  const measurements = assertions.map((a) =>
    measure(a.label, a.value ?? 0, { min: a.min, max: a.max }),
  )
  return verdict(measurements, (passed) =>
    passed
      ? `All ${measurements.length} assertion${measurements.length === 1 ? '' : 's'} of the ${what} hold.`
      : `The ${what} is out of limits: ${failing(measurements)}.`,
  )
}

// ============================================================================
// Running a check
// ============================================================================

/** `runWorkerJob`, or a stand-in for it. */
export type RunJob = <TResult>(
  options: RunWorkerJobOptions<TResult>,
) => Promise<TResult>

export interface CheckContext {
  sessionId: string
  userId: string
  artifacts: DesignArtifacts
  signal?: AbortSignal
  /** Defaults to the real `runWorkerJob`; tests pass a fake. */
  runJob?: RunJob
}

const SIM_SERVICE = 'Simulation worker'
const FIRMWARE_SERVICE = 'Firmware worker'
const KICAD_SERVICE = 'KiCad worker'

/**
 * Run one check against the design as it stands and say what it found.
 *
 * Rejects only as `runWorkerJob` does — the worker could not be reached, or
 * the caller aborted — and the stage turns that into an `error` result. A
 * design input that has gone missing since planning is an `error` outcome
 * returned from here, with the reason.
 */
export async function executeCheck(
  check: Pick<SimulationCheck, 'kind' | 'spec'>,
  context: CheckContext,
): Promise<CheckOutcome> {
  const run: RunJob = context.runJob ?? runWorkerJob
  const { artifacts, sessionId, userId, signal } = context
  const parsed = CHECK_SPEC_SCHEMAS[check.kind].safeParse(check.spec)
  if (!parsed.success) {
    return errorOutcome(
      'The check is not specified correctly.',
      zodMessage(parsed.error),
    )
  }
  const job = { userId, signal }

  switch (check.kind) {
    case 'mass_properties': {
      const spec = parsed.data as MassPropertiesSpec
      const built = buildMassPayload(spec, artifacts)
      if (!built.ok) return errorOutcome(built.error)
      const result = await run({
        ...job,
        type: 'sim.mass',
        payload: built.payload,
        resultSchema: simMassResultSchema,
        service: SIM_SERVICE,
        maxWaitMs: 180_000,
      })
      return massOutcome(spec, result)
    }

    case 'motion_interference': {
      const spec = parsed.data as MotionInterferenceSpec
      const built = buildMotionPayload(spec, artifacts)
      if (!built.ok) return errorOutcome(built.error)
      const result = await run({
        ...job,
        type: 'sim.motion',
        payload: built.payload,
        resultSchema: simMotionResultSchema,
        service: SIM_SERVICE,
        maxWaitMs: 600_000,
      })
      return motionOutcome(spec, result)
    }

    case 'structural_fea': {
      const spec = parsed.data as StructuralFeaSpec
      const built = buildFeaPayload(spec, artifacts, { sessionId, userId })
      if (!built.ok) return errorOutcome(built.error)
      const result = await run({
        ...job,
        type: 'sim.fea',
        payload: built.payload,
        resultSchema: simFeaResultSchema,
        service: SIM_SERVICE,
        maxWaitMs: 900_000,
      })
      return feaOutcome(spec, result)
    }

    case 'engineering_calculation': {
      const spec = parsed.data as z.infer<
        typeof engineeringCalculationSpecSchema
      >
      const result = await run({
        ...job,
        type: 'sim.script',
        payload: { script: spec.script, assertions: spec.assertions },
        resultSchema: simScriptResultSchema,
        service: SIM_SERVICE,
        maxWaitMs: 90_000,
      })
      if (result.errorMessage && !assertionsEvaluated(result.assertions)) {
        // A script that does not run says nothing about the design.
        return errorOutcome(
          'The calculation script did not run.',
          [result.errorMessage, result.traceback].filter(Boolean).join('\n'),
        )
      }
      return assertionOutcome(
        result.assertions.map((a) => ({ ...a, label: a.name })),
        'calculation',
      )
    }

    case 'erc': {
      const { boardTempId } = parsed.data as z.infer<typeof ercSpecSchema>
      const board = boardOf(artifacts, boardTempId)
      if (!board) {
        return errorOutcome(`Board "${boardTempId}" has not been designed.`)
      }
      const result = await run({
        ...job,
        type: 'ecad.circuit.render',
        payload: {
          sessionId,
          nodeTempId: boardTempId,
          userId,
          persist: false,
          circuit: board.circuit,
        },
        resultSchema: ecadCircuitRenderResultSchema,
        service: KICAD_SERVICE,
        maxWaitMs: 180_000,
      })
      const errors = result.erc.errors.length
      // `ok` is also false for a circuit KiCad could not render at all.
      const problems = result.ok ? errors : Math.max(errors, 1)
      const measurements = [measure('ERC errors', problems, { max: 0 })]
      return verdict(
        measurements,
        (passed) =>
          passed
            ? `"${board.name}" passes the electrical rules check (${result.erc.warnings.length} warning${result.erc.warnings.length === 1 ? '' : 's'}).`
            : `"${board.name}" has ${errors} ERC error${errors === 1 ? '' : 's'}${result.issues[0] ? `: ${result.issues[0]}` : ''}.`,
        result.issues.length > 0
          ? { detail: result.issues.slice(0, 40).join('\n') }
          : {},
      )
    }

    case 'power_budget':
      return evaluatePowerBudget(parsed.data as PowerBudgetSpec, artifacts)

    case 'pin_compatibility':
      return evaluatePinCompatibility(
        parsed.data as PinCompatibilitySpec,
        artifacts,
      )

    case 'spice': {
      const spec = parsed.data as z.infer<typeof spiceSpecSchema>
      const result = await run({
        ...job,
        type: 'sim.spice',
        payload: spec,
        resultSchema: simSpiceResultSchema,
        service: SIM_SERVICE,
        maxWaitMs: 150_000,
      })
      if (result.errorMessage && !assertionsEvaluated(result.assertions)) {
        return errorOutcome(
          'The SPICE deck did not run.',
          `${result.errorMessage}\n${result.logTail}`.trim(),
        )
      }
      return assertionOutcome(
        result.assertions.map((a) => ({ ...a, label: a.measure })),
        'circuit simulation',
      )
    }

    case 'firmware_build':
    case 'firmware_unit_tests':
    case 'firmware_static_analysis': {
      const { softwareTempId } = parsed.data as z.infer<
        typeof firmwareUnitSpecSchema
      >
      const unit = unitOf(artifacts, softwareTempId)
      if (!unit) {
        return errorOutcome(
          `Firmware "${softwareTempId}" has not been written.`,
        )
      }
      const step: FirmwareBuildStep =
        check.kind === 'firmware_build'
          ? 'build'
          : check.kind === 'firmware_unit_tests'
            ? 'unit_test'
            : 'static_analysis'
      const result = await run({
        ...job,
        type: 'firmware.build',
        payload: {
          sessionId,
          nodeTempId: softwareTempId,
          userId,
          persist: false,
          project: firmwareProject(unit),
          steps: [step],
        },
        resultSchema: firmwareBuildResultSchema,
        service: FIRMWARE_SERVICE,
        maxWaitMs: 600_000,
      })
      if (result.projectErrors && result.projectErrors.length > 0) {
        return errorOutcome(
          `The firmware project for "${unit.name}" could not be built at all.`,
          result.projectErrors.map(diagnostic).join('\n'),
        )
      }

      if (step === 'build') {
        const report = result.build
        if (!report) return errorOutcome('The worker returned no build report.')
        const measurements = [
          measure('compile errors', report.errors.length, { max: 0 }),
        ]
        if (report.ok) {
          measurements.push(
            measure('flash used', report.flashPercent, { max: 100, unit: '%' }),
            measure('RAM used', report.ramPercent, { max: 100, unit: '%' }),
          )
        } else if (report.errors.length === 0) {
          measurements[0] = {
            ...measurements[0],
            value: 1,
            pass: false,
          } as CheckMeasurement
        }
        return verdict(
          measurements,
          (passed) =>
            passed
              ? `"${unit.name}" builds for ${unit.platformBoard}: flash ${report.flashPercent}%, RAM ${report.ramPercent}%.`
              : `"${unit.name}" does not build for ${unit.platformBoard}: ${report.errors[0] ? diagnostic(report.errors[0]) : failing(measurements)}.`,
          report.errors.length > 0
            ? { detail: report.errors.slice(0, 30).map(diagnostic).join('\n') }
            : {},
        )
      }

      if (step === 'unit_test') {
        const report = result.unitTests
        if (!report) return errorOutcome('The worker returned no test report.')
        if (report.passed + report.failed === 0 && !report.errors?.length) {
          return errorOutcome(
            `"${unit.name}" has no unit tests that ran.`,
            [
              ...(report.notes ?? []),
              ...(report.skippedSuites ?? []).map(
                (s) => `${s.suite}: ${s.reason}`,
              ),
            ].join('\n') || undefined,
          )
        }
        const broken = report.errors?.length ?? 0
        const measurements = [
          measure('failing tests', report.failed, { max: 0 }),
          measure('tests that do not compile', broken, { max: 0 }),
          measure('passing tests', report.passed),
        ]
        const failures = report.cases.filter((c) => c.status === 'failed')
        return verdict(
          measurements,
          (passed) =>
            passed
              ? `All ${report.passed} unit test${report.passed === 1 ? '' : 's'} of "${unit.name}" pass.`
              : `${report.failed} of ${report.passed + report.failed} unit tests of "${unit.name}" fail${failures[0] ? `: ${failures[0].name}${failures[0].message ? ` — ${failures[0].message}` : ''}` : ''}.`,
          failures.length > 0 || broken > 0
            ? {
                detail: [
                  ...failures.map((c) => `${c.name}: ${c.message ?? 'failed'}`),
                  ...(report.errors ?? []).map(diagnostic),
                ]
                  .slice(0, 40)
                  .join('\n'),
              }
            : {},
        )
      }

      const report = result.staticAnalysis
      if (!report) {
        return errorOutcome('The worker returned no static-analysis report.')
      }
      const errors = report.findings.filter((f) => f.severity === 'error')
      const measurements = [
        measure('static-analysis errors', errors.length, { max: 0 }),
        measure('other findings', report.findings.length - errors.length),
      ]
      return verdict(
        measurements,
        (passed) =>
          passed
            ? `Static analysis of "${unit.name}" finds no errors (${report.findings.length - errors.length} lesser finding${report.findings.length - errors.length === 1 ? '' : 's'}).`
            : `Static analysis of "${unit.name}" finds ${errors.length} error${errors.length === 1 ? '' : 's'}: ${errors[0]?.file}:${errors[0]?.line} ${errors[0]?.message}.`,
        errors.length > 0
          ? {
              detail: errors
                .slice(0, 30)
                .map((f) => `${f.file}:${f.line}: ${f.id}: ${f.message}`)
                .join('\n'),
            }
          : {},
      )
    }

    case 'firmware_emulation': {
      const spec = parsed.data as z.infer<typeof firmwareEmulationSpecSchema>
      const unit = unitOf(artifacts, spec.softwareTempId)
      if (!unit) {
        return errorOutcome(
          `Firmware "${spec.softwareTempId}" has not been written.`,
        )
      }
      const result = await run({
        ...job,
        type: 'firmware.emulate',
        payload: {
          sessionId,
          nodeTempId: spec.softwareTempId,
          userId,
          project: firmwareProject(unit),
          durationMs: spec.durationMs,
          stimuli: spec.stimuli ?? [],
          expectations: spec.expectations,
          persist: true,
        },
        resultSchema: firmwareEmulateResultSchema,
        service: FIRMWARE_SERVICE,
        maxWaitMs: 420_000,
      })
      // No emulator for this target: nothing was established either way.
      if (!result.supported) {
        return errorOutcome(
          `"${unit.name}" could not be emulated.`,
          result.reason ??
            `The firmware worker has no emulator for ${unit.platformBoard}.`,
        )
      }
      if (result.buildErrors && result.buildErrors.length > 0) {
        const measurements = [
          measure('compile errors', result.buildErrors.length, { max: 0 }),
        ]
        return verdict(
          measurements,
          () =>
            `"${unit.name}" did not build for emulation: ${result.buildErrors?.[0] ? diagnostic(result.buildErrors[0]) : ''}.`,
          {
            detail: result.buildErrors.slice(0, 30).map(diagnostic).join('\n'),
          },
        )
      }
      if (result.expectations.length === 0) {
        // The scenario itself was unusable (an unknown pin, say).
        return errorOutcome(
          'The emulation scenario could not be run.',
          result.reason,
        )
      }
      // An expectation the emulator could not observe is neither met nor
      // unmet, and must not send the firmware back to be "fixed".
      const unseen = result.expectations.filter((e) => e.unobservable)
      const unmet = result.expectations.filter(
        (e) => !e.pass && !e.unobservable,
      )
      const observed = result.expectations.length - unseen.length
      if (observed === 0) {
        return errorOutcome(
          'Nothing the scenario expected could be observed in the emulator.',
          unseen
            .map((e) => `#${e.index + 1} ${e.kind}: ${e.detail}`)
            .join('\n'),
        )
      }
      const measurements = [
        measure('unmet expectations', unmet.length, { max: 0 }),
      ]
      if (!result.ok && unmet.length === 0) {
        // Crashed or halted with every expectation nominally met.
        measurements.push({
          name: 'ran to completion',
          value: 0,
          min: 1,
          pass: false,
        })
      }
      return verdict(
        measurements,
        (passed) =>
          passed
            ? `"${unit.name}" met ${unseen.length > 0 ? `the ${observed} observable` : `all ${observed}`} expectation${observed === 1 ? '' : 's'} over ${result.simulatedMs ?? spec.durationMs} ms in ${result.emulator ?? 'the emulator'}${unseen.length > 0 ? `; ${unseen.length} on a hardware-PWM pin could not be observed` : ''}.`
            : `"${unit.name}" in emulation: ${unmet[0]?.detail ?? result.reason ?? 'the run did not complete'}.`,
        {
          reportFileId: result.files?.simulationReport,
          detail:
            [
              result.reason,
              ...unmet.map((e) => `#${e.index + 1} ${e.kind}: ${e.detail}`),
              ...unseen.map(
                (e) =>
                  `#${e.index + 1} ${e.kind} (not observable): ${e.detail}`,
              ),
              result.uartLog
                ? `UART:\n${result.uartLog.slice(-1500)}`
                : undefined,
            ]
              .filter(Boolean)
              .join('\n') || undefined,
        },
      )
    }
  }
}

function firmwareProject(unit: FirmwareUnit) {
  return {
    board: unit.platformBoard,
    framework: 'arduino' as const,
    files: unit.files,
    libDeps: unit.libDeps ?? [],
  }
}

function diagnostic(d: { file: string; line: number; message: string }) {
  return `${d.file}:${d.line}: ${d.message}`
}
