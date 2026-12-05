// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Cascadia PLM LLC

// Vitest does not load .env by itself. Load it here — the config is evaluated
// in the main process before global-setup and before workers fork, so
// DATABASE_URL from .env reaches both. Variables already exported in the
// shell (e.g. CI's DATABASE_URL) take precedence over .env values.
import 'dotenv/config'
import { existsSync } from 'node:fs'
import { defineConfig } from 'vitest/config'
import viteTsConfigPaths from 'vite-tsconfig-paths'
import viteReact from '@vitejs/plugin-react'

// Filtered by existence: a checkout without a module package would otherwise
// fail on the missing tsconfig before a single test ran.
const tsconfigProjects = [
  './cascadia-commons/tsconfig.json',
  './cascadia-api/tsconfig.json',
  './cascadia-web/tsconfig.json',
  './cascadia-workers-job/tsconfig.json',
  // Root: `scripts/` and its tests, which name the packages by import name.
  './tsconfig.json',
  './cascadia-design-engine/tsconfig.json',
  './cascadia-manufacturing/tsconfig.json',
  './cascadia-requirements/tsconfig.json',
  './cascadia-system-architecture/tsconfig.json',
  // The app's own suites: `@/` there reaches every package, which is what a
  // test of two modules joined needs.
  './cascadia-app/tsconfig.json',
].filter((project) => existsSync(project))

const BASE_EXCLUDE = ['node_modules', 'dist', '.output']

/**
 * Module packages whose suites need module definitions loaded first, and the
 * setup files that load them — in order, ahead of core's.
 *
 * A package that adds item types lists its own setup. One that builds on
 * another's lists that one's first: System Architecture requires
 * Requirements (an element is what a requirement is allocated to), and the
 * design engine materializes requirements and work instructions when the
 * deployment has them, so its suite runs the way such a deployment does.
 */
const MANUFACTURING_DEFINE =
  './cascadia-manufacturing/src/manufacturing/testing/define.ts'
const MANUFACTURING_SETUP =
  './cascadia-manufacturing/src/manufacturing/testing/setup.ts'
const REQUIREMENTS_DEFINE =
  './cascadia-requirements/src/requirements/testing/define.ts'
const REQUIREMENTS_SETUP =
  './cascadia-requirements/src/requirements/testing/setup.ts'
const DESIGN_ENGINE_DEFINE =
  './cascadia-design-engine/src/design-engine/testing/define.ts'
const MODULE_SUITES = [
  { dir: 'cascadia-manufacturing', setupFiles: [MANUFACTURING_SETUP] },
  { dir: 'cascadia-requirements', setupFiles: [REQUIREMENTS_SETUP] },
  {
    dir: 'cascadia-system-architecture',
    // Every definition before any data layer: registering Requirements'
    // data evaluates core, and a definition that arrives after that is
    // missing from the lists core derived — so both `define` files lead.
    setupFiles: [
      REQUIREMENTS_DEFINE,
      './cascadia-system-architecture/src/system-architecture/testing/define.ts',
      REQUIREMENTS_SETUP,
      './cascadia-system-architecture/src/system-architecture/testing/setup.ts',
    ],
  },
  {
    dir: 'cascadia-design-engine',
    setupFiles: [
      DESIGN_ENGINE_DEFINE,
      MANUFACTURING_DEFINE,
      REQUIREMENTS_DEFINE,
      MANUFACTURING_SETUP,
      REQUIREMENTS_SETUP,
    ],
  },
  // The app's own suites are the cross-module ones: every module registered
  // and joined, as a deployment has them.
  { dir: 'cascadia-app', setupFiles: ['./cascadia-app/src/testing/setup.ts'] },
]
  .filter(({ dir }) => existsSync(dir))
  .map((suite) => ({
    ...suite,
    setupFiles: suite.setupFiles.filter((file) => existsSync(file)),
  }))
const suiteGlob = (dir: string) => `${dir}/src/**/*.{test,spec}.ts`

export default defineConfig({
  plugins: [viteTsConfigPaths({ projects: tsconfigProjects }), viteReact()],
  test: {
    // Two projects, split by environment (TEST-4). The suite is ~97% service
    // and route tests that never touch a DOM; only the .test.tsx component
    // files get jsdom. The split is the file extension — name a component
    // test `.test.tsx` or it runs under node and `document` is undefined.
    // Include patterns: `scripts/` is not a package, but root tooling is
    // exactly the sort of thing that rots unnoticed, so its tests run here
    // too.
    projects: [
      {
        extends: true,
        test: {
          name: 'node',
          environment: 'node',
          setupFiles: ['./cascadia-api/src/__tests__/setup.node.ts'],
          // Not the module packages listed above: each runs in its own
          // project below, with the definitions it needs loaded first.
          exclude: [
            ...BASE_EXCLUDE,
            ...MODULE_SUITES.map(({ dir }) => suiteGlob(dir)),
          ],
          include: [
            'cascadia-*/src/**/*.{test,spec}.ts',
            // Recursive, and `.mjs` as well as `.ts`, so the two hand-written
            // ESLint rules' RuleTester suites run. They sit in
            // `scripts/eslint-rules/` and are `.mjs` because the rules they
            // test are, and the previous glob — top level, TypeScript — could
            // match neither. `no-indirect-effect-fetch.test.mjs` was therefore
            // written, committed, and executed by nothing: a test held up as
            // the gate on a lint rule, which nothing ran. Both suites pass
            // standalone under `node` too; RuleTester registers through global
            // describe/it when they exist and runs inline when they do not.
            'scripts/**/*.{test,spec}.{ts,mjs}',
          ],
        },
      },
      // One project per module package that needs module definitions. Core's
      // suite runs without any module — core has to work that way — while a
      // module's own suite needs what a deployment has: its definitions in
      // core's tables before a core file is evaluated. Setup files run in
      // order, so the module's comes before core's.
      ...MODULE_SUITES.map(({ dir, setupFiles }) => ({
        extends: true as const,
        test: {
          name: dir.replace('cascadia-', ''),
          environment: 'node' as const,
          setupFiles: [
            ...setupFiles,
            './cascadia-api/src/__tests__/setup.node.ts',
          ],
          include: [suiteGlob(dir)],
        },
      })),
      {
        extends: true,
        test: {
          name: 'dom',
          environment: 'jsdom',
          setupFiles: ['./cascadia-web/src/__tests__/setup.dom.ts'],
          include: ['cascadia-*/src/**/*.{test,spec}.tsx'],
        },
      },
    ],

    // Global setup/teardown (root-level: runs once, before any project).
    // The app's wraps core's: it loads the modules first, so the shared rows
    // core seeds — a lifecycle per item type, the built-in roles — cover a
    // module's item types and permission resources too. A tree with no app
    // runs core's directly.
    globalSetup: [
      './cascadia-app/src/testing/global-setup.ts',
      './cascadia-api/src/__tests__/global-setup.ts',
    ].find((file) => existsSync(file)),

    exclude: BASE_EXCLUDE,

    // Coverage configuration
    coverage: {
      provider: 'v8',
      reporter: ['text', 'json', 'html'],
      reportsDirectory: './coverage',
      include: ['cascadia-*/src/**/*.ts', 'cascadia-*/src/components/**/*.tsx'],
      exclude: [
        'cascadia-*/src/**/*.test.ts',
        'cascadia-*/src/**/*.spec.ts',
        'cascadia-*/src/__tests__/**',
        'cascadia-*/src/db/schema/**', // Schema definitions don't need coverage
      ],
      // Coverage is reported but no thresholds are enforced.
      // Revisit once the suite stabilizes post-initial release.
    },

    // Reporter configuration
    reporters: ['default', 'html'],

    // Pool configuration - each test file runs in its own forked process.
    // Vitest 4 removed `poolOptions`; the `forks.singleFork: false` that used
    // to sit here was already the default (one fork per file, run in
    // parallel), so dropping it changes nothing. Set `maxWorkers: 1` plus
    // `isolate: false` if a single shared fork is ever wanted again.
    pool: 'forks',

    // Timeouts - 30s accommodates integration tests with heavy DB setup
    testTimeout: 30000,
    hookTimeout: 30000,

    // Type checking
    typecheck: {
      enabled: false, // Enable via --typecheck flag when needed
    },

    // Globals (describe, it, expect, etc.)
    globals: true,

    // Mock configuration
    mockReset: true,
    restoreMocks: true,

    // Alias for test utilities. The helpers are database-backed, so they live
    // in the api package; a commons or web test that wants them is testing the
    // wrong layer.
    alias: {
      '@test': './cascadia-api/src/__tests__',
    },
  },
})
