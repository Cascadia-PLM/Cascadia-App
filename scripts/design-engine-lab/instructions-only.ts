// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Cascadia PLM LLC

/**
 * Write the work instructions for a lab session, and change nothing in it.
 *
 *   node scripts/app-tsx.mjs scripts/design-engine-lab/instructions-only.ts \
 *     <session id> [--model claude-opus-5-5] [--only <tempId>]
 *
 * Replays the Work Instructions stage against a session that has reached
 * simulation or later, so a change to the planner or the path check can be
 * measured without the hour it takes to get there. The session's staged STEP
 * files must still be in the vault and the simulation worker running (the
 * insertion paths are swept on it). Nothing is saved to the session; the
 * drafts are written to `lab-runs/instructions-<session>.json`.
 */

import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'

const sessionId = process.argv[2]
if (!sessionId) {
  console.error('Usage: instructions-only.ts <session id> [--model <id>]')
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

async function main() {
  const appRoot = '../../cascadia-app/src'
  const { registerModules } = await import(`${appRoot}/modules.server`)
  registerModules()
  const enginePackage = '@cascadia/design-engine'
  const { runWorkInstructionsStage } = await import(
    `${enginePackage}/design-engine/stages/work-instructions`
  )
  const { DesignSessionService } = await import(
    `${enginePackage}/design-engine/session-service`
  )

  const session = await DesignSessionService.getById(sessionId)
  if (!session?.artifacts) {
    console.error('No such session, or it has no artifacts.')
    process.exit(1)
  }
  // Start from nothing, and leave the session as it was.
  session.artifacts.workInstructions = undefined
  const only = arg('only')
  const startedAt = Date.now()
  let tokens = { inputTokens: 0, outputTokens: 0 }

  const events = runWorkInstructionsStage(session, undefined, undefined, {
    store: {
      updateArtifacts: () => Promise.resolve(undefined),
      updateStage: () => Promise.resolve(undefined),
      updateStatus: () => Promise.resolve(undefined),
    },
    recordUsage: (usage: { inputTokens: number; outputTokens: number }) => {
      tokens = usage
      return Promise.resolve()
    },
  })
  for await (const event of events) {
    if (event.type === 'llm_text') process.stdout.write(event.text)
    else if (event.type === 'error') console.error(`ERROR ${event.message}`)
    else if (event.type === 'stage_complete') console.log(event.summary)
  }

  const instructions = (
    session.artifacts.workInstructions?.instructions ?? []
  ).filter((d: { outputTempId: string }) => !only || d.outputTempId === only)
  console.log(
    `\n${Math.round((Date.now() - startedAt) / 1000)} s · ${tokens.inputTokens} in / ${tokens.outputTokens} out`,
  )
  for (const draft of instructions) {
    console.log(
      `\n## ${draft.name} [${draft.status}, ${draft.attempts} pass(es), ${draft.estimatedTimeMin ?? '?'} min, ${draft.difficulty ?? '?'}]`,
    )
    for (const issue of draft.issues ?? []) console.log(`  ! ${issue}`)
    draft.steps.forEach(
      (
        step: {
          operation: string
          title: string
          adds: Array<{ instanceKey: string }>
          consumes: Array<unknown>
          checks: Array<unknown>
          pathCheck?: { status: string }
        },
        index: number,
      ) => {
        console.log(
          `  ${index + 1}. [${step.operation}] ${step.title} — adds ${step.adds.length}, uses ${step.consumes.length}, checks ${step.checks.length}${step.pathCheck ? `, path ${step.pathCheck.status}` : ''}`,
        )
      },
    )
  }
  mkdirSync('lab-runs', { recursive: true })
  const out = `lab-runs/instructions-${sessionId}.json`
  writeFileSync(out, JSON.stringify(instructions, null, 1))
  console.log(`\nwritten to ${out}`)
}

main()
  .then(() => process.exit(0))
  .catch((error: unknown) => {
    console.error(error)
    process.exit(1)
  })
