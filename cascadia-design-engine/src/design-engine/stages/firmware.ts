// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Cascadia PLM LLC

/**
 * Firmware stage: write the firmware for every Software part in the BOM.
 *
 * Runs after the boards are designed and the assembly composed, because it
 * depends on both being settled: the pin map — of the board as designed, or
 * of a bought controller as wired — says which pin does what, and the mechanical design says what the pins are attached to (the
 * reduction ratio behind a stepper, the stroke between two end stops). One
 * firmware unit per Software node, each by the firmware agent
 * (`firmware/firmware-agent.ts`); a unit that already builds is skipped on a
 * re-run.
 */

import { DesignSessionService } from '../session-service'
import {
  findBoardNodes,
  findParent,
  findSoftwareNodes,
} from '../electronics/board-brief'
import { describeWiring, wiringFor } from '../electronics/wiring'
import {
  PIN_HEADER_PATH,
  guessPlatformBoard,
  pinHeader,
  writeFirmware,
} from '../firmware/firmware-agent'
import type { DesignSession } from '../session-service'
import type {
  BoardDesign,
  FirmwareArtifacts,
  FirmwareUnit,
  WiringDesign,
} from '../multidomain-types'
import type { BomNodeDraft, DesignArtifacts, StageEvent } from '../types'
import { UsageAccumulator, recordLlmUsage } from '@/ai/usage'

/** Whether a session has any firmware for this stage to write. */
export function hasFirmware(artifacts: DesignArtifacts | null): boolean {
  return (
    !!artifacts?.bom && findSoftwareNodes(artifacts.bom.rootAssembly).length > 0
  )
}

/**
 * The board a firmware unit runs on: the one the Electronics stage tied to
 * it, else a board in the same assembly, else the only board there is.
 */
export function boardFor(
  artifacts: DesignArtifacts,
  software: BomNodeDraft,
): BoardDesign | undefined {
  const boards = artifacts.electronics?.boards ?? []
  const tied = boards.find((b) => b.firmwareTempId === software.tempId)
  if (tied) return tied
  const root = artifacts.bom?.rootAssembly
  if (root) {
    const parent = findParent(root, software.tempId)
    const siblings = new Set(
      (parent ? findBoardNodes(parent) : []).map((n) => n.tempId),
    )
    const nearby = boards.find((b) => siblings.has(b.boardTempId))
    if (nearby) return nearby
  }
  return boards.length === 1 ? boards[0] : undefined
}

function boardMcu(board: BoardDesign | undefined): string | undefined {
  if (!board) return undefined
  const mcu = board.circuit.components.find((c) =>
    board.pinMap.some((p) => p.mcuRef === c.ref),
  )
  return mcu ? `${mcu.value} ${mcu.description ?? ''}` : undefined
}

export function buildFirmwareBrief(
  artifacts: DesignArtifacts,
  software: BomNodeDraft,
  board: BoardDesign | undefined,
  /** The wiring it runs on, for a bought controller with no designed board. */
  wiring?: WiringDesign,
): string {
  const sections: Array<string> = []
  sections.push(`Product: ${artifacts.description}`)
  sections.push(
    `This firmware: ${software.name}${software.rationale ? ` — ${software.rationale}` : ''}`,
  )

  if (board) {
    const mcu = board.circuit.components.find((c) =>
      board.pinMap.some((p) => p.mcuRef === c.ref),
    )
    sections.push(
      `Runs on: ${board.name}${mcu ? ` (MCU ${mcu.ref}: ${mcu.value})` : ''}.`,
    )
    sections.push(
      'Signals (the pin map of the board as designed):\n' +
        board.pinMap
          .map(
            (p) =>
              `- ${p.signal}: ${p.function}${p.activeLow ? ', active low' : ''} on ${p.frameworkPin}${p.description ? ` — ${p.description}` : ''}`,
          )
          .join('\n'),
    )
    sections.push(
      'Parts on the board:\n' +
        board.circuit.components
          .map(
            (c) =>
              `- ${c.ref}: ${c.value}${c.description ? ` (${c.description})` : ''}`,
          )
          .join('\n'),
    )
    if (board.rails.length > 0) {
      sections.push(
        'Supply rails: ' +
          board.rails.map((r) => `${r.net} ${r.voltage} V`).join(', ') +
          '. Analog readings are relative to the MCU supply unless the board says otherwise.',
      )
    }
  }

  if (!board && wiring) {
    sections.push(
      `Runs on: ${wiring.name}, a bought controller board wired to bought modules (no custom circuit board).${wiring.platformBoard ? ` Build for PlatformIO board "${wiring.platformBoard}".` : ''}`,
    )
    sections.push(
      'Signals (the pin map of the wiring as planned):\n' +
        wiring.pinMap
          .map(
            (p) =>
              `- ${p.signal}: ${p.function}${p.activeLow ? ', active low' : ''} on ${p.frameworkPin}${p.description ? ` — ${p.description}` : ''}`,
          )
          .join('\n'),
    )
    sections.push(`How it is wired:\n${describeWiring(wiring)}`)
    if (wiring.logicVoltage) {
      sections.push(
        `The controller's logic and ADC reference are ${wiring.logicVoltage} V.`,
      )
    }
  }

  const linked = new Set(software.requirementTempIds)
  const requirements = artifacts.requirements.filter(
    (r) => r.reviewStatus !== 'rejected',
  )
  const relevant = requirements.filter(
    (r) =>
      linked.has(r.tempId) ||
      r.requirementType === 'Functional' ||
      r.requirementType === 'Performance' ||
      /firmware|software|control|serial|report|mode|button|speed|temperature|timing|interval/i.test(
        `${r.name} ${r.description}`,
      ),
  )
  if (relevant.length > 0) {
    sections.push(
      'Requirements the firmware must meet (test the ones with numbers at their limits):\n' +
        relevant
          .slice(0, 40)
          .map((r) => `- ${r.name}: ${r.description}`)
          .join('\n'),
    )
  }

  const root = artifacts.bom?.rootAssembly
  if (root) {
    const lines: Array<string> = []
    const walk = (node: BomNodeDraft, depth: number) => {
      const hint = node.cadGenerationHint
        ? ` — ${node.cadGenerationHint.slice(0, 200)}`
        : ''
      lines.push(
        `${'  '.repeat(depth)}- ${node.name}${node.quantity > 1 ? ` ×${node.quantity}` : ''}${depth <= 2 ? hint : ''}`,
      )
      node.children.forEach((child) => walk(child, depth + 1))
    }
    walk(root, 0)
    sections.push(
      'The product the firmware controls (mechanical facts such as gear ratios and travel come from here):\n' +
        lines.slice(0, 80).join('\n'),
    )
  }

  const answers = artifacts.clarifications
    .map((c) => `- Q: ${c.question}\n  A: ${c.answer}`)
    .join('\n')
  if (answers) sections.push(`What the user has said:\n${answers}`)

  return sections.join('\n\n')
}

/** What a unit is told when the pins it was built against have moved. */
const PINS_CHANGED =
  'The pin map changed after this firmware was written: the wiring was planned again, and the generated pin header in the workspace is the new one. Bring the firmware into line with it — use every signal the header now defines, drop any it no longer has, and address no pin by a literal number. Change nothing else.'

export async function* runFirmwareStage(
  session: DesignSession,
  signal?: AbortSignal,
  /** Revise one unit instead of writing all: the correction loop's entry. */
  revise?: { softwareTempId: string; feedback: string },
): AsyncGenerator<StageEvent> {
  const artifacts = session.artifacts
  if (!artifacts?.bom) {
    yield { type: 'error', message: 'No BOM found for firmware' }
    return
  }

  if (!revise) {
    yield { type: 'stage_change', stage: 'firmware_drafting' }
    await DesignSessionService.updateStage(session.id, 'firmware_drafting')
  }

  const softwareNodes = findSoftwareNodes(artifacts.bom.rootAssembly)
  const firmware: FirmwareArtifacts = artifacts.firmware ?? { units: [] }
  artifacts.firmware = firmware

  const usage = new UsageAccumulator()
  const startedAt = Date.now()
  let resolved: { provider: string | null; model: string | null } | null = null
  let built = 0
  let failed = 0

  try {
    for (const node of softwareNodes) {
      if (signal?.aborted) break
      if (revise && node.tempId !== revise.softwareTempId) continue

      const existing = firmware.units.find(
        (u) => u.softwareTempId === node.tempId,
      )
      const board = boardFor(artifacts, node)
      const wiring = board ? undefined : wiringFor(artifacts, node.tempId)
      const pinMap = board?.pinMap ?? wiring?.pinMap ?? []

      // Firmware that builds is kept only while it was built against the pin
      // map the board or wiring has now. A correction upstream re-plans the
      // wiring, and the unit that built against the old pins would otherwise
      // be passed over here and fail the pin-compatibility check for good.
      const builtHeader = existing?.files.find(
        (f) => f.path === PIN_HEADER_PATH,
      )?.content
      const pinsChanged =
        existing?.status === 'built' &&
        pinMap.length > 0 &&
        builtHeader !== pinHeader(pinMap)
      if (!revise && existing?.status === 'built' && !pinsChanged) {
        built++
        continue
      }
      const update = revise ?? (pinsChanged ? { feedback: PINS_CHANGED } : null)
      const target = board?.name ?? wiring?.name
      const mcu =
        boardMcu(board) ??
        (wiring ? `${wiring.platformBoard ?? ''} ${wiring.name}` : undefined)
      yield {
        type: 'llm_text',
        text: `${revise ? 'Revising' : pinsChanged ? 'Updating to the new pin map' : 'Writing'} firmware: ${node.name}${target ? ` for ${target}` : ''}...\n`,
      }

      const notes: Array<string> = []
      const result = await writeFirmware({
        sessionId: session.id,
        userId: session.userId,
        programId: session.programId,
        softwareTempId: node.tempId,
        name: node.name,
        brief: buildFirmwareBrief(artifacts, node, board, wiring),
        pinMap,
        mcu,
        previous:
          update && existing
            ? {
                files: existing.files,
                libDeps: existing.libDeps,
                platformBoard: existing.platformBoard,
              }
            : undefined,
        feedback: update?.feedback,
        signal,
        usage,
        onProviderResolved: (r) => {
          resolved = r
        },
        onProgress: (text) => notes.push(text),
      })
      for (const note of notes) yield { type: 'llm_text', text: `${note}\n` }

      // A unit that produced nothing is still a unit: recorded as failed so
      // the review shows it, the build check fails on it, and the
      // correction loop has something to send back to be written.
      const unit: FirmwareUnit | undefined =
        result.unit ??
        (result.success
          ? undefined
          : (existing ?? {
              softwareTempId: node.tempId,
              name: node.name,
              platformBoard: guessPlatformBoard(mcu),
              files: [],
              status: 'failed',
            }))
      if (unit) {
        if (!result.success) {
          unit.status = 'failed'
          unit.issues = [
            result.errorMessage,
            ...(unit.issues ?? []).filter((i) => i !== result.errorMessage),
          ]
        }
        unit.boardTempId = board?.boardTempId ?? wiring?.controllerTempId
        const index = firmware.units.findIndex(
          (u) => u.softwareTempId === node.tempId,
        )
        if (index >= 0) firmware.units[index] = unit
        else firmware.units.push(unit)
      }

      if (result.success) {
        built++
        yield {
          type: 'llm_text',
          text: `Firmware "${node.name}" builds for ${result.unit.platformBoard}: ${result.unit.unitTests?.passed ?? 0} unit tests pass, flash ${result.unit.build?.flashPercent ?? '?'}% used.${result.summary ? ` ${result.summary}` : ''}\n`,
        }
      } else {
        failed++
        yield {
          type: 'llm_text',
          text: `Firmware "${node.name}" could not be completed: ${result.errorMessage}\n`,
        }
      }

      await DesignSessionService.updateArtifacts(session.id, artifacts)
      yield { type: 'artifact_update', artifacts: { firmware } }
    }

    if (signal?.aborted || revise) return

    yield { type: 'stage_change', stage: 'firmware_review' }
    await DesignSessionService.updateStage(session.id, 'firmware_review')
    yield {
      type: 'stage_complete',
      stage: 'firmware_review',
      summary: `Firmware complete: ${built}/${softwareNodes.length} unit${softwareNodes.length === 1 ? '' : 's'} build and pass their tests${failed > 0 ? `, ${failed} need attention` : ''}. Review the source, then confirm to proceed to simulation.`,
    }
  } catch (error) {
    const message =
      error instanceof Error ? error.message : 'Firmware stage failed'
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
