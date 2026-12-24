// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Cascadia PLM LLC

//  @ts-check

import { tanstackConfig } from '@tanstack/eslint-config'
import tseslint from 'typescript-eslint'
import { MODULE_PACKAGES } from './scripts/workspaces.mjs'
import noIndirectEffectFetch from './scripts/eslint-rules/no-indirect-effect-fetch.mjs'
import paginatedQueryTotalOrder from './scripts/eslint-rules/paginated-query-total-order.mjs'
import noRawPaletteClass from './scripts/eslint-rules/no-raw-palette-class.mjs'

/**
 * The rules this repo writes itself, as an inline flat-config plugin.
 *
 * Both exist because `no-restricted-syntax` is a syntax matcher, and both
 * invariants are about what a construct *reaches* rather than how it is
 * written: it can say "a fetch is written here", never "this effect reaches a
 * fetch", and it can say ".offset( appears here", never "the sort this query
 * pages on distinguishes every row".
 * See scripts/eslint-rules/no-indirect-effect-fetch.mjs and
 * scripts/eslint-rules/paginated-query-total-order.mjs.
 */
const local = {
  rules: {
    'no-indirect-effect-fetch': noIndirectEffectFetch,
    'paginated-query-total-order': paginatedQueryTotalOrder,
    'no-raw-palette-class': noRawPaletteClass,
  },
}

/**
 * Import patterns that would make core reach into a module.
 *
 * Derived from the workspace list's module names rather than written out
 * here, so the two cannot drift.
 */
// `MODULE_PACKAGES` comes from the manifest, not a list here: every
// `cascadia-*` workspace that is not an application package or an app,
// whatever its licence. A tree with no module packages gets an empty list and
// the rule below restricts nothing.
//
// Each module keeps its code under `<module-name>/` and (where it
// has any) its components under `components/<module-name>/`, so those
// namespaces are patternable per package name. That convention is the whole
// coverage: a module file OUTSIDE its namesake namespace — design-engine's
// cad-generation/ and components/{admin,parts}, say — is invisible to this rule and belongs to `boundary:check` (which resolves
// real paths) and its alias-collision pass.
//
const moduleImportPatterns = [
  ...MODULE_PACKAGES.flatMap((p) => [`@cascadia/${p}`, `@cascadia/${p}/**`]),
  ...MODULE_PACKAGES.flatMap((p) => [
    `@/${p}`,
    `@/${p}/**`,
    `**/${p}/**`,
    `@/components/${p}/**`,
  ]),
]

// A search box is a contains-box, not a pattern language. Interpolating a
// user's term straight into a LIKE/ILIKE argument makes `%` and `_` wildcards:
// `A_1` matches `AB1`, and a bare `%` matches every row — a full table scan the
// user never asked for, and results that quietly disagree with the in-memory
// `String.includes` path. Build the pattern with likeContains / likeStartsWith
// / likeEndsWith from `@/db/like-pattern`, which escape the term.
//
// Both selectors are argument-position only, and the `expressions.length > 0`
// guard keeps constant patterns such as `like(items.revision, '-%')` legal —
// those are the code's own patterns, not a user's text.
//
// Two known blind spots, documented rather than chased: a pattern variable
// built from a template literal elsewhere in the function, and raw
// sql`... ILIKE ...` (VersionResolver.itemFilterConditions, which pairs its own
// escaping with an explicit ESCAPE clause). After the sweep that landed with
// this rule no unescaped shape of either kind remains.
const likePatternRestrictions = [
  {
    selector:
      'CallExpression[callee.name=/^(like|ilike|notLike|notIlike)$/] > TemplateLiteral[expressions.length>0]',
    message:
      'Do not interpolate a term into a LIKE/ILIKE pattern — `%` and `_` become wildcards. Use likeContains/likeStartsWith/likeEndsWith from @/db/like-pattern.',
  },
  {
    selector:
      "CallExpression[callee.name=/^(like|ilike|notLike|notIlike)$/] > BinaryExpression[operator='+']",
    message:
      'Do not concatenate a term into a LIKE/ILIKE pattern — `%` and `_` become wildcards. Use likeContains/likeStartsWith/likeEndsWith from @/db/like-pattern.',
  },
]

export default [
  {
    ignores: [
      '.output/**',
      '.nitro/**',
      '.claude/**',
      'dist/**',
      'node_modules/**',
      'html/**',
      'infra/**',
      '**/*.js',
      'cascadia-api/test-data/**',
      // Generated per app and gitignored. Type-aware linting two of these
      // alongside four TS programs exhausts the default heap, and there is
      // nothing to review in a file nobody writes.
      'cascadia-app/src/routeTree.gen.ts',
      // Generated from the OpenAPI snapshot (npm run types:openapi) and
      // committed; nothing to review here either.
      'cascadia-web/src/api/openapi-types.gen.ts',
    ],
  },
  ...tanstackConfig,
  // Override rules that are too strict for this codebase
  {
    plugins: {
      '@typescript-eslint': tseslint.plugin,
    },
    rules: {
      // Downgrade to warning - many false positives with defensive coding patterns
      '@typescript-eslint/no-unnecessary-condition': 'warn',
      // Downgrade async-await requirement - useful for test setup functions
      '@typescript-eslint/require-await': 'warn',
    },
  },
  // The plain-ESM tooling: every script, and the one the Claude Code plugin
  // ships.
  //
  // All of these were once matched by `'**/*.mjs'` in `ignores`. A duplicate
  // key in one of them silently discarded a rule and shipped a wrong build
  // argument in both Dockerfiles; `no-dupe-keys` is a core rule and would have
  // said so the moment it was written. The most consequential files in the
  // repository were the least checked.
  //
  // Type-aware rules stay off. `checkJs` is unset, so the program carries no
  // real types for these files and the type-directed rules either crash for
  // want of parser services or invent findings from `any`. Nothing here needs
  // them: duplicate keys, unused variables and undefined references are all
  // syntactic.
  {
    files: ['scripts/**/*.mjs', 'claude-plugin/**/*.mjs'],
    ...tseslint.configs.disableTypeChecked,
    rules: {
      ...tseslint.configs.disableTypeChecked.rules,
      // Core correctness rules, enabled explicitly rather than assumed. The
      // first one is the whole point: TypeScript rejects a duplicate object key
      // outright, so `.ts` never needed it, and `.mjs` with `checkJs` unset gets
      // neither that nor this. `no-dupe-keys` was measured silent here before
      // being added — a lint config that looks enabled and checks nothing is
      // worse than a visible gap.
      'no-dupe-keys': 'error',
      'no-dupe-args': 'error',
      'no-dupe-else-if': 'error',
      'no-unsafe-negation': 'error',
      'no-unreachable': 'error',
      'no-const-assign': 'error',
      'no-self-compare': 'error',
      'use-isnan': 'error',
    },
  },
  // Core must not import a module — the fast, in-editor half of the
  // boundary invariant, and deliberately only half.
  //
  // `no-restricted-imports` matches the specifier *as written*: it sees the
  // `@cascadia/<pkg>/**` root-pinned form and the `@/<pkg>/**` /
  // `@/components/<pkg>/**` namespace forms (each module keeps its code under
  // its namesake directories), but NOT a relative `./...` import, a dynamic
  // `import()`, a bare package id in a string, or a module file living outside
  // its namesake namespace (e.g. a contributed server route).
  //
  // `npm run boundary:check` is the authority. It resolves every specifier to a
  // real path and classifies that, which is why it caught what two rounds of
  // grepping missed. This rule exists only so the common case surfaces as you
  // type rather than in CI. Do not treat a green lint as a clean boundary.
  //
  // Module files and the composition roots are exempt — a module importing
  // its own package, and a root wiring modules in, are the point.
  //
  // Omitted entirely when there is nothing to restrict. ESLint rejects an empty
  // `group`, so a config that always declares the rule fails to *load* in a
  // tree with no module packages — lint would not report a violation there, it
  // would refuse to run at all.
  ...(moduleImportPatterns.length > 0
    ? [
        {
          // Scoped to the application packages by path, so no ignore list is
          // needed: module files simply are not under these four.
          files: [
            'cascadia-{api,web,commons,workers-job}/src/**/*.ts',
            'cascadia-{api,web,commons,workers-job}/src/**/*.tsx',
          ],
          rules: {
            'no-restricted-imports': [
              'error',
              {
                patterns: [
                  {
                    group: moduleImportPatterns,
                    message:
                      'Core cannot import a module. Invert it through a registry — the registries are listed in CLAUDE.md under the extension boundary.',
                  },
                ],
              },
            ],
          },
        },
      ]
    : []),
  // The one local rule, registered for every file so that both the ban below
  // and its allowlist can name it. A config object without `files` exists to
  // contribute the plugin namespace, nothing else.
  {
    plugins: { local },
  },
  // UI code colours itself with the design tokens, not the stock Tailwind
  // palette — see scripts/eslint-rules/no-raw-palette-class.mjs. Everything
  // that renders: the web package and each module package's `src/`. The api
  // and commons write no class names.
  {
    files: [
      'cascadia-web/src/**/*.{ts,tsx}',
      ...MODULE_PACKAGES.map((p) => `cascadia-${p}/src/**/*.{ts,tsx}`),
    ],
    ignores: ['**/*.test.{ts,tsx}'],
    rules: { 'local/no-raw-palette-class': 'error' },
  },
  // Paging without a total order repeats and skips rows silently. Server code
  // only: the browser never builds a Drizzle chain, and `.offset(` on an array
  // means something else entirely.
  {
    files: ['cascadia-api/src/**/*.ts', 'cascadia-commons/src/**/*.ts'],
    ignores: ['cascadia-api/src/__tests__/**'],
    rules: { 'local/paginated-query-total-order': 'error' },
  },
  // Escape user text before it reaches a LIKE/ILIKE pattern — see
  // `likePatternRestrictions` above for what and why.
  //
  // Scoped to `.ts` deliberately: the E2E isVisible ban lives outside
  // the workspaces, and a broader glob here would silently disable it.
  //
  // It sits BEFORE the effect-fetch block rather than after because the two
  // overlap — a hook module under `components/` or `routes/` is a `.ts` file —
  // and `no-restricted-syntax` options OVERRIDE per matched file rather than
  // merge, so whichever block comes last is the only one in force. The
  // effect-fetch block below spreads these selectors back in, and so does the
  // routes/api block at the bottom; both overlaps are therefore neutral rather
  // than merely improbable. Order is load-bearing here: a new block matching
  // `cascadia-*/**` must either come before this one or restate these selectors.
  {
    files: ['cascadia-*/src/**/*.ts'],
    rules: {
      'no-restricted-syntax': ['error', ...likePatternRestrictions],
    },
  },
  // Data fetching goes through the query layer — never fetch inside an
  // effect. An effect-fetch bypasses the one shared TanStack Query cache:
  // the route loader cannot prime it, useInvalidateResources cannot reach
  // it, and every mount refetches. It is the load-bearing member of the five
  // replaced idioms catalogued in docs/development/data-fetching.md.
  //
  // Two rules, because one shape is syntax and the other is reachability:
  //
  //  - The esquery descendant selector matches a fetch WRITTEN inside the
  //    effect, including one nested in an inner async function declared
  //    there. That is all a syntax matcher can see.
  //  - `local/no-indirect-effect-fetch` matches a fetch the effect REACHES:
  //    a sibling function — plain, `function`-declared, or `useCallback`-
  //    wrapped — that the effect calls or depends on. That shape passed the
  //    selector while doing exactly what it forbids.
  //
  // An earlier version of this comment claimed the conversion batches had
  // removed the indirect shape and no rule was needed. They had not: the
  // rule found ten files on the day it was written, eight of them absent
  // from the audit that made the claim. Do not replace a gate with a
  // sentence about a gate.
  //
  // One honest limitation remains, documented rather than chased: CROSS-FILE
  // indirection. Scope analysis resolves an imported name to its import, not
  // to the function behind it, so an effect calling a fetching helper from
  // another module is not matched. Following that would mean resolving
  // modules inside a lint rule, and the query layer's own review is a better
  // place to catch it.
  //
  // Both rules cover `.ts` as well as `.tsx` under these directories. They
  // were `.tsx`-only until this block was widened, which exempted precisely
  // the files most likely to hold the pattern: a `useXData.ts` hook is where
  // an effect-fetch goes once it is factored out of a component. Two live
  // ones sat there unreported the whole time — see the allowlist below.
  // The LIKE-pattern selectors are spread back in because the `.ts` block
  // above matches these files too and options override rather than merge.
  {
    files: [
      'cascadia-*/src/components/**/*.ts',
      'cascadia-*/src/components/**/*.tsx',
      'cascadia-*/src/routes/**/*.ts',
      'cascadia-*/src/routes/**/*.tsx',
    ],
    rules: {
      'no-restricted-syntax': [
        'error',
        {
          selector:
            "CallExpression[callee.name='useEffect'] CallExpression[callee.name=/^(fetch|apiFetch)$/]",
          message:
            'Fetch through the query layer (route loader + query factory + useInvalidateResources), not inside useEffect — see docs/development/data-fetching.md.',
        },
        ...likePatternRestrictions,
      ],
      'local/no-indirect-effect-fetch': 'error',
    },
  },
  // Allowlist for the lexical selector above — `no-restricted-syntax` only;
  // the reachability rule keeps its own list further down.
  //
  // It began as the effect-fetches that predated the rule, pinned file by file
  // while the conversion batches (FE-3..FE-6) drained them; one entry is
  // deliberately NOT a query read, and the one after it is what widening the
  // glob to `.ts` uncovered. Files may only ever be REMOVED from this list —
  // never added.
  //
  //  - vault/FilePreview.tsx streams a file's bytes and hands back an object
  //    URL it must revoke on unmount. Putting that in the query cache would
  //    leak URLs nobody revokes; the effect owns the resource lifetime.
  //
  // Still to convert — its conversion deletes its line. It was never granted
  // an exemption: it is `.ts`, and the ban was registered for `.tsx` only
  // until the block above was widened, so the rule had never once looked at
  // it. It is pre-existing debt made visible, not new permission, and the
  // never-added contract still binds every file after it.
  //
  //  - work-orders/useInstructionRun.ts starts or resumes an execution and
  //    reads its resolved parametric values through GETs into `useState` that
  //    no invalidation reaches.
  //
  // The exemption is the effect-fetch selector only. `'off'` would zero the
  // rule wholesale, taking the LIKE-pattern selectors with it now that `.ts`
  // files can appear here, so those are restated rather than dropped.
  {
    files: [
      'cascadia-web/src/components/vault/FilePreview.tsx',
      'cascadia-manufacturing/src/components/work-orders/useInstructionRun.ts',
    ],
    rules: {
      'no-restricted-syntax': ['error', ...likePatternRestrictions],
    },
  },
  // Allowlist for `local/no-indirect-effect-fetch`, on the same contract as
  // the one above: files may only ever be REMOVED from this list, never
  // added. A new file that needs an entry is a new defect — convert it
  // instead.
  //
  // These are what the rule found on the day it landed. Eight of them were
  // not in the audit that preceded it, which is the argument for the rule.
  //
  // Still to convert — each conversion deletes its own line:
  //
  //  - AddDesignToChangeOrderDialog  `fetchDesigns` on open
  //  - ChangeOrderAffectedItemsPanel `buildGraph` per design structure
  //  - ParentPropagationDialog       `fetchAncestors` on open
  //  - AddPartToStructureDialog      `handleSearch` behind a debounce
  //  - MembersTab                    `fetchMembers` on mount
  //  - SourceDiffDialog              `fetchBlobText` for each side of a diff
  //  - GenerateCadDialog             `runAssessment` on open
  //
  // Deliberately NOT query reads, so permanent, the way FilePreview is
  // permanent above. Both are writes an effect drives, and both hand the
  // result back to the cache themselves:
  //
  //  - SourceViewer's `saveDraft` is the 30-second auto-save: a PUT per
  //    dirty file, then one `invalidate('software')` for the batch.
  //  - The work-instruction detail route's `handleStartEditing` POSTs a
  //    checkout when `?edit=true` deep-links into edit mode, then refetches
  //    the edit context through the query client.
  {
    files: [
      'cascadia-web/src/components/change-orders/AddDesignToChangeOrderDialog.tsx',
      'cascadia-web/src/components/change-orders/ChangeOrderAffectedItemsPanel.tsx',
      'cascadia-web/src/components/change-orders/ParentPropagationDialog.tsx',
      'cascadia-web/src/components/designs/AddPartToStructureDialog.tsx',
      'cascadia-web/src/components/designs/MembersTab.tsx',
      'cascadia-web/src/components/software/SourceDiffDialog.tsx',
      'cascadia-web/src/components/software/SourceViewer.tsx',
      'cascadia-manufacturing/src/routes/work-instructions/$id/index.tsx',
      'cascadia-design-engine/src/components/parts/GenerateCadDialog.tsx',
    ],
    rules: {
      'local/no-indirect-effect-fetch': 'off',
    },
  },
  // E2E journeys assert; they do not check whether the thing they came to
  // test happens to be on screen. `if (await x.isVisible())` around an
  // action or an assertion turns a broken page into a passing test — the
  // suite reported green while whole journeys did nothing. Use
  // `expect(...).toBeVisible()`, or an awaited click (Playwright waits for
  // actionability and fails loudly), the way the physical-traceability and
  // eco-workflow journeys do.
  //
  // Two shapes are banned: the `if` guard, and the
  // `.isVisible().catch(() => false)` idiom that spells the same thing as an
  // expression. A page object that genuinely must report "absent" — one
  // remains, DesignsPage.switchToECOBranch — expresses it as a bounded
  // waitFor whose result the caller consumes, not as a skipped assertion.
  {
    files: ['tests/e2e/**/*.ts'],
    rules: {
      'no-restricted-syntax': [
        'error',
        {
          selector:
            "IfStatement AwaitExpression CallExpression[callee.property.name='isVisible']",
          message:
            'Do not gate E2E steps on isVisible() — a missing element must fail the test, not skip it. Use expect(...).toBeVisible() or an awaited click.',
        },
        {
          selector:
            "CallExpression[callee.property.name='catch'][callee.object.callee.property.name='isVisible']",
          message:
            'Do not swallow isVisible() with .catch() — a missing element must fail the test. Use expect(...).toBeVisible() or an awaited click.',
        },
      ],
    },
  },
  // Nudge API routes toward apiHandler/response builders instead of raw Response construction
  {
    files: ['cascadia-*/src/routes/api/**/*.ts'],
    rules: {
      'no-restricted-syntax': [
        'warn',
        {
          selector:
            "NewExpression[callee.name='Response'][arguments.0.callee.object.name='JSON'][arguments.0.callee.property.name='stringify']",
          message:
            'Use apiHandler() with plain object returns, created(), or jsonResponse() instead of raw new Response(JSON.stringify(...)). See docs/api-improvements-guide.md.',
        },
        // Re-stated because this block overrides the LIKE-pattern block above
        // for any file it matches. `--max-warnings 0` makes 'warn' fatal in
        // CI just as 'error' is. It also overrides the effect-fetch selector,
        // `routes/api/**` being a subset of `routes/**`; that is left as-is
        // because no such directory exists — API routes live under
        // `src/server/routes/` — and server code has no `useEffect` to gate.
        ...likePatternRestrictions,
      ],
    },
  },
  // A Drizzle config is loaded inside the production image, where drizzle-kit
  // lives only in /opt/admin, outside the app's module tree
  // (cascadia-app/Dockerfile). Its types cost nothing, but a value import is
  // resolved from the config's own directory under /app, finds nothing there,
  // and the schema push fails with "Cannot find module 'drizzle-kit'". Every
  // app's config must stay type-only. Cascadia-App#101 fixed this once; this
  // rule is what keeps it fixed.
  {
    files: ['cascadia-app/drizzle.config.ts'],
    rules: {
      '@typescript-eslint/no-restricted-imports': [
        'error',
        {
          paths: [
            {
              name: 'drizzle-kit',
              allowTypeImports: true,
              message:
                "Import only drizzle-kit's types here (`import type { Config }`, then `satisfies Config`). The production image keeps drizzle-kit in /opt/admin, where a config loaded from /app cannot resolve it.",
            },
          ],
        },
      ],
    },
  },
  // The webhook dispatcher runs inside a consumer transaction holding its
  // cursor row FOR UPDATE, so two things are banned in its directory and
  // neither ban is stylistic.
  //
  //  - **No HTTP.** One slow or hostile endpoint would hold the cursor for up
  //    to the handler deadline per event across a whole batch, and one
  //    subscriber's failure would be recorded as a CONSUMER failure — backing
  //    the dispatcher off and eventually parking it. That is "one bad
  //    subscription stalls every other subscription".
  //  - **No job submission.** `JobService.submit` writes through the
  //    module-level connection and takes no transaction, so the job row and its
  //    broker message commit independently of the cursor. That is the dual
  //    write the event log exists to remove.
  //
  // Placed LAST deliberately. `no-restricted-syntax` options OVERRIDE per
  // matched file rather than merge, so this block has to come after every
  // earlier block that matches these files — `cascadia-*/src/**/*.ts` does —
  // and has to restate their selectors, which is what the spread below is for.
  // Adding this block anywhere above that one would silently disable the
  // LIKE-pattern restrictions for the dispatcher.
  {
    files: ['cascadia-api/src/events/webhooks/**/*.ts'],
    ignores: ['cascadia-api/src/events/webhooks/**/*.test.ts'],
    rules: {
      'no-restricted-syntax': [
        'error',
        {
          selector: 'CallExpression[callee.name=/^(fetch|apiFetch)$/]',
          message:
            'The webhook dispatcher must not make HTTP requests: it runs inside a consumer transaction holding the cursor row. Write a webhook_deliveries row and let the delivery pump send it.',
        },
        {
          // The same call through the global object, which the bare-name
          // selector above does not see.
          selector:
            "CallExpression[callee.property.name='fetch'][callee.object.name=/^(globalThis|window|self)$/]",
          message:
            'The webhook dispatcher must not make HTTP requests: it runs inside a consumer transaction holding the cursor row. Write a webhook_deliveries row and let the delivery pump send it.',
        },
        {
          selector:
            "CallExpression[callee.object.name='JobService'][callee.property.name='submit']",
          message:
            'The webhook dispatcher must not submit jobs: JobService.submit commits outside the consumer transaction, so the job outlives a rolled-back cursor. Write a webhook_deliveries row on the run transaction instead.',
        },
        ...likePatternRestrictions,
      ],
    },
  },
]
