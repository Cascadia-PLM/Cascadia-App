// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Cascadia PLM LLC

/**
 * The compose files of a deployment — copied, not generated.
 *
 * This file used to build each compose document in code, a second copy of the
 * templates under `docs/orchestration/deployments/`. The two drifted: the
 * generated ones named images that were never published and set variables
 * the application does not read, while the templates were the ones CI
 * validates and people review. So there is one copy now. A deployment differs
 * from another only in its `.env` (see ./env.ts) — which profiles run, which
 * modules are off, which images, which secrets — and the compose file it sits
 * beside is the committed template, byte for byte.
 */

import fs from 'node:fs'
import path from 'node:path'
import type {
  DistributedConfig,
  GeneratedFile,
  InstallerContext,
} from '../types.js'

const TEMPLATES = 'docs/orchestration/deployments'

function template(context: InstallerContext, relative: string): string {
  return fs.readFileSync(
    path.join(context.sourceRoot, TEMPLATES, relative),
    'utf-8',
  )
}

/**
 * The one-machine stack, for a bundled database and a managed one alike: the
 * `postgres` profile in `.env` is the whole difference.
 */
export function generateStackCompose(context: InstallerContext): GeneratedFile {
  return {
    path: 'docker-compose.yml',
    content: template(context, 'single-server/docker-compose.yml'),
  }
}

/** One compose file per host role of the distributed deployment. */
export function generateDistributedCompose(
  config: DistributedConfig,
  context: InstallerContext,
): Array<GeneratedFile> {
  return (['infrastructure', 'app', 'jobs'] as const)
    .filter(
      (component) =>
        config.distributedComponent === 'all' ||
        config.distributedComponent === component,
    )
    .map((component) => ({
      path: `${component}/docker-compose.yml`,
      content: template(context, `distributed/${component}/docker-compose.yml`),
    }))
}
