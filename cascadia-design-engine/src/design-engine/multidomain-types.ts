// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Cascadia PLM LLC

/**
 * Artifacts of the stages beyond mechanical design: electronics, firmware,
 * simulation, and the correction loop that simulation drives.
 *
 * Kept apart from `types.ts` because they are one coherent addition with
 * their own vocabulary, and because every one of them hangs off the BOM by
 * `tempId`: a board is a BOM node, a firmware unit is a BOM node, and a
 * simulation finding names the nodes it is about. Nothing here is a PLM item
 * — a session has no items until materialization, its last stage — and every
 * file id is a `design_session_files` id until then.
 */

// ============================================================================
// Electronics
// ============================================================================

export interface CircuitComponent {
  /** Reference designator, unique on the board: R1, U3, J2. */
  ref: string
  value: string
  /** KiCad symbol library id, e.g. `Device:R`. */
  symbol: string
  /** KiCad footprint library id, e.g. `Resistor_SMD:R_0603_1608Metric`. */
  footprint: string
  description?: string
  /** The BOM node this component is (a purchased part), when it is one. */
  bomTempId?: string
  fields?: Record<string, string>
}

export interface CircuitNet {
  name: string
  connections: Array<{ ref: string; pin: string }>
}

/** What the engine authors; the KiCad worker renders and checks it. */
export interface CircuitDraft {
  name: string
  components: Array<CircuitComponent>
  nets: Array<CircuitNet>
  noConnects?: Array<{ ref: string; pin: string }>
  /** Nets driven from outside the board, so ERC does not call them undriven. */
  powerFlags?: Array<string>
}

export interface BoardSpec {
  widthMm: number
  heightMm: number
  thicknessMm?: number
  cornerRadiusMm?: number
  /** Millimetres from the board's lower-left corner, +Y up. */
  mountingHoles: Array<{ x: number; y: number; diameterMm: number }>
  /** Components whose position matters to the enclosure: connectors, LEDs, switches. */
  placements?: Array<{
    ref: string
    x: number
    y: number
    rotationDeg: number
    side: 'top' | 'bottom'
  }>
}

/** One supply rail and what hangs off it. */
export interface PowerRail {
  net: string
  voltage: number
  /** The regulator or connector that supplies it. */
  sourceRef: string
  /** What the source can deliver. */
  maxCurrentMa: number
  loads: Array<{ ref: string; typicalMa: number; peakMa: number }>
}

/** A signal the firmware drives or reads, tied to the net and MCU pin that carries it. */
export interface PinAssignment {
  /** Name the firmware uses: `LED_STATUS`, `I2C_SDA`. */
  signal: string
  net: string
  mcuRef: string
  /** The MCU pin as the symbol names it. */
  mcuPin: string
  /** The number the firmware framework uses for it (Arduino pin / GPIO number). */
  frameworkPin: string
  function:
    | 'gpio_out'
    | 'gpio_in'
    | 'pwm'
    | 'adc'
    | 'i2c_sda'
    | 'i2c_scl'
    | 'spi'
    | 'uart_tx'
    | 'uart_rx'
    | 'other'
  activeLow?: boolean
  description?: string
}

export interface EcadCheck {
  errors: Array<{ type: string; message: string; items?: Array<string> }>
  warnings: Array<{ type: string; message: string; items?: Array<string> }>
}

export interface BoardDesign {
  /** The BOM node that is this printed circuit board assembly. */
  boardTempId: string
  name: string
  circuit: CircuitDraft
  board: BoardSpec
  rails: Array<PowerRail>
  pinMap: Array<PinAssignment>
  /** The firmware unit (a Software BOM node) that runs on this board's MCU. */
  firmwareTempId?: string
  status: 'drafting' | 'schematic_ok' | 'board_ok' | 'failed'
  issues?: Array<string>
  erc?: EcadCheck
  drc?: EcadCheck & { unconnectedCount: number }
  routing?: {
    attempted: boolean
    completed: boolean
    routedNets: number
    totalNets: number
    note?: string
  }
  /** Bounds of the populated board's STEP, for the mechanical design around it. */
  boundingBox?: {
    minX: number
    minY: number
    minZ: number
    maxX: number
    maxY: number
    maxZ: number
  }
  files?: {
    schematic?: string
    netlist?: string
    schematicPlot?: string
    pcb?: string
    step?: string
    render?: string
  }
  /** Attempts the authoring agent spent, for the review panel. */
  iterations?: number
}

/** One terminal of a wired module, as the wiring plan knows it. */
export interface WiringPin {
  label: string
  kind:
    'io' | 'input' | 'output' | 'power_in' | 'power_out' | 'ground' | 'passive'
  frameworkPin?: string
  capabilities?: Array<string>
  voltage?: number
  note?: string
}

/**
 * A wired part: any bought part with wires on it — the controller, a driver, a
 * joystick, a battery, a resistor. The field holding them is still `modules`,
 * because sessions already stored say so.
 */
export interface WiringModule {
  /** Short name the nets use: U1, DRV_L, JOY. Unique in the wiring. */
  ref: string
  /** The name of its BOM line, when it is one; the planner's name otherwise. */
  name: string
  /** What this one does in the wiring, in the planner's words: "front-left motor". */
  role?: string
  /** The BOM node this module is, when it is one. */
  bomTempId?: string
  pins: Array<WiringPin>
  /**
   * Where `pins` came from: the component catalog, or the planner's own
   * knowledge of the part — which nothing has checked.
   */
  pinoutSource: 'catalog' | 'assumed'
}

export interface WiringNet {
  name: string
  connections: Array<{ ref: string; pin: string }>
  /** Wire gauge, for the nets that carry real current. */
  wireAwg?: number
  note?: string
}

/**
 * How a bought controller board is wired to the modules around it: the
 * counterpart of `BoardDesign` for a design with no custom circuit board.
 * It carries the same pin map, so firmware is written and checked the same
 * way whichever produced it.
 */
export interface WiringDesign {
  /** The BOM node that is the controller board. */
  controllerTempId: string
  name: string
  /** The controller's `ref` among `modules`. */
  controllerRef: string
  /** PlatformIO board id, when the catalog knows the board. */
  platformBoard?: string
  logicVoltage?: number
  /** Whether the controller routes I2C, SPI and UART to any free pin. */
  anyPinPeripherals?: boolean
  modules: Array<WiringModule>
  nets: Array<WiringNet>
  pinMap: Array<PinAssignment>
  /** The firmware unit (a Software BOM node) that runs on this controller. */
  firmwareTempId?: string
  status: 'drafting' | 'wired' | 'failed'
  issues?: Array<string>
  /** Names of the modules whose pinout was assumed rather than looked up. */
  unverified?: Array<string>
  iterations?: number
}

export interface ElectronicsArtifacts {
  boards: Array<BoardDesign>
  /** Bought controllers wired to bought modules; absent in older sessions. */
  wirings?: Array<WiringDesign>
}

// ============================================================================
// Firmware
// ============================================================================

export interface FirmwareUnit {
  /** The Software BOM node this firmware is. */
  softwareTempId: string
  /** The board it runs on. */
  boardTempId?: string
  name: string
  /** PlatformIO board id: `esp32dev`, `pico`, `uno`. */
  platformBoard: string
  files: Array<{ path: string; content: string }>
  libDeps?: Array<string>
  status: 'drafting' | 'built' | 'failed'
  issues?: Array<string>
  build?: {
    ok: boolean
    flashBytes?: number
    flashPercent?: number
    ramBytes?: number
    ramPercent?: number
    warningCount?: number
    errors?: Array<{ file: string; line: number; message: string }>
  }
  unitTests?: {
    ok: boolean
    passed: number
    failed: number
    cases: Array<{ name: string; status: string; message?: string }>
  }
  artifactFiles?: { binary?: string; sourceArchive?: string }
  iterations?: number
}

export interface FirmwareArtifacts {
  units: Array<FirmwareUnit>
}

// ============================================================================
// Simulation
// ============================================================================

export type SimulationDiscipline = 'mechanical' | 'electrical' | 'software'

/** The kinds of check the stage knows how to run. */
export type SimulationCheckKind =
  // mechanical
  | 'mass_properties'
  | 'motion_interference'
  | 'structural_fea'
  | 'engineering_calculation'
  // electrical
  | 'erc'
  | 'power_budget'
  | 'pin_compatibility'
  | 'spice'
  // software
  | 'firmware_build'
  | 'firmware_unit_tests'
  | 'firmware_static_analysis'
  | 'firmware_emulation'

export interface SimulationCheck {
  id: string
  discipline: SimulationDiscipline
  kind: SimulationCheckKind
  title: string
  /** What it establishes and how, for the person choosing whether to run it. */
  description: string
  /** Requirements this check is evidence for. */
  requirementTempIds: Array<string>
  /** BOM nodes (parts, assemblies, boards, firmware) it exercises. */
  nodeTempIds: Array<string>
  /** Ticked by default; the user may untick any check before the run. */
  selected: boolean
  /** Rough run time, so slow checks can be skipped knowingly. */
  estimatedSeconds: number
  /** Kind-specific input: an FEA load case, a SPICE deck, an emulation scenario. */
  spec: Record<string, unknown>
  status: 'planned' | 'running' | 'passed' | 'failed' | 'skipped' | 'error'
  /** The numbers the check produced, with the limits they were held to. */
  measurements?: Array<{
    name: string
    value: number
    unit?: string
    min?: number
    max?: number
    pass: boolean
  }>
  /** One line a person can read: what was found. */
  summary?: string
  /** Why it could not run (`error`) or was not run (`skipped`). */
  detail?: string
  reportFileId?: string
  /** The correction-loop iteration whose design this result is for. */
  iteration?: number
}

export type RequirementVerdict =
  'verified' | 'failed' | 'not_run' | 'not_covered'

export interface SimulationArtifacts {
  checks: Array<SimulationCheck>
  /** Per requirement: what the checks tied to it established. */
  verification: Record<
    string,
    { verdict: RequirementVerdict; checkIds: Array<string> }
  >
  lastRunAt?: string
}

// ============================================================================
// Correction loop
// ============================================================================

/**
 * How far a change reaches. Order matters: the loop prefers the first kind
 * that can fix a finding, and only the first two may be applied without the
 * user's approval.
 */
export type DesignChangeKind =
  'part_geometry' | 'firmware' | 'bom' | 'circuit' | 'requirement'

export interface DesignChange {
  id: string
  kind: DesignChangeKind
  /** The node changed (a part, board, firmware unit, or requirement tempId). */
  targetTempId: string
  targetName: string
  /** The instruction handed to that node's authoring stage. */
  instruction: string
  /** Why: the findings it answers. */
  findingCheckIds: Array<string>
  /** What the proposer expects the change to do to the failing numbers. */
  expectedEffect: string
  /** True for kinds the loop may apply on its own. */
  autoApplicable: boolean
  status: 'proposed' | 'approved' | 'rejected' | 'applied' | 'failed'
  resultNote?: string
}

export interface DesignIteration {
  index: number
  startedAt: string
  /** The checks that failed going into this iteration. */
  failingCheckIds: Array<string>
  changes: Array<DesignChange>
  /** How the loop left this iteration. */
  outcome?:
    'resolved' | 'improved' | 'no_progress' | 'awaiting_approval' | 'stopped'
  note?: string
}

export interface IterationLimits {
  /** Iterate-and-re-verify rounds per session. */
  maxLoops: number
  /** Attempts at any one failing check before it is handed to the user. */
  maxAttemptsPerFinding: number
}

export const DEFAULT_ITERATION_LIMITS: IterationLimits = {
  maxLoops: 3,
  maxAttemptsPerFinding: 2,
}

export interface IterationArtifacts {
  limits: IterationLimits
  iterations: Array<DesignIteration>
  /** Why the loop is not running: finished, out of budget, or waiting on the user. */
  state: 'idle' | 'running' | 'awaiting_approval' | 'resolved' | 'exhausted'
  /** Findings the loop gave up on, with the reason, for the user to decide. */
  openFindings?: Array<{ checkId: string; reason: string }>
  /**
   * Set while an approved BOM or requirement change is being carried out by
   * its stage: each BOM node's definition as it was when the session went
   * back, so the BOM gate can tell what the change touched.
   */
  upstreamBaseline?: Record<string, string>
}

/** Kinds the loop may apply without the user's approval. */
export const AUTO_APPLICABLE_CHANGES: ReadonlySet<DesignChangeKind> = new Set([
  'part_geometry',
  'firmware',
])

// ============================================================================
// Work instructions
// ============================================================================

export interface WorkInstructionVec3 {
  x: number
  y: number
  z: number
}

/**
 * One physical instance placed in the assembly a work instruction builds,
 * in that assembly's own coordinates.
 */
export interface WorkInstructionInstance {
  /** Unique within the instruction: `tempId` or `tempId#n`. */
  key: string
  /** The BOM node it is an instance of. */
  tempId: string
  name: string
  /** Session file holding its geometry, for the insertion-path check. */
  stepFileKey: string
  transform: {
    translation: WorkInstructionVec3
    rotation: WorkInstructionVec3
  }
}

export interface WorkInstructionDraftStep {
  id: string
  /** The phase of the procedure this step belongs to ("Fit the bearings"). */
  operation: string
  title: string
  /** The instruction itself, in plain sentences. */
  text: string
  /** The instances this step puts in, and how each travels into place. */
  adds: Array<{
    instanceKey: string
    /** Unit direction of travel as it goes in, in the assembly's frame. */
    approach: WorkInstructionVec3
    /** How far back along `approach` it starts, in mm. 0: it is set down. */
    distanceMm: number
    /**
     * The part bends or stretches to go on — a belt, an O-ring, a cable, a
     * gasket. A straight sweep of a rigid model says nothing true about it,
     * so its path is not checked and nothing is checked against it.
     */
    flexible?: boolean
  }>
  /** BOM lines with no model that the step uses: fasteners, adhesive, ties. */
  consumes: Array<{ tempId: string; name: string; quantity: number }>
  tools: Array<string>
  /** What the technician records or confirms before moving on. */
  checks: Array<{
    label: string
    kind: 'checkbox' | 'passFail' | 'numeric' | 'text'
    min?: number
    max?: number
    required?: boolean
  }>
  caution?: string
  /**
   * Whether the parts this step adds reach their place without passing
   * through what is already there. `unchecked` says why in `detail`.
   */
  pathCheck?: {
    status: 'clear' | 'collides' | 'unchecked'
    detail?: string
  }
}

export interface WorkInstructionDraft {
  id: string
  /** `assembly`: build an assembly node. `firmware`: load and prove a unit. */
  kind: 'assembly' | 'firmware'
  /** The BOM node the instruction produces: its output part once materialized. */
  outputTempId: string
  name: string
  description: string
  estimatedTimeMin?: number
  difficulty?: 'Easy' | 'Medium' | 'Hard'
  safetyNotes?: string
  requiredTools?: string
  /** Assembly instructions only: everything placed in the assembly. */
  instances: Array<WorkInstructionInstance>
  steps: Array<WorkInstructionDraftStep>
  status: 'drafted' | 'needs_attention' | 'failed'
  /** What is wrong with it, for the review. */
  issues?: Array<string>
  /** Planning passes it took, sequence revisions included. */
  attempts?: number
}

export interface WorkInstructionArtifacts {
  instructions: Array<WorkInstructionDraft>
}
