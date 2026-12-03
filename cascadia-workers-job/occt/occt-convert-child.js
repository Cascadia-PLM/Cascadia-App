// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Cascadia PLM LLC

/**
 * One OCCT WebAssembly CAD conversion, in its own child process.
 *
 * The jobs worker forks this file once per conversion. A process rather than a
 * `worker_threads.Worker` is deliberate: the conversion is a long synchronous
 * native call (~15 s and ~1.1 GB RSS for a mid-size assembly STEP), so the
 * parent must be able to `SIGKILL` it on timeout or a memory breach and know
 * that every byte of wasm memory is returned when it exits. A terminated
 * thread's wasm heap is not something Node can reclaim on demand.
 *
 * The job arrives as JSON in `CASCADIA_OCCT_JOB` (paths, numbers and flags
 * only — the STEP bytes are read from disk here). Exactly one reply goes back
 * over the fork's IPC channel: `{ ok: true, ... }` or `{ ok: false, error }`.
 * The parent owns timeouts, memory monitoring and cleanup; this file owns the
 * converter call and nothing else.
 *
 * This file and the converter artifacts beside it are CommonJS on purpose:
 * Emscripten's factory is a UMD module, and under this workspace's
 * `"type": "module"` scope `require()` of the factory would load it as ESM and
 * yield an empty module. `occt/package.json` scopes the directory to CommonJS.
 *
 * SPDX note: this file is part of the experimental Node CAD conversion path.
 * The mainline will pin the converter release assets by SHA-256 (see the
 * Dockerfile); this experiment copies them from the OCCT wasm build's `dist/`.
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
  send(
    {
      ok: false,
      error:
        error instanceof Error ? (error.stack ?? error.message) : String(error),
    },
    1,
  )
}

/**
 * Invoke the converter and write its outputs.
 *
 * THE ONE-LINE SWITCH: when the memory-staged converter API lands
 * (`ConvertStepToGlbStaged`/equivalent), replace only the `rc = ...` call
 * below (and the fallback around it) with the staged call — paths, job shape
 * and everything the parent sees stay as they are.
 *
 * Returns `{ rc, withThumbnail, thumbnailBytes, withStl, stlBytes }`.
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

  // STL, when this converter build carries the binding. Same tessellation the
  // GLB used, written by the same OCCT session, so the two outputs agree.
  let stlBytes = 0
  let stlWritten = false
  if (typeof occt[stlName] === 'function' && job.stlPath) {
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
