// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Cascadia PLM LLC

/**
 * Environment file generators for each deployment type.
 *
 * The `.env` is the whole of what the installer decides for a compose
 * deployment: the compose files themselves are copied from
 * `docs/orchestration/deployments/` unchanged (see ./docker-compose.ts), so
 * every variable written here must be one those files name — a container is
 * handed only the variables its service lists.
 */

import { generatePassword, generateSecureSecret } from '../secrets.js'
import { resolveStack } from '../stack.js'
import type { ResolvedStack } from '../stack.js'
import type {
  CloudDatabaseConfig,
  DistributedConfig,
  GenerationResult,
  InstallerContext,
  KubernetesConfig,
  SingleServerConfig,
} from '../types.js'

const RULE = `# ${'='.repeat(77)}`

function section(title: string, lines: Array<string | null | false>): string {
  const body = lines.filter((line): line is string => typeof line === 'string')
  return [RULE, `# ${title}`, RULE, '', ...body, '', ''].join('\n')
}

function header(title: string): string {
  return [
    `# Cascadia PLM - ${title}`,
    `# Generated: ${new Date().toISOString()}`,
    '# WARNING: This file contains secrets. Do not commit to version control!',
    '',
    '',
  ].join('\n')
}

/**
 * The app believes `X-Forwarded-For` and `X-Forwarded-Proto` only as far as
 * this declares, because a caller can write both. Zero is the safe default,
 * but behind a proxy it collapses everyone into one rate-limit bucket, and
 * behind one that terminates TLS the app refuses every browser write as
 * cross-origin. The installer cannot know the hop depth, so it says what 0
 * costs. Not written for a jobs worker: it serves no HTTP.
 */
const TRUSTED_PROXY_LINES = [
  '# Number of reverse proxies in front of this app (0 = none: forwarded headers',
  '# are ignored). Set it to your real hop depth. Left at 0 behind a proxy that',
  '# terminates TLS, the app refuses every browser write as cross-origin.',
  '# See docs/orchestration/configuration.md.',
  'TRUSTED_PROXY_COUNT=0',
]

/** The three choices, as the lines every app-serving `.env` carries. */
function featureLines(stack: ResolvedStack): Array<string> {
  return [
    '# Optional features that are OFF. Read by the app and the jobs worker,',
    '# which must agree; a name neither knows stops both at start.',
    `CASCADIA_DISABLED_MODULES=${stack.disabledModules.join(',')}`,
  ]
}

function encryptionKeyLines(key: string): Array<string> {
  return [
    '# Encrypts admin-entered provider keys at rest and signs webhook',
    '# deliveries. Keep it: stored keys cannot be read back without it.',
    `ENCRYPTION_KEY=${key}`,
  ]
}

function contextFor(
  context: InstallerContext,
  topology: { bundledDatabase: boolean; pgAdmin: boolean },
) {
  return {
    modules: context.modules,
    nodeConverterAvailable: context.nodeConverterAvailable,
    ...topology,
  }
}

/**
 * The `.env` of the one-machine compose stack
 * (`deployments/single-server/docker-compose.yml`), with its own database or
 * a managed one.
 */
function generateStackEnv(
  config: SingleServerConfig | CloudDatabaseConfig,
  context: InstallerContext,
): GenerationResult {
  const bundled = config.deploymentType === 'single-server'
  const pgAdmin = bundled && config.includePgAdmin
  const stack = resolveStack(
    config.stack,
    contextFor(context, { bundledDatabase: bundled, pgAdmin }),
  )
  const credentials: Record<string, string> = {}

  const encryptionKey = generateSecureSecret(32)
  credentials.ENCRYPTION_KEY = encryptionKey

  const database: Array<string | false> = []
  if (bundled) {
    const password = config.postgresPassword || generatePassword(24)
    credentials.POSTGRES_PASSWORD = password
    database.push(
      `POSTGRES_DB=${config.postgresDb}`,
      `POSTGRES_USER=${config.postgresUser}`,
      `POSTGRES_PASSWORD=${password}`,
      '# Host-side port, bound to loopback. Containers always use 5432.',
      `POSTGRES_PORT=${config.postgresPort}`,
      `DATABASE_URL=postgresql://${config.postgresUser}:${password}@postgres:5432/${config.postgresDb}`,
      'DATABASE_SSL=disable',
    )
  } else {
    database.push(
      `# Managed database (${config.cloudProvider}).`,
      `DATABASE_URL=${config.databaseUrl}`,
      'DATABASE_SSL=require',
    )
  }

  const jobs: Array<string> = []
  if (config.stack.jobs) {
    const password = generatePassword(24)
    credentials.RABBITMQ_PASSWORD = password
    jobs.push(
      'RABBITMQ_USER=cascadia',
      `RABBITMQ_PASSWORD=${password}`,
      `RABBITMQ_URL=amqp://cascadia:${password}@rabbitmq:5672`,
      '',
      '# Which converter turns STEP/IGES into a 3D preview: node | python | multi | off.',
      '# python and multi need the cad-python profile above.',
      `CAD_CONVERTER=${config.stack.cadConverter}`,
    )
  } else {
    jobs.push(
      '# No background jobs. Add the `jobs` profile and a RABBITMQ_URL to turn',
      '# them on.',
      'RABBITMQ_URL=',
      'CAD_CONVERTER=off',
    )
  }

  const vault: Array<string | false> = ['VAULT_TYPE=local']
  if (!bundled && config.vaultType === 's3') {
    vault.length = 0
    vault.push(
      'VAULT_TYPE=s3',
      `S3_BUCKET=${config.s3Bucket ?? ''}`,
      `S3_REGION=${config.s3Region ?? ''}`,
      !!config.s3Endpoint && `S3_ENDPOINT=${config.s3Endpoint}`,
      !!config.s3Endpoint && 'S3_FORCE_PATH_STYLE=true',
      `S3_ACCESS_KEY_ID=${config.s3AccessKey ?? ''}`,
      `S3_SECRET_ACCESS_KEY=${config.s3SecretKey ?? ''}`,
    )
    if (config.s3SecretKey) {
      credentials.S3_SECRET_ACCESS_KEY = config.s3SecretKey
    }
  }
  if (!bundled && config.vaultType === 'azure') {
    vault.length = 0
    vault.push(
      'VAULT_TYPE=azure',
      `AZURE_STORAGE_CONTAINER=${config.azureContainer ?? ''}`,
      !!config.azureAccount && `AZURE_STORAGE_ACCOUNT=${config.azureAccount}`,
      !!config.azureAccount &&
        '# Signs in with the managed identity of the host. Set AZURE_CLIENT_ID to',
      !!config.azureAccount && '# pick one when the host has several.',
      !!config.azureConnectionString &&
        `AZURE_STORAGE_CONNECTION_STRING=${config.azureConnectionString}`,
    )
    if (config.azureConnectionString) {
      credentials.AZURE_STORAGE_CONNECTION_STRING = config.azureConnectionString
    }
  }

  const tools: Array<string> = []
  if (pgAdmin) {
    const password = config.pgAdminPassword || generatePassword(16)
    credentials.PGADMIN_PASSWORD = password
    tools.push(
      `PGADMIN_EMAIL=${config.pgAdminEmail || 'admin@cascadia.local'}`,
      `PGADMIN_PASSWORD=${password}`,
      `PGADMIN_PORT=${config.pgAdminPort}`,
    )
  }

  const content =
    header(bundled ? 'Single Server' : 'Single Server, managed database') +
    section('FEATURES — what the application offers', featureLines(stack)) +
    section('CONTAINERS — what runs', [
      '# Compose profiles: postgres, jobs, cad-python, design-engine, tools,',
      '# demo-data. See the head of docker-compose.yml for what each starts.',
      `COMPOSE_PROFILES=${stack.profiles.join(',')}`,
      '',
      '# Image tag of the app, jobs worker and Python converter.',
      `CASCADIA_VERSION=${config.stack.imageVersion}`,
      stack.profiles.includes('design-engine') && '',
      stack.profiles.includes('design-engine') &&
        '# The design-engine workers have no published images: they build from here.',
      stack.profiles.includes('design-engine') &&
        `CASCADIA_SOURCE=${context.sourceRoot.replaceAll('\\', '/')}`,
    ]) +
    section('DATA — what `docker compose run --rm seed` loads', [
      '# admin, catalog, tools, demo, demo:robot-arm, demo:freecad,',
      '# demo:standard-library. Idempotent: running it again is safe.',
      `CASCADIA_SEED=${stack.datasets.join(',')}`,
    ]) +
    section('APPLICATION', [
      `APP_PORT=${config.appPort}`,
      `BASE_URL=${config.baseUrl}`,
      '',
      ...TRUSTED_PROXY_LINES,
      '',
      ...encryptionKeyLines(encryptionKey),
    ]) +
    section('DATABASE', database) +
    section('BACKGROUND JOBS', jobs) +
    section('FILE VAULT', vault) +
    (tools.length > 0 ? section('pgAdmin', tools) : '')

  return {
    files: [{ path: '.env', content, isSecret: true }],
    credentials,
  }
}

export function generateSingleServerEnv(
  config: SingleServerConfig,
  context: InstallerContext,
): GenerationResult {
  return generateStackEnv(config, context)
}

export function generateCloudDatabaseEnv(
  config: CloudDatabaseConfig,
  context: InstallerContext,
): GenerationResult {
  return generateStackEnv(config, context)
}

/**
 * Generate .env files for the distributed deployment: one per host role,
 * beside the compose file copied for it.
 */
export function generateDistributedEnv(
  config: DistributedConfig,
  context: InstallerContext,
): GenerationResult {
  const stack = resolveStack(
    config.stack,
    contextFor(context, { bundledDatabase: true, pgAdmin: false }),
  )
  const pgAdminPassword = config.pgAdminPassword || generatePassword(16)
  const encryptionKey = generateSecureSecret(32)

  const credentials: Record<string, string> = {
    POSTGRES_PASSWORD: config.postgresPassword,
    RABBITMQ_PASSWORD: config.rabbitmqPassword,
    MINIO_PASSWORD: config.minioPassword,
    ENCRYPTION_KEY: encryptionKey,
  }
  if (config.includePgAdmin) credentials.PGADMIN_PASSWORD = pgAdminPassword

  const databaseUrl = `postgresql://${config.postgresUser}:${config.postgresPassword}@${config.infraHost}:${config.postgresPort}/${config.postgresDb}`
  const rabbitmqUrl = `amqp://${config.rabbitmqUser}:${config.rabbitmqPassword}@${config.infraHost}:5672/${config.rabbitmqVhost}`
  const connections =
    section('DATABASE (on the infrastructure server)', [
      `DATABASE_URL=${databaseUrl}`,
    ]) +
    section('RABBITMQ (on the infrastructure server)', [
      `RABBITMQ_URL=${rabbitmqUrl}`,
    ]) +
    section('S3/MINIO (on the infrastructure server)', [
      `S3_ENDPOINT=http://${config.infraHost}:9000`,
      `S3_ACCESS_KEY_ID=${config.minioUser}`,
      `S3_SECRET_ACCESS_KEY=${config.minioPassword}`,
      `S3_BUCKET=${config.s3Bucket}`,
    ])

  const files = []
  const wants = (component: 'infrastructure' | 'app' | 'jobs') =>
    config.distributedComponent === 'all' ||
    config.distributedComponent === component

  if (wants('infrastructure')) {
    files.push({
      path: 'infrastructure/.env',
      isSecret: true,
      content:
        header('Distributed Deployment (Infrastructure)') +
        section('POSTGRESQL', [
          `POSTGRES_DB=${config.postgresDb}`,
          `POSTGRES_USER=${config.postgresUser}`,
          `POSTGRES_PASSWORD=${config.postgresPassword}`,
          `POSTGRES_PORT=${config.postgresPort}`,
        ]) +
        section('RABBITMQ', [
          `RABBITMQ_USER=${config.rabbitmqUser}`,
          `RABBITMQ_PASSWORD=${config.rabbitmqPassword}`,
          `RABBITMQ_VHOST=${config.rabbitmqVhost}`,
        ]) +
        section('MINIO (S3-compatible storage)', [
          `MINIO_USER=${config.minioUser}`,
          `MINIO_PASSWORD=${config.minioPassword}`,
        ]) +
        (config.includePgAdmin
          ? section('pgAdmin', [
              `PGADMIN_EMAIL=${config.pgAdminEmail || 'admin@cascadia.local'}`,
              `PGADMIN_PASSWORD=${pgAdminPassword}`,
            ])
          : ''),
    })
  }

  if (wants('app')) {
    files.push({
      path: 'app/.env',
      isSecret: true,
      content:
        header('Distributed Deployment (App Server)') +
        section('FEATURES — must match the jobs servers', featureLines(stack)) +
        section('APPLICATION', [
          `NODE_ENV=${config.nodeEnv}`,
          `APP_PORT=${config.appPort}`,
          `BASE_URL=${config.baseUrl}`,
          `APP_VERSION=${config.stack.imageVersion}`,
          // The app refuses conversion requests when this is `off`, so it
          // is given the value the jobs servers run with.
          `CAD_CONVERTER=${config.stack.cadConverter}`,
          '',
          ...TRUSTED_PROXY_LINES,
          '',
          ...encryptionKeyLines(encryptionKey),
        ]) +
        connections,
    })
  }

  if (wants('jobs')) {
    files.push({
      path: 'jobs/.env',
      isSecret: true,
      content:
        header('Distributed Deployment (Jobs Server)') +
        section('FEATURES — must match the app servers', featureLines(stack)) +
        section('WORKERS', [
          `NODE_ENV=${config.nodeEnv}`,
          `WORKER_CONCURRENCY=${config.workerConcurrency}`,
          `WORKER_REPLICAS=${config.workerReplicas}`,
          'JOB_TYPES=*',
          'JOB_TIMEOUT=300000',
          `JOBS_VERSION=${config.stack.imageVersion}`,
          `CAD_CONVERTER=${config.stack.cadConverter}`,
          '',
          ...encryptionKeyLines(encryptionKey),
        ]) +
        connections,
    })
  }

  return { files, credentials }
}

/**
 * Kubernetes writes no `.env` — configuration goes in `configmap.yaml` and
 * secrets in `secrets.yaml` — but the credentials are returned for display.
 */
export function generateKubernetesEnv(
  config: KubernetesConfig,
): GenerationResult {
  const credentials: Record<string, string> = {}
  if (config.s3SecretKey) credentials.S3_SECRET_ACCESS_KEY = config.s3SecretKey
  if (config.azureConnectionString) {
    credentials.AZURE_STORAGE_CONNECTION_STRING = config.azureConnectionString
  }
  return { files: [], credentials }
}
