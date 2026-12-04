// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Cascadia PLM LLC

/**
 * The change proposer: what to alter so a failing check passes.
 *
 * Asked once per correction round, with the findings the policy says are
 * still worth an attempt. The model answers through one typed tool, a change
 * at a time, and everything it says is checked before it becomes a
 * `DesignChange`: the target must exist and be the kind of thing that change
 * applies to, the findings must be ones it was shown, and a target the loop
 * has already changed twice is refused as oscillation.
 *
 * What the model does not decide is authority. Whether a change may be
 * applied without the user is `isAutoApplicable(kind)` and nothing else —
 * a proposal cannot promote itself.
 */

import { z } from 'zod'
import { isManufacturedCadPart } from '../bom-structure'
import { describeWiring } from '../electronics/wiring'
import { runToolPass } from '../simulation/planner'
import { findBomNode, nodeMaterial } from '../simulation/world-placements'
import { shortfall } from '../simulation/verification'
import { isAutoApplicable, isOscillation } from './loop-policy'
import type {
  DesignChange,
  DesignChangeKind,
  DesignIteration,
  IterationArtifacts,
  SimulationCheck,
} from '../multidomain-types'
import type { BomNodeDraft, DesignArtifacts } from '../types'
import type { ToolPass, ToolPassOptions } from '../simulation/planner'
import type { UsageAccumulator } from '@/ai/usage'
import { usesParametricTemplate } from '@/cad-generation/part-generator'

/**
 * An iteration as the loop stores it. `shortfallsBefore` is how far each
 * failing check missed going into the round — what progress is measured
 * against once the re-run has overwritten the measurements. It rides in the
 * artifacts JSON beside the fields `DesignIteration` declares.
 */
export interface RecordedIteration extends DesignIteration {
  shortfallsBefore?: Record<string, number | null>
}

const CHANGE_KINDS = [
  'part_geometry',
  'firmware',
  'bom',
  'circuit',
  'requirement',
] as const satisfies ReadonlyArray<DesignChangeKind>

const MAX_CHANGES_PER_ROUND = 6

const proposeChangeSchema = z.object({
  kind: z
    .enum(CHANGE_KINDS)
    .describe(
      'How far the change reaches. Choose the first that can fix the finding: part_geometry, firmware, bom, circuit, requirement.',
    ),
  targetTempId: z
    .string()
    .describe(
      'part_geometry: the part; firmware: the firmware unit; circuit: the board; bom: the BOM node to change or replace; requirement: the requirement',
    ),
  instruction: z
    .string()
    .min(1)
    .max(2000)
    .describe(
      'What to change, specifically and with numbers, written for the engineer who will make the change. They see this and the current design, not the simulation.',
    ),
  findingCheckIds: z
    .array(z.string())
    .min(1)
    .describe('The failing checks this change answers'),
  expectedEffect: z
    .string()
    .min(1)
    .max(600)
    .describe('What you expect it to do to the failing numbers'),
})

export const PROPOSER_SYSTEM_PROMPT = `You are the chief engineer of a product whose design has just failed some of its simulations. Decide what to change so they pass, and say so through the propose_change tool — one call per change, at most two calls per turn. Then stop calling tools and reply with one or two sentences on your reasoning.

## Choose the lowest level that can fix it
A change costs more the further it reaches. In order, prefer:
1. **part_geometry** — reshape one manufactured part: thicken a wall, add a rib or fillet, enlarge a clearance, move a feature. Change a part's geometry before its material.
2. **firmware** — change what the firmware does: a threshold, a timing, a pin mode, a bug. Change the firmware before the circuit.
3. **bom** — a different material, a different purchased part (a stronger motor, a larger regulator), an added or removed part.
4. **circuit** — a different component value, an added protection or filter stage, a signal moved to another pin.
5. **requirement** — only when the design cannot reasonably meet it, and say why: what physical limit stands in the way, and what the requirement could be relaxed to.

The first two are applied at once. The last three wait for the user's approval, so propose one only when no geometry or firmware change can do the job — and when that is the case, say so plainly in the instruction rather than proposing a geometry change you do not believe in.

## Make each change count
- Size it from the numbers. A safety factor of 1.1 against a minimum of 2 needs roughly half the stress: say how much thicker, not "thicker".
- One change per target. If one part answers two findings, list both in findingCheckIds.
- Read the history. A change that was tried and did not move the number should not be tried again larger; go up a level instead. A part that has already been changed twice will be refused.
- Do not break what passes: say in the instruction what must be preserved (interfaces, mounting holes, overall envelope, pin assignments).
- If nothing you may change can fix a finding, propose nothing for it and say why in your reply.`

function describeMeasurement(
  m: NonNullable<SimulationCheck['measurements']>[number],
): string {
  const limits = [
    m.min !== undefined ? `min ${m.min}` : null,
    m.max !== undefined ? `max ${m.max}` : null,
  ]
    .filter(Boolean)
    .join(', ')
  return `${m.name} = ${m.value}${m.unit ? ` ${m.unit}` : ''}${limits ? ` (${limits})` : ''} — ${m.pass ? 'ok' : 'OUT OF LIMITS'}`
}

function describeNode(artifacts: DesignArtifacts, tempId: string): string {
  const board = artifacts.electronics?.boards.find(
    (b) => b.boardTempId === tempId,
  )
  if (board) {
    return [
      `- Board "${board.name}" [${tempId}]: ${board.circuit.components.length} components.`,
      ...board.rails.map(
        (r) =>
          `    rail ${r.net} ${r.voltage} V from ${r.sourceRef}, up to ${r.maxCurrentMa} mA, peak load ${r.loads.reduce((sum, l) => sum + l.peakMa, 0)} mA`,
      ),
      ...board.pinMap.map(
        (p) => `    pin ${p.signal}: ${p.function} on ${p.frameworkPin}`,
      ),
    ].join('\n')
  }
  const wiring = artifacts.electronics?.wirings?.find(
    (w) => w.controllerTempId === tempId,
  )
  if (wiring) {
    return [
      `- Wired controller "${wiring.name}" [${tempId}]: bought modules joined by wires, no circuit board.`,
      ...describeWiring(wiring)
        .split('\n')
        .map((line) => `    ${line}`),
      ...wiring.pinMap.map(
        (p) => `    pin ${p.signal}: ${p.function} on ${p.frameworkPin}`,
      ),
    ].join('\n')
  }
  const unit = artifacts.firmware?.units.find(
    (u) => u.softwareTempId === tempId,
  )
  if (unit) {
    return `- Firmware "${unit.name}" [${tempId}] for ${unit.platformBoard}: ${unit.files.map((f) => f.path).join(', ')}${unit.build ? `; flash ${unit.build.flashPercent ?? '?'}%, RAM ${unit.build.ramPercent ?? '?'}%` : ''}`
  }
  const root = artifacts.bom?.rootAssembly
  const node = root ? findBomNode(root, tempId) : undefined
  if (!node) return `- [${tempId}] (no longer in the design)`
  const box = node.cadGeneration?.boundingBox
  const size = box
    ? `, ${Math.round(box.maxX - box.minX)} × ${Math.round(box.maxY - box.minY)} × ${Math.round(box.maxZ - box.minZ)} mm`
    : ''
  const material = nodeMaterial(node)
  return [
    `- ${node.children.length > 0 && !node.cadGeneration?.stepFileKey ? 'Assembly' : 'Part'} "${node.name}" [${tempId}] ${node.partType ?? ''}${material ? `, ${material}` : ''}${size}${isGeometryTarget(artifacts, node) ? '' : ' — geometry is not ours to change'}`,
    node.parametricSpec
      ? `    template ${node.parametricSpec.shapeTemplate}: ${JSON.stringify(node.parametricSpec.parameters)}`
      : '',
    node.cadGenerationHint
      ? `    geometry: ${node.cadGenerationHint.slice(0, 500)}`
      : '',
  ]
    .filter(Boolean)
    .join('\n')
}

/** A part whose shape the engine authored, and so may revise. */
function isGeometryTarget(
  artifacts: DesignArtifacts,
  node: BomNodeDraft,
): boolean {
  const isBoard = artifacts.electronics?.boards.some(
    (b) => b.boardTempId === node.tempId,
  )
  return (
    !isBoard &&
    isManufacturedCadPart(node) &&
    !!node.cadGeneration?.stepFileKey &&
    // A template part's shape is its BOM parameters, not something to revise.
    !usesParametricTemplate(node)
  )
}

function collectNodes(root: BomNodeDraft): Array<BomNodeDraft> {
  return [root, ...root.children.flatMap(collectNodes)]
}

function describeHistory(iterations: Array<RecordedIteration>): string {
  if (iterations.length === 0) return 'None: this is the first round.'
  return iterations
    .map((iteration) =>
      [
        `Round ${iteration.index} (${iteration.outcome ?? 'unfinished'})${iteration.note ? ` — ${iteration.note}` : ''}`,
        ...iteration.changes.map(
          (change) =>
            `  - ${change.kind} on "${change.targetName}" [${change.targetTempId}] for ${change.findingCheckIds.join(', ')}: ${change.status}. ${change.instruction}${change.resultNote ? ` Result: ${change.resultNote}` : ''}`,
        ),
        ...Object.entries(iteration.shortfallsBefore ?? {}).map(
          ([checkId, miss]) =>
            `  - going in, ${checkId} missed its limit by ${miss === null ? 'an unmeasured amount' : `${Math.round(miss * 100)}%`}`,
        ),
      ].join('\n'),
    )
    .join('\n')
}

/** What the proposer is told. */
export function buildProposerBrief(
  artifacts: DesignArtifacts,
  findings: Array<SimulationCheck>,
  iterations: Array<RecordedIteration>,
): string {
  const root = artifacts.bom?.rootAssembly
  const nodes = root ? collectNodes(root) : []
  const sections: Array<string> = [`## Product\n${artifacts.description}`]

  sections.push(
    '## Failing checks\n' +
      findings
        .map((check) => {
          const miss = shortfall(check)
          return [
            `### [${check.id}] ${check.title} (${check.kind})`,
            check.summary ?? '',
            ...(check.measurements ?? []).map(
              (m) => `- ${describeMeasurement(m)}`,
            ),
            miss !== null
              ? `Worst miss: ${Math.round(miss * 100)}% beyond its limit.`
              : '',
            check.detail ? `Detail:\n${check.detail.slice(0, 1500)}` : '',
            check.requirementTempIds.length > 0
              ? `Evidence for requirement${check.requirementTempIds.length === 1 ? '' : 's'}: ${check.requirementTempIds
                  .map((id) => {
                    const r = artifacts.requirements.find(
                      (req) => req.tempId === id,
                    )
                    return r ? `[${id}] ${r.name}: ${r.description}` : `[${id}]`
                  })
                  .join(' | ')}`
              : '',
            check.kind === 'structural_fea' || check.kind === 'spice'
              ? `Check input: ${JSON.stringify(check.spec).slice(0, 1500)}`
              : '',
          ]
            .filter(Boolean)
            .join('\n')
        })
        .join('\n\n'),
  )

  const involved = [...new Set(findings.flatMap((c) => c.nodeTempIds))]
  sections.push(
    '## What those checks exercise\n' +
      (involved.length > 0
        ? involved
            .slice(0, 40)
            .map((id) => describeNode(artifacts, id))
            .join('\n')
        : '(the checks name no particular node)'),
  )

  sections.push(
    [
      '## What you may target',
      `part_geometry: ${
        nodes
          .filter((n) => isGeometryTarget(artifacts, n))
          .map((n) => `${n.name} [${n.tempId}]`)
          .join(', ') || '(no part)'
      }`,
      `firmware: ${(artifacts.firmware?.units ?? []).map((u) => `${u.name} [${u.softwareTempId}]`).join(', ') || '(no firmware)'}`,
      `circuit: ${
        [
          ...(artifacts.electronics?.boards ?? []).map(
            (b) => `${b.name} [${b.boardTempId}]`,
          ),
          ...(artifacts.electronics?.wirings ?? []).map(
            (w) => `${w.name} [${w.controllerTempId}] (its wiring)`,
          ),
        ].join(', ') || '(no board)'
      }`,
      `bom: any BOM node — ${nodes
        .slice(0, 80)
        .map((n) => `${n.name} [${n.tempId}]`)
        .join(', ')}`,
      `requirement: ${artifacts.requirements.map((r) => `${r.name} [${r.tempId}]`).join(', ') || '(none)'}`,
    ].join('\n'),
  )

  sections.push(`## Earlier rounds\n${describeHistory(iterations)}`)
  return sections.join('\n\n')
}

export interface ProposeChangesOptions {
  artifacts: DesignArtifacts
  /** The failing checks the policy made eligible this round. */
  failingCheckIds: Array<string>
  iteration: IterationArtifacts
  /** The round being opened; names the changes. */
  round: number
  programId?: string | null
  signal?: AbortSignal
  usage?: UsageAccumulator
  onProviderResolved?: ToolPassOptions['onProviderResolved']
  /** Defaults to the real model call; tests pass a fake. */
  toolPass?: ToolPass
}

export interface ProposedChanges {
  changes: Array<DesignChange>
  /** Proposals refused, and why — shown in the activity feed. */
  dropped: Array<{
    kind: DesignChangeKind
    targetTempId: string
    reason: string
  }>
  /** The model's closing note. */
  summary?: string
}

/** The node a change targets, by kind; or the reason it is not a valid target. */
function resolveTarget(
  artifacts: DesignArtifacts,
  kind: DesignChangeKind,
  targetTempId: string,
): { name: string } | { error: string } {
  const root = artifacts.bom?.rootAssembly
  const node = root ? findBomNode(root, targetTempId) : undefined
  switch (kind) {
    case 'part_geometry': {
      if (node && isGeometryTarget(artifacts, node)) return { name: node.name }
      const valid = (root ? collectNodes(root) : [])
        .filter((n) => isGeometryTarget(artifacts, n))
        .map((n) => n.tempId)
      return {
        error: `"${targetTempId}" is not a manufactured part with generated geometry${node ? ` (${node.name} is ${node.partType ?? 'not a part'}; change it through bom instead)` : ''}. Valid part_geometry targets: ${valid.join(', ') || '(none)'}.`,
      }
    }
    case 'firmware': {
      const unit = artifacts.firmware?.units.find(
        (u) => u.softwareTempId === targetTempId,
      )
      return unit
        ? { name: unit.name }
        : {
            error: `"${targetTempId}" is not a firmware unit. Valid firmware targets: ${(artifacts.firmware?.units ?? []).map((u) => u.softwareTempId).join(', ') || '(none)'}.`,
          }
    }
    case 'circuit': {
      const board = artifacts.electronics?.boards.find(
        (b) => b.boardTempId === targetTempId,
      )
      const wiring = artifacts.electronics?.wirings?.find(
        (w) => w.controllerTempId === targetTempId,
      )
      const target = board ?? wiring
      return target
        ? { name: target.name }
        : {
            error: `"${targetTempId}" is not a designed board or a wired controller. Valid circuit targets: ${
              [
                ...(artifacts.electronics?.boards ?? []).map(
                  (b) => b.boardTempId,
                ),
                ...(artifacts.electronics?.wirings ?? []).map(
                  (w) => w.controllerTempId,
                ),
              ].join(', ') || '(none)'
            }.`,
          }
    }
    case 'bom':
      return node
        ? { name: node.name }
        : { error: `"${targetTempId}" is not a BOM node.` }
    case 'requirement': {
      const requirement = artifacts.requirements.find(
        (r) => r.tempId === targetTempId,
      )
      return requirement
        ? { name: requirement.name }
        : {
            error: `"${targetTempId}" is not a requirement. Valid ids: ${artifacts.requirements.map((r) => r.tempId).join(', ') || '(none)'}.`,
          }
    }
  }
}

/**
 * Ask the model, once, for the changes that answer this round's findings.
 * Rejects only when the model call itself fails.
 */
export async function proposeChanges(
  options: ProposeChangesOptions,
): Promise<ProposedChanges> {
  const { artifacts, iteration } = options
  const eligible = new Set(options.failingCheckIds)
  const findings = (artifacts.simulation?.checks ?? []).filter((check) =>
    eligible.has(check.id),
  )
  const changes: Array<DesignChange> = []
  const dropped: ProposedChanges['dropped'] = []
  if (findings.length === 0) return { changes, dropped }

  const reject = (error: string) => ({ ok: false, error })

  const handle = (raw: unknown): Record<string, unknown> => {
    const parsed = proposeChangeSchema.safeParse(raw)
    if (!parsed.success) {
      return reject(
        parsed.error.issues
          .slice(0, 5)
          .map((issue) => `${issue.path.join('.')}: ${issue.message}`)
          .join('; '),
      )
    }
    const input = parsed.data
    if (changes.length >= MAX_CHANGES_PER_ROUND) {
      return reject(
        `This round already has ${MAX_CHANGES_PER_ROUND} changes. Stop and reply with your reasoning.`,
      )
    }
    const unknown = input.findingCheckIds.filter((id) => !eligible.has(id))
    if (unknown.length > 0) {
      return reject(
        `findingCheckIds must be failing checks from this round. Unknown: ${unknown.join(', ')}. Valid: ${[...eligible].join(', ')}.`,
      )
    }
    const target = resolveTarget(artifacts, input.kind, input.targetTempId)
    if ('error' in target) return reject(target.error)

    if (
      changes.some(
        (c) => c.kind === input.kind && c.targetTempId === input.targetTempId,
      )
    ) {
      return reject(
        `You have already proposed a ${input.kind} change to "${target.name}" this round. One change per target: put everything it needs in a single instruction.`,
      )
    }
    if (isOscillation(input, iteration.iterations)) {
      const reason = `"${target.name}" has already had two ${input.kind} changes applied; a third would be the loop arguing with itself`
      dropped.push({
        kind: input.kind,
        targetTempId: input.targetTempId,
        reason,
      })
      return reject(
        `${reason}. Fix the finding at a different level or on a different target, or leave it for the user.`,
      )
    }

    const change: DesignChange = {
      id: `r${options.round}-c${changes.length + 1}`,
      kind: input.kind,
      targetTempId: input.targetTempId,
      targetName: target.name,
      instruction: input.instruction.trim(),
      findingCheckIds: [...new Set(input.findingCheckIds)],
      expectedEffect: input.expectedEffect.trim(),
      // Authority comes from the kind. Nothing the model says can grant it.
      autoApplicable: isAutoApplicable(input.kind),
      status: 'proposed',
    }
    changes.push(change)
    return {
      ok: true,
      changeId: change.id,
      appliesWithoutApproval: change.autoApplicable,
    }
  }

  const pass = await (options.toolPass ?? runToolPass)({
    systemPrompt: PROPOSER_SYSTEM_PROMPT,
    task: `${buildProposerBrief(artifacts, findings, iteration.iterations)}\n\n## Task\nPropose the changes that will make these checks pass, then stop.`,
    tools: [
      {
        name: 'propose_change',
        description:
          'Propose one change to the design that answers one or more failing checks.',
        inputSchema: proposeChangeSchema,
        handle,
      },
    ],
    purpose: 'design-correction',
    programId: options.programId,
    maxTurns: MAX_CHANGES_PER_ROUND * 2 + 2,
    maxTokens: 32_000,
    signal: options.signal,
    usage: options.usage,
    onProviderResolved: options.onProviderResolved,
  })

  return { changes, dropped, summary: pass.text || undefined }
}
