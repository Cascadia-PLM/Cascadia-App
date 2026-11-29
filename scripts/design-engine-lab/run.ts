// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Cascadia PLM LLC

/**
 * Design-engine lab: drive one collaborative design session from a brief to a
 * composed assembly with no browser and no HTTP server, and write down what
 * happened.
 *
 *   node scripts/app-tsx.mjs scripts/design-engine-lab/run.ts \
 *     --brief pan-tilt --model claude-opus-5-5 [--until bom|cad|assembly]
 *
 * It calls the same engine methods the SSE route does, in the same order, and
 * stands in for the user at the three places a session needs one: review
 * gates are confirmed as-is, materialization is executed, and clarification
 * questions are answered by a simulated user who knows only the brief's
 * persona. Everything else is the product's own code path.
 *
 * Environment:
 *   DATABASE_URL, RABBITMQ_URL, VAULT_ROOT   as for the app (a lab database!)
 *   DE_LAB_KEY_FILE                          file holding the Anthropic API key
 *   (or ANTHROPIC_API_KEY)
 *
 * Output: lab-runs/<stamp>-<brief>-<model>/ with events.jsonl, session.json,
 * summary.json, report.md and every generated STEP file.
 */

import {
  copyFileSync,
  existsSync,
  mkdirSync,
  readFileSync,
  writeFileSync,
} from 'node:fs'
import { spawnSync } from 'node:child_process'
import { basename, join, resolve } from 'node:path'
import Anthropic from '@anthropic-ai/sdk'
import { getBrief } from './briefs'
import { summarize } from './report'
import type { LabBrief } from './briefs'

function arg(name: string, fallback?: string): string | undefined {
  const i = process.argv.indexOf(`--${name}`)
  return i >= 0 ? process.argv[i + 1] : fallback
}

const briefId = arg('brief', 'pan-tilt')!
const model = arg('model', 'claude-opus-5-5')!
const until = arg('until', 'assembly') as
  'requirements' | 'bom' | 'cad' | 'assembly'
const resumeSessionId = arg('session')
const label = arg('label', '')

const keyFile = process.env.DE_LAB_KEY_FILE
if (!process.env.ANTHROPIC_API_KEY && keyFile) {
  process.env.ANTHROPIC_API_KEY = readFileSync(keyFile, 'utf8').trim()
}
if (!process.env.ANTHROPIC_API_KEY) {
  console.error('Set DE_LAB_KEY_FILE or ANTHROPIC_API_KEY')
  process.exit(2)
}
// The engine resolves its provider through loadProviderConfig; with no
// ai_settings row in the lab database that falls through to these.
process.env.ANTHROPIC_MODEL = model
if (
  /cascadia$/.test(process.env.DATABASE_URL ?? '') &&
  !process.env.DE_LAB_ALLOW_DEV_DB
) {
  // dotenv has not run yet when DATABASE_URL comes from .env; re-checked below.
}

const stamp = new Date().toISOString().replace(/[:.]/g, '-').slice(0, 19)
const outDir = resolve(
  'lab-runs',
  `${stamp}-${briefId}-${model.replace('claude-', '')}${label ? `-${label}` : ''}`,
)
mkdirSync(join(outDir, 'step'), { recursive: true })

const eventsPath = join(outDir, 'events.jsonl')
const events: Array<Record<string, unknown>> = []
function log(line: string) {
  console.log(`[${new Date().toISOString().slice(11, 19)}] ${line}`)
}
function record(stage: string, event: Record<string, unknown>) {
  const row: Record<string, unknown> = { t: Date.now(), stage, ...event }
  // Artifact payloads are the session itself, saved once at the end.
  if (row.type === 'artifact_update') delete row.artifacts
  events.push(row)
  writeFileSync(eventsPath, JSON.stringify(row) + '\n', { flag: 'a' })
}

async function main() {
  // Computed specifiers, as scripts/snapshot-openapi.ts does: the root tsconfig
  // type-checks scripts/ and cannot resolve a module package's own `@/`
  // imports, so a literal import of the composition root would drag the whole
  // module into a program that cannot compile it. tsx resolves these at run
  // time under the app's tsconfig (scripts/app-tsx.mjs).
  const appRoot = '../../cascadia-app/src'
  const { registerModules } = await import(`${appRoot}/modules.server`)
  registerModules()

  // What the server entry does at start-up (cascadia-app/src/server/dev.ts):
  // importing the app registers core's item types and routes after the
  // modules, and the registry loads their runtime configuration. Without it
  // materialization fails on the first ItemService.create.
  await import('@cascadia/api/server')
  const { ItemTypeRegistry } = await import('@cascadia/api/items/registry')
  await ItemTypeRegistry.initialize()

  const { db } = await import('@cascadia/api/db')
  const { ensureDomainEventSequencing } =
    await import('@cascadia/api/events/sequencing')
  await ensureDomainEventSequencing(db)
  if (!/delab|lab|test/.test(process.env.DATABASE_URL ?? '')) {
    throw new Error(
      'Refusing to run: DATABASE_URL does not name a lab database (expected "lab" in its name).',
    )
  }
  const { users } = await import('@cascadia/api/db/schema/users')
  const { programs } = await import('@cascadia/api/db/schema/programs')
  const { vaultFiles } = await import('@cascadia/api/db/schema/vault')
  const { aiChatSessions, aiUsageLogs } =
    await import('@cascadia/api/db/schema/ai')
  const { and, eq, gte, inArray } = await import('drizzle-orm')
  const { ProgramService } =
    await import('@cascadia/api/services/ProgramService')
  const enginePackage = '@cascadia/design-engine'
  const { designEngine, DesignSessionService, MaterializationService } =
    await import(`${enginePackage}/design-engine`)

  const brief = getBrief(briefId)
  const startedAt = new Date()

  const [user] = await db.select().from(users).limit(1)
  if (!user)
    throw new Error('No user in the lab database — run npm run db:seed')

  let [program] = await db
    .select()
    .from(programs)
    .where(eq(programs.code, 'DELAB'))
    .limit(1)
  if (!program) {
    await ProgramService.create(
      {
        name: 'Design Engine Lab',
        code: 'DELAB',
        description: 'Design-engine evaluation runs',
      },
      user.id,
    )
    ;[program] = await db
      .select()
      .from(programs)
      .where(eq(programs.code, 'DELAB'))
      .limit(1)
  }
  if (!program) throw new Error('Could not create the lab program')

  // --isolate: hide what earlier lab runs left in the library, so this run
  // designs from scratch instead of finding the last run's parts and reusing
  // them. A soft delete of those designs' items — which is why it must not be
  // used while another lab run is still going.
  if (process.argv.includes('--isolate') && !resumeSessionId) {
    const { items } = await import('@cascadia/api/db/schema/items')
    const { designs } = await import('@cascadia/api/db/schema/designs')
    const { isNull } = await import('drizzle-orm')
    const labDesigns = await db
      .select({ id: designs.id })
      .from(designs)
      .where(eq(designs.programId, program.id))
    if (labDesigns.length > 0) {
      const hidden = await db
        .update(items)
        .set({ deletedAt: new Date() })
        .where(
          and(
            inArray(
              items.designId,
              labDesigns.map((d) => d.id),
            ),
            isNull(items.deletedAt),
          ),
        )
        .returning({ id: items.id })
      log(
        `isolated: hid ${hidden.length} items from ${labDesigns.length} earlier lab design(s)`,
      )
    }
  }

  // Each run talks through its own ai_chat_sessions row, because that is what
  // ai_usage_logs.session_id references: it is the only way to tell this
  // run's tokens from those of another run going on at the same time.
  let sessionId = resumeSessionId
  if (!sessionId) {
    const [chatSession] = await db
      .insert(aiChatSessions)
      .values({
        userId: user.id,
        programId: program.id,
        title: `Lab: ${brief.id} on ${model}`,
      })
      .returning()
    sessionId = (
      await designEngine.createSession({
        userId: user.id,
        programId: program.id,
        description: brief.description,
        aiChatSessionId: chatSession?.id,
      })
    ).sessionId as string
  }
  const usageSessionId: string | null =
    (await DesignSessionService.getById(sessionId))?.aiChatSessionId ?? null
  log(`session ${sessionId} — brief "${brief.id}" on ${model} → ${outDir}`)

  const simulator = new SimulatedUser(brief)
  const timings: Record<string, number> = {}

  /** Run one streaming stage to its end, answering clarifications. */
  async function runStage(
    name: string,
    start: () => AsyncIterable<Record<string, unknown>>,
  ): Promise<void> {
    const t0 = Date.now()
    for (let round = 0; round < 10; round++) {
      let text = ''
      const flush = () => {
        if (text.trim()) record(name, { type: 'llm_text', text })
        text = ''
      }
      for await (const event of start()) {
        if (event.type === 'llm_text') {
          text += String(event.text)
          continue
        }
        flush()
        record(name, event)
        if (event.type === 'tool_call') {
          log(`  ${name} → ${String(event.toolName)} ${brief1(event.args)}`)
        } else if (event.type === 'error') {
          log(`  ${name} ERROR: ${String(event.message)}`)
        } else if (event.type === 'stage_complete') {
          log(`  ${name} ✓ ${String(event.summary)}`)
        }
      }
      flush()

      const session = await DesignSessionService.getById(sessionId)
      const pending = session?.artifacts?.pendingClarification
      if (!session?.artifacts || !pending) break

      const answer = await simulator.answer(
        pending.question,
        pending.options,
        pending.multiSelect,
      )
      log(`  ${name} ? ${pending.question}\n      ↳ ${answer}`)
      record(name, {
        type: 'clarification_answered',
        question: pending.question,
        options: pending.options,
        answer,
      })
      await DesignSessionService.updateArtifacts(
        sessionId,
        {
          ...session.artifacts,
          clarifications: [
            ...session.artifacts.clarifications,
            {
              questionId: pending.id,
              question: pending.question,
              options: pending.options,
              multiSelect: pending.multiSelect,
              answer,
              answeredAt: new Date().toISOString(),
              stage: session.stage as never,
            },
          ],
          pendingClarificationId: undefined,
          pendingClarification: undefined,
        },
        session.artifactsVersion,
      )
    }
    timings[name] = (timings[name] ?? 0) + (Date.now() - t0)
  }

  const stageOf = async () =>
    (await DesignSessionService.getById(sessionId))?.stage ?? 'unknown'
  const fail = async (what: string) => {
    throw new Error(`${what} — session is at "${await stageOf()}"`)
  }
  const stream = (g: AsyncIterable<unknown>) =>
    g as AsyncIterable<Record<string, unknown>>

  let failure: string | null = null
  try {
    let stage = await stageOf()

    if (stage === 'idle' || stage === 'toolset_establishment') {
      await runStage('toolset', () =>
        stream(designEngine.runToolsetEstablishmentStage(sessionId)),
      )
      if ((await stageOf()) !== 'toolset_review')
        await fail('Toolset stage did not reach review')
      await designEngine.confirmStage(sessionId, 'toolset')
    }

    stage = await stageOf()
    if (stage === 'requirements_drafting') {
      await runStage('requirements', () =>
        stream(designEngine.runRequirementsStage(sessionId)),
      )
      if ((await stageOf()) !== 'requirements_review')
        await fail('Requirements stage did not reach review')
      await designEngine.confirmStage(sessionId, 'requirements', {
        force: true,
      })
    }

    if (until !== 'requirements') {
      stage = await stageOf()
      if (stage === 'bom_drafting') {
        await runStage('bom', () => stream(designEngine.runBomStage(sessionId)))
        if ((await stageOf()) !== 'bom_review')
          await fail('BOM stage did not reach review')
      }
    }

    if (until === 'cad' || until === 'assembly') {
      stage = await stageOf()
      if (stage === 'bom_review') {
        await designEngine.confirmStage(sessionId, 'bom', { force: true })
        stage = await stageOf()
      }
      if (stage === 'materialization') {
        const t0 = Date.now()
        const session = await DesignSessionService.getById(sessionId)
        const result = await MaterializationService.execute(session, user.id)
        timings.materialization = Date.now() - t0
        record('materialization', {
          type: 'materialized',
          designId: result.designId,
          ecoId: result.ecoId ?? null,
          items: result.createdItems.length,
        })
        log(
          `  materialized ${result.createdItems.length} items (design ${result.designId}, eco ${result.ecoId ?? 'none'})`,
        )
      }
      // Materialization marks the session complete (it was once the last
      // stage); the workspace then offers CAD generation from its result
      // panel, and the CAD stage moves the session on itself. Follow the
      // same path: run CAD whenever there is a materialized BOM without CAD.
      stage = await stageOf()
      const materialized = await DesignSessionService.getById(sessionId)
      const anyFailed = (node: any): boolean =>
        node?.cadGeneration?.status === 'failed' ||
        (node?.children ?? []).some(anyFailed)
      const cadPending =
        !!materialized?.artifacts?.materializationResult &&
        (!materialized.artifacts.cadGenerationState?.completedAt ||
          anyFailed(materialized.artifacts.bom?.rootAssembly))
      if (stage === 'cad_generation' || cadPending) {
        await runStage('cad', () =>
          stream(designEngine.runCadGenerationStage(sessionId)),
        )
        if ((await stageOf()) !== 'cad_review')
          await fail('CAD stage did not reach review')
      }
    }

    if (until === 'assembly') {
      stage = await stageOf()
      if (stage === 'cad_review') {
        await designEngine.confirmStage(sessionId, 'cad')
        stage = await stageOf()
      }
      if (stage === 'assembly_composition') {
        await runStage('assembly', () =>
          stream(designEngine.runAssemblyCompositionStage(sessionId)),
        )
      }
    }
  } catch (error) {
    failure =
      error instanceof Error ? (error.stack ?? error.message) : String(error)
    // Typed errors carry what failed in fields the stack does not show.
    const extra = Object.fromEntries(
      Object.entries(error as Record<string, unknown>).filter(
        ([key]) => key !== 'stack' && key !== 'message',
      ),
    )
    if (Object.keys(extra).length > 0) {
      failure += `
${JSON.stringify(extra, null, 1).slice(0, 3000)}`
    }
    log(`RUN FAILED: ${failure}`)
  }

  // ── Write-up ────────────────────────────────────────────────────────────
  const session = await DesignSessionService.getById(sessionId)
  writeFileSync(join(outDir, 'session.json'), JSON.stringify(session, null, 2))

  // Copy every generated STEP out of the vault, named for its part.
  const stepFiles: Record<string, string> = {}
  const keys = new Map<string, string>()
  const walk = (node: any) => {
    const key =
      node.cadGeneration?.stepFileKey ??
      node.assemblyComposition?.assemblyStepFileKey
    if (key) keys.set(key, node.name)
    for (const child of node.children ?? []) walk(child)
  }
  if (session?.artifacts?.bom) walk(session.artifacts.bom.rootAssembly)
  if (keys.size > 0) {
    const rows = await db
      .select({ id: vaultFiles.id, storagePath: vaultFiles.storagePath })
      .from(vaultFiles)
      .where(inArray(vaultFiles.id, [...keys.keys()]))
    const vaultRoot = resolve(process.env.VAULT_ROOT ?? './vault')
    for (const row of rows) {
      const name = (keys.get(row.id) ?? row.id).replace(/[^a-zA-Z0-9_-]+/g, '_')
      const src = join(vaultRoot, row.storagePath)
      const dest = join(outDir, 'step', `${name}.step`)
      if (existsSync(src)) {
        copyFileSync(src, dest)
        stepFiles[row.id] = dest
      }
    }
  }

  // Pictures, when SolidCraft's CLI is available: one iso view per STEP, so a
  // run can be reviewed by eye without opening a CAD program. Optional — the
  // numbers in the report do not depend on it.
  const snapshotCli = findSolidcraftCli()
  if (snapshotCli && Object.keys(stepFiles).length > 0) {
    mkdirSync(join(outDir, 'png'), { recursive: true })
    for (const stepPath of Object.values(stepFiles)) {
      const png = join(
        outDir,
        'png',
        basename(stepPath).replace(/\.step$/i, '.png'),
      )
      const shot = spawnSync(
        snapshotCli,
        [
          'snapshot',
          '--in',
          stepPath,
          '--out',
          png,
          '--view',
          'iso',
          '--width',
          '900',
          '--height',
          '700',
          '--no-grid',
        ],
        {
          env: { ...process.env, SOLIDCRAFT_GPU: 'cpu' },
          timeout: 120_000,
          encoding: 'utf8',
        },
      )
      if (shot.status !== 0)
        log(
          `  snapshot failed for ${basename(stepPath)}: ${(shot.stderr || '').trim().slice(0, 200)}`,
        )
    }
  }

  // This run's rows only, when it has a chat session to tell them by.
  const usageRows = await db
    .select()
    .from(aiUsageLogs)
    .where(
      usageSessionId
        ? and(
            eq(aiUsageLogs.sessionId, usageSessionId),
            gte(aiUsageLogs.timestamp, startedAt),
          )
        : gte(aiUsageLogs.timestamp, startedAt),
    )
  const summary = summarize({
    brief,
    model,
    sessionId,
    session,
    events,
    timings,
    usageRows: usageRows.map((r) => ({
      model: r.model,
      inputTokens: r.inputTokens ?? 0,
      outputTokens: r.outputTokens ?? 0,
      durationMs: r.durationMs ?? 0,
    })),
    simulatorUsage: simulator.usage,
    stepFiles,
    failure,
  })
  writeFileSync(
    join(outDir, 'summary.json'),
    JSON.stringify(summary.json, null, 2),
  )
  writeFileSync(join(outDir, 'report.md'), summary.markdown)
  console.log('\n' + summary.markdown)
  log(`written to ${outDir}`)
  process.exit(failure ? 1 : 0)
}

/** SolidCraft's CLI, from SOLIDCRAFT_CLI or its default install location. */
function findSolidcraftCli(): string | null {
  const candidates = [
    process.env.SOLIDCRAFT_CLI,
    'C:/Program Files/SolidCraft/solidcraft-cli.exe',
    '/usr/bin/solidcraft-cli',
    '/usr/local/bin/solidcraft-cli',
  ]
  return (
    candidates.find((path): path is string => !!path && existsSync(path)) ??
    null
  )
}

function brief1(value: unknown): string {
  const s = String(JSON.stringify(value))
  return s.length > 140 ? s.slice(0, 137) + '…' : s
}

/** Answers clarification questions as the brief's user would. */
class SimulatedUser {
  private client = new Anthropic()
  usage = { inputTokens: 0, outputTokens: 0, calls: 0 }
  constructor(private brief: LabBrief) {}

  async answer(
    question: string,
    options?: Array<string>,
    multiSelect?: boolean,
  ): Promise<string> {
    const response = await this.client.messages.create({
      model: 'claude-opus-5-5',
      max_tokens: 2000,
      output_config: { effort: 'low' },
      system:
        'You are playing the user of an AI-assisted mechanical design tool. You asked for the product below and the assistant is asking you a clarifying question. Answer as that user: briefly, decisively, from the facts you know. If offered options, answer with the exact text of the option(s) that fit, adding a short note only when none fits. If you do not know, say the assistant should use its best engineering judgement. Reply with the answer only.',
      messages: [
        {
          role: 'user',
          content: `## What I asked for\n${this.brief.description}\n\n## What I know\n${this.brief.persona}\n\n## The assistant's question\n${question}${
            options?.length
              ? `\n\nOptions${multiSelect ? ' (more than one may apply)' : ''}:\n${options.map((o) => `- ${o}`).join('\n')}`
              : ''
          }`,
        },
      ],
    } as never)
    const message = response as unknown as Anthropic.Message
    this.usage.inputTokens += message.usage.input_tokens
    this.usage.outputTokens += message.usage.output_tokens
    this.usage.calls++
    return message.content
      .filter((b): b is Anthropic.TextBlock => b.type === 'text')
      .map((b) => b.text)
      .join('')
      .trim()
  }
}

main().catch((error) => {
  console.error(error)
  process.exit(1)
})
