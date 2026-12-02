// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Cascadia PLM LLC

/**
 * Work-instruction content shapes — the JSONB the schema stores for step
 * content and for a traveler line's frozen template snapshot. The schema
 * modules re-export these; they live here so the authoring and execution UI
 * can name them without importing the schema.
 */

/** Frozen copy of a WorkInstruction template taken at instantiation. */
export interface InstructionSnapshot {
  name: string
  description: string | null
  estimatedTime: number | null // minutes
  difficulty: string | null
  safetyNotes: string | null
  requiredTools: string | null
  operations: Array<{
    id: string
    orderIndex: number
    title: string
    description: string | null
    estimatedTime: number | null
  }>
  steps: Array<{
    id: string
    operationId: string | null
    orderIndex: number
    title: string | null
    content: StepContent
  }>
}

/**
 * Step content block types for the simplified block editor
 */
export type StepBlockType =
  'text' | 'image' | 'parametric' | 'dataField' | 'assembly'

/** A point or direction in the frame of the assembly a step builds, in mm. */
export interface AssemblyStepVec3 {
  x: number
  y: number
  z: number
}

/**
 * One physical part shown in an assembly step.
 *
 * A part used four times is four entries with the same `partId` and
 * different `key`s: the step shows instances, not BOM lines.
 */
export interface AssemblyStepPart {
  /** Unique within the block. */
  key: string
  /** The part item whose model is drawn. Resolved to its current model when shown. */
  partId: string
  /** Name at authoring time: what the step calls the part, and the label if the item is gone. */
  name: string
  /**
   * Where the part ends up, in the frame of the assembly being built.
   * Translation in mm; rotation as Euler angles in degrees applied X, then
   * Y, then Z about the fixed axes (R = Rz·Ry·Rx) — the convention the CAD
   * workers and the Design Engine share.
   */
  transform: { translation: AssemblyStepVec3; rotation: AssemblyStepVec3 }
  /**
   * `installed`: already in place when the step starts, drawn as context.
   * `adding`: what this step puts in, drawn travelling into place.
   */
  role: 'installed' | 'adding'
  /**
   * For an `adding` part: the direction it travels as it goes in, a unit
   * vector in the assembly's frame. It starts `distance` mm back along it
   * and ends at `transform`. Absent means it simply appears.
   */
  approach?: AssemblyStepVec3
  /** How far back along `approach` the part starts, in mm. */
  distance?: number
}

/** The 3D view of one assembly step: what is there, and what goes in. */
export interface AssemblyStepView {
  parts: Array<AssemblyStepPart>
}

/**
 * Step content block structure for JSONB storage
 */
export interface StepContentBlock {
  id: string
  type: StepBlockType
  // For text blocks
  content?: string // Rich text HTML content
  // For image blocks
  fileId?: string // Reference to file in vault
  alt?: string
  caption?: string
  // For parametric blocks
  partId?: string // Reference to part
  attributePath?: string // e.g., 'weight', 'material', 'attributes.tensileStrength'
  label?: string // Display label
  unit?: string // Display unit override
  fallbackValue?: string // Shown when part unavailable
  // For dataField blocks
  fieldType?: 'text' | 'numeric' | 'checkbox' | 'passFail'
  fieldLabel?: string
  fieldRequired?: boolean
  fieldValidation?: {
    min?: number
    max?: number
    pattern?: string
  }
  // For assembly blocks (`caption` is shared with image blocks)
  assembly?: AssemblyStepView
}

/**
 * Step content schema stored in JSONB
 */
export interface StepContent {
  blocks: Array<StepContentBlock>
}
