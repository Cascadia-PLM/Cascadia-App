// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Cascadia PLM LLC

/**
 * One OCCT WebAssembly CAD conversion, in its own child process.
 *
 * The jobs worker forks this file once per conversion
 * (`src/handlers/conversion-child.ts`). A process rather than a
 * `worker_threads.Worker` is deliberate: the conversion is a long synchronous
 * native call (tens of seconds to minutes, and one to three gigabytes
 * resident), so the parent must be able to `SIGKILL` it on a deadline or a
 * memory breach and know that every byte of wasm memory is returned when it
 * exits. A terminated thread's wasm heap is not something Node can reclaim on
 * demand.
 *
 * The job arrives as JSON in `CASCADIA_OCCT_JOB` (paths, numbers and flags
 * only — the source bytes are read from disk here). Exactly one reply goes
 * back over the fork's IPC channel: `{ ok: true, ... }` or
 * `{ ok: false, error, stack }`. The parent owns the deadline, memory
 * monitoring and cleanup; this file owns the converter call and nothing else.
 *
 * This file and the converter artifacts beside it are CommonJS on purpose:
 * Emscripten's factory is a UMD module, and under this workspace's
 * `"type": "module"` scope `require()` of the factory would load it as ESM and
 * yield an empty module. `occt/package.json` scopes the directory to CommonJS.
 *
 * The artifacts themselves (`occt-convert.js`, `occt-convert.wasm`) are not in
 * the repository: `converter-release.env` pins the release and its digests,
 * and the image build and `npm run occt:fetch` both download from it.
 */

'use strict'

const fs = require('node:fs')
const path = require('node:path')

function send(reply, exitCode) {
  // `process.send` is undefined when the file is run directly for debugging.
  if (typeof process.send !== 'function') {
    console.log(JSON.stringify(reply))
    process.exitCode = exitCode
    return
  }
  process.send(reply, () => process.exit(exitCode))
}

function fail(error) {
  // `error` becomes the job's error, which the person who uploaded the file
  // reads; the stack is for the job log.
  send(
    {
      ok: false,
      error: error instanceof Error ? error.message : String(error),
      stack: error instanceof Error ? error.stack : undefined,
    },
    1,
  )
}

/**
 * Invoke the converter and write its outputs.
 *
 * The GLB is always produced: it is the converter's primary output and the
 * preview raster comes out of the same call. The STL is a second full pass
 * over the source, so it runs only when the job carries an `stlPath`.
 *
 * Returns `{ rc, withThumbnail, thumbnailBytes, withStl, stlBytes, glbBytes }`.
 */
function invokeConverter(occt, job, memoryPaths) {
  const stepOperation = job.operation === 'step'
  const baseName = stepOperation ? 'ConvertStepToGlb' : 'ConvertIgesToGlb'
  const withThumbnailName = `${baseName}WithThumbnail`
  const stlName = stepOperation ? 'ConvertStepToStl' : 'ConvertIgesToStl'
  const wantsThumbnail = Boolean(job.thumbnailPath)
  const supportsThumbnail =
    wantsThumbnail && typeof occt[withThumbnailName] === 'function'

  let rc
  if (supportsThumbnail) {
    rc = occt[withThumbnailName](
      memoryPaths.pointer,
      memoryPaths.inputLength,
      memoryPaths.glbPath,
      memoryPaths.thumbnailPath,
      job.thumbnailWidth,
      job.thumbnailHeight,
      job.deflectionMm,
    )
  } else {
    rc = occt[baseName](
      memoryPaths.pointer,
      memoryPaths.inputLength,
      memoryPaths.glbPath,
      job.deflectionMm,
    )
  }
  if (rc !== 0) {
    return { rc, baseName, glbMemPath: memoryPaths.glbPath }
  }

  const glb = occt.FS.readFile(memoryPaths.glbPath)
  occt.FS.unlink(memoryPaths.glbPath)
  fs.mkdirSync(path.dirname(job.glbPath), { recursive: true })
  fs.writeFileSync(job.glbPath, glb)

  let thumbnailBytes = 0
  let thumbnailWritten = false
  if (supportsThumbnail) {
    try {
      const thumbnail = occt.FS.readFile(memoryPaths.thumbnailPath)
      occt.FS.unlink(memoryPaths.thumbnailPath)
      fs.writeFileSync(job.thumbnailPath, thumbnail)
      thumbnailBytes = thumbnail.length
      thumbnailWritten = true
    } catch {
      // A GLB without a preview is still a successful conversion.
      thumbnailWritten = false
      thumbnailBytes = 0
    }
  }

  // STL, when it was asked for and this converter build carries the binding.
  // Same deflection as the GLB, so the two outputs agree.
  let stlBytes = 0
  let stlWritten = false
  if (job.stlPath && typeof occt[stlName] === 'function') {
    const stlMemPath = '/tmp/cascadia-convert.stl'
    const stlRc = occt[stlName](
      memoryPaths.pointer,
      memoryPaths.inputLength,
      stlMemPath,
      job.deflectionMm,
      job.binaryStl ? 1 : 0,
    )
    if (stlRc !== 0) {
      throw new Error(`${stlName} failed with code ${stlRc}`)
    }
    const stl = occt.FS.readFile(stlMemPath)
    occt.FS.unlink(stlMemPath)
    fs.mkdirSync(path.dirname(job.stlPath), { recursive: true })
    fs.writeFileSync(job.stlPath, stl)
    stlBytes = stl.length
    stlWritten = true
  }

  return {
    rc,
    withThumbnail: supportsThumbnail && thumbnailWritten,
    thumbnailBytes,
    withStl: stlWritten,
    stlBytes,
    glbBytes: glb.length,
  }
}

void (async () => {
  try {
    const job = JSON.parse(process.env.CASCADIA_OCCT_JOB || '{}')
    const startedAt = Date.now()

    const factory = require(path.join(job.converterDir, 'occt-convert.js'))
    const occt = await factory()
    const loadedAt = Date.now()

    const bytes = fs.readFileSync(job.inputPath)
    const readAt = Date.now()

    // The converter's own MEMFS scratch paths, read back and unlinked below so
    // the wasm heap does not keep a second copy of the output alive.
    const memoryPaths = {
      pointer: 0,
      inputLength: bytes.length,
      glbPath: '/tmp/cascadia-convert.glb',
      thumbnailPath: '/tmp/cascadia-convert-thumbnail.png',
    }

    memoryPaths.pointer = occt._malloc(bytes.length)
    if (!memoryPaths.pointer) {
      throw new Error('OCCT wasm: could not allocate input buffer')
    }

    try {
      occt.HEAPU8.set(bytes, memoryPaths.pointer)
      const convertStartedAt = Date.now()
      const conversion = invokeConverter(occt, job, memoryPaths)
      const convertMs = Date.now() - convertStartedAt
      if (conversion.rc !== 0) {
        throw new Error(
          `${conversion.baseName} failed with code ${conversion.rc}`,
        )
      }

      send(
        {
          ok: true,
          rc: conversion.rc,
          withThumbnail: conversion.withThumbnail,
          thumbnailBytes: conversion.thumbnailBytes,
          withStl: conversion.withStl,
          stlBytes: conversion.stlBytes,
          glbBytes: conversion.glbBytes,
          timings: {
            loadMs: loadedAt - startedAt,
            readMs: readAt - loadedAt,
            convertMs,
            totalMs: Date.now() - startedAt,
          },
          rssBytes: process.memoryUsage().rss,
        },
        0,
      )
    } finally {
      occt._free(memoryPaths.pointer)
    }
  } catch (error) {
    fail(error)
  }
})()
