// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Cascadia PLM LLC

/**
 * Compose a lab session's assemblies again, and nothing else.
 *
 *   node scripts/app-tsx.mjs scripts/design-engine-lab/recompose.ts \
 *     <session id> [--reset "Wheels,Safety"] [--model claude-opus-5-5] \
 *     [--label <text>]
 *
 * Replays the Assembly Composition stage against a session that has part
 * geometry, so a change to the planner can be judged by eye in minutes rather
 * than after the hours a full run takes. The stage only composes what is not
 * already composed: assemblies that failed, plus every assembly whose name
 * contains one of the `--reset` fragments — and every assembly above one of
 * those, since a parent is built from its children.
 *
 * Unlike `instructions-only.ts` this DOES save: the session's artifacts are
 * updated, and on a materialized session the composed STEPs are attached to
 * its items. The session's stage and status are put back as they were.
 *
 * Writes the composed STEPs, a picture of each when SolidCraft's CLI is
 * installed, and a summary to `lab-runs/<stamp>-recompose[-label]/`.
 */

import {
  copyFileSync,
  existsSync,
  mkdirSync,
  readFileSync,
  writeFileSync,
} from 'node:fs'
import { spawnSync } from 'node:child_process'
import { join, resolve } from 'node:path'

const sessionId = process.argv[2]
if (!sessionId || sessionId.startsWith('--')) {
  console.error(
    'Usage: recompose.ts <session id> [--reset "name,name"] [--model <id>] [--label <text>]',
  )
  process.exit(2)
}
const arg = (name: string) => {
  const at = process.argv.indexOf(`--${name}`)
  return at >= 0 ? process.argv[at + 1] : undefined
}
process.env.ANTHROPIC_MODEL = arg('model') ?? 'claude-opus-5-5'
const keyFile = process.env.DE_LAB_KEY_FILE
if (!process.env.ANTHROPIC_API_KEY && keyFile) {
  process.env.ANTHROPIC_API_KEY = readFileSync(keyFile, 'utf8').trim()
}
const resetFragments = (arg('reset') ?? '')
  .split(',')
  .map((s) => s.trim().toLowerCase())
  .filter(Boolean)
const label = arg('label')

interface LabNode {
  tempId: string
  name: string
  children: Array<LabNode>
  cadGeneration?: { stepFileKey?: string }
  assemblyComposition?: {
    status?: string
    deferred?: boolean
    deferReason?: string
    errorMessage?: string
    assemblyStepFileKey?: string
    assemblyPlan?: string
    verification?: { findings?: Array<string> }
  }
}

function log(line: string) {
  console.log(`[${new Date().toISOString().slice(11, 19)}] ${line}`)
}

async function main() {
  const appRoot = '../../cascadia-app/src'
  const { registerModules } = await import(`${appRoot}/modules.server`)
  registerModules()
  if (!/delab|lab|test/.test(process.env.DATABASE_URL ?? '')) {
    throw new Error(
      'Refusing to run: DATABASE_URL does not name a lab database (expected "lab" in its name).',
    )
  }
  const { db } = await import('@cascadia/api/db')
  const { vaultFiles } = await import('@cascadia/api/db/schema/vault')
  const { inArray } = await import('drizzle-orm')
  const enginePackage = '@cascadia/design-engine'
  const { runAssemblyCompositionStage } = await import(
    `${enginePackage}/design-engine/stages/assembly-composition`
  )
  const { DesignSessionService, DesignSessionFileService } = await import(
    `${enginePackage}/design-engine`
  )

  const session = await DesignSessionService.getById(sessionId)
  const root: LabNode | undefined = session?.artifacts?.bom?.rootAssembly
  if (!session || !root) {
    console.error('No such session, or it has no BOM.')
    process.exit(1)
  }
  const stageBefore = session.stage
  const statusBefore = session.status

  // Reset what was asked for, and everything above it.
  const reset = (node: LabNode): boolean => {
    const below = node.children.map(reset).some(Boolean)
    const named =
      node.children.length > 0 &&
      resetFragments.some((f) => node.name.toLowerCase().includes(f))
    if ((named || below) && node.assemblyComposition) {
      log(`reset: ${node.name}`)
      node.assemblyComposition = undefined
    }
    return named || below
  }
  reset(root)
  await DesignSessionService.updateArtifacts(sessionId, session.artifacts)

  const startedAt = Date.now()
  try {
    const events = runAssemblyCompositionStage(session, undefined, {
      unattended: true,
    })
    for await (const event of events) {
      if (event.type === 'llm_text') log(`  ${event.text}`)
      else if (event.type === 'error') log(`  ERROR ${event.message}`)
      else if (event.type === 'stage_complete') log(`✓ ${event.summary}`)
    }
  } finally {
    await DesignSessionService.updateStage(sessionId, stageBefore)
    await DesignSessionService.updateStatus(sessionId, statusBefore)
  }
  log(`${Math.round((Date.now() - startedAt) / 1000)} s`)

  // ── Write-up ────────────────────────────────────────────────────────────
  const after = await DesignSessionService.getById(sessionId)
  const afterRoot: LabNode = after.artifacts.bom.rootAssembly
  const stamp = new Date().toISOString().replace(/[:.]/g, '-').slice(0, 19)
  const outDir = resolve(
    'lab-runs',
    `${stamp}-recompose${label ? `-${label}` : ''}`,
  )
  mkdirSync(join(outDir, 'step'), { recursive: true })
  mkdirSync(join(outDir, 'png'), { recursive: true })

  const assemblies: Array<LabNode> = []
  const collect = (node: LabNode) => {
    if (node.assemblyComposition) assemblies.push(node)
    node.children.forEach(collect)
  }
  collect(afterRoot)

  const keys = new Map<string, string>()
  for (const node of assemblies) {
    const key = node.assemblyComposition?.assemblyStepFileKey
    if (key) keys.set(key, node.name)
  }
  const vaultRows: Array<{ id: string; storagePath: string }> =
    keys.size > 0
      ? await db
          .select({ id: vaultFiles.id, storagePath: vaultFiles.storagePath })
          .from(vaultFiles)
          .where(inArray(vaultFiles.id, [...keys.keys()]))
      : []
  const stagedRows: Array<{ id: string; storagePath: string }> = (
    await DesignSessionFileService.listForSession(sessionId)
  ).filter((row: { id: string }) => keys.has(row.id))
  const vaultRoot = resolve(process.env.VAULT_ROOT ?? './vault')
  const cli = [
    process.env.SOLIDCRAFT_CLI,
    'C:/Program Files/SolidCraft/solidcraft-cli.exe',
    '/usr/bin/solidcraft-cli',
    '/usr/local/bin/solidcraft-cli',
  ].find((path): path is string => !!path && existsSync(path))
  const views = (arg('views') ?? 'iso').split(',')
  for (const row of [...vaultRows, ...stagedRows]) {
    const name = (keys.get(row.id) ?? row.id).replace(/[^a-zA-Z0-9_-]+/g, '_')
    const src = join(vaultRoot, row.storagePath)
    if (!existsSync(src)) continue
    const dest = join(outDir, 'step', `${name}.step`)
    copyFileSync(src, dest)
    if (!cli) continue
    for (const view of views) {
      spawnSync(
        cli,
        [
          'snapshot',
          '--in',
          dest,
          '--out',
          join(
            outDir,
            'png',
            `${name}${views.length > 1 ? `-${view}` : ''}.png`,
          ),
          '--view',
          view,
          '--width',
          '1200',
          '--height',
          '900',
          '--no-grid',
        ],
        {
          env: { ...process.env, SOLIDCRAFT_GPU: 'cpu' },
          timeout: 120_000,
          encoding: 'utf8',
        },
      )
    }
  }

  const lines = assemblies.map((node) => {
    const c = node.assemblyComposition
    const findings = c?.verification?.findings ?? []
    return [
      `## ${node.name}`,
      `status ${c?.status ?? '—'}${c?.deferred ? ` · loose group (${c.deferReason ?? ''})` : ''}${c?.errorMessage ? ` · ${c.errorMessage}` : ''}`,
      ...findings.map((f) => `- ${f}`),
      '',
    ].join('\n')
  })
  writeFileSync(join(outDir, 'summary.md'), lines.join('\n'))
  writeFileSync(
    join(outDir, 'bom.json'),
    JSON.stringify(after.artifacts.bom, null, 1),
  )
  log(`written to ${outDir}`)
}

main()
  .then(() => process.exit(0))
  .catch((error: unknown) => {
    console.error(error)
    process.exit(1)
  })
