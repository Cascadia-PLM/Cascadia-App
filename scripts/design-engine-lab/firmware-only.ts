// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Cascadia PLM LLC

/**
 * Write the firmware for a saved lab session, and change nothing in it.
 *
 *   node scripts/app-tsx.mjs scripts/design-engine-lab/firmware-only.ts \
 *     lab-runs/<run>/session.json [--model claude-opus-5-5]
 *
 * Replays the firmware agent against a finished run's BOM and board, so a
 * change to the agent can be measured without the hour it takes to reach the
 * firmware stage. Needs the firmware worker, and the session to still exist
 * (the worker's jobs are filed against it). Prints each step and the outcome.
 */

import { readFileSync } from 'node:fs'

const file = process.argv[2]
if (!file) {
  console.error('Usage: firmware-only.ts <session.json> [--model <id>]')
  process.exit(2)
}
const modelAt = process.argv.indexOf('--model')
process.env.ANTHROPIC_MODEL =
  modelAt >= 0 ? process.argv[modelAt + 1] : 'claude-opus-5-5'
const keyFile = process.env.DE_LAB_KEY_FILE
if (!process.env.ANTHROPIC_API_KEY && keyFile) {
  process.env.ANTHROPIC_API_KEY = readFileSync(keyFile, 'utf8').trim()
}

async function main() {
  const appRoot = '../../cascadia-app/src'
  const { registerModules } = await import(`${appRoot}/modules.server`)
  registerModules()
  const enginePackage = '@cascadia/design-engine'
  const { writeFirmware } = await import(
    `${enginePackage}/design-engine/firmware/firmware-agent`
  )
  const { boardFor, buildFirmwareBrief } = await import(
    `${enginePackage}/design-engine/stages/firmware`
  )
  const { UsageAccumulator } = await import('@cascadia/api/ai/usage')

  const session = JSON.parse(readFileSync(file as string, 'utf8'))
  const artifacts = session.artifacts
  const software: Array<any> = []
  const walk = (node: any) => {
    if (node.partType === 'Software') software.push(node)
    for (const child of node.children ?? []) walk(child)
  }
  walk(artifacts.bom.rootAssembly)
  if (software.length === 0) {
    console.error('The session has no Software part.')
    process.exit(1)
  }

  let failed = 0
  for (const node of software) {
    const board = boardFor(artifacts, node)
    const usage = new UsageAccumulator()
    const t0 = Date.now()
    const result = await writeFirmware({
      sessionId: session.id,
      userId: session.userId,
      programId: session.programId,
      softwareTempId: node.tempId,
      name: node.name,
      brief: buildFirmwareBrief(artifacts, node, board),
      pinMap: board?.pinMap ?? [],
      usage,
      onProgress: (text: string) =>
        console.log(`[${Math.round((Date.now() - t0) / 1000)} s] ${text}`),
    })
    const totals = usage.totals
    console.log(
      `\n${node.name}: ${result.success ? 'BUILT' : `FAILED — ${result.errorMessage}`} in ${Math.round((Date.now() - t0) / 1000)} s, ${totals.inputTokens} in / ${totals.outputTokens} out`,
    )
    const unit = result.unit
    if (unit) {
      console.log(
        `  ${unit.platformBoard}, ${unit.files.length} files, ${unit.iterations ?? 0} builds, ${unit.unitTests?.passed ?? 0} tests passed, flash ${unit.build?.flashPercent ?? '?'}%`,
      )
      for (const f of unit.files) {
        console.log(`  - ${f.path} (${f.content.split('\n').length} lines)`)
      }
    }
    if (result.success && result.summary) console.log(`\n${result.summary}`)
    if (!result.success) failed++
  }
  process.exit(failed > 0 ? 1 : 0)
}

main().catch((error) => {
  console.error(error)
  process.exit(1)
})
