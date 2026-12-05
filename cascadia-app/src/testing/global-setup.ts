// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Cascadia PLM LLC

/**
 * Global setup for the whole Vitest run: core's, with the app's modules
 * loaded first.
 *
 * Core's global setup seeds the rows every suite shares — a default lifecycle
 * per item type and the built-in roles — once, in the main process, before
 * any worker forks. It reads both from registries, and core alone knows only
 * its own six item types and its own permission resources. Run bare, it
 * leaves a module's item types with no lifecycle and the roles with no grant
 * on a module's resource, so every module suite fails on a fresh database
 * (and passes on one an earlier run happened to fill, which is how that went
 * unnoticed).
 *
 * So the app — the one package that knows which modules exist — wraps it:
 * definitions first, then the data layers, exactly as
 * `scripts/with-modules.ts` loads them for the seed, then core's setup.
 * Core's own suite still runs with no module at all: this is the main
 * process, and each worker registers only what its project's setup files do.
 */

let coreTeardown: (() => void) | undefined

export default async function globalSetup() {
  // `@/db` builds its client from DATABASE_URL the moment it is evaluated,
  // and registering the data layers evaluates it. Core's setup makes this
  // same assignment, but only once it runs — too late for that import. An
  // unset TEST_DATABASE_URL is left for core's setup to refuse, with its
  // instructions.
  if (process.env.TEST_DATABASE_URL) {
    process.env.DATABASE_URL = process.env.TEST_DATABASE_URL
  }

  await import('../modules.definitions')
  const { registerModuleData } = await import('../modules.server')
  registerModuleData()

  const core = await import('@cascadia/api/__tests__/global-setup')
  coreTeardown = core.teardown
  await core.default()
}

export function teardown() {
  coreTeardown?.()
}
