#!/usr/bin/env node
// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Cascadia PLM LLC

/**
 * Cascadia PLM Deployment Installer
 *
 * Asks what a deployment should offer and run, checks that the combination
 * is one the software accepts, and writes it down: a `.env` beside the
 * committed compose file (or a set of Kubernetes manifests).
 *
 *   npm run deploy:install                       # interactive
 *   npm run deploy:install -- --config my.json   # from a file, no prompts
 *   npm run deploy:install -- --print-example    # a config file to start from
 *
 * Run under the app's tsconfig (`scripts/app-tsx.mjs`) because it reads the
 * list of optional modules from the application's own definitions, so a
 * module added there is offered here without an edit.
 */

import fs from 'node:fs'
import path from 'node:path'
import { spawn } from 'node:child_process'
import ora from 'ora'
import chalk from 'chalk'
import { confirm } from '@inquirer/prompts'
import { featureModules } from '@cascadia/commons/modules/feature-modules'

import { APP_DIR } from '../app.mjs'
import {
  promptCloudDatabaseConfig,
  promptCommonConfig,
  promptDeploymentType,
  promptDistributedConfig,
  promptKubernetesConfig,
  promptOutputOptions,
  promptSingleServerConfig,
  promptStackChoices,
} from './lib/prompts.js'

import { validateConfig } from './lib/validators/config.js'
import {
  buildConnectionString,
  validateDatabaseConnection,
} from './lib/validators/database.js'
import { maskSecret } from './lib/secrets.js'
import { defaultCadConverter, resolveStack } from './lib/stack.js'

import {
  generateCloudDatabaseEnv,
  generateDistributedEnv,
  generateKubernetesEnv,
  generateSingleServerEnv,
} from './lib/generators/env.js'

import {
  generateDistributedCompose,
  generateStackCompose,
} from './lib/generators/docker-compose.js'

import { generateKubernetesManifests } from './lib/generators/kubernetes.js'
import type { ResolvedStack, StackContext } from './lib/stack.js'
import type {
  DeploymentType,
  GeneratedFile,
  InstallerConfig,
  InstallerContext,
  PreFlightCheck,
} from './lib/types.js'

const SOURCE_ROOT = path.resolve(import.meta.dirname, '..', '..')

/**
 * What this tree can deploy: its optional modules, read from the
 * application's definitions, and whether its jobs worker converts CAD itself.
 */
async function loadContext(): Promise<InstallerContext> {
  await import(`../../${APP_DIR}/src/modules.definitions`)
  return {
    sourceRoot: SOURCE_ROOT,
    modules: featureModules().map((mod) => ({
      id: mod.id,
      label: mod.label,
      description: mod.description,
      requires: [...mod.requires],
    })),
    // The OCCT WebAssembly converter is a handler of the jobs worker. Where
    // the tree has none, only the Python converter can convert anything.
    nodeConverterAvailable: fs.existsSync(
      path.join(SOURCE_ROOT, 'cascadia-workers-job/src/handlers/conversion.ts'),
    ),
  }
}

/** The topology facts `resolveStack` needs, per deployment type. */
function stackContext(
  config: InstallerConfig,
  context: InstallerContext,
): StackContext {
  return {
    modules: context.modules,
    nodeConverterAvailable: context.nodeConverterAvailable,
    bundledDatabase: config.deploymentType === 'single-server',
    pgAdmin: config.deploymentType === 'single-server' && config.includePgAdmin,
  }
}

/** One machine, one compose file: the installer can start and seed it. */
function isStack(type: DeploymentType): boolean {
  return type === 'single-server' || type === 'cloud-database'
}

function printBanner(): void {
  console.log('')
  console.log(chalk.bold.blue('  Cascadia PLM Deployment Installer'))
  console.log(chalk.gray('  ─────────────────────────────────────'))
  console.log('')
  console.log(
    chalk.gray('  This wizard will help you configure your deployment.'),
  )
  console.log(chalk.gray('  Press Ctrl+C at any time to cancel.'))
  console.log('')
}

async function gatherConfig(
  deploymentType: DeploymentType,
  context: InstallerContext,
): Promise<InstallerConfig> {
  const commonConfig = await promptCommonConfig()

  let specificConfig
  switch (deploymentType) {
    case 'single-server':
      specificConfig = await promptSingleServerConfig()
      break
    case 'distributed':
      specificConfig = await promptDistributedConfig()
      break
    case 'cloud-database':
      specificConfig = await promptCloudDatabaseConfig()
      break
    case 'kubernetes':
      specificConfig = await promptKubernetesConfig()
      break
  }

  const stack = await promptStackChoices(
    {
      modules: context.modules,
      nodeConverterAvailable: context.nodeConverterAvailable,
      bundledDatabase: deploymentType === 'single-server',
      pgAdmin: false,
    },
    { seedable: isStack(deploymentType) },
  )

  const outputOptions = await promptOutputOptions(deploymentType)

  return {
    deploymentType,
    ...commonConfig,
    ...specificConfig,
    ...outputOptions,
    stack,
  } as InstallerConfig
}

/** A config file to start from, for `--config`. */
function exampleConfig(context: InstallerContext): InstallerConfig {
  return {
    deploymentType: 'single-server',
    baseUrl: 'http://localhost:3000',
    appPort: 3000,
    nodeEnv: 'production',
    outputDir: './deploy/single-server',
    validateDb: false,
    runDeploy: false,
    postgresDb: 'cascadia',
    postgresUser: 'postgres',
    postgresPort: 5432,
    includePgAdmin: false,
    pgAdminPort: 5050,
    stack: {
      disabledModules: ['design-engine'],
      jobs: true,
      cadConverter: defaultCadConverter(context),
      datasets: ['admin'],
      imageVersion: 'latest',
    },
  }
}

async function runPreFlightChecks(
  config: InstallerConfig,
  stack: ResolvedStack,
): Promise<{ pass: boolean; checks: Array<PreFlightCheck> }> {
  const checks: Array<PreFlightCheck> = []

  // 1. Configuration schema
  const validationResult = validateConfig(config)
  checks.push({
    name: 'Configuration',
    passed: validationResult.success,
    message: validationResult.success
      ? 'Valid configuration'
      : validationResult.errors?.join(', ') || 'Invalid configuration',
  })

  // 2. Features, containers and data fit together
  checks.push({
    name: 'Features and services',
    passed: stack.problems.length === 0,
    message:
      stack.problems.length === 0
        ? `Off: ${stack.disabledModules.join(', ') || 'nothing'}`
        : stack.problems.join(' '),
  })

  // 3. Output directory
  const outputPath = path.resolve(config.outputDir)
  checks.push({
    name: 'Output Directory',
    passed: true,
    message: fs.existsSync(outputPath)
      ? `Will write to ${outputPath}`
      : `Will create ${outputPath}`,
  })

  // 4. Database connection (if requested)
  if (config.validateDb) {
    let connectionString: string
    if (config.deploymentType === 'single-server') {
      connectionString = buildConnectionString({
        host: 'localhost',
        port: config.postgresPort,
        database: config.postgresDb,
        user: config.postgresUser,
        password: config.postgresPassword || 'test',
      })
    } else if (config.deploymentType === 'distributed') {
      connectionString = buildConnectionString({
        host: config.infraHost,
        port: config.postgresPort,
        database: config.postgresDb,
        user: config.postgresUser,
        password: config.postgresPassword,
      })
    } else {
      connectionString = config.databaseUrl
    }

    const dbResult = await validateDatabaseConnection(connectionString)
    checks.push({
      name: 'Database Connection',
      passed: dbResult.success,
      message: dbResult.success
        ? 'Connected successfully'
        : dbResult.error || 'Connection failed',
    })
  } else {
    checks.push({
      name: 'Database Connection',
      passed: true,
      message: 'Skipped (not requested)',
    })
  }

  // 5. Docker (if the installer is to start the stack)
  if (config.runDeploy) {
    const dockerAvailable = await checkDockerAvailable()
    checks.push({
      name: 'Docker',
      passed: dockerAvailable,
      message: dockerAvailable ? 'Docker is available' : 'Docker not found',
    })
  }

  return {
    pass: checks.every((c) => c.passed || c.name === 'Database Connection'),
    checks,
  }
}

async function checkDockerAvailable(): Promise<boolean> {
  return new Promise((resolve) => {
    const proc = spawn('docker', ['--version'], { stdio: 'pipe', shell: true })
    proc.on('close', (code) => resolve(code === 0))
    proc.on('error', () => resolve(false))
  })
}

function generateFiles(
  config: InstallerConfig,
  context: InstallerContext,
): { files: Array<GeneratedFile>; credentials: Record<string, string> } {
  let envResult
  let manifests: Array<GeneratedFile>

  switch (config.deploymentType) {
    case 'single-server':
      envResult = generateSingleServerEnv(config, context)
      manifests = [generateStackCompose(context)]
      break
    case 'cloud-database':
      envResult = generateCloudDatabaseEnv(config, context)
      manifests = [generateStackCompose(context)]
      break
    case 'distributed':
      envResult = generateDistributedEnv(config, context)
      manifests = generateDistributedCompose(config, context)
      break
    case 'kubernetes':
      envResult = generateKubernetesEnv(config)
      manifests = generateKubernetesManifests(config)
      break
  }

  return {
    files: [...envResult.files, ...manifests],
    credentials: envResult.credentials,
  }
}

function writeFiles(outputDir: string, files: Array<GeneratedFile>): void {
  const baseDir = path.resolve(outputDir)
  for (const file of files) {
    const filePath = path.join(baseDir, file.path)
    fs.mkdirSync(path.dirname(filePath), { recursive: true })
    fs.writeFileSync(filePath, file.content, 'utf-8')
  }
}

/** Run one `docker compose …` in the output directory, inheriting the terminal. */
async function dockerCompose(
  outputDir: string,
  args: Array<string>,
): Promise<void> {
  return new Promise((resolve, reject) => {
    console.log('')
    console.log(chalk.gray(`  Running docker compose ${args.join(' ')}...`))
    console.log('')
    const proc = spawn('docker', ['compose', ...args], {
      cwd: path.resolve(outputDir),
      stdio: 'inherit',
      shell: true,
    })
    proc.on('close', (code) =>
      code === 0
        ? resolve()
        : reject(
            new Error(
              `docker compose ${args.join(' ')} exited with code ${code}`,
            ),
          ),
    )
    proc.on('error', reject)
  })
}

function printSummary(
  config: InstallerConfig,
  stack: ResolvedStack,
  files: Array<GeneratedFile>,
  credentials: Record<string, string>,
  started: boolean,
): void {
  console.log('')
  console.log(chalk.bold.green('  Done!'))
  console.log('')
  console.log(chalk.gray('  Files written:'))
  for (const file of files) {
    const icon = file.isSecret ? chalk.yellow('!') : chalk.green('✓')
    const suffix = file.isSecret ? chalk.yellow(' (contains secrets)') : ''
    console.log(`    ${icon} ${file.path}${suffix}`)
  }

  console.log('')
  console.log(chalk.gray('  This deployment:'))
  console.log(
    `    Features off: ${chalk.cyan(stack.disabledModules.join(', ') || 'none')}`,
  )
  if (isStack(config.deploymentType)) {
    console.log(
      `    Services:     ${chalk.cyan(['app', ...stack.profiles].join(', '))}`,
    )
    console.log(
      `    Data:         ${chalk.cyan(stack.datasets.join(', ') || 'none')}`,
    )
  }
  console.log(`    CAD converter: ${chalk.cyan(config.stack.cadConverter)}`)

  const notes = [...stack.notes]
  if (!isStack(config.deploymentType)) {
    if (
      config.stack.cadConverter === 'python' ||
      config.stack.cadConverter === 'multi'
    ) {
      notes.push(
        'This topology does not include the Python CAD converter: run cascadia-cad-converter yourself against the same database, queue and vault.',
      )
    }
    if (!stack.disabledModules.includes('design-engine')) {
      notes.push(
        'This topology does not include the design-engine workers. Run them yourself, or switch design-engine off.',
      )
    }
    notes.push(
      'Seed the first administrator once the app is up: `node scripts/seed-datasets.mjs admin` in an app container.',
    )
  }
  if (notes.length > 0) {
    console.log('')
    for (const note of notes) console.log(chalk.yellow(`  ! ${note}`))
  }

  if (Object.keys(credentials).length > 0) {
    console.log('')
    console.log(chalk.gray('  Generated secrets (in full in the .env):'))
    for (const [key, value] of Object.entries(credentials)) {
      console.log(`    ${chalk.cyan(key)}: ${maskSecret(value)}`)
    }
    console.log('')
    console.log(
      chalk.yellow('  Back the .env up — these cannot be recovered from it.'),
    )
  }

  console.log('')
  console.log(chalk.gray('  Next steps:'))
  const steps: Array<string> = []
  if (config.deploymentType === 'kubernetes') {
    steps.push(
      `Review ${chalk.cyan('secrets.yaml')} and put your real secrets in it`,
      `Apply: ${chalk.cyan(`kubectl apply -k ${config.outputDir}`)}`,
      `Check: ${chalk.cyan(`kubectl get pods -n ${config.namespace}`)}`,
    )
  } else if (config.deploymentType === 'distributed') {
    steps.push(
      `On each host, in its directory under ${chalk.cyan(config.outputDir)}: ${chalk.cyan('docker compose up -d')} — infrastructure first`,
      `Open ${chalk.cyan(config.baseUrl)}`,
    )
  } else {
    if (!started) {
      steps.push(
        chalk.cyan(`cd ${config.outputDir}`),
        chalk.cyan('docker compose up -d'),
        `${chalk.cyan('docker compose run --rm seed')}  (first administrator and data; waits for the app)`,
      )
    }
    steps.push(
      `Open ${chalk.cyan(config.baseUrl)} and sign in as the administrator the seed printed`,
      'Change that password',
    )
  }
  steps.forEach((step, index) => console.log(`    ${index + 1}. ${step}`))
  console.log('')
}

function argument(name: string): string | undefined {
  const index = process.argv.indexOf(name)
  return index === -1 ? undefined : process.argv[index + 1]
}

async function main(): Promise<void> {
  const context = await loadContext()

  if (process.argv.includes('--print-example')) {
    console.log(JSON.stringify(exampleConfig(context), null, 2))
    return
  }

  const configPath = argument('--config')
  const interactive = configPath === undefined
  if (interactive) printBanner()

  try {
    const config: InstallerConfig = configPath
      ? (JSON.parse(fs.readFileSync(configPath, 'utf-8')) as InstallerConfig)
      : await gatherConfig(await promptDeploymentType(), context)

    const stack = resolveStack(config.stack, stackContext(config, context))

    console.log('')
    console.log(chalk.bold('  Pre-flight checks:'))
    console.log('')
    const preFlightResult = await runPreFlightChecks(config, stack)
    for (const check of preFlightResult.checks) {
      const icon = check.passed ? chalk.green('✓') : chalk.red('✗')
      const color = check.passed ? chalk.gray : chalk.red
      console.log(`    ${icon} ${check.name}: ${color(check.message)}`)
    }

    // A combination the server would refuse at start is never written, and
    // neither is a config that does not parse: there is nothing to continue to.
    const blocking = preFlightResult.checks.some(
      (c) =>
        !c.passed &&
        (c.name === 'Features and services' || c.name === 'Configuration'),
    )
    if (blocking) {
      console.log('')
      console.log(chalk.red('  Nothing written.'))
      console.log('')
      process.exit(1)
    }
    if (!preFlightResult.pass) {
      const continueAnyway =
        interactive &&
        (await confirm({
          message: 'Some checks failed. Continue anyway?',
          default: false,
        }))
      if (!continueAnyway) {
        console.log('')
        console.log(chalk.yellow('  Aborted.'))
        console.log('')
        process.exit(1)
      }
    }

    console.log('')
    const spinner = ora('Writing configuration...').start()
    const { files, credentials } = generateFiles(config, context)
    writeFiles(config.outputDir, files)
    spinner.succeed(chalk.green('Configuration written'))

    // Start it, then seed it: the seed waits for the app to be healthy, which
    // is also when the migrations have been applied.
    let started = false
    if (config.runDeploy && config.deploymentType !== 'kubernetes') {
      try {
        if (config.deploymentType === 'distributed') {
          console.log(
            chalk.yellow(
              '  Distributed: start each host from its own directory. Nothing started here.',
            ),
          )
        } else {
          await dockerCompose(config.outputDir, ['up', '-d'])
          if (stack.datasets.length > 0) {
            await dockerCompose(config.outputDir, ['run', '--rm', 'seed'])
          }
          started = true
          console.log(chalk.green('  Deployment started'))
        }
      } catch (error) {
        console.log(chalk.red(`  Deployment failed: ${error}`))
      }
    }

    printSummary(config, stack, files, credentials, started)
  } catch (error) {
    if (error instanceof Error && error.name === 'ExitPromptError') {
      console.log('')
      console.log(chalk.yellow('  Cancelled.'))
      console.log('')
      process.exit(0)
    }
    console.error('')
    console.error(chalk.red('  Error:'), error)
    console.error('')
    process.exit(1)
  }
}

main()
