// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Cascadia PLM LLC

/**
 * The pool size reaches every process that has a pool
 *
 * A compose service gets the variables its file lists and no others. One that
 * does not list `DATABASE_POOL_MAX` accepts the line in `.env`, ignores it, and
 * runs with the default — which an operator finds out when the application has
 * stopped. The templates are the product here, so they are what is read.
 *
 * Run: npx vitest run scripts/deployment-pool-setting.test.ts
 */

import { readFileSync, readdirSync } from 'node:fs'
import { dirname, join, relative } from 'node:path'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'
import { parseAllDocuments } from 'yaml'

const SETTING = 'DATABASE_POOL_MAX'
const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..')
const ORCHESTRATION = join(ROOT, 'docs/orchestration')

interface Container {
  image?: string
  build?: { dockerfile?: string }
  command?: unknown
  /** Compose writes a map, Kubernetes a list of names. */
  environment?: Record<string, unknown>
  env?: Array<{ name: string }>
}

interface Manifest {
  services?: Record<string, Container>
  kind?: string
  spec?: { template?: { spec?: { containers?: Array<Container> } } }
}

/** What runs the server or the Node.js jobs worker, whatever it is called. */
function hasPool(name: string, container: Container): boolean {
  if (name === 'seed') return false // Runs the seed scripts and ends.
  const madeFrom = `${container.image ?? ''} ${container.build?.dockerfile ?? ''}`
  return (
    /cascadia-(app|jobs-worker|workers-job)\b/.test(madeFrom) ||
    /jobs[:-]worker/.test(JSON.stringify(container.command ?? ''))
  )
}

const variablesOf = (container: Container): Array<string> => [
  ...Object.keys(container.environment ?? {}),
  ...(container.env ?? []).map((variable) => variable.name),
]

/** Every service or container with a pool, over all the templates. */
const pools = [
  join(ROOT, 'docker-compose.yml'),
  ...readdirSync(join(ORCHESTRATION, 'deployments'), {
    recursive: true,
    encoding: 'utf8',
  })
    .filter((path) => /(docker-compose\.yml|deployment\.yaml)$/.test(path))
    .map((path) => join(ORCHESTRATION, 'deployments', path)),
].flatMap((path) =>
  parseAllDocuments(readFileSync(path, 'utf8'), { merge: true }).flatMap(
    (document) => {
      // A separator with nothing but comments after it is a document too.
      const manifest = (document.toJS() ?? {}) as Manifest
      const containers: Array<[string, Container]> = [
        ...Object.entries(manifest.services ?? {}),
        ...(manifest.spec?.template?.spec?.containers ?? []).map(
          (container): [string, Container] => ['container', container],
        ),
      ]
      return containers
        .filter(([name, container]) => hasPool(name, container))
        .map(([name, container]) => ({
          template: `${relative(ROOT, path)} (${name})`,
          variables: variablesOf(container),
        }))
    },
  ),
)

describe('a deployment template', () => {
  it('names every variable a pool is built from', () => {
    // Guards the reading itself: a template that stopped being found, or a
    // service that stopped being recognised, would pass everything below.
    expect(pools.length).toBeGreaterThanOrEqual(9)
    for (const { variables } of pools) {
      expect(variables).toContain('DATABASE_URL')
    }
  })

  it.each(pools.map(({ template, variables }) => [template, variables]))(
    'passes the pool size on: %s',
    (_template, variables) => {
      expect(variables).toContain(SETTING)
    },
  )
})

describe('the configuration guide', () => {
  it('documents the pool size', () => {
    const guide = readFileSync(join(ORCHESTRATION, 'configuration.md'), 'utf8')
    expect(guide).toContain(`\`${SETTING}\``)
  })
})
