// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Cascadia PLM LLC

/**
 * Plan the simulation checks for a saved lab session, and write nothing.
 *
 *   node scripts/app-tsx.mjs scripts/design-engine-lab/plan-only.ts \
 *     lab-runs/<run>/session.json [--model claude-opus-5-5]
 *
 * The planner is the one step of the simulation stage that is a model's
 * judgement, and a full run to reach it costs most of an hour. This replays
 * just that step against a finished run's artifacts, printing every check the
 * model proposed and why any was refused.
 */

import { readFileSync } from 'node:fs'

const file = process.argv[2]
if (!file) {
  console.error('Usage: plan-only.ts <session.json> [--model <id>]')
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
  const { planSimulation } = await import(
    `${enginePackage}/design-engine/simulation/planner`
  )

  const session = JSON.parse(readFileSync(file as string, 'utf8'))
  const t0 = Date.now()
  let accepted = 0
  let refused = 0
  const plan = await planSimulation({
    artifacts: session.artifacts,
    programId: session.programId,
    onToolResult: (
      name: string,
      input: { title?: string },
      result: Record<string, unknown>,
    ) => {
      if (result.ok) accepted++
      else refused++
      console.log(
        `${result.ok ? 'ok     ' : 'REFUSED'} ${name} — ${input.title ?? ''}${result.ok ? '' : `\n          ${String(result.error).slice(0, 600)}`}`,
      )
    },
  })
  console.log(
    `\n${plan.checks.length} checks in the plan (${accepted} proposed and accepted, ${refused} refused) in ${Math.round((Date.now() - t0) / 1000)} s`,
  )
  if (plan.modelError) console.log(`model error: ${plan.modelError}`)
  if (plan.summary) console.log(`\n${plan.summary}`)
  for (const check of plan.checks) {
    console.log(
      `- [${check.discipline}] ${check.kind}: ${check.title} (${check.requirementTempIds.length} reqs)`,
    )
  }
  process.exit(0)
}

main().catch((error) => {
  console.error(error)
  process.exit(1)
})
