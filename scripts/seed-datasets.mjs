#!/usr/bin/env node
// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Cascadia PLM LLC

/**
 * Load the datasets a deployment asked for, in one call.
 *
 *   node scripts/seed-datasets.mjs admin catalog demo:robot-arm
 *   CASCADIA_SEED=admin,catalog node scripts/seed-datasets.mjs
 *
 * Each dataset already has its own seed script and npm command; this is the
 * list form of them, for a container that is handed its choice as one
 * variable (the `seed` service of the single-server compose file) and for an
 * installer that should not have to know which script runs under which
 * tsconfig. Arguments win over CASCADIA_SEED; with neither, `admin`.
 *
 *   admin                  administrator, roles, a program, the standard library
 *   catalog                generic fasteners and raw stock
 *   tools                  the Manufacturing tool library
 *   demo                   all three demo datasets
 *   demo:robot-arm | demo:freecad | demo:standard-library
 *
 * `admin` always runs first whatever the order given: every other dataset
 * needs the roles and the user it creates. Every script is idempotent.
 */

import { spawnSync } from 'node:child_process'
import { resolve } from 'node:path'

const ROOT = resolve(import.meta.dirname, '..')
const WITH_MODULES = 'scripts/with-modules.ts'
const DEMO_SETS = ['robot-arm', 'freecad', 'standard-library']

/** Dataset name → the tsx entry and arguments that load it. */
const DATASETS = {
  admin: [WITH_MODULES, 'scripts/seed-minimal.ts'],
  catalog: ['scripts/seed-catalog.ts'],
  tools: [WITH_MODULES, 'cascadia-manufacturing/src/scripts/seed-tools.ts'],
  demo: ['scripts/seed-demo.ts'],
  ...Object.fromEntries(
    DEMO_SETS.map((set) => [
      `demo:${set}`,
      ['scripts/seed-demo.ts', '--only', set],
    ]),
  ),
}

/** What a dataset needs switched on to be of any use. */
const NEEDS_MODULE = { tools: 'manufacturing' }

const requested = (
  process.argv.length > 2
    ? process.argv.slice(2)
    : (process.env.CASCADIA_SEED ?? 'admin').split(',')
)
  .map((name) => name.trim())
  .filter(Boolean)

const unknown = requested.filter((name) => !(name in DATASETS))
if (unknown.length > 0) {
  console.error(
    `Unknown dataset(s): ${unknown.join(', ')}. Known: ${Object.keys(DATASETS).join(', ')}.`,
  )
  process.exit(2)
}

const disabled = new Set(
  (process.env.CASCADIA_DISABLED_MODULES ?? '')
    .split(',')
    .map((id) => id.trim())
    .filter(Boolean),
)

// `admin` first; then the order asked for, each once.
const order = [...new Set(requested)].sort(
  (a, b) => Number(b === 'admin') - Number(a === 'admin'),
)

for (const name of order) {
  const needs = NEEDS_MODULE[name]
  if (needs && disabled.has(needs)) {
    console.log(
      `\n— ${name}: skipped, the ${needs} module is switched off (CASCADIA_DISABLED_MODULES).`,
    )
    continue
  }
  console.log(`\n— ${name}`)
  const result = spawnSync(
    process.execPath,
    ['scripts/app-tsx.mjs', ...DATASETS[name]],
    { cwd: ROOT, stdio: 'inherit' },
  )
  if (result.status !== 0) {
    console.error(`\nDataset "${name}" failed; stopping.`)
    process.exit(result.status ?? 1)
  }
}

console.log(`\nSeeded: ${order.join(', ')}.`)
