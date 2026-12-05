// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Cascadia PLM LLC

/**
 * Download the OCCT WebAssembly converter assets a source checkout needs.
 *
 * The Docker image fetches the same release while building; this is the
 * source-checkout counterpart, so `npm run dev` / `npm run jobs:worker:dev`
 * can run the converter without a container. Both read the pin file at
 * `cascadia-workers-job/occt/converter-release.env`, so the version and every
 * digest live in exactly one place.
 *
 *   npm run occt:fetch
 *
 * Files land in `cascadia-workers-job/occt/` (git-ignored), next to the
 * tracked child entry point the handler launches. An existing file with the
 * pinned digest is left alone; a mismatched one is replaced.
 */

import { createHash } from 'node:crypto'
import { mkdir, readFile, rename, writeFile } from 'node:fs/promises'
import path from 'node:path'

const ROOT = path.resolve(import.meta.dirname, '..')
const OCCT_DIR = path.join(ROOT, 'cascadia-workers-job', 'occt')
const PIN_FILE = path.join(OCCT_DIR, 'converter-release.env')

/** Assets the converter loads at runtime, with the pin that verifies them. */
const ASSETS = [
  {
    file: 'occt-convert.js',
    digest: 'OCCT_CONVERT_JS_SHA256',
  },
  {
    file: 'occt-convert.wasm',
    digest: 'OCCT_CONVERT_WASM_SHA256',
  },
]

function parsePinFile(contents) {
  const values = new Map()
  for (const rawLine of contents.split('\n')) {
    const line = rawLine.trim()
    if (line === '' || line.startsWith('#')) continue
    const separator = line.indexOf('=')
    if (separator <= 0) {
      throw new Error(`Malformed line in ${PIN_FILE}: ${line}`)
    }
    values.set(
      line.slice(0, separator).trim(),
      line.slice(separator + 1).trim(),
    )
  }
  return values
}

function pin(values, key) {
  const value = values.get(key)
  if (!value) throw new Error(`${PIN_FILE} is missing ${key}`)
  return value
}

function sha256(bytes) {
  return createHash('sha256').update(bytes).digest('hex')
}

/** True when the file already exists with the pinned digest. */
async function matches(filePath, expected) {
  try {
    return sha256(await readFile(filePath)) === expected
  } catch {
    return false
  }
}

async function main() {
  const pins = parsePinFile(await readFile(PIN_FILE, 'utf8'))
  const version = pin(pins, 'OCCT_WASM_VERSION')
  const baseUrl = pin(pins, 'OCCT_WASM_BASE_URL')
  const releaseUrl = `${baseUrl}/${version}`

  await mkdir(OCCT_DIR, { recursive: true })

  for (const asset of ASSETS) {
    const expected = pin(pins, asset.digest)
    const target = path.join(OCCT_DIR, asset.file)
    if (await matches(target, expected)) {
      console.log(`${asset.file}: already present (sha256 verified)`)
      continue
    }

    const url = `${releaseUrl}/${asset.file}`
    console.log(`${asset.file}: downloading ${url}`)
    const response = await fetch(url)
    if (!response.ok) {
      throw new Error(`${url} returned HTTP ${response.status}`)
    }
    const bytes = Buffer.from(await response.arrayBuffer())
    const actual = sha256(bytes)
    if (actual !== expected) {
      throw new Error(
        `${asset.file}: sha256 mismatch\n  expected ${expected}\n  actual   ${actual}`,
      )
    }

    // Write then rename so an interrupted run never leaves a half file that
    // the digest check would then reject on the next invocation.
    const temporary = `${target}.download`
    await writeFile(temporary, bytes)
    await rename(temporary, target)
    console.log(`${asset.file}: ${bytes.length} bytes (sha256 verified)`)
  }

  console.log(`OCCT WebAssembly converter ${version} is ready in ${OCCT_DIR}`)
}

main().catch((error) => {
  console.error(error instanceof Error ? error.message : error)
  process.exitCode = 1
})
