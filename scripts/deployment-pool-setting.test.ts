// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Cascadia PLM LLC

/**
 * The pool's settings reach every process that has a pool
 *
 * A compose service gets the variables its file lists and no others. One that
 * does not list `DATABASE_POOL_MAX` accepts the line in `.env`, ignores it, and
 * runs with the default — which an operator finds out when the application has
 * stopped. The templates are the product here, so they are what is read, and
 * with them what the installer writes for Kubernetes.
 *
 * Run: npx vitest run scripts/deployment-pool-setting.test.ts
 */

import { readFileSync, readdirSync } from 'node:fs'
import { dirname, join, relative } from 'node:path'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'
import { parseAllDocuments } from 'yaml'
import { generateKubernetesManifests } from './deploy/lib/generators/kubernetes'

const SETTINGS = ['DATABASE_POOL_MAX', 'DATABASE_IDLE_TRANSACTION_TIMEOUT_MS']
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

/** The manifests the installer writes, for an installation of no special kind. */
const generated = generateKubernetesManifests({
  deploymentType: 'kubernetes',
  nodeEnv: 'production',
  baseUrl: 'https://plm.example.com',
  appPort: 3000,
  outputDir: '.',
  validateDb: false,
  runDeploy: false,
  stack: {
    disabledModules: [],
    jobs: true,
    cadConverter: 'node',
    datasets: ['admin'],
    imageVersion: 'latest',
  },
  namespace: 'cascadia',
  ingressHost: 'plm.example.com',
  enableTls: true,
  imageRepository: 'ghcr.io/cascadia-plm/cascadia-app',
  replicas: 2,
  databaseUrl: 'postgresql://database.example.com/cascadia',
  vaultType: 'local',
}).filter(({ path }) => path.endsWith('deployment.yaml'))

/** Every service or container with a pool, over all the templates. */
const pools = [
  join(ROOT, 'docker-compose.yml'),
  join(ROOT, 'docker-compose.demo.yml'),
  join(ROOT, 'docker-compose.demo-with-build.yml'),
  ...readdirSync(join(ORCHESTRATION, 'deployments'), {
    recursive: true,
    encoding: 'utf8',
  })
    .filter((path) => /(docker-compose\.yml|deployment\.yaml)$/.test(path))
    .map((path) => join(ORCHESTRATION, 'deployments', path)),
]
  .map((path) => ({
    path: relative(ROOT, path),
    content: readFileSync(path, 'utf8'),
  }))
  .concat(
    generated.map(({ path, content }) => ({
      path: `installer: ${path}`,
      content,
    })),
  )
  .flatMap(({ path, content }) =>
    parseAllDocuments(content, { merge: true }).flatMap((document) => {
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
          template: `${path} (${name})`,
          variables: variablesOf(container),
        }))
    }),
  )

describe('a deployment template', () => {
  it('names every variable a pool is built from', () => {
    // Guards the reading itself: a template that stopped being found, or a
    // service that stopped being recognised, would pass everything below.
    expect(pools.length).toBeGreaterThanOrEqual(14)
    for (const { variables } of pools) {
      expect(variables).toContain('DATABASE_URL')
    }
  })

  it.each(pools.map(({ template, variables }) => [template, variables]))(
    'passes the settings on: %s',
    (_template, variables) => {
      expect(variables).toEqual(expect.arrayContaining(SETTINGS))
    },
  )
})

describe('the configuration guide', () => {
  it.each(SETTINGS)('documents %s', (setting) => {
    const guide = readFileSync(join(ORCHESTRATION, 'configuration.md'), 'utf8')
    expect(guide).toContain(`\`${setting}\``)
  })
})
