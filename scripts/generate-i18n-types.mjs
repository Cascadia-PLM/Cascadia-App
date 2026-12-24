// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Cascadia PLM LLC

/**
 * Generate each package's `i18next.generated.d.ts` from its `*.i18n.ts` files.
 *
 *   npm run i18n:types         # write the generated type declarations
 *   npm run i18n:types:check   # fail when a committed file is stale
 *
 * Runtime resources are still registered by each `.i18n.ts` through
 * `addResourceBundle`; this only augments the global `I18nResources` interface
 * i18next's `CustomTypeOptions.resources` reads, so `t('key')` is checked at
 * compile time without a central runtime resources object.
 */

import {
  readFileSync,
  writeFileSync,
  readdirSync,
  statSync,
  existsSync,
} from 'node:fs'
import { join, relative, sep } from 'node:path'

const REPO = process.cwd()
const CHECK = process.argv.includes('--check')

function walk(dir, out) {
  for (const entry of readdirSync(dir)) {
    if (entry === 'node_modules' || entry === 'dist' || entry === '.git')
      continue
    const full = join(dir, entry)
    const stat = statSync(full)
    if (stat.isDirectory()) walk(full, out)
    else if (entry.endsWith('.i18n.ts')) out.push(full)
  }
}

const packages = readdirSync(REPO).filter(
  (name) => name.startsWith('cascadia-') && existsSync(join(REPO, name, 'src')),
)

let stale = false
for (const pkg of packages.sort()) {
  const files = []
  walk(join(REPO, pkg, 'src'), files)
  if (files.length === 0) continue
  files.sort()

  const imports = []
  const entries = []
  files.forEach((file, index) => {
    const source = readFileSync(file, 'utf8')
    const match = source.match(
      /bundle\(\s*['"]([^'"]+)['"]\s*,\s*messages\s*,?\s*\)/,
    )
    if (!match) {
      throw new Error(`${file}: expected bundle('<namespace>', messages)`)
    }
    if (!/export const messages\b/.test(source)) {
      throw new Error(`${file}: expected \`export const messages\``)
    }
    const namespace = match[1]
    const alias = `m${index}`
    const rel = relative(join(REPO, pkg, 'src'), file)
      .replace(/\.ts$/, '')
      .split(sep)
      .join('/')
    imports.push(`import type { messages as ${alias} } from './${rel}'`)
    entries.push(`    '${namespace}': typeof ${alias}.en`)
  })

  const generated = `// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Cascadia PLM LLC

// GENERATED FILE — do not edit.
// Run: npm run i18n:types

${imports.join('\n')}

declare global {
  interface I18nResources {
${entries.join('\n')}
  }
}
`

  const out = join(REPO, pkg, 'src', 'i18next.generated.d.ts')
  const current = existsSync(out) ? readFileSync(out, 'utf8') : null
  if (CHECK) {
    if (current !== generated) {
      stale = true
      console.error(
        `✗ ${relative(REPO, out)} is stale — run: npm run i18n:types`,
      )
    }
  } else if (current !== generated) {
    writeFileSync(out, generated)
    console.log(`Wrote ${relative(REPO, out)}`)
  }
}

if (CHECK) {
  if (stale) process.exit(1)
  console.log('✅ i18next generated types match the .i18n.ts files.')
}
