// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Cascadia PLM LLC

/**
 * Collaborative Design Engine
 *
 * Orchestrates the human-in-the-loop design workflow:
 * description -> requirements -> BOM structure -> CAD -> assembly ->
 * materialization
 *
 * Each stage uses LLM-powered analysis with streaming output,
 * tool calls for searching existing PLM data, and structured
 * artifact generation that the user reviews before proceeding.
 */

import { DesignSessionService } from './session-service'
import { DesignSnapshotService } from './snapshot-service'
import { effectiveReviewStatus, stageIndex } from './types'
import { runToolsetEstablishmentStage } from './stages/toolset-establishment'
import { runRequirementsStage } from './stages/requirements'
import { runBomStage } from './stages/bom'
import { runCadGenerationStage } from './stages/cad-generation'
import { runAssemblyCompositionStage } from './stages/assembly-composition'
import { MaterializationService } from './materialize'
import { nextStageAfter } from './stage-flow'
import { runElectronicsStage } from './stages/electronics'
import { runFirmwareStage } from './stages/firmware'
import { runWorkInstructionsStage } from './stages/work-instructions'
import {
  markChecksStale,
  runSimulationPlanStage,
  runSimulationRunStage,
  setCheckSelection,
} from './stages/simulation'
import { decideProposedChanges, runCorrectionLoop } from './stages/iteration'
import {
  beginUpstreamReentry,
  settleUpstreamReentry,
} from './iteration/upstream'
import { hasStaleAssemblies } from './iteration/apply'
import { reconcileVariant } from './variant'
import type {
  BomNodeDraft,
  ConfirmableStage,
  DesignArtifacts,
  DesignEngine,
  DesignSessionContext,
  DesignSessionStage,
  LlmHistoryEntry,
  MaterializationResult,
  ReopenableStage,
  RequirementEdit,
  StageEvent,
} from './types'
import { NotFoundError, ValidationError } from '@/errors'

/** What a session's artifacts are before any stage has run. */
const EMPTY_ARTIFACTS: DesignArtifacts = {
  description: '',
  requirements: [],
  bom: null,
  clarifications: [],
  userMessages: [],
}

/**
 * Count items still awaiting review for the gate being confirmed.
 * Only the requirements and BOM gates track per-item review state.
 * The BOM root node is skipped — confirming the gate approves the container.
 */
function countUnresolvedItems(
  artifacts: DesignArtifacts,
  stage: ConfirmableStage,
): number {
  if (stage === 'requirements') {
    return artifacts.requirements.filter(
      (r) => effectiveReviewStatus(r) === 'proposed',
    ).length
  }
  if (stage === 'bom' && artifacts.bom) {
    let unresolved = 0
    const walk = (node: BomNodeDraft, isRoot: boolean) => {
      if (!isRoot && effectiveReviewStatus(node) === 'proposed') unresolved++
      for (const child of node.children) walk(child, false)
    }
    walk(artifacts.bom.rootAssembly, true)
    return unresolved
  }
  return 0
}

/**
 * Caps on the serialized size of one captured tool entry in `llmHistory`.
 *
 * A parts or component-catalog search serializes to hundreds of kilobytes,
 * every one of them was captured verbatim, and `saveLlmHistory` rewrites the
 * whole array after every stage run — so a session that re-ran a drafting
 * stage a few times was writing (and re-reading) megabytes of JSONB nobody
 * looks at. Arguments are capped harder than results because they are
 * requests, not payloads.
 *
 * Only the PAYLOAD shrinks. The entry COUNT is load-bearing:
 * `designSessionSnapshots.llmHistoryLength` records a position in this array
 * and `reopenStage` slices by it, so dropping or merging entries would move
 * every confirmed gate's restore point. One event in, one entry out.
 */
const TOOL_RESULT_ENTRY_CAP = 8_192
const TOOL_CALL_ENTRY_CAP = 2_048

/**
 * The longest prefix of `text` that, once the truncation marker is appended
 * and the whole thing JSON-escaped, fits `budget` characters. Escaping only
 * ever expands, so the step-down ratio is always below 1 and the slice
 * strictly shrinks until it fits.
 */
function truncatedPreview(text: string, budget: number): string {
  const build = (chars: number) =>
    `${text.slice(0, chars)}…[truncated ${text.length - chars} bytes]`

  let keep = Math.max(0, budget)
  let preview = build(keep)
  let escaped = JSON.stringify(preview).length
  while (keep > 0 && escaped > budget) {
    keep = Math.floor((keep * budget) / escaped)
    preview = build(keep)
    escaped = JSON.stringify(preview).length
  }
  return preview
}

/**
 * Serialize one tool call or result into a history entry, bounded to `cap`
 * characters.
 *
 * Over the cap the payload is replaced by a marker OBJECT, not by a sliced
 * string: both readers of this column JSON.parse the entry and silently drop
 * whatever fails to parse (`summarizeToolCalls` on the server,
 * `hydrateEventsFromHistory` in the browser), so truncating the envelope
 * itself would delete the entry from the resume summary and from the activity
 * feed — the one thing the entry count invariant above forbids. The payload's
 * top-level scalars come across because that is all the resume summary reads
 * (a search's `total`, a mutation's `acknowledged`); the bulk survives only as
 * a preview, for whoever reads the column.
 */
function toolHistoryEntry(
  toolName: string,
  payloadKey: 'args' | 'result',
  payload: Record<string, unknown>,
  cap: number,
): LlmHistoryEntry {
  const full = JSON.stringify({ toolName, [payloadKey]: payload })
  if (full.length <= cap) return { role: 'tool', content: full }

  const marker: Record<string, unknown> = {}
  for (const [key, value] of Object.entries(payload)) {
    if (typeof value === 'number' || typeof value === 'boolean') {
      marker[key] = value
    }
  }
  marker.truncated = true
  marker.originalBytes = full.length

  // Measure the envelope with an empty preview, then spend what is left on
  // the preview itself. The empty string's two quotes are already counted in
  // the skeleton and come back with the escaped preview, hence the `+ 2`.
  const skeleton = JSON.stringify({
    toolName,
    [payloadKey]: { ...marker, preview: '' },
  })
  const preview = truncatedPreview(full, cap - skeleton.length + 2)

  return {
    role: 'tool',
    content: JSON.stringify({
      toolName,
      [payloadKey]: { ...marker, preview },
    }),
  }
}

export class CollaborativeDesignEngine implements DesignEngine {
  /**
   * Wraps a stage generator to capture LLM history and persist it after the stage completes.
   */
  private async *wrapWithHistoryCapture(
    sessionId: string,
    generator: AsyncIterable<StageEvent>,
  ): AsyncIterable<StageEvent> {
    const session = await DesignSessionService.getById(sessionId)
    const history: Array<LlmHistoryEntry> = session?.llmHistory ?? []
    let currentAssistantText = ''

    try {
      for await (const event of generator) {
        if (event.type === 'llm_text') {
          currentAssistantText += event.text
        } else if (event.type === 'tool_call') {
          // Flush accumulated assistant text before tool call
          if (currentAssistantText) {
            history.push({ role: 'assistant', content: currentAssistantText })
            currentAssistantText = ''
          }
          history.push(
            toolHistoryEntry(
              event.toolName,
              'args',
              event.args,
              TOOL_CALL_ENTRY_CAP,
            ),
          )
        } else if (event.type === 'tool_result') {
          history.push(
            toolHistoryEntry(
              event.toolName,
              'result',
              event.result,
              TOOL_RESULT_ENTRY_CAP,
            ),
          )
        }
        yield event
      }
    } finally {
      // Flush any remaining assistant text
      if (currentAssistantText) {
        history.push({ role: 'assistant', content: currentAssistantText })
      }
      await DesignSessionService.saveLlmHistory(sessionId, history)
    }
  }

  async createSession(
    context: DesignSessionContext,
  ): Promise<{ sessionId: string }> {
    const session = await DesignSessionService.create(context.userId, {
      description: context.description,
      programId: context.programId,
      designId: context.designId,
      aiChatSessionId: context.aiChatSessionId,
    })
    return { sessionId: session.id }
  }

  async *runToolsetEstablishmentStage(
    sessionId: string,
    signal?: AbortSignal,
  ): AsyncIterable<StageEvent> {
    const session = await DesignSessionService.getById(sessionId)
    if (!session) throw new Error(`Session ${sessionId} not found`)

    yield* this.wrapWithHistoryCapture(
      sessionId,
      runToolsetEstablishmentStage(session, signal),
    )
  }

  async *runRequirementsStage(
    sessionId: string,
    signal?: AbortSignal,
  ): AsyncIterable<StageEvent> {
    const session = await DesignSessionService.getById(sessionId)
    if (!session) throw new Error(`Session ${sessionId} not found`)

    yield* this.wrapWithHistoryCapture(
      sessionId,
      runRequirementsStage(session, signal),
    )
  }

  async *runBomStage(
    sessionId: string,
    signal?: AbortSignal,
  ): AsyncIterable<StageEvent> {
    const session = await DesignSessionService.getById(sessionId)
    if (!session) throw new Error(`Session ${sessionId} not found`)

    yield* this.wrapWithHistoryCapture(sessionId, runBomStage(session, signal))
  }

  async *runCadGenerationStage(
    sessionId: string,
    signal?: AbortSignal,
  ): AsyncIterable<StageEvent> {
    const session = await DesignSessionService.getById(sessionId)
    if (!session) throw new Error(`Session ${sessionId} not found`)

    yield* this.wrapWithHistoryCapture(
      sessionId,
      runCadGenerationStage(session, signal),
    )
  }

  async *runAssemblyCompositionStage(
    sessionId: string,
    signal?: AbortSignal,
  ): AsyncIterable<StageEvent> {
    const session = await DesignSessionService.getById(sessionId)
    if (!session) throw new Error(`Session ${sessionId} not found`)

    yield* this.wrapWithHistoryCapture(
      sessionId,
      runAssemblyCompositionStage(session, signal),
    )
  }

  async *regeneratePart(
    sessionId: string,
    tempId: string,
    feedback?: string,
    signal?: AbortSignal,
  ): AsyncIterable<StageEvent> {
    const session = await DesignSessionService.getById(sessionId)
    if (!session) throw new Error(`Session ${sessionId} not found`)

    // Import dynamically to avoid circular dependencies
    const { regeneratePartCad } = await import('./stages/cad-generation')
    yield* this.wrapWithHistoryCapture(
      sessionId,
      regeneratePartCad(session, tempId, feedback, signal),
    )
  }

  async *runElectronicsStage(
    sessionId: string,
    signal?: AbortSignal,
    revise?: { boardTempId: string; feedback: string },
  ): AsyncIterable<StageEvent> {
    const session = await DesignSessionService.getById(sessionId)
    if (!session) throw new Error(`Session ${sessionId} not found`)

    yield* this.wrapWithHistoryCapture(
      sessionId,
      this.staleAfter(
        session,
        runElectronicsStage(session, signal, revise),
        revise?.boardTempId,
      ),
    )
  }

  async *runFirmwareStage(
    sessionId: string,
    signal?: AbortSignal,
    revise?: { softwareTempId: string; feedback: string },
  ): AsyncIterable<StageEvent> {
    const session = await DesignSessionService.getById(sessionId)
    if (!session) throw new Error(`Session ${sessionId} not found`)

    yield* this.wrapWithHistoryCapture(
      sessionId,
      this.staleAfter(
        session,
        runFirmwareStage(session, signal, revise),
        revise?.softwareTempId,
      ),
    )
  }

  async *runWorkInstructionsStage(
    sessionId: string,
    signal?: AbortSignal,
    revise?: { instructionId: string; feedback: string },
  ): AsyncIterable<StageEvent> {
    const session = await DesignSessionService.getById(sessionId)
    if (!session) throw new Error(`Session ${sessionId} not found`)

    yield* this.wrapWithHistoryCapture(
      sessionId,
      runWorkInstructionsStage(session, signal, revise),
    )
  }

  /**
   * After a board or firmware unit is revised by hand, forget the simulation
   * results that described the old one.
   */
  private async *staleAfter(
    session: { id: string; artifacts: DesignArtifacts | null },
    generator: AsyncIterable<StageEvent>,
    revisedTempId: string | undefined,
  ): AsyncIterable<StageEvent> {
    yield* generator
    const simulation = session.artifacts?.simulation
    if (!revisedTempId || !session.artifacts || !simulation) return
    const stale = markChecksStale(simulation, new Set([revisedTempId]))
    if (stale.length === 0) return
    await DesignSessionService.updateArtifacts(session.id, session.artifacts)
    yield { type: 'artifact_update', artifacts: { simulation } }
  }

  async *planSimulation(
    sessionId: string,
    signal?: AbortSignal,
  ): AsyncIterable<StageEvent> {
    const session = await DesignSessionService.getById(sessionId)
    if (!session) throw new Error(`Session ${sessionId} not found`)

    yield* this.wrapWithHistoryCapture(
      sessionId,
      runSimulationPlanStage(session, signal),
    )
  }

  async *runSimulation(
    sessionId: string,
    signal?: AbortSignal,
  ): AsyncIterable<StageEvent> {
    const session = await DesignSessionService.getById(sessionId)
    if (!session) throw new Error(`Session ${sessionId} not found`)

    yield* this.wrapWithHistoryCapture(
      sessionId,
      runSimulationRunStage(session, signal, { repairSpecs: true }),
    )
  }

  async setSimulationSelection(
    sessionId: string,
    selection: Record<string, boolean>,
  ): Promise<void> {
    const session = await DesignSessionService.getById(sessionId)
    if (!session) throw new NotFoundError('DesignSession', sessionId)
    const simulation = session.artifacts?.simulation
    if (!session.artifacts || !simulation) {
      throw new ValidationError('This session has no simulation plan yet')
    }
    setCheckSelection(simulation, selection)
    await DesignSessionService.updateArtifacts(
      sessionId,
      session.artifacts,
      session.artifactsVersion,
    )
  }

  /**
   * Run the correction loop, first recording any decisions the user made on
   * changes awaiting approval. When the loop hands an approved BOM or
   * requirement change back, the session goes to that stage and its drafting
   * run starts here, with the change as guidance; the user confirms the gates
   * from there back down to simulation.
   */
  async *runCorrection(
    sessionId: string,
    signal?: AbortSignal,
    decisions?: Array<{ changeId: string; approved: boolean; note?: string }>,
  ): AsyncIterable<StageEvent> {
    const session = await DesignSessionService.getById(sessionId)
    if (!session) throw new Error(`Session ${sessionId} not found`)
    if (session.artifacts?.materializationResult) {
      throw new ValidationError(
        'This session has been materialized; its design can no longer be corrected here.',
      )
    }

    if (decisions?.length && session.artifacts?.iteration) {
      decideProposedChanges(session.artifacts.iteration, decisions)
      await DesignSessionService.updateArtifacts(sessionId, session.artifacts)
    }

    yield* this.wrapWithHistoryCapture(
      sessionId,
      runCorrectionLoop(session, signal),
    )
    if (signal?.aborted) return

    const current = await DesignSessionService.getById(sessionId)
    if (!current?.artifacts) return
    const stage = beginUpstreamReentry(current.artifacts)
    if (!stage) return
    await DesignSessionService.updateArtifacts(sessionId, current.artifacts)
    await DesignSessionService.updateStage(sessionId, stage)
    yield {
      type: 'artifact_update',
      artifacts: {
        iteration: current.artifacts.iteration,
        simulation: current.artifacts.simulation,
      },
    }
    yield* stage === 'bom_drafting'
      ? this.runBomStage(sessionId, signal)
      : this.runRequirementsStage(sessionId, signal)
  }

  async pause(sessionId: string): Promise<void> {
    await DesignSessionService.updateStatus(sessionId, 'paused')
  }

  async updateDescription(
    sessionId: string,
    description: string,
  ): Promise<void> {
    const session = await DesignSessionService.getById(sessionId)
    if (!session) throw new Error(`Session ${sessionId} not found`)

    const artifacts = session.artifacts ?? {
      description: '',
      requirements: [],
      bom: null,
      clarifications: [],
      userMessages: [],
    }
    artifacts.description = description

    await DesignSessionService.updateArtifacts(
      sessionId,
      artifacts,
      session.artifactsVersion,
    )
  }

  async updateRequirements(
    sessionId: string,
    edits: Array<RequirementEdit>,
  ): Promise<void> {
    const session = await DesignSessionService.getById(sessionId)
    if (!session) throw new Error(`Session ${sessionId} not found`)

    const artifacts = session.artifacts ?? {
      description: '',
      requirements: [],
      bom: null,
      clarifications: [],
      userMessages: [],
    }

    for (const edit of edits) {
      if (edit.action === 'add' && edit.data) {
        artifacts.requirements.push({
          tempId: crypto.randomUUID(),
          name: edit.data.name ?? '',
          description: edit.data.description ?? '',
          requirementType: edit.data.requirementType ?? 'Functional',
          priority: edit.data.priority ?? 'medium',
          verificationMethod: edit.data.verificationMethod ?? 'Analysis',
          rationale: edit.data.rationale ?? '',
          confidence: edit.data.confidence ?? 1,
          source: 'user',
        })
      } else if (edit.action === 'update' && edit.tempId && edit.data) {
        const idx = artifacts.requirements.findIndex(
          (r) => r.tempId === edit.tempId,
        )
        const existingRequirement = artifacts.requirements[idx]
        if (existingRequirement) {
          artifacts.requirements[idx] = {
            ...existingRequirement,
            reviewStatus: 'edited',
            ...edit.data,
          }
        }
      } else if (edit.action === 'remove' && edit.tempId) {
        artifacts.requirements = artifacts.requirements.filter(
          (r) => r.tempId !== edit.tempId,
        )
      }
    }

    await DesignSessionService.updateArtifacts(
      sessionId,
      artifacts,
      session.artifactsVersion,
    )
  }

  async confirmStage(
    sessionId: string,
    stage: ConfirmableStage,
    options?: { force?: boolean },
  ): Promise<void> {
    // Only the gate being closed is named here. Where the session goes next
    // depends on what it contains and on which stages exist — see
    // `nextStageAfter`.
    const reviewStages: Record<typeof stage, DesignSessionStage> = {
      toolset: 'toolset_review',
      requirements: 'requirements_review',
      bom: 'bom_review',
      electronics: 'electronics_review',
      cad: 'cad_review',
      assembly: 'assembly_review',
      firmware: 'firmware_review',
      simulation: 'simulation_review',
      work_instructions: 'work_instructions_review',
    }
    const reviewStage = reviewStages[stage]

    const session = await DesignSessionService.getById(sessionId)

    // Review gate: every AI-proposed item must be resolved (accepted, edited,
    // or rejected) before the gate closes. `force` overrides.
    if (!options?.force && session?.artifacts) {
      const unresolved = countUnresolvedItems(session.artifacts, stage)
      if (unresolved > 0) {
        const noun = stage === 'requirements' ? 'requirement' : 'BOM item'
        throw new ValidationError(
          `${unresolved} ${noun}${unresolved === 1 ? ' is' : 's are'} still unreviewed — accept, edit, or reject each item, or confirm again with force to skip review`,
        )
      }
    }

    // A correction round that was cut off has changed parts whose checks
    // were never re-run and whose assemblies may not have been recomposed.
    // Closing the gate there would materialize a design nobody simulated.
    if (stage === 'simulation' && !options?.force && session?.artifacts) {
      if (session.artifacts.iteration?.state === 'running') {
        throw new ValidationError(
          'A correction round was interrupted before its checks were re-run — continue the correction, or confirm again with force to accept the design as it stands',
        )
      }
      if (hasStaleAssemblies(session.artifacts)) {
        throw new ValidationError(
          'A part was changed and the assemblies above it have not been recomposed — continue the correction, or confirm again with force to materialize without them',
        )
      }
    }

    // Coming back through the BOM gate after an approved correction: drop
    // the geometry, boards and firmware of exactly the nodes it changed, so
    // the stages below regenerate those and skip everything else.
    if (stage === 'bom' && session?.artifacts?.iteration?.upstreamBaseline) {
      settleUpstreamReentry(session.artifacts)
      await DesignSessionService.updateArtifacts(sessionId, session.artifacts)
    }

    // A variant at its BOM gate: the definitions are settled, so this is
    // where the parts the change left alone become the source design's own
    // parts, and the ones it altered lose their geometry.
    if (stage === 'bom' && session?.artifacts?.variant) {
      reconcileVariant(session.artifacts, { dropGeometry: true })
      await DesignSessionService.updateArtifacts(sessionId, session.artifacts)
    }

    // Snapshot the user-approved state at every gate — the diff base for
    // review stages and the restore target for reopenStage.
    if (session?.artifacts) {
      await DesignSnapshotService.create(
        sessionId,
        reviewStage,
        session.artifacts,
        session.llmHistory?.length ?? 0,
      )
    }

    const nextStage = nextStageAfter(
      reviewStage,
      session?.artifacts ?? EMPTY_ARTIFACTS,
    )
    await DesignSessionService.updateStage(sessionId, nextStage)
    if (nextStage === 'complete') {
      await DesignSessionService.updateStatus(sessionId, 'completed')
    }
  }

  /**
   * Reopen a previously confirmed review gate, restoring the artifacts that
   * were approved there. This is the only sanctioned way to move a session
   * backward — the raw PATCH stage endpoint rejects backward moves.
   *
   * Allowed from any later stage until the session is materialized, CAD and
   * assembly review included: nothing before materialization writes to PLM,
   * so there is nothing to undo there. The restored artifacts predate any
   * geometry generated since; the staged files of the abandoned pass stay in
   * `design_session_files`, unreferenced, and materialization attaches only
   * files the BOM names.
   */
  async reopenStage(
    sessionId: string,
    targetStage: ReopenableStage,
  ): Promise<void> {
    const session = await DesignSessionService.getById(sessionId)
    if (!session) throw new NotFoundError('DesignSession', sessionId)

    if (session.stage === 'complete' || session.status === 'completed') {
      throw new ValidationError('Cannot reopen a stage on a completed session')
    }
    if (session.artifacts?.materializationResult) {
      throw new ValidationError(
        'Cannot reopen a stage after materialization — the session has created PLM items. Fork the session to explore an alternative.',
      )
    }
    if (
      stageIndex(targetStage) >= stageIndex(session.stage as DesignSessionStage)
    ) {
      throw new ValidationError(
        `Cannot reopen ${targetStage}: it is not earlier than the current stage (${session.stage})`,
      )
    }

    const snapshot = await DesignSnapshotService.getLatestForStage(
      sessionId,
      targetStage,
    )
    if (snapshot) {
      const restored: DesignArtifacts = {
        ...snapshot.artifacts,
        pendingClarificationId: undefined,
        pendingClarification: undefined,
      }
      await DesignSessionService.updateArtifacts(
        sessionId,
        restored,
        session.artifactsVersion,
      )
      // Truncate the conversation to what the AI knew when this state was
      // approved — otherwise re-runs feed it context from the abandoned pass.
      const history = session.llmHistory ?? []
      await DesignSessionService.saveLlmHistory(
        sessionId,
        history.slice(0, snapshot.llmHistoryLength),
      )
    } else {
      // Legacy sessions predate snapshots: keep current artifacts but clear
      // everything downstream of the reopened gate.
      const artifacts: DesignArtifacts = {
        ...(session.artifacts ?? {
          description: '',
          requirements: [],
          bom: null,
          clarifications: [],
          userMessages: [],
        }),
        pendingClarificationId: undefined,
        pendingClarification: undefined,
        cadGenerationState: undefined,
      }
      if (targetStage === 'toolset_review') {
        artifacts.requirements = artifacts.requirements.filter(
          (r) => r.source === 'user',
        )
        artifacts.bom = null
      } else if (targetStage === 'requirements_review') {
        artifacts.bom = null
      }
      await DesignSessionService.updateArtifacts(
        sessionId,
        artifacts,
        session.artifactsVersion,
      )
    }

    await DesignSessionService.updateStage(sessionId, targetStage)
    if (session.status !== 'active') {
      await DesignSessionService.updateStatus(sessionId, 'active')
    }
  }

  async materialize(sessionId: string): Promise<MaterializationResult> {
    const session = await DesignSessionService.getById(sessionId)
    if (!session) throw new Error(`Session ${sessionId} not found`)

    return MaterializationService.execute(session, session.userId)
  }
}

// Singleton instance
export const designEngine = new CollaborativeDesignEngine()
