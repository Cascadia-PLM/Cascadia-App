// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Cascadia PLM LLC

/**
 * Run a script with the app's modules declared and their data layers
 * registered, as a server process has them:
 *
 *   node scripts/app-tsx.mjs scripts/with-modules.ts scripts/seed-minimal.ts
 *
 * For the scripts that read the tables a module package adds to — roles and
 * their permission resources, item types, default lifecycles. Run bare, such
 * a script sees core alone: the seed would write roles with no grant on a
 * module's resource and no lifecycle for its item types.
 *
 * A wrapper rather than an import at the top of each script, because the
 * definitions must be evaluated before any core file is, and a script's own
 * static imports are evaluated before its first statement.
 */

import { resolve } from 'node:path'
import { pathToFileURL } from 'node:url'
import { APP_DIR } from './app.mjs'

const target = process.argv[2]
if (!target) {
  console.error('Usage: with-modules.ts <script.ts> [args…]')
  process.exit(2)
}

await import(`../${APP_DIR}/src/modules.definitions`)
const { registerModuleData } = (await import(
  `../${APP_DIR}/src/modules.server`
)) as { registerModuleData: () => void }
registerModuleData()

// The script sees the command line it would have had run directly — some
// compare `process.argv[1]` with their own URL to tell they are the entry.
const entry = resolve(target)
process.argv.splice(1, 2, entry)
await import(pathToFileURL(entry).href)
