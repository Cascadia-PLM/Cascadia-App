// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Cascadia PLM LLC

/**
 * Run the Electronics stage of a lab session again, and nothing else.
 *
 *   node scripts/app-tsx.mjs scripts/design-engine-lab/electronics-only.ts \
 *     <session id> [--redo] [--model claude-opus-5-5]
 *
 * Designs the boards and plans the wirings the session does not already
 * have — the ones that failed, or all of them with `--redo` — so a change to
 * the board or wiring agent can be judged against a BOM that took half an
 * hour to draft. Needs the KiCad worker only when the BOM has a board.
 *
 * This DOES save: the session's electronics artifacts are replaced. Its
 * stage and status are put back as they were. Prints each wiring in full.
 */

import { readFileSync } from 'node:fs'

const sessionId = process.argv[2]
if (!sessionId || sessionId.startsWith('--')) {
  console.error(
    'Usage: electronics-only.ts <session id> [--redo] [--model <id>]',
  )
  process.exit(2)
}
const modelAt = process.argv.indexOf('--model')
process.env.ANTHROPIC_MODEL =
  modelAt >= 0 ? process.argv[modelAt + 1] : 'claude-opus-5-5'
const keyFile = process.env.DE_LAB_KEY_FILE
if (!process.env.ANTHROPIC_API_KEY && keyFile) {
  process.env.ANTHROPIC_API_KEY = readFileSync(keyFile, 'utf8').trim()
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
  const enginePackage = '@cascadia/design-engine'
  const { runElectronicsStage } = await import(
    `${enginePackage}/design-engine/stages/electronics`
  )
  const { DesignSessionService } = await import(
    `${enginePackage}/design-engine`
  )

  const session = await DesignSessionService.getById(sessionId)
  if (!session?.artifacts?.bom) {
    console.error('No such session, or it has no BOM.')
    process.exit(1)
  }
  const stageBefore = session.stage
  const statusBefore = session.status
  if (process.argv.includes('--redo')) {
    session.artifacts.electronics = { boards: [], wirings: [] }
    await DesignSessionService.updateArtifacts(sessionId, session.artifacts)
  }

  const startedAt = Date.now()
  try {
    for await (const event of runElectronicsStage(session)) {
      if (event.type === 'llm_text') log(`  ${event.text.trimEnd()}`)
      else if (event.type === 'error') log(`  ERROR ${event.message}`)
      else if (event.type === 'stage_complete') log(`✓ ${event.summary}`)
    }
  } finally {
    await DesignSessionService.updateStage(sessionId, stageBefore)
    await DesignSessionService.updateStatus(sessionId, statusBefore)
  }
  log(`${Math.round((Date.now() - startedAt) / 1000)} s`)

  const after = await DesignSessionService.getById(sessionId)
  for (const wiring of after.artifacts.electronics?.wirings ?? []) {
    console.log(
      `\n## ${wiring.name} — ${wiring.status}, ${wiring.iterations ?? 0} submission(s), board ${wiring.platformBoard ?? '?'}`,
    )
    for (const issue of wiring.issues ?? []) console.log(`  ! ${issue}`)
    if (wiring.unverified?.length) {
      console.log(`  pinout assumed: ${wiring.unverified.join(', ')}`)
    }
    console.log('Modules')
    for (const m of wiring.modules) {
      console.log(`  ${m.ref}: ${m.name} (${m.pinoutSource})`)
    }
    console.log('Nets')
    for (const net of wiring.nets) {
      console.log(
        `  ${net.name}: ${net.connections.map((c: { ref: string; pin: string }) => `${c.ref}.${c.pin}`).join(' — ')}${net.wireAwg ? ` (${net.wireAwg} AWG)` : ''}`,
      )
    }
    console.log('Pin map')
    for (const p of wiring.pinMap) {
      console.log(
        `  ${p.signal}: ${p.function}${p.activeLow ? ' (active low)' : ''} on ${p.mcuPin}${p.description ? ` — ${p.description}` : ''}`,
      )
    }
  }
}

main()
  .then(() => process.exit(0))
  .catch((error: unknown) => {
    console.error(error)
    process.exit(1)
  })
