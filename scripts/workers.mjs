// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Cascadia PLM LLC

/**
 * Start, stop, or tail the containerized workers present in this tree.
 *
 *   node scripts/workers.mjs dev    # RabbitMQ + CAD workers + the Node worker
 *   node scripts/workers.mjs stop
 *   node scripts/workers.mjs logs
 *
 * The CAD *converter* serves core's file previews; the CAD *generator*
 * (CadQuery) and the *FreeCAD runner* serve the design engine's generative
 * CAD. All three live in this tree. Each is still filtered by presence on
 * disk, so a checkout that drops a worker directory gets a working script
 * rather than a compose build error about a missing context.
 */

import { execFileSync } from 'node:child_process'
import { existsSync } from 'node:fs'
import { resolve } from 'node:path'
import { config as loadEnv } from 'dotenv'
import { APP, APP_DIR, APP_TSCONFIG } from './app.mjs'

// `.env` is what compose reads too, so the check below sees the same values
// the containers will. A real environment variable still wins.
loadEnv({ path: resolve(import.meta.dirname, '..', '.env'), quiet: true })

const CAD_WORKERS = [
  ['cascadia-workers-cad', 'cad-converter-dev'],
  ['cascadia-workers-cad-generator', 'cad-generator-dev'],
  ['cascadia-workers-freecad-runner', 'freecad-runner-dev'],
  ['cascadia-workers-kicad', 'kicad-worker-dev'],
  ['cascadia-workers-firmware', 'firmware-worker-dev'],
  ['cascadia-workers-sim', 'sim-worker-dev'],
]

const services = CAD_WORKERS.filter(([dir]) => existsSync(dir)).map(
  ([, service]) => service,
)

/**
 * `CAD_CONVERTER` decides whether the Python converter runs at all: `python`
 * makes it the converter, `multi` runs it behind the Node converter, and
 * `node` (the default) and `off` mean it is not started. Read here the way
 * the worker reads it — from `.env`, loaded above — so the two cannot
 * disagree about which converter this checkout runs.
 */
const CAD_CONVERTER = (process.env.CAD_CONVERTER ?? '').trim().toLowerCase()
const CONVERTER_SERVICE = 'cad-converter-dev'
const runsPythonConverter =
  CAD_CONVERTER === 'python' || CAD_CONVERTER === 'multi'

/** The containers this run starts and tails: every one but an unused converter. */
const activeServices = services.filter(
  (service) => service !== CONVERTER_SERVICE || runsPythonConverter,
)

/**
 * The converter sits behind its own profile so that `--profile cad` — the
 * design engine's workers — does not start it. Naming both profiles lets one
 * compose command address whichever services are passed to it.
 */
const PROFILES = ['--profile', 'cad', '--profile', 'cad-python']

/**
 * Refuse to start containerized workers against a database other than the
 * app's.
 *
 * Compose builds the workers' connection string from POSTGRES_DB (falling back
 * to `cascadia`, docker-compose.yml's default), never from DATABASE_URL — so a
 * `.env` whose DATABASE_URL names some other database starts workers that
 * connect fine, find no job rows, and skip every job while the app's jobs sit
 * queued forever. That happened, and it was found by reading logs. Failing
 * here, before anything starts, names the two values that disagree.
 */
function assertComposeDatabaseMatches() {
  const url = process.env.DATABASE_URL
  if (!url) return
  let appDatabase
  try {
    appDatabase = decodeURIComponent(new URL(url).pathname.replace(/^\//, ''))
  } catch {
    return
  }
  const composeDatabase = process.env.POSTGRES_DB ?? 'cascadia'
  if (!appDatabase || appDatabase === composeDatabase) return
  console.error(
    `DATABASE_URL names the database "${appDatabase}" but the containerized ` +
      `workers would use "${composeDatabase}" (POSTGRES_DB${process.env.POSTGRES_DB ? '' : ', unset, so the compose default'}).\n` +
      `Set POSTGRES_DB=${appDatabase} in .env so the workers see the app's jobs.`,
  )
  process.exit(1)
}

const command = process.argv[2]
const run = (args) =>
  execFileSync('docker', args, {
    stdio: 'inherit',
    shell: process.platform === 'win32',
  })

try {
  switch (command) {
    case 'dev': {
      assertComposeDatabaseMatches()
      run(['compose', 'up', '-d', 'rabbitmq'])
      if (activeServices.length > 0) {
        run(['compose', ...PROFILES, 'up', '-d', ...activeServices, '--build'])
      }
      execFileSync(
        'npx',
        ['tsx', '--tsconfig', APP_TSCONFIG, `${APP_DIR}/src/jobs-worker.ts`],
        {
          stdio: 'inherit',
          shell: process.platform === 'win32',
        },
      )
      break
    }
    // The Node worker lives in the app, because it registers the same modules
    // the server does. Both of these named `src/jobs-worker.ts`, a path the
    // Phase 2 split moved and nothing noticed — they were broken in *this*
    // tree too, not only the published one.
    case 'jobs':
      execFileSync(
        'npx',
        ['tsx', '--tsconfig', APP_TSCONFIG, `${APP_DIR}/src/jobs-worker.ts`],
        {
          stdio: 'inherit',
          shell: process.platform === 'win32',
        },
      )
      break
    case 'jobs:built': {
      const entry = `.output/${APP}/server/jobs-worker.mjs`
      if (!existsSync(entry)) {
        console.error(`${entry} does not exist — run \`npm run build\` first.`)
        process.exit(1)
      }
      execFileSync(process.execPath, [entry], { stdio: 'inherit' })
      break
    }
    case 'stop':
      // Every service, not only the active ones: a converter started under an
      // earlier CAD_CONVERTER value is still this script's to stop.
      if (services.length > 0) {
        run(['compose', ...PROFILES, 'stop', ...services])
      }
      break
    case 'logs':
      if (activeServices.length === 0) {
        console.error('No containerized CAD workers in this tree.')
        process.exit(1)
      }
      run(['compose', ...PROFILES, 'logs', '-f', ...activeServices])
      break
    default:
      console.error(
        'usage: node scripts/workers.mjs <dev|jobs|jobs:built|stop|logs>',
      )
      process.exit(2)
  }
} catch (error) {
  process.exit(error.status ?? 1)
}
