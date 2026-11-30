// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Cascadia PLM LLC

/**
 * Assembly Planner
 *
 * Uses an LLM to plan how child parts go together within an assembly. The
 * planner is shown each child's bounds and interface frames (where a feature
 * is in the part's own coordinates and which way it faces) and answers with
 * *mates* — this interface meets that one — wherever frames exist, and with an
 * explicit transform otherwise. `assembly-plan-resolver.ts` turns the mates
 * into exact transforms; the model is never asked to compose rotations, and
 * never asked to write code.
 *
 * The placements that come out are the whole output: the render worker
 * positions the real STEP geometry from them, and `assembly-script.ts`
 * serializes them to a FreeCAD script for the record.
 */

import { EventType, chat, toolDefinition } from '@tanstack/ai'
import { z } from 'zod'
import {
  parseRawPlacements,
  resolveAssemblyPlan,
} from './assembly-plan-resolver'
import type { BomNodeDraft } from '@/design-engine/types'
import type { Frame } from './mate-solver'
import type { AssemblyPlan, BoundingBox3D } from './types'
import type { UsageAccumulator } from '@/ai/usage'
import { getAdapter, loadProviderConfig } from '@/ai/adapters'
import { maxOutputTokens } from '@/ai/chat-options'

export interface AssemblyClarificationRequest {
  questionId: string
  question: string
  options?: Array<string>
  multiSelect?: boolean
}

export interface PlanAssemblyOptions {
  /** Per-assembly user feedback to address in the plan */
  userNotes?: Array<string>
  /** Previously answered clarifications (fed back into the prompt on resume) */
  priorClarifications?: Array<{ question: string; answer: string }>
  /**
   * When provided, the planner may ask the user a clarification instead of
   * planning; planAssembly then returns null and the caller pauses the stage.
   */
  onClarification?: (request: AssemblyClarificationRequest) => void
  /**
   * Where this call's tokens are counted. The planner never writes a row: a
   * stage plans one assembly per node and those are one *run*, the way the
   * BOM stage's several passes are, so the caller owns one accumulator across
   * every call and writes the single row itself. Omitted, the call is
   * unmetered — which is what every call was before AI2-6.
   */
  usage?: UsageAccumulator
  /**
   * Told which provider/model actually served the call, because
   * `UsageAccumulator` carries token counts and nothing else, and the config
   * is resolved in here rather than by the caller. Fires once, before the
   * request goes out — so a caller that never sees it knows no tokens were
   * spent and has no row to write.
   */
  onProviderResolved?: (resolved: {
    provider: string | null
    model: string | null
  }) => void
  /**
   * Caller's abort signal. Chained into the chat request, so a cancelled
   * stage stops paying for a stream nobody is reading.
   */
  signal?: AbortSignal
  /**
   * A previous plan for this assembly and what was wrong with it: unresolved
   * mates, and the interference the worker measured on the placed solids.
   * Given, the planner revises that plan rather than starting over.
   */
  revision?: {
    previousPlanJson: string
    findings: Array<string>
  }
}

export interface AssemblyChildData {
  tempId: string
  name: string
  stepFileKey: string
  /** How many of this child the assembly holds; each needs its own placement. */
  quantity?: number
  /** What kind of thing it is, for the planner's judgement. */
  partType?: string
  boundingBox?: BoundingBox3D
  /**
   * Where each interface sits in the child's own coordinates. Present for
   * parts whose CAD script declared them; a child without frames can only be
   * placed with an explicit transform.
   */
  frames?: Array<{ id: string } & Frame>
  interfaces: Array<{
    id: string
    description: string
    mateType: string
    locationHint: string
    geometry: {
      shape: string
      nominalDimensions: Record<string, number>
      units: string
    }
  }>
}

/**
 * Thinking is always on for current Claude models and counts against the
 * output cap; a multi-part plan with mates needs the room.
 */
const PLAN_MAX_TOKENS = 24_000

export class AssemblyPlanner {
  /**
   * Plan assembly composition using LLM analysis.
   *
   * Returns null when the planner asked the user a clarification instead of
   * producing a plan (only possible when options.onClarification is given).
   */
  static async planAssembly(
    assemblyNode: BomNodeDraft,
    childData: Array<AssemblyChildData>,
    designContext?: string,
    programId?: string,
    options?: PlanAssemblyOptions,
  ): Promise<AssemblyPlan | null> {
    const providerConfig = await loadProviderConfig(programId)
    options?.onProviderResolved?.({
      provider: providerConfig.provider,
      model: providerConfig.model,
    })
    const adapter = getAdapter(providerConfig)

    const prompt = buildAssemblyPlanPrompt(
      assemblyNode,
      childData,
      designContext,
      options?.userNotes,
      options?.priorClarifications,
      options?.revision,
    )

    const messages = [{ role: 'user' as const, content: prompt }]

    // Clarification escape hatch: the planner may ask the user one question
    // instead of guessing (e.g. ambiguous orientation with no mappings).
    const clarificationRef: { request: AssemblyClarificationRequest | null } = {
      request: null,
    }
    const tools = options?.onClarification
      ? [
          toolDefinition({
            name: 'ask_assembly_clarification',
            description:
              'Ask the user a clarification question about how this assembly should be composed, when the interfaces/mappings are too ambiguous to plan confidently. Use sparingly — only when a wrong guess would produce an unusable assembly. ALWAYS provide `options` when the answer is a known choice from a finite set.',
            inputSchema: z.object({
              question: z
                .string()
                .describe(
                  'The question to ask the user. Keep it concise — options are rendered separately.',
                ),
              options: z
                .array(z.string())
                .optional()
                .describe('Suggested answers, presented as buttons.'),
              multiSelect: z
                .boolean()
                .optional()
                .describe('True when more than one option can apply.'),
            }),
            outputSchema: z.object({ acknowledged: z.boolean() }),
          }).server((input) => {
            if (!clarificationRef.request) {
              clarificationRef.request = {
                questionId: crypto.randomUUID(),
                question: input.question,
                options: input.options,
                multiSelect: input.multiSelect,
              }
            }
            return { acknowledged: true }
          }),
        ]
      : undefined

    // Own controller, aborted by the caller's signal: `chat` takes a
    // controller rather than a signal, and the planner has no other reason to
    // abort, so this is a straight forward of the caller's decision.
    const abortController = new AbortController()
    if (options?.signal) {
      if (options.signal.aborted) abortController.abort()
      else {
        options.signal.addEventListener('abort', () => abortController.abort())
      }
    }

    const stream = chat({
      adapter,
      systemPrompts: [ASSEMBLY_SYSTEM_PROMPT],
      messages,
      ...(tools ? { tools } : {}),
      // One plan per assembly node, never a conversation to resume.
      threadId: `assembly-plan-${assemblyNode.tempId}-${crypto.randomUUID()}`,
      modelOptions: maxOutputTokens(adapter, PLAN_MAX_TOKENS),
      abortController,
    })

    // The plan is the newest message that said anything: a turn that asks a
    // clarifying question first opens a second message for its answer.
    let fullResponse = ''
    let currentMessageId: string | undefined
    for await (const chunk of stream) {
      // Before the breaks below: a clarification round and an abort both still
      // spent whatever the model had already billed for.
      options?.usage?.observe(chunk)
      if (clarificationRef.request) break
      if (chunk.type === EventType.TEXT_MESSAGE_CONTENT) {
        if (chunk.messageId !== currentMessageId) {
          currentMessageId = chunk.messageId
          fullResponse = ''
        }
        fullResponse += chunk.delta
      }
    }

    if (clarificationRef.request) {
      options?.onClarification?.(clarificationRef.request)
      return null
    }

    return parseAssemblyPlan(assemblyNode.tempId, fullResponse, childData)
  }
}

const ASSEMBLY_SYSTEM_PROMPT = `You are a mechanical engineer planning how the parts of one assembly go together. You decide which feature of each part meets which feature of another; the exact position and orientation that follows from that is computed for you, so do not do rotation arithmetic in your head when a mate can express it.

## What you are given
For every child part: its bounding box in its OWN coordinates (min and max corners, mm), its quantity, and its interfaces. An interface that has a frame is listed with an origin (a point on the feature, in the part's coordinates) and an axis (the direction the feature faces, pointing out of the part), and sometimes an xAxis (a reference direction in the mating plane). Each part's STEP is in the pose those coordinates describe.

## How to place a part
Each instance of each child gets exactly one placement, in one of two modes.

**mode "mate"** — preferred whenever both parts have a frame for the features that meet:
- "interfaceId": the interface on THIS part.
- "to": { tempId, instance, interfaceId } — the interface on a part that is placed (directly, or through its own chain of mates).
- "facing": "opposed" (default) when the two features face each other — two faces bolted together, a shaft into a bore, a plug into a socket. "aligned" when they face the same direction — a part sitting in a pocket that opens the way the part's own face does.
- The two origins are made to coincide and the axes opposed/aligned. If both frames have an xAxis, those are aligned too; otherwise rotation about the mate axis is arbitrary and you should set "twistDeg" (rotation about the target interface's axis, right-hand rule) to orient the part sensibly.
- "gapMm": separation along the target interface's axis; 0 is contact. Use it for a washer stack, a standoff, or clearance.
- "offset": {x,y,z} extra shift in assembly coordinates after the mate. Use it to put the instances of a repeated part at the positions of a pattern whose frame is the pattern centre.

**mode "fixed"** — an explicit transform, for the part everything else hangs from, and for parts with no usable frames:
- "transform.rotation" is Euler angles in degrees applied rotateX, then rotateY, then rotateZ about the GLOBAL axes through the origin; "transform.translation" (mm) is applied after. Work out where the part's bounding box lands after the rotation before choosing the translation.

**mode "omit"** — { "tempId", "mode": "omit", "reason" }: for a child that is listed under this assembly but is not physically part of it once built — a test or calibration coupon, an assembly jig, a spare, tooling, documentation. It is left out of the model. Never omit a part of the product itself because it is hard to place.

## Rules
- Exactly one part — normally the largest, or the one mounted to the outside world — is the base: give it mode "fixed" at the origin with zero rotation unless there is a reason not to. Every mate chain must lead back to a fixed part.
- A child with quantity N needs N placements, with "instance" 1..N, each somewhere different.
- Parts must not pass through each other. A fastener in its hole and a shaft in its bore touch; they do not overlap by more than a thread's depth. Think about which side of a face the mating part's material is on — that is what "opposed" versus "aligned" decides.
- Use the interface mappings to choose mates, but check them against the frames: a mapping tells you intent, the frames tell you geometry.
- If the composition is too ambiguous to plan confidently and the ask_assembly_clarification tool is available, call it ONCE instead of responding with JSON. Do not ask about anything the frames or mappings already settle.

Respond with ONLY a JSON object in this exact shape:
{
  "reasoning": "which part is the base and why; how each other part attaches",
  "placements": [
    { "tempId": "...", "instance": 1, "mode": "fixed",
      "transform": { "translation": {"x":0,"y":0,"z":0}, "rotation": {"x":0,"y":0,"z":0} } },
    { "tempId": "...", "instance": 1, "mode": "mate", "interfaceId": "...",
      "to": { "tempId": "...", "instance": 1, "interfaceId": "..." },
      "facing": "opposed", "twistDeg": 0, "gapMm": 0, "offset": {"x":0,"y":0,"z":0} }
  ]
}`

const num = (value: number) => (Math.round(value * 100) / 100).toString()
const vecText = (v: { x: number; y: number; z: number }) =>
  `(${num(v.x)}, ${num(v.y)}, ${num(v.z)})`
const frameText = (frame: Frame) =>
  `FRAME origin ${vecText(frame.origin)}, axis ${vecText(frame.axis)}${frame.xAxis ? `, xAxis ${vecText(frame.xAxis)}` : ''}`

function buildAssemblyPlanPrompt(
  assemblyNode: BomNodeDraft,
  childData: Array<AssemblyChildData>,
  designContext?: string,
  userNotes?: Array<string>,
  priorClarifications?: Array<{ question: string; answer: string }>,
  revision?: PlanAssemblyOptions['revision'],
): string {
  let prompt = `## Assembly: ${assemblyNode.name}\n`
  if (assemblyNode.rationale) {
    prompt += `Purpose: ${assemblyNode.rationale}\n`
  }
  if (designContext) {
    prompt += `Product context: ${designContext}\n`
  }
  if (userNotes && userNotes.length > 0) {
    prompt += `\n## User Feedback on This Assembly\nAddress each of these notes in your assembly plan:\n`
    for (const note of userNotes) {
      prompt += `- ${note}\n`
    }
  }
  if (priorClarifications && priorClarifications.length > 0) {
    prompt += `\n## Prior Clarifications\nYou already asked and the user answered — do NOT re-ask these:\n`
    for (const c of priorClarifications) {
      prompt += `- Q: ${c.question}\n  A: ${c.answer}\n`
    }
  }

  prompt += `\n## Child Parts\n`
  for (const child of childData) {
    const quantity = child.quantity ?? 1
    prompt += `\n### ${child.name} (tempId: ${child.tempId})\n`
    prompt += `Quantity: ${quantity}${quantity > 1 ? ` — place ${quantity} instances` : ''}${child.partType ? ` · ${child.partType}` : ''}\n`

    if (child.boundingBox) {
      const bb = child.boundingBox
      prompt += `Bounding box (own coordinates): min ${vecText({ x: bb.minX, y: bb.minY, z: bb.minZ })}, max ${vecText({ x: bb.maxX, y: bb.maxY, z: bb.maxZ })} — size ${num(bb.maxX - bb.minX)} × ${num(bb.maxY - bb.minY)} × ${num(bb.maxZ - bb.minZ)} mm\n`
    }

    const frames = new Map((child.frames ?? []).map((f) => [f.id, f]))
    if (child.interfaces.length > 0 || frames.size > 0) {
      prompt += `Interfaces:\n`
      const listed = new Set<string>()
      for (const iface of child.interfaces) {
        listed.add(iface.id)
        const dims = Object.entries(iface.geometry.nominalDimensions)
          .map(([k, v]) => `${k}=${v}${iface.geometry.units}`)
          .join(', ')
        const frame = frames.get(iface.id)
        prompt += `  - [${iface.id}] ${iface.description} (${iface.mateType}${dims ? `, ${dims}` : ''}) on ${iface.locationHint} — ${frame ? frameText(frame) : 'no frame (cannot be used in a mate)'}\n`
      }
      // Frames the CAD script declared beyond the BOM's interface list.
      for (const [id, frame] of frames) {
        if (listed.has(id)) continue
        prompt += `  - [${id}] ${frameText(frame)}\n`
      }
    } else {
      prompt += `Interfaces: none — place with mode "fixed" from its bounding box.\n`
    }
  }

  // Interface mappings
  if (
    assemblyNode.interfaceMappings &&
    assemblyNode.interfaceMappings.length > 0
  ) {
    prompt += `\n## Interface Mappings (how parts connect)\n`
    for (const mapping of assemblyNode.interfaceMappings) {
      const partA = childData.find((c) => c.tempId === mapping.partATempId)
      const partB = childData.find((c) => c.tempId === mapping.partBTempId)
      prompt += `- ${partA?.name ?? mapping.partATempId}[${mapping.interfaceAId}] ↔ ${partB?.name ?? mapping.partBTempId}[${mapping.interfaceBId}] (${mapping.mateType}): ${mapping.positioningIntent}\n`
    }
  }

  if (revision) {
    prompt += `\n## Your previous plan\n\`\`\`json\n${revision.previousPlanJson}\n\`\`\`\n`
    prompt += `\n## What was wrong with it\nThe plan was resolved and the parts placed; these problems were measured on the result. Fix each one, and keep the placements that were not implicated.\n`
    for (const finding of revision.findings) {
      prompt += `- ${finding}\n`
    }
    prompt += `\nRespond with the corrected plan — the complete JSON, every placement, not a diff.`
  } else {
    prompt += `\nGenerate the assembly plan: one placement per instance of every child.`
  }
  return prompt
}

/**
 * The outermost JSON object in a model's reply. A balanced-brace scan rather
 * than a greedy regex, so prose after the object (or braces inside the
 * reasoning string) does not corrupt the parse.
 */
function extractJsonObject(text: string): string | null {
  const start = text.indexOf('{')
  if (start < 0) return null
  let depth = 0
  let inString = false
  let escaped = false
  for (let i = start; i < text.length; i++) {
    const ch = text[i]
    if (inString) {
      if (escaped) escaped = false
      else if (ch === '\\') escaped = true
      else if (ch === '"') inString = false
      continue
    }
    if (ch === '"') inString = true
    else if (ch === '{') depth++
    else if (ch === '}') {
      depth--
      if (depth === 0) return text.slice(start, i + 1)
    }
  }
  return null
}

export function parseAssemblyPlan(
  assemblyTempId: string,
  response: string,
  childData: Array<AssemblyChildData>,
): AssemblyPlan {
  const json = extractJsonObject(response)
  if (!json) {
    throw new Error(
      'Failed to parse assembly plan: no JSON found in LLM response',
    )
  }

  let parsed: { reasoning?: unknown; placements?: unknown }
  try {
    parsed = JSON.parse(json) as { reasoning?: unknown; placements?: unknown }
  } catch {
    throw new Error('Failed to parse assembly plan JSON from LLM response')
  }

  return resolveAssemblyPlan(
    assemblyTempId,
    typeof parsed.reasoning === 'string' ? parsed.reasoning : '',
    parseRawPlacements(parsed.placements),
    childData.map((child) => ({
      tempId: child.tempId,
      name: child.name,
      stepFileKey: child.stepFileKey,
      quantity: Math.max(1, Math.round(child.quantity ?? 1)),
      frames: new Map(
        (child.frames ?? []).map((f) => [
          f.id,
          { origin: f.origin, axis: f.axis, xAxis: f.xAxis ?? null },
        ]),
      ),
    })),
  )
}
