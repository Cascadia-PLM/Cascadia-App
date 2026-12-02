// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Cascadia PLM LLC

/**
 * Electronics stage: design every circuit board in the BOM.
 *
 * Runs after the BOM is confirmed and before mechanical CAD, on purpose. A
 * board is not designed to fit an enclosure; the enclosure is designed around
 * the board — its outline, its holes, where its connectors come out. So the
 * boards are settled first, each one's populated STEP becomes the geometry of
 * its BOM node, and the CAD stage models the mechanical parts against that.
 *
 * One board at a time, each by the board agent (`electronics/board-agent.ts`).
 * A board that already designed cleanly is skipped on a re-run, so a stage
 * interrupted between boards resumes rather than repeats.
 */

import { DesignSessionService } from '../session-service'
import {
  buildBoardBrief,
  findBoardNodes,
  findSoftwareNodes,
} from '../electronics/board-brief'
import { designBoard } from '../electronics/board-agent'
import type { DesignSession } from '../session-service'
import type { BoardDesign, ElectronicsArtifacts } from '../multidomain-types'
import type { BomNodeDraft, DesignArtifacts, StageEvent } from '../types'
import { UsageAccumulator, recordLlmUsage } from '@/ai/usage'

/** Whether a session has any board for this stage to design. */
export function hasElectronics(artifacts: DesignArtifacts | null): boolean {
  return (
    !!artifacts?.bom && findBoardNodes(artifacts.bom.rootAssembly).length > 0
  )
}

/**
 * Give a board's BOM node the geometry the Electronics stage produced, in the
 * shape the CAD and assembly stages already understand: a finished part with
 * a STEP and bounds. They then treat the board as one more component — which
 * is exactly what it is to an enclosure.
 */
export function attachBoardGeometry(
  node: BomNodeDraft,
  design: BoardDesign,
): void {
  if (!design.files?.step) return
  node.cadGeneration = {
    status: 'complete',
    generationMethod: 'ecad',
    stepFileKey: design.files.step,
    boundingBox: design.boundingBox,
    // Frames for the board's mounting holes, so it can be mated to standoffs:
    // origin at each hole on the underside, facing down, plus the pattern
    // centre. The board's STEP has its origin at the lower-left corner with
    // the PCB's bottom face on Z=0.
    interfaceFrames: boardFrames(design),
  }
}

function boardFrames(design: BoardDesign) {
  const holes = design.board.mountingHoles
  if (holes.length === 0) return []
  const cx = holes.reduce((sum, h) => sum + h.x, 0) / holes.length
  const cy = holes.reduce((sum, h) => sum + h.y, 0) / holes.length
  const down = { x: 0, y: 0, z: -1 }
  return [
    {
      id: 'board_mounting_pattern',
      origin: { x: cx, y: cy, z: 0 },
      axis: down,
      xAxis: { x: 1, y: 0, z: 0 },
    },
    ...holes.map((hole, index) => ({
      id: `board_mount_hole_${index + 1}`,
      origin: { x: hole.x, y: hole.y, z: 0 },
      axis: down,
      xAxis: { x: 1, y: 0, z: 0 },
    })),
  ]
}

export async function* runElectronicsStage(
  session: DesignSession,
  signal?: AbortSignal,
  /** Revise one board instead of designing all: the correction loop's entry. */
  revise?: { boardTempId: string; feedback: string },
): AsyncGenerator<StageEvent> {
  const artifacts = session.artifacts
  if (!artifacts?.bom) {
    yield { type: 'error', message: 'No BOM found for electronics design' }
    return
  }

  if (!revise) {
    yield { type: 'stage_change', stage: 'electronics_drafting' }
    await DesignSessionService.updateStage(session.id, 'electronics_drafting')
  }

  const boardNodes = findBoardNodes(artifacts.bom.rootAssembly)
  const electronics: ElectronicsArtifacts = artifacts.electronics ?? {
    boards: [],
  }
  artifacts.electronics = electronics
  const softwareNodes = findSoftwareNodes(artifacts.bom.rootAssembly)

  const usage = new UsageAccumulator()
  const startedAt = Date.now()
  let resolved: { provider: string | null; model: string | null } | null = null
  let designed = 0
  let failed = 0

  try {
    for (const node of boardNodes) {
      if (signal?.aborted) break
      if (revise && node.tempId !== revise.boardTempId) continue

      const existing = electronics.boards.find(
        (b) => b.boardTempId === node.tempId,
      )
      if (!revise && existing?.status === 'board_ok' && existing.files?.step) {
        designed++
        continue
      }

      yield {
        type: 'llm_text',
        text: `${revise ? 'Revising' : 'Designing'} circuit board: ${node.name}...\n`,
      }

      const notes: Array<string> = []
      const result = await designBoard({
        sessionId: session.id,
        userId: session.userId,
        programId: session.programId,
        boardTempId: node.tempId,
        boardName: node.name,
        brief: buildBoardBrief(artifacts, node),
        previous:
          revise && existing
            ? {
                circuit: existing.circuit,
                board: existing.board,
                rails: existing.rails,
                pinMap: existing.pinMap,
              }
            : undefined,
        feedback: revise?.feedback,
        signal,
        usage,
        onProviderResolved: (r) => {
          resolved = r
        },
        onProgress: (text) => notes.push(text),
      })
      for (const note of notes) yield { type: 'llm_text', text: `${note}\n` }

      const design: BoardDesign | undefined = result.design
      if (design) {
        // One firmware unit per board when the BOM has exactly one; with
        // several, the Firmware stage matches them by the assembly they share.
        if (softwareNodes.length === 1) {
          design.firmwareTempId = softwareNodes[0]?.tempId
        }
        const index = electronics.boards.findIndex(
          (b) => b.boardTempId === node.tempId,
        )
        if (index >= 0) electronics.boards[index] = design
        else electronics.boards.push(design)
      }

      if (result.success) {
        attachBoardGeometry(node, result.design)
        designed++
        const routing = result.design.routing
        yield {
          type: 'llm_text',
          text: `Board "${node.name}" designed: ${result.design.circuit.components.length} components, ERC clean${
            routing
              ? routing.completed
                ? ', draft routing complete'
                : `, draft routing ${routing.routedNets}/${routing.totalNets} nets`
              : ''
          }.${result.summary ? ` ${result.summary}` : ''}\n`,
        }
      } else {
        failed++
        if (design) design.status = 'failed'
        yield {
          type: 'llm_text',
          text: `Board "${node.name}" could not be completed: ${result.errorMessage}\n`,
        }
      }

      await DesignSessionService.updateArtifacts(session.id, artifacts)
      yield {
        type: 'artifact_update',
        artifacts: { electronics, bom: artifacts.bom },
      }
    }

    if (signal?.aborted || revise) return

    yield { type: 'stage_change', stage: 'electronics_review' }
    await DesignSessionService.updateStage(session.id, 'electronics_review')
    yield {
      type: 'stage_complete',
      stage: 'electronics_review',
      summary: `Electronics design complete: ${designed}/${boardNodes.length} board${boardNodes.length === 1 ? '' : 's'} designed${failed > 0 ? `, ${failed} need attention` : ''}. Review the schematic and the draft board layout, then confirm to proceed to mechanical CAD.`,
    }
  } catch (error) {
    const message =
      error instanceof Error ? error.message : 'Electronics stage failed'
    yield { type: 'error', message }
    await DesignSessionService.updateStatus(session.id, 'failed', message)
  } finally {
    const provider = resolved as {
      provider: string | null
      model: string | null
    } | null
    if (provider) {
      const totals = usage.totals
      await recordLlmUsage({
        userId: session.userId,
        sessionId: session.aiChatSessionId ?? null,
        programId: session.programId,
        provider: provider.provider,
        model: provider.model,
        inputTokens: totals.inputTokens,
        outputTokens: totals.outputTokens,
        durationMs: Date.now() - startedAt,
      })
    }
  }
}
