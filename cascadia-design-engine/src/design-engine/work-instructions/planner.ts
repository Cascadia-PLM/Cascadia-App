// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Cascadia PLM LLC

/**
 * Writes one work instruction: the order a thing is put together in, what
 * each step uses, and what is checked before the next.
 *
 * The model decides the order and the direction each part goes in from; it
 * is told what is in the assembly, where everything ends up, and what each
 * part was mated to. `sequence.ts` then holds its answer to that geometry,
 * and what it finds comes back here as `feedback` for another pass.
 */

import { z } from 'zod'
import { runToolPass } from '../simulation/planner'
import { activeRequirements } from '../types'
import { describeWiring, netsOwnedBy, wiringFor } from '../electronics/wiring'
import { looseLines, unitVector } from './sequence'
import type { ToolPass, ToolPassOptions } from '../simulation/planner'
import type {
  BoardDesign,
  FirmwareUnit,
  WorkInstructionDraft,
  WorkInstructionDraftStep,
  WorkInstructionInstance,
} from '../multidomain-types'
import type { BomNodeDraft, DesignArtifacts } from '../types'
import type { UsageAccumulator } from '@/ai/usage'
import type { AssemblyPlan } from '@/cad-generation/types'

/** A procedure longer than this is two procedures. */
const MAX_STEPS = 60

const SYSTEM_PROMPT = `You write work instructions: the procedure a technician follows at a bench to build one assembly, or to load and prove one piece of firmware. The technician has the parts, the tools listed, and this procedure — not the designer, and not the CAD.

Record the procedure with the tools: call set_overview once, then add_step for every step in order. Do not write the procedure in your reply.

Writing steps:
- One action per step, in the order the hands do it. Say which part, where it goes, which way round, and how you know it is seated. Name parts as the BOM names them.
- Group steps into a few operations (phases): "Prepare the base", "Fit the drive", "Close up".
- Fasteners, adhesive, cable ties and other items with no model are used by a step: list them in consumes with the quantity that step uses, and say in the text where they go and how tight. Across the procedure every such item should be used up.
- List the tools a step needs. Use only tools a small workshop has unless the brief lists others.
- Add a check where a mistake would be buried by later steps or would damage something: a shaft turns freely, a connector is latched, a gap is even, a torque was applied. Use checkbox for "done/confirmed", passFail for a functional test, numeric (with min and max) for a measurement.
- A caution is for a real hazard to the person or the part at that step (pinch, hot, static-sensitive, brittle print). Leave it out otherwise.

Assembly steps and the 3D view:
- Every instance listed in the brief must be added by exactly one step, with adds. A sub-assembly is one instance: it was built by its own instruction and arrives whole.
- Coordinates are the assembly's own frame, in millimetres, Z up. Each instance is given with the position it ends up at.
- approach is the direction the part MOVES as it goes in. A part lowered onto a base from above moves along {x:0,y:0,z:-1}. A shaft pushed in from the +X side moves along {x:-1,y:0,z:0}. distanceMm is how far back it starts: enough to clear what is already there — usually its own length along that direction plus a margin.
- The first part, set on the bench, has distanceMm 0.
- Order by access: a part must be able to travel its approach without passing through anything installed earlier, and the part it mounts on must already be in. Put in the innermost parts first and the covers last. Each step's path is checked against the geometry, and a part that would pass through another is sent back to you.
- A part that bends or stretches to go on — a belt looped over its pulleys, an O-ring, a cable, a gasket — is marked flexible: true. Its path is not checked, and rigid parts are not checked against it. Say in the text how it is worked into place. Never mark a rigid part flexible; a rigid part that cannot get in is a sequence to fix.
- Parts that go in together along the same direction (four standoffs, a pair of bearings) can share one step.

Firmware steps:
- Cover: what to connect and how, loading the build onto the board, confirming it started, then one step per function to prove, with a passFail or numeric check and the exact stimulus and expected result. Take the expected behaviour from the brief; do not invent thresholds.
- This is the bring-up every unit gets, not the design's qualification: prove each function once, the shortest way that would catch a unit built or loaded wrong. Leave out endurance runs, accuracy statistics over many cycles, thermal soaks and anything the design's own verification already established. Fifteen steps is a long bring-up.
- End with what to do if a check fails.`

const vec3 = z.object({ x: z.number(), y: z.number(), z: z.number() })

const overviewSchema = z.object({
  description: z
    .string()
    .min(1)
    .describe(
      'Two or three sentences: what this procedure produces, from what.',
    ),
  estimatedTimeMin: z.number().int().min(1).max(2000),
  difficulty: z.enum(['Easy', 'Medium', 'Hard']),
  safetyNotes: z.string().optional(),
  requiredTools: z
    .string()
    .optional()
    .describe('Every tool the procedure needs, comma separated.'),
})

const stepSchema = z.object({
  operation: z.string().min(1).max(200),
  title: z.string().min(1).max(200),
  text: z.string().min(1).max(4000),
  adds: z
    .array(
      z.object({
        instanceKey: z.string(),
        approach: vec3,
        distanceMm: z.number().min(0).max(5000),
        flexible: z
          .boolean()
          .optional()
          .describe(
            'True only for a part that bends or stretches to go on: a belt, an O-ring, a cable, a gasket, a spring.',
          ),
      }),
    )
    .optional(),
  consumes: z
    .array(z.object({ tempId: z.string(), quantity: z.number().min(0) }))
    .optional(),
  tools: z.array(z.string().max(200)).optional(),
  checks: z
    .array(
      z.object({
        label: z.string().min(1).max(300),
        kind: z.enum(['checkbox', 'passFail', 'numeric', 'text']),
        min: z.number().optional(),
        max: z.number().optional(),
        required: z.boolean().optional(),
      }),
    )
    .optional(),
  caution: z.string().max(1000).optional(),
})

export interface PlanInstructionOptions {
  kind: WorkInstructionDraft['kind']
  /** The assembly being built, or the Software node being loaded. */
  node: BomNodeDraft
  artifacts: DesignArtifacts
  /** Assembly instructions: the composed plan and what it places. */
  plan?: AssemblyPlan | null
  instances?: Array<WorkInstructionInstance>
  /** Firmware instructions: the unit and the board it runs on. */
  unit?: FirmwareUnit
  board?: BoardDesign
  /** The attempt before this one, and what was wrong with it. */
  previous?: Pick<WorkInstructionDraft, 'steps'>
  feedback?: Array<string>
  /** A reviewer's note on what to change. */
  reviewerNote?: string
  programId?: string | null
  signal?: AbortSignal
  usage?: UsageAccumulator
  onProviderResolved?: ToolPassOptions['onProviderResolved']
  toolPass?: ToolPass
}

export interface PlannedInstruction {
  overview?: z.infer<typeof overviewSchema>
  steps: Array<WorkInstructionDraftStep>
  /** Set when the model could not finish; what it recorded is kept. */
  modelError?: string
}

const fmt = (n: number) => String(Math.round(n * 10) / 10)

function sizeOf(node: BomNodeDraft | undefined): string {
  const box =
    node?.cadGeneration?.boundingBox ?? node?.assemblyComposition?.boundingBox
  if (!box) return ''
  return `, size ${fmt(box.maxX - box.minX)} × ${fmt(box.maxY - box.minY)} × ${fmt(box.maxZ - box.minZ)} mm`
}

function toolsOf(artifacts: DesignArtifacts): string {
  const tools = artifacts.toolset?.tools ?? []
  return tools.length > 0
    ? `Workshop equipment on record: ${tools.map((t) => t.name).join(', ')}. Hand tools (hex keys, screwdrivers, pliers, soldering iron, calipers) are available.`
    : 'A small workshop: hand tools (hex keys, screwdrivers, pliers, soldering iron, calipers).'
}

export function buildAssemblyBrief(
  options: Pick<
    PlanInstructionOptions,
    'node' | 'artifacts' | 'plan' | 'instances'
  >,
): string {
  const { node, artifacts, plan } = options
  const instances = options.instances ?? []
  const sections: Array<string> = []
  sections.push(`Product: ${artifacts.description}`)
  sections.push(
    `Build: ${node.name}${node.rationale ? ` — ${node.rationale}` : ''}${sizeOf(node)}`,
  )

  const counts = new Map<string, number>()
  for (const p of plan?.placements ?? []) {
    counts.set(p.tempId, (counts.get(p.tempId) ?? 0) + 1)
  }
  const keyOf = (tempId: string, instance: number) =>
    (counts.get(tempId) ?? 1) > 1 ? `${tempId}#${instance}` : tempId
  const nameOf = new Map(instances.map((i) => [i.key, i.name]))
  const seen = new Map<string, number>()
  const lines = (plan?.placements ?? []).map((p) => {
    const n = (seen.get(p.tempId) ?? 0) + 1
    seen.set(p.tempId, n)
    const key = keyOf(p.tempId, p.instance ?? n)
    const child = node.children.find((c) => c.tempId === p.tempId)
    const kind =
      child && child.children.length > 0 && child.assemblyComposition
        ? 'sub-assembly, arrives built'
        : (child?.partType ?? 'part')
    const t = p.transform.translation
    const mount =
      p.source?.kind === 'mate'
        ? `; mounts on "${nameOf.get(keyOf(p.source.toTempId, p.source.toInstance)) ?? p.source.toTempId}"`
        : '; placed directly'
    return `- [${key}] ${nameOf.get(key) ?? p.partName} (${kind})${sizeOf(child)}; ends at (${fmt(t.x)}, ${fmt(t.y)}, ${fmt(t.z)})${mount}`
  })
  sections.push(
    `Instances to install (instanceKey in brackets):\n${lines.join('\n')}`,
  )

  const loose = plan ? looseLines(node, plan) : []
  if (loose.length > 0) {
    sections.push(
      `Items with no model, used by steps (tempId in brackets):\n${loose
        .map(
          (l) =>
            `- [${l.tempId}] ${l.name} ×${l.quantity}${l.partType === 'Software' ? ' (firmware: loaded by its own instruction, not here)' : ''}`,
        )
        .join('\n')}`,
    )
  }

  const mappings = node.interfaceMappings ?? []
  if (mappings.length > 0) {
    const childName = (tempId: string) =>
      node.children.find((c) => c.tempId === tempId)?.name ?? tempId
    sections.push(
      `How the parts join:\n${mappings
        .map(
          (m) =>
            `- ${childName(m.partATempId)} ↔ ${childName(m.partBTempId)} (${m.mateType}): ${m.positioningIntent}`,
        )
        .join('\n')}`,
    )
  }
  for (const wiring of artifacts.electronics?.wirings ?? []) {
    const nets = netsOwnedBy(node, wiring)
    if (nets.length === 0) continue
    sections.push(
      `Wires to run in this assembly, once the parts they join are mounted (${wiring.name} and its modules; there is no circuit board, every connection is a wire to a terminal). Give them their own steps, grouped by what they connect, supply and ground first:\n${nets
        .map(
          (net) =>
            `- ${net.name}: ${net.connections
              .map((c) => {
                const module = wiring.modules.find((m) => m.ref === c.ref)
                return `${module?.name ?? c.ref} terminal ${c.pin}`
              })
              .join(
                ' — ',
              )}${net.wireAwg ? ` (${net.wireAwg} AWG)` : ''}${net.note ? ` — ${net.note}` : ''}`,
        )
        .join('\n')}`,
    )
  }
  sections.push(toolsOf(artifacts))
  return sections.join('\n\n')
}

export function buildFirmwareInstructionBrief(
  options: Pick<
    PlanInstructionOptions,
    'node' | 'artifacts' | 'unit' | 'board'
  >,
): string {
  const { node, artifacts, unit, board } = options
  const sections: Array<string> = []
  sections.push(`Product: ${artifacts.description}`)
  sections.push(
    `Load and prove: ${node.name}${node.rationale ? ` — ${node.rationale}` : ''}`,
  )
  if (unit) {
    sections.push(
      `The build: a PlatformIO project for board id "${unit.platformBoard}"${unit.build?.flashPercent !== undefined ? `, using ${unit.build.flashPercent}% of flash` : ''}. It is loaded with PlatformIO's upload from the project folder (pio run -t upload), over the board's own USB or programming connector. The source archive and the built binary are attached to the firmware part.`,
    )
    const cases = unit.unitTests?.cases ?? []
    if (cases.length > 0) {
      sections.push(
        `Behaviour its unit tests already prove on a host (names only — use them to choose what to prove on the bench):\n${cases
          .slice(0, 60)
          .map((c) => `- ${c.name}`)
          .join('\n')}`,
      )
    }
  }
  if (board) {
    sections.push(
      `Runs on: ${board.name}.\nSignals:\n${board.pinMap
        .map(
          (p) =>
            `- ${p.signal}: ${p.function}${p.activeLow ? ', active low' : ''} on ${p.frameworkPin}${p.description ? ` — ${p.description}` : ''}`,
        )
        .join('\n')}`,
    )
    if (board.rails.length > 0) {
      sections.push(
        `Supply rails: ${board.rails.map((r) => `${r.net} ${r.voltage} V`).join(', ')}.`,
      )
    }
  }
  const wiring = board ? undefined : wiringFor(artifacts, node.tempId)
  if (wiring) {
    sections.push(
      `Runs on: ${wiring.name}, a bought controller board wired to bought modules.\nSignals:\n${wiring.pinMap
        .map(
          (p) =>
            `- ${p.signal}: ${p.function}${p.activeLow ? ', active low' : ''} on ${p.frameworkPin}${p.description ? ` — ${p.description}` : ''}`,
        )
        .join('\n')}`,
    )
    sections.push(
      `How it is wired (what a bench check can probe):\n${describeWiring(wiring)}`,
    )
  }
  const linked = new Set(node.requirementTempIds)
  const requirements = activeRequirements(artifacts.requirements)
  const relevant = requirements.filter((r) => linked.has(r.tempId))
  const shown = relevant.length > 0 ? relevant : requirements
  if (shown.length > 0) {
    sections.push(
      `Requirements the firmware answers to:\n${shown
        .slice(0, 40)
        .map((r) => `- ${r.name}: ${r.description}`)
        .join('\n')}`,
    )
  }
  const emulated = (artifacts.simulation?.checks ?? []).filter(
    (c) => c.kind === 'firmware_emulation' && c.status === 'passed',
  )
  if (emulated.length > 0) {
    sections.push(
      `Behaviour already shown in emulation:\n${emulated
        .map((c) => `- ${c.title}: ${c.description}`)
        .join('\n')}`,
    )
  }
  sections.push(toolsOf(artifacts))
  return sections.join('\n\n')
}

/** One pass of the model over one instruction. Never throws for a model that failed. */
export async function planInstruction(
  options: PlanInstructionOptions,
): Promise<PlannedInstruction> {
  const known = new Map((options.instances ?? []).map((i) => [i.key, i]))
  const loose = new Map(
    (options.plan ? looseLines(options.node, options.plan) : []).map((l) => [
      l.tempId,
      l,
    ]),
  )
  const added = new Set<string>()
  const steps: Array<WorkInstructionDraftStep> = []
  let overview: PlannedInstruction['overview']

  const reject = (error: string) => ({ ok: false, error })

  const tools = [
    {
      name: 'set_overview',
      description:
        'Record what the procedure produces, how long it takes, how hard it is, and what it needs. Call once.',
      inputSchema: overviewSchema,
      handle: (input: unknown) => {
        const parsed = overviewSchema.safeParse(input)
        if (!parsed.success) return reject(parsed.error.message)
        overview = parsed.data
        return { ok: true }
      },
    },
    {
      name: 'add_step',
      description:
        'Append the next step of the procedure. Steps are performed in the order they are added.',
      inputSchema: stepSchema,
      handle: (input: unknown) => {
        const parsed = stepSchema.safeParse(input)
        if (!parsed.success) return reject(parsed.error.message)
        if (steps.length >= MAX_STEPS) {
          return reject(
            `The procedure already has ${MAX_STEPS} steps. Stop adding steps.`,
          )
        }
        const step = parsed.data
        const adds: WorkInstructionDraftStep['adds'] = []
        for (const add of step.adds ?? []) {
          if (options.kind !== 'assembly') {
            return reject('Only an assembly procedure installs instances.')
          }
          if (!known.has(add.instanceKey)) {
            return reject(
              `Unknown instanceKey "${add.instanceKey}". Valid keys: ${[...known.keys()].join(', ')}.`,
            )
          }
          if (added.has(add.instanceKey)) {
            return reject(
              `"${add.instanceKey}" was already installed by an earlier step.`,
            )
          }
          const approach = unitVector(add.approach)
          if (add.distanceMm > 0 && !approach) {
            return reject(
              `"${add.instanceKey}" has distanceMm ${add.distanceMm} and no direction: give approach a non-zero vector.`,
            )
          }
          adds.push({
            instanceKey: add.instanceKey,
            approach: approach ?? { x: 0, y: 0, z: -1 },
            distanceMm: add.distanceMm,
            ...(add.flexible ? { flexible: true } : {}),
          })
        }
        const consumes: WorkInstructionDraftStep['consumes'] = []
        for (const used of step.consumes ?? []) {
          const line = loose.get(used.tempId)
          if (!line) {
            return reject(
              `Unknown tempId "${used.tempId}" in consumes. Valid: ${[...loose.keys()].join(', ') || '(none)'}.`,
            )
          }
          consumes.push({
            tempId: line.tempId,
            name: line.name,
            quantity: used.quantity,
          })
        }
        for (const add of adds) added.add(add.instanceKey)
        steps.push({
          id: crypto.randomUUID(),
          operation: step.operation.trim(),
          title: step.title.trim(),
          text: step.text.trim(),
          adds,
          consumes,
          tools: step.tools ?? [],
          checks: step.checks ?? [],
          ...(step.caution ? { caution: step.caution.trim() } : {}),
        })
        const left = [...known.keys()].filter((key) => !added.has(key))
        return {
          ok: true,
          stepNumber: steps.length,
          ...(options.kind === 'assembly'
            ? { instancesStillToInstall: left }
            : {}),
        }
      },
    },
  ]

  const brief =
    options.kind === 'assembly'
      ? buildAssemblyBrief(options)
      : buildFirmwareInstructionBrief(options)
  const again =
    options.previous && (options.feedback?.length || options.reviewerNote)
      ? `\n\n## The previous attempt\n${options.previous.steps
          .map(
            (s, i) =>
              `${i + 1}. [${s.operation}] ${s.title}${s.adds.length > 0 ? ` — adds ${s.adds.map((a) => `${a.instanceKey} along (${fmt(a.approach.x)}, ${fmt(a.approach.y)}, ${fmt(a.approach.z)}) from ${fmt(a.distanceMm)} mm`).join('; ')}` : ''}`,
          )
          .join('\n')}${
          options.feedback?.length
            ? `\n\n## What was wrong with it\n${options.feedback.map((f) => `- ${f}`).join('\n')}`
            : ''
        }${options.reviewerNote ? `\n\n## The reviewer asks\n${options.reviewerNote}` : ''}\n\nWrite the whole procedure again with these fixed: change the order, the approach direction or the starting distance of the steps at fault, and keep what was right.`
      : ''

  try {
    await (options.toolPass ?? runToolPass)({
      systemPrompt: SYSTEM_PROMPT,
      task: `${brief}${again}\n\n## Task\nWrite the work instruction: set_overview, then add_step for each step in order.`,
      tools,
      purpose: 'work-instructions',
      programId: options.programId,
      maxTurns: MAX_STEPS + 12,
      signal: options.signal,
      usage: options.usage,
      onProviderResolved: options.onProviderResolved,
      describeProgress: () =>
        steps.length === 0
          ? 'No step has been recorded yet.'
          : `Recorded so far (do not add these again):\n${steps.map((s, i) => `${i + 1}. ${s.title}`).join('\n')}${overview ? '\nThe overview is recorded.' : ''}`,
    })
    return { overview, steps }
  } catch (error) {
    return {
      overview,
      steps,
      modelError: error instanceof Error ? error.message : String(error),
    }
  }
}
