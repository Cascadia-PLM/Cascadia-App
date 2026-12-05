// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Cascadia PLM LLC

/**
 * Collaborative Design Engine - Core Type Definitions
 *
 * Defines the data model for the human-in-the-loop design workflow:
 * description -> requirements -> BOM structure -> materialization
 */

// ============================================================================
// Session Types
// ============================================================================

// ============================================================================
// Zod Schemas for API Validation
// ============================================================================

import { z } from 'zod'
import type { VariantArtifacts } from './variant'
import type {
  ElectronicsArtifacts,
  FirmwareArtifacts,
  IterationArtifacts,
  SimulationArtifacts,
  WorkInstructionArtifacts,
} from './multidomain-types'

export type DesignSessionStatus = 'active' | 'paused' | 'completed' | 'failed'

export type DesignSessionStage =
  | 'idle'
  | 'toolset_establishment'
  | 'toolset_review'
  | 'requirements_drafting'
  | 'requirements_review'
  | 'bom_drafting'
  | 'bom_review'
  | 'electronics_drafting'
  | 'electronics_review'
  | 'cad_generation'
  | 'cad_review'
  | 'assembly_composition'
  | 'assembly_review'
  | 'firmware_drafting'
  | 'firmware_review'
  | 'simulation'
  | 'simulation_review'
  | 'work_instructions_drafting'
  | 'work_instructions_review'
  | 'materialization'
  | 'complete'
  | 'error'

/**
 * Canonical forward order of session stages. 'error' sits at the end so a
 * failed session can still be reopened to any real stage.
 *
 * Materialization is the last real stage: it is the commit, made after the
 * user has seen the geometry, and nothing before it creates a PLM item. A
 * session does not necessarily visit every stage in this list — see
 * `nextStageAfter` in `stage-flow.ts` for which ones it enters.
 *
 * Sessions created while materialization still came straight after the BOM
 * carry a `materializationResult` from before their CAD stages. They are
 * recognised by that, not by their position here, and keep working.
 */
export const DESIGN_SESSION_STAGE_ORDER: Array<DesignSessionStage> = [
  'idle',
  'toolset_establishment',
  'toolset_review',
  'requirements_drafting',
  'requirements_review',
  'bom_drafting',
  'bom_review',
  'electronics_drafting',
  'electronics_review',
  'cad_generation',
  'cad_review',
  'assembly_composition',
  'assembly_review',
  'firmware_drafting',
  'firmware_review',
  'simulation',
  'simulation_review',
  'work_instructions_drafting',
  'work_instructions_review',
  'materialization',
  'complete',
  'error',
]

export function stageIndex(stage: DesignSessionStage): number {
  return DESIGN_SESSION_STAGE_ORDER.indexOf(stage)
}

/**
 * Review gates that can be reopened after being confirmed. Any of them, from
 * any later stage, until the session is materialized — after that the session
 * has created PLM items and the way to explore an alternative is a fork.
 */
export type ReopenableStage =
  'toolset_review' | 'requirements_review' | 'bom_review'

export const REOPENABLE_STAGES: Array<ReopenableStage> = [
  'toolset_review',
  'requirements_review',
  'bom_review',
]

// ============================================================================
// Clarification & User Message Types
// ============================================================================

export interface ClarificationEntry {
  questionId: string
  question: string
  options?: Array<string>
  multiSelect?: boolean
  answer: string
  answeredAt: string // ISO timestamp
  stage: DesignSessionStage
}

export interface UserMessage {
  id: string
  text: string
  createdAt: string // ISO timestamp
  stage: DesignSessionStage
}

/**
 * A comment attached to a specific artifact item (requirement or BOM node).
 * Unresolved comments are injected into stage prompts and regeneration
 * feedback so the AI addresses them on the next run. Stored as a flat list
 * so comments survive node removal/tombstoning.
 */
export interface ItemComment {
  id: string
  targetType: 'requirement' | 'bom_node'
  targetTempId: string
  text: string
  createdAt: string // ISO timestamp
  stage: DesignSessionStage
  resolved?: boolean
}

// ============================================================================
// Manufacturing Toolset Types
// ============================================================================

export type ManufacturingScope =
  'in_house_only' | 'in_house_preferred' | 'unconstrained'

export interface SessionTool {
  id: string
  toolItemId?: string
  toolItemNumber?: string
  adhocTool?: {
    name: string
    toolType: string
    toolSubtype: string
    capabilities: Record<string, unknown>
  }
  name: string
  toolType: string
  toolSubtype: string
  capabilities: Record<string, unknown>
  source: 'prompt_detected' | 'user_selected' | 'user_freeform'
}

export interface DesignSessionToolset {
  scope: ManufacturingScope
  tools: Array<SessionTool>
}

// ============================================================================
// Manufacturing Constraints (BOM node-level)
// ============================================================================

export interface ManufacturingConstraints {
  process: string // matches toolSubtype: 'fdm_printer', 'laser_cutter', etc.
  toolReference: string // SessionTool.id
  fdm?: {
    buildVolume: [number, number, number]
    nozzleDiameter: number
    layerHeight: number
    material: string
    needsSupports: boolean
    segmentation?: {
      needed: boolean
      maxSegmentSize: [number, number, number]
      jointType:
        'dovetail' | 'pin_slot' | 'bolt_through' | 'tongue_groove' | 'glue_face'
      overlapLength?: number
      alignmentFeatures?: boolean
    }
  }
  laserCut?: {
    bedSize: [number, number]
    material: string
    thickness: number
    requiresNesting: boolean
  }
  cnc?: {
    workVolume: [number, number, number]
    material: string
    minToolDiameter: number
    axes: number
  }
  manualCut?: {
    toolReference: string
    maxCutWidth?: number
    maxCutDepth?: number
    cutTypes: Array<string>
  }
  outsourced?: boolean
  outsourceNotes?: string
}

// ============================================================================
// Stage Events (discriminated union for streaming)
// ============================================================================

export type StageEvent =
  | { type: 'stage_change'; stage: DesignSessionStage }
  | { type: 'artifact_update'; artifacts: Partial<DesignArtifacts> }
  | { type: 'llm_text'; text: string }
  | { type: 'tool_call'; toolName: string; args: Record<string, unknown> }
  | {
      type: 'tool_result'
      toolName: string
      result: Record<string, unknown>
    }
  | {
      type: 'clarification_needed'
      questionId: string
      question: string
      options?: Array<string>
      multiSelect?: boolean
    }
  | { type: 'stage_complete'; stage: DesignSessionStage; summary: string }
  | { type: 'error'; message: string }
  | { type: 'paused'; reason: string }
  | { type: 'user_message'; id: string; text: string }
  /**
   * What the stage is doing right now, when nothing else would say so. A
   * model turn that writes a dozen large tool calls streams no text and
   * completes no call for minutes; this is the only sign of life in that
   * time. Transient: shown in place of the generic "Processing…" line, never
   * recorded in `llmHistory`, and superseded by the next event of any kind.
   */
  | { type: 'progress'; text: string }

// ============================================================================
// Per-item Review State
// ============================================================================

/**
 * Review state of an AI-proposed artifact item.
 * - 'proposed': awaiting review (AI output not yet looked at)
 * - 'accepted': explicitly approved by the user
 * - 'edited': the user changed it (implicit approval of their own edit)
 * - 'rejected': explicitly declined; kept (requirements) or tombstoned (BOM)
 */
export type ReviewStatus = 'proposed' | 'accepted' | 'rejected' | 'edited'

/**
 * Effective review status for items that predate review tracking:
 * user-authored items are implicitly accepted, AI items start proposed.
 */
export function effectiveReviewStatus(item: {
  reviewStatus?: ReviewStatus
  source?: 'ai' | 'user'
}): ReviewStatus {
  if (item.reviewStatus) return item.reviewStatus
  return item.source === 'user' ? 'accepted' : 'proposed'
}

/** Requirements that should flow downstream (BOM prompt, coverage, materialization). */
export function activeRequirements(
  requirements: Array<RequirementDraft>,
): Array<RequirementDraft> {
  return requirements.filter((r) => effectiveReviewStatus(r) !== 'rejected')
}

/** Unresolved comments for a target type (optionally narrowed to one item). */
export function unresolvedComments(
  comments: Array<ItemComment> | undefined,
  targetType: ItemComment['targetType'],
  targetTempId?: string,
): Array<ItemComment> {
  return (comments ?? []).filter(
    (c) =>
      c.targetType === targetType &&
      !c.resolved &&
      (targetTempId === undefined || c.targetTempId === targetTempId),
  )
}

/** Tombstone recording a BOM node the user rejected (the node itself is removed from the tree). */
export interface BomRejectionEntry {
  tempId: string
  name: string
  partType?: string
  parentName?: string
  reason?: string
  rejectedAt: string // ISO timestamp
  stage: DesignSessionStage
}

// ============================================================================
// Requirement Draft
// ============================================================================

export interface RequirementDraft {
  tempId: string
  name: string
  description: string
  requirementType:
    'Functional' | 'Performance' | 'Interface' | 'Constraint' | 'Other'
  priority: 'low' | 'medium' | 'high' | 'critical'
  verificationMethod:
    'Analysis' | 'Inspection' | 'Test' | 'Demonstration' | 'Documentation'
  rationale: string
  confidence: number // 0-1
  source: 'ai' | 'user'
  reviewStatus?: ReviewStatus
  reviewNote?: string
}

// ============================================================================
// Interface Intent Types (CAD generation metadata)
// ============================================================================

export interface InterfaceIntent {
  id: string
  description: string // "4x M4 mounting holes on bottom face"
  mateType:
    | 'coaxial'
    | 'coincident'
    | 'concentric'
    | 'insert'
    | 'parallel_offset'
    | 'tangent'
    | 'fixed_offset'
  geometry: {
    shape: 'circular' | 'rectangular' | 'linear' | 'planar' | 'cylindrical'
    nominalDimensions: Record<string, number> // { diameter: 6, depth: 12 }
    units: 'mm' | 'in'
    count?: number
    patternType?: 'linear' | 'circular' | 'rectangular_grid'
    patternSpacing?: number
  }
  locationHint: string // "bottom face", "left side"
}

export interface InterfaceMapping {
  id: string
  partATempId: string
  interfaceAId: string
  partBTempId: string
  interfaceBId: string
  mateType: InterfaceIntent['mateType']
  positioningIntent: string // LLM's natural-language description
}

export type ShapeTemplate =
  | 'bushing'
  | 'spacer'
  | 'tube'
  | 'plate'
  | 'plate_with_holes'
  | 'block'
  | 'bracket_l'
  | 'bracket_u'
  | 'extrusion_rectangular'
  | 'extrusion_circular'

export interface ParametricPartSpec {
  shapeTemplate: ShapeTemplate
  parameters: Record<string, number>
  units: 'mm' | 'in'
}

// ============================================================================
// Mechanism Template Types
// ============================================================================

export type MechanismType = 'rack_and_pinion'

export interface MechanismPartMapping {
  role: string
  tempId: string
}

export interface MechanismTemplate {
  mechanismType: MechanismType
  parameters: Record<string, number>
  units: 'mm' | 'in'
  partMapping: Array<MechanismPartMapping>
}

export interface CadGenerationStatus {
  status: 'pending' | 'generating' | 'complete' | 'failed'
  generationMethod?: 'parametric' | 'freecad' | 'mechanism' | 'ecad'
  /**
   * The part's STEP. A `design_session_files` id while the session is
   * unmaterialized, which is every session created since materialization
   * became the last stage; a `vault_files` id on a session materialized
   * under the old order. Materialization does not rewrite it: the staged row
   * records the vault file it became (`materializedVaultFileId`).
   */
  stepFileKey?: string
  errorMessage?: string
  promptUsed?: string
  /** The FreeCAD Python script that produced the geometry (`freecad` method). */
  generationScript?: string
  /** Script attempts the AI agent needed (`freecad` method). */
  iterations?: number
  /**
   * Where each interface sits in the part's own coordinates, as the accepted
   * script declared it and the worker validated it. This is what assembly
   * placement is computed from; a part without frames can only be placed by
   * its bounding box.
   */
  interfaceFrames?: Array<{
    id: string
    origin: { x: number; y: number; z: number }
    axis: { x: number; y: number; z: number }
    xAxis?: { x: number; y: number; z: number } | null
    distanceToSurfaceMm?: number | null
  }>
  /** Hole and boss patterns measured on the accepted geometry. */
  cylinders?: Array<{
    diameterMm: number
    axis: { x: number; y: number; z: number }
    count: number
    axisPoints: Array<{ x: number; y: number; z: number }>
  }>
  boundingBox?: {
    minX: number
    minY: number
    minZ: number
    maxX: number
    maxY: number
    maxZ: number
  }
}

export interface AssemblyCompositionStatus {
  /**
   * `code_only`: plan and script kept, no STEP rendered. Only a session
   * materialized under the old order can end up here, when its item or branch
   * could not be resolved; a staged render needs neither.
   */
  status:
    'pending' | 'planning' | 'rendering' | 'complete' | 'code_only' | 'failed'
  assemblyPlan?: string // JSON of AssemblyPlan
  /**
   * A loose group: its members mount to parts outside it, so it is composed
   * by its parent — after the parent's own parts are placed, in the parent's
   * coordinates — and stands in the parent without being moved. Never
   * composed on its own, on this run or a later one.
   */
  deferred?: boolean
  /** The planner's sentence on what the members mount to. */
  deferReason?: string
  /** FreeCAD Python serialization of the plan — see `assembly-script.ts`. */
  assemblyScript?: string
  /**
   * Interface frames this assembly offers its parent, in the assembly's own
   * coordinates: its children's frames that its own mates did not consume.
   */
  exposedFrames?: Array<{
    id: string
    origin: { x: number; y: number; z: number }
    axis: { x: number; y: number; z: number }
    xAxis?: { x: number; y: number; z: number } | null
  }>
  /**
   * What checking the plan against the real geometry found. `checked` is
   * false when no check could run; an empty `findings` with `checked` true
   * means the parts are connected and nothing overlaps.
   */
  verification?: {
    checked: boolean
    revisions: number
    findings: Array<string>
    interferenceVolumeMm3: number
    interferences: Array<{
      aTempId: string
      aName: string
      bTempId: string
      bName: string
      volumeMm3: number
      fractionOfSmaller: number
    }>
  }
  /** The composed STEP — a session file id or a vault file id, as `stepFileKey` is. */
  assemblyStepFileKey?: string
  errorMessage?: string
  /** Composed-assembly bounds from the render job — parent planning context */
  boundingBox?: {
    minX: number
    minY: number
    minZ: number
    maxX: number
    maxY: number
    maxZ: number
  }
}

// ============================================================================
// BOM Draft Types
// ============================================================================

export interface BomNodeDraft {
  tempId: string
  name: string
  existingItemId?: string
  existingItemNumber?: string
  isNew: boolean
  quantity: number
  findNumber?: number
  children: Array<BomNodeDraft>
  requirementTempIds: Array<string>
  partType?: 'Manufacture' | 'Purchase' | 'Software' | 'Phantom'
  material?: string
  rationale: string
  confidence: number // 0-1
  reviewStatus?: ReviewStatus
  reviewNote?: string
  // CAD generation metadata
  parametricSpec?: ParametricPartSpec
  interfaces?: Array<InterfaceIntent>
  interfaceMappings?: Array<InterfaceMapping>
  cadGeneration?: CadGenerationStatus
  assemblyComposition?: AssemblyCompositionStatus
  // Component catalog metadata
  catalogComponentId?: string
  requiresManualSourcing?: boolean
  selectedStockSize?: string // label from stockSizes for raw_stock entries
  // Manufacturing data (Layer 2)
  assignedToolId?: string // SessionTool.id from toolset
  manufacturingConstraints?: ManufacturingConstraints
  cadGenerationHint?: string // Detailed geometry description for CAD generation
  /** Bumped each time the BOM agent revises the part in place. */
  definitionRevision?: number
  // Mechanism template (Layer 3)
  mechanismTemplate?: MechanismTemplate
}

export interface ProposedPart {
  tempId: string
  name: string
  description: string
  partType: 'Manufacture' | 'Purchase' | 'Software' | 'Phantom'
  material?: string
  estimatedCost?: number
  rationale: string
  satisfiesRequirements: Array<string> // requirement tempIds
  parametricSpec?: ParametricPartSpec
  // Component catalog metadata
  catalogComponentId?: string
  requiresManualSourcing?: boolean
  selectedStockSize?: string
  // Manufacturing data (Layer 2)
  assignedToolId?: string
  manufacturingConstraints?: ManufacturingConstraints
  cadGenerationHint?: string
  // Mechanism template (Layer 3)
  mechanismTemplate?: MechanismTemplate
}

export interface ValidationIssue {
  severity: 'error' | 'warning' | 'info'
  message: string
  path?: string // e.g., "rootAssembly.children[2].quantity"
}

export interface BomDraft {
  rootAssembly: BomNodeDraft
  proposedParts: Array<ProposedPart>
  requirementsCoverage: Record<string, Array<string>> // requirementTempId -> part tempIds
  uncoveredRequirements: Array<string> // requirement tempIds with no linked parts
  validationIssues: Array<ValidationIssue>
}

// ============================================================================
// Design Artifacts (persisted as JSONB)
// ============================================================================

export interface CadGenerationState {
  status:
    'not_started' | 'generating_parts' | 'assembling' | 'complete' | 'failed'
  partsTotal: number
  partsCompleted: number
  partsFailed: number
  assembliesTotal: number
  assembliesCompleted: number
  assembliesFailed: number
  startedAt?: string
  completedAt?: string
}

export interface DesignArtifacts {
  description: string
  toolset?: DesignSessionToolset
  requirements: Array<RequirementDraft>
  bom: BomDraft | null
  /** Tombstones of BOM nodes the user rejected — fed back into BOM prompts. */
  bomRejections?: Array<BomRejectionEntry>
  /** Per-item feedback threads — unresolved comments feed the next AI run. */
  itemComments?: Array<ItemComment>
  clarifications: Array<ClarificationEntry>
  userMessages: Array<UserMessage>
  pendingClarificationId?: string
  pendingClarification?: {
    id: string
    question: string
    options?: Array<string>
    multiSelect?: boolean
    /** Where the question came from (stage + optionally the BOM node it's about) */
    context?: {
      stage: DesignSessionStage
      nodeTempId?: string
      nodeName?: string
    }
  }
  materializationResult?: MaterializationResult
  cadGenerationState?: CadGenerationState
  electronics?: ElectronicsArtifacts
  firmware?: FirmwareArtifacts
  simulation?: SimulationArtifacts
  iteration?: IterationArtifacts
  workInstructions?: WorkInstructionArtifacts
  /** Set on a session derived from a finished design — see `variant.ts`. */
  variant?: VariantArtifacts
}

// ============================================================================
// Materialization Types
// ============================================================================

/**
 * How materialization will write the session's artifacts into the PLM database.
 *
 * - 'create_design': the session has no target design — a new design is created
 *   in the session's program, and all items land on its main branch.
 * - 'add_to_design': the target design exists and is pre-release (no released
 *   items) — items are added directly to its main branch.
 * - 'eco_required': the target design has released items, so changes must go
 *   through an ECO branch. Materialization creates the ECO, adds the new items
 *   to its branch, and they are released with revision letters when the ECO is
 *   approved and merged.
 */
export type MaterializationMode =
  'create_design' | 'add_to_design' | 'eco_required'

/**
 * The materialization contract: exactly what executing materialization will do.
 * Both the preview shown to the user and the execution derive from this plan,
 * so the stated behavior cannot drift from the actual behavior.
 */
export interface MaterializationPlan {
  mode: MaterializationMode
  /** False when execution would be refused (see blockedReason) */
  supported: boolean
  programId: string
  programName: string | null
  targetDesignId: string | null
  targetDesignName: string | null
  /** Name the new design will be given (mode 'create_design' only) */
  newDesignName?: string
  /** Name of the ECO that will be created (mode 'eco_required' only) */
  ecoName?: string
  /** Lifecycle state every created item starts in */
  initialState: 'Draft'
  /**
   * Branch the items are created on. 'main' for the create/add modes; for
   * 'eco_required' the items land on a new ECO branch (whose name isn't known
   * until the ECO is created) but reach 'main' when the ECO merges.
   */
  targetBranch: 'main'
  /** Human-readable reason when supported is false */
  blockedReason?: string
}

export interface MaterializationPreview {
  plan: MaterializationPlan
  newPartsCount: number
  reusedPartsCount: number
  newRequirementsCount: number
  bomRelationshipsCount: number
  /** Work instructions the session drafted that will become items. */
  newWorkInstructionsCount?: number
  items: Array<{
    tempId: string
    name: string
    itemType: string
    isNew: boolean
    existingItemNumber?: string
  }>
}

/**
 * The step journal a running materialization writes as it goes (DE-3).
 *
 * Materialization creates a design, an ECO, dozens of items and edges
 * through service doors that own their own transactions — it cannot be one
 * atomic transaction without threading tx through the whole versioning
 * facade (and a partially threaded transaction LOOKS atomic under the
 * single-connection test harness while not being atomic in production; see
 * the warning in core's db/index.ts). So instead of pretending, execute()
 * journals each completed step and resumes from the journal after a crash:
 * re-running skips what already exists instead of duplicating it.
 */
export interface MaterializationJournal {
  status: 'running' | 'failed'
  /** ISO timestamp of the run that owns (or last owned) this journal. */
  startedAt: string
  designId?: string
  designName?: string | null
  ecoId?: string
  ecoNumber?: string
  /** autoStartWorkflow succeeded — never re-run it on resume. */
  ecoWorkflowStarted?: boolean
  ecoBranchId?: string | null
  /** tempId → what its item creation produced. */
  items: Record<
    string,
    { itemId: string; itemNumber: string; itemType: string; name: string }
  >
  /** 'parentTempId->childTempId' pairs whose BOM edge landed. */
  relationships: Array<string>
}

export interface MaterializationResult {
  // mode/designName/initialState are optional because results persisted by
  // older sessions predate these fields
  mode?: MaterializationMode
  designId: string
  designName?: string | null
  /** Lifecycle state the created items start in */
  initialState?: 'Draft'
  /** The ECO created when materializing into a released design (mode 'eco_required') */
  ecoId?: string
  ecoNumber?: string
  createdItems: Array<{
    tempId: string
    itemId: string
    itemNumber: string
    itemType: string
    name: string
  }>
  /**
   * Parts the design shares with another: each is a usage in this design of
   * an item that already existed elsewhere (a variant's untouched parts).
   * Not created here in the sense `createdItems` means — nothing was
   * designed — so they are listed apart.
   */
  sharedItems?: Array<{
    tempId: string
    itemId: string
    itemNumber: string
    name: string
    /** The item in the other design that this one is a usage of. */
    definitionItemId: string
  }>
  bomRelationshipsCreated: number
  /**
   * Staged session files attached to the created items as vault files. Absent
   * on results from before files were staged, when the workers wrote vault
   * files directly.
   */
  attachedFiles?: number
  /**
   * The drafted work instructions that became items, and any that could not.
   * A failure here does not undo the design: the parts exist and the
   * instruction can be written against them by hand.
   */
  workInstructions?: {
    created: number
    failed: Array<{ name: string; reason: string }>
  }
}

// ============================================================================
// Engine Interface
// ============================================================================

export interface DesignSessionContext {
  userId: string
  programId: string
  designId?: string
  description: string
  aiChatSessionId?: string
}

export interface RequirementEdit {
  action: 'add' | 'update' | 'remove'
  tempId?: string
  data?: Partial<RequirementDraft>
}

/** The review gates a session can confirm. */
export type ConfirmableStage =
  | 'toolset'
  | 'requirements'
  | 'bom'
  | 'electronics'
  | 'cad'
  | 'assembly'
  | 'firmware'
  | 'simulation'
  | 'work_instructions'

export interface DesignEngine {
  createSession: (
    context: DesignSessionContext,
  ) => Promise<{ sessionId: string }>
  runToolsetEstablishmentStage: (
    sessionId: string,
    signal?: AbortSignal,
  ) => AsyncIterable<StageEvent>
  runRequirementsStage: (
    sessionId: string,
    signal?: AbortSignal,
  ) => AsyncIterable<StageEvent>
  runBomStage: (
    sessionId: string,
    signal?: AbortSignal,
  ) => AsyncIterable<StageEvent>
  runCadGenerationStage: (
    sessionId: string,
    signal?: AbortSignal,
  ) => AsyncIterable<StageEvent>
  runAssemblyCompositionStage: (
    sessionId: string,
    signal?: AbortSignal,
  ) => AsyncIterable<StageEvent>
  regeneratePart: (
    sessionId: string,
    tempId: string,
    feedback?: string,
    signal?: AbortSignal,
  ) => AsyncIterable<StageEvent>
  runElectronicsStage: (
    sessionId: string,
    signal?: AbortSignal,
    revise?: { boardTempId: string; feedback: string },
  ) => AsyncIterable<StageEvent>
  runFirmwareStage: (
    sessionId: string,
    signal?: AbortSignal,
    revise?: { softwareTempId: string; feedback: string },
  ) => AsyncIterable<StageEvent>
  runWorkInstructionsStage: (
    sessionId: string,
    signal?: AbortSignal,
    revise?: { instructionId: string; feedback: string },
  ) => AsyncIterable<StageEvent>
  planSimulation: (
    sessionId: string,
    signal?: AbortSignal,
  ) => AsyncIterable<StageEvent>
  runSimulation: (
    sessionId: string,
    signal?: AbortSignal,
  ) => AsyncIterable<StageEvent>
  setSimulationSelection: (
    sessionId: string,
    selection: Record<string, boolean>,
  ) => Promise<void>
  runCorrection: (
    sessionId: string,
    signal?: AbortSignal,
    decisions?: Array<{ changeId: string; approved: boolean; note?: string }>,
  ) => AsyncIterable<StageEvent>
  pause: (sessionId: string) => Promise<void>
  updateDescription: (sessionId: string, description: string) => Promise<void>
  updateRequirements: (
    sessionId: string,
    edits: Array<RequirementEdit>,
  ) => Promise<void>
  confirmStage: (
    sessionId: string,
    stage: ConfirmableStage,
    options?: { force?: boolean },
  ) => Promise<void>
  reopenStage: (
    sessionId: string,
    targetStage: ReopenableStage,
  ) => Promise<void>
  materialize: (sessionId: string) => Promise<MaterializationResult>
}

// ============================================================================
// LLM History Entry (persisted as JSONB)
// ============================================================================

export interface LlmHistoryEntry {
  role: 'system' | 'user' | 'assistant' | 'tool'
  content: string
}

const clarificationEntrySchema = z.object({
  questionId: z.string(),
  question: z.string(),
  options: z.array(z.string()).optional(),
  multiSelect: z.boolean().optional(),
  answer: z.string(),
  answeredAt: z.string(),
  stage: z.string(),
})

const userMessageSchema = z.object({
  id: z.string(),
  text: z.string(),
  createdAt: z.string(),
  stage: z.string(),
})

const requirementDraftSchema = z.object({
  tempId: z.string(),
  name: z.string(),
  description: z.string(),
  requirementType: z.enum([
    'Functional',
    'Performance',
    'Interface',
    'Constraint',
    'Other',
  ]),
  priority: z.enum(['low', 'medium', 'high', 'critical']),
  verificationMethod: z.enum([
    'Analysis',
    'Inspection',
    'Test',
    'Documentation',
    'Demonstration',
  ]),
  rationale: z.string(),
  confidence: z.number().min(0).max(1),
  source: z.enum(['ai', 'user']),
  reviewStatus: z
    .enum(['proposed', 'accepted', 'rejected', 'edited'])
    .optional(),
  reviewNote: z.string().optional(),
})

const bomRejectionEntrySchema = z.object({
  tempId: z.string(),
  name: z.string(),
  partType: z.string().optional(),
  parentName: z.string().optional(),
  reason: z.string().optional(),
  rejectedAt: z.string(),
  stage: z.string(),
})

const itemCommentSchema = z.object({
  id: z.string(),
  targetType: z.enum(['requirement', 'bom_node']),
  targetTempId: z.string(),
  text: z.string(),
  createdAt: z.string(),
  stage: z.string(),
  resolved: z.boolean().optional(),
})

// BOM tree is deeply recursive — validate top-level shape, passthrough nested
const bomNodeDraftSchema: z.ZodType<unknown> = z
  .object({
    tempId: z.string(),
    name: z.string(),
    isNew: z.boolean(),
    quantity: z.number(),
    children: z.lazy(() => z.array(bomNodeDraftSchema)),
    requirementTempIds: z.array(z.string()),
    rationale: z.string(),
    confidence: z.number(),
  })
  .passthrough()

const bomDraftSchema = z
  .object({
    rootAssembly: bomNodeDraftSchema,
    proposedParts: z.array(
      z.object({ tempId: z.string(), name: z.string() }).passthrough(),
    ),
    requirementsCoverage: z.record(z.string(), z.array(z.string())),
    uncoveredRequirements: z.array(z.string()),
    validationIssues: z.array(
      z.object({ severity: z.string(), message: z.string() }).passthrough(),
    ),
  })
  .nullable()

export const designSessionStageSchema = z.enum([
  'idle',
  'toolset_establishment',
  'toolset_review',
  'requirements_drafting',
  'requirements_review',
  'bom_drafting',
  'bom_review',
  'electronics_drafting',
  'electronics_review',
  'cad_generation',
  'cad_review',
  'assembly_composition',
  'assembly_review',
  'firmware_drafting',
  'firmware_review',
  'simulation',
  'simulation_review',
  'work_instructions_drafting',
  'work_instructions_review',
  'materialization',
  'complete',
  'error',
])

/** Validates artifacts for PATCH endpoint — validates structure without over-constraining deeply nested types */
export const designArtifactsPatchSchema = z
  .object({
    description: z.string(),
    toolset: z
      .object({
        scope: z.enum(['in_house_only', 'in_house_preferred', 'unconstrained']),
        tools: z.array(
          z
            .object({
              id: z.string(),
              name: z.string(),
              toolType: z.string(),
              toolSubtype: z.string(),
            })
            .passthrough(),
        ),
      })
      .optional(),
    requirements: z.array(requirementDraftSchema),
    bom: bomDraftSchema,
    bomRejections: z.array(bomRejectionEntrySchema),
    itemComments: z.array(itemCommentSchema),
    clarifications: z.array(clarificationEntrySchema),
    userMessages: z.array(userMessageSchema),
    pendingClarificationId: z.string().optional(),
    pendingClarification: z
      .object({
        id: z.string(),
        question: z.string(),
        options: z.array(z.string()).optional(),
        multiSelect: z.boolean().optional(),
        context: z
          .object({
            stage: z.string(),
            nodeTempId: z.string().optional(),
            nodeName: z.string().optional(),
          })
          .optional(),
      })
      .optional(),
    materializationResult: z
      .object({
        designId: z.string(),
      })
      .passthrough()
      .optional(),
    cadGenerationState: z
      .object({
        status: z.enum([
          'not_started',
          'generating_parts',
          'assembling',
          'complete',
          'failed',
        ]),
      })
      .passthrough()
      .optional(),
  })
  .partial()
