// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Cascadia PLM LLC

/**
 * SolidCraft authoring bench: take the parts of a finished lab run and have a
 * model build each one again as a SolidCraft command script, with the same
 * specification and the same attempt budget the FreeCAD agent had.
 *
 *   node scripts/app-tsx.mjs scripts/design-engine-lab/solidcraft-bench.ts \
 *     --run lab-runs/<run dir> [--model claude-opus-5-5] [--limit 6]
 *
 * This is an experiment, not a product path: it answers "how does authoring
 * against SolidCraft's command set compare with authoring FreeCAD Python" with
 * numbers from the same parts — first-try rate, attempts, time, tokens — and
 * leaves a STEP, a parametric .sc design and a picture per part to look at.
 *
 * Needs SolidCraft's CLI (SOLIDCRAFT_CLI, or the default Windows install) and
 * DE_LAB_KEY_FILE / ANTHROPIC_API_KEY.
 */

import { spawnSync } from 'node:child_process'
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import Anthropic from '@anthropic-ai/sdk'

function arg(name: string, fallback?: string): string | undefined {
  const i = process.argv.indexOf(`--${name}`)
  return i >= 0 ? process.argv[i + 1] : fallback
}

const runDir = resolve(arg('run') ?? '')
const model = arg('model', 'claude-opus-5-5')!
const limit = Number(arg('limit', '8'))
const maxAttempts = Number(arg('attempts', '6'))
const cli =
  process.env.SOLIDCRAFT_CLI ?? 'C:/Program Files/SolidCraft/solidcraft-cli.exe'

if (!existsSync(join(runDir, 'session.json')) || !existsSync(cli)) {
  console.error('Need --run <lab run dir with session.json> and SolidCraft CLI')
  process.exit(2)
}
if (!process.env.ANTHROPIC_API_KEY && process.env.DE_LAB_KEY_FILE) {
  process.env.ANTHROPIC_API_KEY = readFileSync(
    process.env.DE_LAB_KEY_FILE,
    'utf8',
  ).trim()
}

const SYSTEM = `You are a senior mechanical design engineer who models parts as SolidCraft command scripts. SolidCraft is a parametric CAD program; a script is a JSON array of {"command", "params"} steps, executed headless in order. Units are millimetres, Z is up. You produce manufacturable solid geometry.

## Your job
Write a script that builds the requested part as ONE body, run it with the run_solidcraft_script tool, read the report, and fix whatever it flags. Repeat until the report is ok AND the measured volume, bounding box and cylinder count match what you computed from the specification. Then stop calling tools and reply with one or two sentences: what you built and its overall dimensions.

## Conventions
- Canonical pose: base or mounting face on Z=0, footprint centred on the origin, principal axis along +Z for turned parts.
- Put key dimensions in named parameters first and use them in expressions, so the model is parametric:
  {"command":"parameters.add","params":{"name":"L","expression":"40 mm"}}
  Any numeric field may then be an expression string: "L/2 - 6". Edge and face PICKS must be plain numbers.
- Name every feature ("name":"MountHole") with unique names.
- Before running, work out the expected volume and bounding box by hand; compare with the report.

## Commands (prefer primitives; sketch only when the profile is not a box or a circle)
- solid.box {length (X), width (Y), height (Z), center:[x,y,z] | corner:[x,y,z], operation?: "new"|"join"|"cut", name, body_name?}
- solid.cylinder {diameter | radius, height, base:[x,y,z] (centre of the bottom), axis?: "X"|"Y"|"Z" (default Z), operation: "new"|"join"|"cut", name}  — always pass operation. A cutting cylinder should overshoot the faces it passes through.
- solid.hole {position:[x,y,z] ON a face, diameter | clearance:"M3", depth? (default through all), type?: "simple"|"counterbore"|"countersink" (counterbore needs cb_diameter, cb_depth; countersink needs cs_diameter, cs_angle), name}
- solid.fillet {edges:[[x,y,z]], radius, name} and solid.chamfer {edges:[[x,y,z]], distance, name} — each pick is a point ON the edge (its midpoint); it snaps to the nearest edge and takes the tangent chain. Fillet outside edges before shelling; keep radii under half the shortest adjoining edge.
- solid.shell {faces:[[x,y,z]] (a point on each face to remove), thickness, name}
- solid.pattern.rectangular {features:[names], dir1:[x,y,z], count1, spacing1, dir2?, count2?, spacing2?, name}
- solid.pattern.circular {features:[names], axis:"Z"|{origin:[x,y,z],dir:[x,y,z]}, count, name}
- solid.mirror {features:[names] | bodies:[names], plane:"XY"|"XZ"|"YZ", combine?: true, name}
- plastic.boss {position:[x,y,z] on a face, diameter, height, hole_diameter?, hole_depth?, fillet?, name}
- Sketch route: sketch.create {plane:"XY"|"XZ"|"YZ", offset?, name} → drawing commands → sketch.finish {} → solid.extrude {distance, operation?: "new"|"join"|"cut", direction?: "positive"|"negative"|"symmetric", through_all?: true, name}
  - sketch.rectangle.center {center:[x,y], corner:[x,y]}, sketch.rectangle.two_point {p0:[x,y], p1:[x,y]}, sketch.circle.center {center:[x,y], radius}, sketch.line {points:[[x,y],[x,y],...]} (close the loop by repeating the first point), sketch.slot.center_to_center {p0:[x,y], p1:[x,y], width}
  - Sketch axes: on "XY" sketch x,y = world +X,+Y (normal +Z); on "XZ" sketch x = +X, sketch y = world -Z (normal +Y); on "YZ" sketch x = +Y, sketch y = +Z (normal +X).
  - solid.extrude takes every closed region of the sketch; a region inside another is a hole in it.
- Booleans between a primitive and curved faces can fail ("planar faces only"); use a sketch profile and an extrude cut instead.
- Threads are not modelled: use plain holes at nominal or clearance diameter.

## Reading the report
ok:false carries the failing step index, the command and the error — fix that step. ok:true carries each body's volume, bounding box and face counts by type (a through-hole adds one cylinder face, sometimes two). A cut that leaves the volume unchanged has MISSED even though it reported success; a join that adds a second body did not touch the first. One body is required. Your attempt budget is limited and stated in the task.`

interface Node {
  tempId: string
  name: string
  partType?: string
  isNew?: boolean
  material?: string
  rationale?: string
  cadGenerationHint?: string
  manufacturingConstraints?: unknown
  interfaces?: Array<any>
  children: Array<Node>
  cadGeneration?: {
    status: string
    iterations?: number
    generationMethod?: string
    boundingBox?: Record<string, number>
  }
}

function run(args: Array<string>, cwd: string) {
  return spawnSync(cli, args, {
    cwd,
    encoding: 'utf8',
    timeout: 180_000,
    env: { ...process.env, SOLIDCRAFT_GPU: 'cpu' },
  })
}

async function main() {
  // The same specification text the FreeCAD agent models from.
  const enginePackage = '@cascadia/design-engine'
  const { buildCadPrompt } = await import(
    `${enginePackage}/cad-generation/prompt-builder`
  )
  const session = JSON.parse(readFileSync(join(runDir, 'session.json'), 'utf8'))
  const root: Node = session.artifacts.bom.rootAssembly

  const parts: Array<{ node: Node; parent?: Node }> = []
  const walk = (node: Node, parent?: Node) => {
    if (node.cadGeneration?.generationMethod === 'freecad') {
      parts.push({ node, parent })
    }
    node.children.forEach((child) => walk(child, node))
  }
  walk(root)

  const outDir = join(
    runDir,
    `solidcraft-bench-${model.replace('claude-', '')}`,
  )
  mkdirSync(outDir, { recursive: true })
  const client = new Anthropic()
  const results: Array<Record<string, unknown>> = []

  for (const { node, parent } of parts.slice(0, limit)) {
    const safe = node.name.replace(/[^a-zA-Z0-9_-]+/g, '_')
    const dir = join(outDir, safe)
    mkdirSync(dir, { recursive: true })
    const specification: string = buildCadPrompt({
      partName: node.name,
      partDescription: node.rationale || node.name,
      material: node.material,
      interfaces: (node.interfaces ?? []).map((i: any) => ({
        description: i.description,
        mateType: i.mateType,
        geometry: i.geometry,
        locationHint: i.locationHint,
      })),
      parentAssemblyName: parent?.name,
      parentAssemblyDescription: parent?.rationale,
      manufacturingConstraints: node.manufacturingConstraints,
      cadGenerationHint: node.cadGenerationHint,
      isPurchasedReference: node.partType === 'Purchase',
    })
    writeFileSync(join(dir, 'specification.txt'), specification)

    const started = Date.now()
    let attempts = 0
    let lastOk: Record<string, unknown> | null = null
    let lastError = ''
    const usage = { input: 0, output: 0 }
    const messages: Array<Anthropic.MessageParam> = [
      {
        role: 'user',
        content: `## Part specification\n${specification}\n\n## Task\nModel this part as a SolidCraft command script and run it with run_solidcraft_script. You have ${maxAttempts} attempts. When the report is ok and the geometry matches the specification, stop calling tools and reply with a one- or two-sentence summary.`,
      },
    ]

    for (let turn = 0; turn < maxAttempts + 2; turn++) {
      const response = await client.messages
        .stream({
          model,
          max_tokens: 16384,
          system: SYSTEM,
          cache_control: { type: 'ephemeral' },
          tools: [
            {
              name: 'run_solidcraft_script',
              description:
                'Run a complete SolidCraft command script headlessly and report what it built: the failing step and error, or each body with volume, bounding box and face counts.',
              input_schema: {
                type: 'object',
                properties: {
                  script: {
                    type: 'array',
                    description:
                      'The whole script: an array of {"command": string, "params": object} steps.',
                    items: { type: 'object' },
                  },
                  notes: { type: 'string' },
                },
                required: ['script'],
              },
            },
          ],
          messages,
        } as never)
        .finalMessage()
      usage.input +=
        response.usage.input_tokens +
        (response.usage.cache_read_input_tokens ?? 0) +
        (response.usage.cache_creation_input_tokens ?? 0)
      usage.output += response.usage.output_tokens
      messages.push({ role: 'assistant', content: response.content })
      if (response.stop_reason !== 'tool_use') break

      const toolResults: Array<Anthropic.ToolResultBlockParam> = []
      for (const block of response.content) {
        if (block.type !== 'tool_use') continue
        let report: Record<string, unknown>
        if (attempts >= maxAttempts) {
          report = { ok: false, error: 'The attempt budget is spent.' }
        } else {
          attempts++
          const script = (block.input as { script?: unknown }).script
          writeFileSync(
            join(dir, `attempt-${attempts}.json`),
            JSON.stringify(script, null, 1),
          )
          const built = run(
            [
              'run',
              `attempt-${attempts}.json`,
              '--param-check',
              'strict',
              '--out',
              'part.step',
              '--save',
              'part.sc',
            ],
            dir,
          )
          if (built.status !== 0) {
            lastError = (built.stderr || built.stdout || 'failed')
              .trim()
              .slice(-1500)
            report = {
              ok: false,
              attempt: attempts,
              attemptsRemaining: maxAttempts - attempts,
              error: lastError,
            }
          } else {
            const measured = run(
              ['eval', 'part.sc', '--json-out', 'eval.json'],
              dir,
            )
            let bodies: Array<any> = []
            try {
              bodies = JSON.parse(
                readFileSync(join(dir, 'eval.json'), 'utf8').replace(
                  /^\uFEFF/,
                  '',
                ),
              ).bodies
            } catch {
              lastError = (measured.stderr || 'could not measure')
                .trim()
                .slice(-800)
            }
            lastOk = {
              attempt: attempts,
              bodies: bodies.map((b) => ({
                name: b.name,
                volume_mm3: Math.round(b.volume_mm3 * 10) / 10,
                bbox: b.bbox,
                faces: b.faces,
                face_types: b.face_types,
                closed: b.closed,
              })),
            }
            report = {
              ok: true,
              attemptsRemaining: maxAttempts - attempts,
              ...lastOk,
              warnings: (built.stderr || '').trim().slice(-600) || undefined,
              guidance:
                bodies.length === 1
                  ? 'Compare volume, bounding box and cylinder count with the specification. If they match, stop and summarize; otherwise revise.'
                  : `The script produced ${bodies.length} bodies; the part must be one body. Join them.`,
            }
          }
        }
        toolResults.push({
          type: 'tool_result',
          tool_use_id: block.id,
          content: JSON.stringify(report),
        })
      }
      messages.push({ role: 'user', content: toolResults })
    }

    if (lastOk) {
      run(
        [
          'snapshot',
          '--in',
          'part.sc',
          '--out',
          'part.png',
          '--view',
          'iso',
          '--width',
          '900',
          '--height',
          '700',
          '--no-grid',
        ],
        dir,
      )
    }
    const row = {
      part: node.name,
      solidcraft: {
        ok: !!lastOk,
        attempts,
        seconds: Math.round((Date.now() - started) / 1000),
        inputTokens: usage.input,
        outputTokens: usage.output,
        bodies: lastOk?.bodies,
        lastError: lastOk ? undefined : lastError,
      },
      freecad: {
        ok: node.cadGeneration?.status === 'complete',
        attempts: node.cadGeneration?.iterations,
        boundingBox: node.cadGeneration?.boundingBox,
      },
    }
    results.push(row)
    console.log(JSON.stringify(row))
  }

  writeFileSync(join(outDir, 'bench.json'), JSON.stringify(results, null, 2))
  console.log(`written to ${outDir}`)
  process.exit(0)
}

main().catch((error) => {
  console.error(error)
  process.exit(1)
})
