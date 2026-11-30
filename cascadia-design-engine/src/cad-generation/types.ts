// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Cascadia PLM LLC

/**
 * CAD Generation Types
 *
 * Types for the FreeCAD script generation pipeline, assembly composition,
 * and the overall CAD autogeneration workflow.
 */

import type { ManufacturingConstraints } from '@/design-engine/types'

import type {
  CylinderGroup,
  InterfaceFrame,
} from '@/jobs/definitions/freecad-script/types'

/** How a part's geometry was produced. */
export type CadGenerationMethod = 'parametric' | 'freecad' | 'mechanism'

/**
 * Where a generated file is registered once its bytes are stored.
 *
 * A design session has no items until materialization, its last stage, so it
 * stages files against itself and the BOM node they are for; the part page,
 * and a session materialized under the old order, attach them to an item.
 */
export type GeneratedFileTarget =
  | { itemId: string; branchId?: string }
  | { sessionId: string; nodeTempId: string }

/** The target as the generation jobs' payloads spell it. */
export function fileTargetPayload(target: GeneratedFileTarget): {
  itemId?: string
  branchId?: string
  sessionId?: string
  nodeTempId?: string
} {
  return 'sessionId' in target
    ? { sessionId: target.sessionId, nodeTempId: target.nodeTempId }
    : { itemId: target.itemId, branchId: target.branchId }
}

export interface CadGenerationResult {
  tempId: string
  /** The item the file was attached to; absent when it was staged on a session. */
  itemId?: string
  success: boolean
  generationMethod?: CadGenerationMethod
  vaultFileId?: string
  errorMessage?: string
  boundingBox?: BoundingBox3D
  /** The FreeCAD Python script that produced the geometry (`freecad` method). */
  script?: string
  /** Script attempts the AI agent needed (`freecad` method). */
  iterations?: number
  /** Declared interface positions in part coordinates (`freecad` method). */
  interfaceFrames?: Array<InterfaceFrame>
  /** Hole and boss patterns measured on the geometry (`freecad` method). */
  cylinders?: Array<CylinderGroup>
}

export interface BoundingBox3D {
  minX: number
  minY: number
  minZ: number
  maxX: number
  maxY: number
  maxZ: number
}

export interface Transform3D {
  translation: { x: number; y: number; z: number }
  rotation: { x: number; y: number; z: number } // Euler angles in degrees
}

export interface AssemblyChildPlacement {
  tempId: string
  partName: string
  stepFileKey: string
  transform: Transform3D
  quantity: number
  /**
   * Which instance of the child this is, when it is placed more than once
   * (a part with quantity 4 is four placements). 1-based.
   */
  instance?: number
  /** Suffix for the instance's name in the rendered assembly, e.g. "#2". */
  instanceLabel?: string
  /**
   * How the transform was arrived at: computed from a mate between two
   * interface frames, or stated outright by the planner. Kept so a reviewer
   * can see why a part is where it is.
   */
  source?:
    | { kind: 'fixed' }
    | {
        kind: 'mate'
        interfaceId: string
        toTempId: string
        toInstance: number
        toInterfaceId: string
        facing: 'opposed' | 'aligned'
        twistDeg: number
        gapMm: number
      }
}

/**
 * The planner's output. `placements` is the engine-agnostic source of truth:
 * the render worker consumes it directly, and `generateAssemblyScript`
 * serializes it to a FreeCAD Python script kept on the node as a portable,
 * human-readable record of the composition.
 */
export interface AssemblyPlan {
  assemblyTempId: string
  reasoning: string
  placements: Array<AssemblyChildPlacement>
  /** Problems found turning the planner's answer into placements. */
  resolutionIssues?: Array<string>
  /**
   * Children the planner left out on purpose, with its reason: things listed
   * under the assembly that are not physically part of it (a test coupon, a
   * jig, a spare).
   */
  omitted?: Array<{ tempId: string; partName: string; reason: string }>
}

export interface AssemblyValidation {
  valid: boolean
  issues: Array<{
    severity: 'error' | 'warning'
    message: string
    partTempId?: string
  }>
}

export interface CadPromptContext {
  partName: string
  partDescription: string
  material?: string
  interfaces: Array<{
    /** The interface's id on the BOM node — what the script's `interfaces` declaration is keyed by. */
    id?: string
    description: string
    mateType: string
    geometry: {
      shape: string
      nominalDimensions: Record<string, number>
      units: string
      count?: number
      patternType?: string
      patternSpacing?: number
    }
    locationHint: string
  }>
  parentAssemblyName?: string
  parentAssemblyDescription?: string
  siblingParts?: Array<{
    name: string
    description: string
    boundingBox?: BoundingBox3D
  }>
  overallProductDescription?: string
  additionalFeedback?: string
  manufacturingConstraints?: ManufacturingConstraints
  cadGenerationHint?: string
  /**
   * The part is bought, not made: model a simplified stand-in from its
   * datasheet dimensions, for use in the assembly only.
   */
  isPurchasedReference?: boolean
}
