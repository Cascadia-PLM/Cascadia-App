// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Cascadia PLM LLC

/**
 * Collaborative Design Engine
 *
 * AI-powered human-in-the-loop workflow:
 * description -> requirements -> BOM structure -> CAD -> assembly ->
 * materialization
 */

export { CollaborativeDesignEngine, designEngine } from './engine'
export { DesignSessionService } from './session-service'
export { MaterializationService } from './materialize'
export { DesignSessionFileService } from './session-files'
export {
  nextStageAfter,
  registerStageApplicability,
  stageApplies,
} from './stage-flow'

// Re-export all types
export type {
  DesignSessionStatus,
  DesignSessionStage,
  StageEvent,
  RequirementDraft,
  BomNodeDraft,
  ProposedPart,
  BomDraft,
  DesignArtifacts,
  MaterializationPreview,
  MaterializationResult,
  DesignSessionContext,
  RequirementEdit,
  DesignEngine,
  ValidationIssue,
  LlmHistoryEntry,
  ManufacturingScope,
  SessionTool,
  DesignSessionToolset,
  ManufacturingConstraints,
} from './types'
