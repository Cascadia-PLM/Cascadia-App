// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Cascadia PLM LLC

/**
 * Size, memory and time policy for CAD conversion — the one place the limits
 * live.
 *
 * The OCCT WebAssembly converter is a wasm32 process with a hard 4 GB address
 * space, and both its peak resident memory and its run time scale with the
 * input file. Measured on the pinned release, GLB and STL at standard quality:
 *
 * | Source         | Time    | Peak RSS |
 * | -------------- | ------- | -------- |
 * | 17.5 MB STEP   | 39.1 s  | 1116 MB  |
 * | 53.3 MB STEP   | 99.3 s  | 2519 MB  |
 * | 91.6 MB IGES   | 197.4 s | 2887 MB  |
 *
 * That is about 47x the file size for a large STEP and 32x for a large IGES
 * (more for small files, whose fixed cost dominates — the floor below covers
 * them), and roughly 2 s per MB. Past 4 GB the wasm build cannot finish at
 * all, and well before that it can starve its host. So there are two gates,
 * and they are separate decisions because they fail differently:
 *
 * - **Policy** ({@link checkCadConversionPolicy}): a per-format file-size
 *   ceiling, and a projected run time that must fit inside the converter's
 *   deadline. Both are properties of the file. Retrying cannot change the
 *   answer, so a refusal is permanent.
 * - **Memory** ({@link checkCadConversionMemory}): the projected peak, plus a
 *   margin, must fit in what the host has free right now. That is a property
 *   of the moment. A refusal is worth retrying.
 *
 * Every number is tunable per deployment, and the projection is logged on the
 * job, so an operator can see why a file was refused.
 *
 * Env:
 * - `CAD_CONVERT_MAX_STEP_MB` (default 60)
 * - `CAD_CONVERT_MAX_IGES_MB` (default 100)
 * - `CAD_CONVERT_STEP_MEMORY_FACTOR` (default 50 — peak RSS = size x factor)
 * - `CAD_CONVERT_IGES_MEMORY_FACTOR` (default 35)
 * - `CAD_CONVERT_MEMORY_SAFETY_MB` (default 512)
 * - `CAD_CONVERT_MIN_AVAILABLE_MB` (default 1536 — floor regardless of projection)
 * - `CAD_CONVERT_STEP_MS_PER_MB` (default 2000 — projected duration per MB)
 * - `CAD_CONVERT_IGES_MS_PER_MB` (default 2200)
 * - `OCCT_MAX_RSS_MB` (default 4096 — the child is killed above this)
 * - `OCCT_CONVERT_TIMEOUT_MS` (default 480000 — the child is killed after this)
 */

const BYTES_PER_MB = 1024 * 1024

export type CadFormat = 'step' | 'iges' | 'dwg'

/** The job payload's mesh-quality enum, as the conversion maps it. */
export type CadMeshQuality = 'preview' | 'standard' | 'high'

/**
 * Mesh-quality presets -> linear deflection in millimetres.
 *
 * The wasm binding takes one linear deflection (the Python worker's angular
 * deflection has no counterpart here), so these are the linear halves of its
 * presets: preview 1.0 mm, standard 0.5 mm (the converter's documented viewer
 * default), high 0.25 mm. Coarser or finer tessellation also changes peak
 * memory and time, which the projection below scales for.
 */
const QUALITY_DEFLECTION_MM: Record<CadMeshQuality, number> = {
  preview: 1.0,
  standard: 0.5,
  high: 0.25,
}

const QUALITY_PROJECTION_MULTIPLIER: Record<CadMeshQuality, number> = {
  preview: 0.7,
  standard: 1,
  high: 1.5,
}

export function deflectionForQuality(quality: CadMeshQuality): number {
  return QUALITY_DEFLECTION_MM[quality]
}

export interface CadConversionLimits {
  maxStepBytes: number
  maxIgesBytes: number
  stepMemoryFactor: number
  igesMemoryFactor: number
  safetyMarginBytes: number
  minAvailableBytes: number
  stepMsPerMb: number
  igesMsPerMb: number
  /**
   * The child's resident-memory ceiling. It has to sit above the largest
   * conversion the size limits admit (a 91.6 MB IGES peaked at 2.9 GB) and at
   * or below the worker's container limit; 4 GB is also where a wasm32
   * process stops being able to grow.
   */
  maxRssBytes: number
}

export interface CadConversionProjection {
  format: CadFormat
  fileBytes: number
  limitBytes: number
  projectedPeakBytes: number
  requiredBytes: number
  projectedDurationMs: number
}

/**
 * Why a conversion may not start. `message` is written for the person who
 * uploaded the file — it becomes the job's error — and names the file's size,
 * the limit and what to do instead, never the job or database shape.
 */
export interface CadConversionRefusal {
  reason: 'size' | 'duration' | 'memory'
  message: string
}

function envNumber(name: string, fallback: number): number {
  const raw = process.env[name]
  if (raw === undefined || raw.trim() === '') return fallback
  const value = Number(raw)
  return Number.isFinite(value) && value >= 0 ? value : fallback
}

export function cadConversionLimitsFromEnv(): CadConversionLimits {
  return {
    maxStepBytes: envNumber('CAD_CONVERT_MAX_STEP_MB', 60) * BYTES_PER_MB,
    maxIgesBytes: envNumber('CAD_CONVERT_MAX_IGES_MB', 100) * BYTES_PER_MB,
    stepMemoryFactor: envNumber('CAD_CONVERT_STEP_MEMORY_FACTOR', 50),
    igesMemoryFactor: envNumber('CAD_CONVERT_IGES_MEMORY_FACTOR', 35),
    safetyMarginBytes:
      envNumber('CAD_CONVERT_MEMORY_SAFETY_MB', 512) * BYTES_PER_MB,
    minAvailableBytes:
      envNumber('CAD_CONVERT_MIN_AVAILABLE_MB', 1536) * BYTES_PER_MB,
    stepMsPerMb: envNumber('CAD_CONVERT_STEP_MS_PER_MB', 2000),
    igesMsPerMb: envNumber('CAD_CONVERT_IGES_MS_PER_MB', 2200),
    maxRssBytes: envNumber('OCCT_MAX_RSS_MB', 4096) * BYTES_PER_MB,
  }
}

/**
 * What the handler does around the converter — reading the source out of the
 * vault before it, storing the outputs after — is given this much of the job
 * type's timeout.
 */
const CONVERSION_SETTLE_MARGIN_MS = 120_000

const DEFAULT_CONVERTER_DEADLINE_MS = 480_000

/**
 * How long the converter child may run before it is killed.
 *
 * The worker enforces the job type's own timeout around the *whole* handler,
 * and when that fires it fails the job with a generic "timed out" and parks it
 * for a retry. This deadline has to fire first: it is the one that kills the
 * process, names the file in the error, and — because a file that ran out the
 * clock once will do it again — fails the job for good instead of running the
 * same doomed conversion a second time. So it is the configured value
 * (`OCCT_CONVERT_TIMEOUT_MS`) capped below the job timeout by the margin the
 * rest of the handler needs.
 */
export function conversionDeadlineMs(jobTimeoutMs: number): number {
  const configured = envNumber(
    'OCCT_CONVERT_TIMEOUT_MS',
    DEFAULT_CONVERTER_DEADLINE_MS,
  )
  const ceiling = Math.max(jobTimeoutMs - CONVERSION_SETTLE_MARGIN_MS, 1_000)
  return configured > 0 ? Math.min(configured, ceiling) : ceiling
}

export function projectCadConversion(
  format: CadFormat,
  fileBytes: number,
  limits: CadConversionLimits,
  quality: CadMeshQuality = 'standard',
): CadConversionProjection {
  const step = format === 'step'
  const factor = step ? limits.stepMemoryFactor : limits.igesMemoryFactor
  const msPerMb = step ? limits.stepMsPerMb : limits.igesMsPerMb
  const qualityMultiplier = QUALITY_PROJECTION_MULTIPLIER[quality]
  const fileMb = fileBytes / BYTES_PER_MB
  const projectedPeakBytes = fileBytes * factor * qualityMultiplier
  return {
    format,
    fileBytes,
    limitBytes: step ? limits.maxStepBytes : limits.maxIgesBytes,
    projectedPeakBytes,
    requiredBytes: Math.max(
      limits.minAvailableBytes,
      projectedPeakBytes + limits.safetyMarginBytes,
    ),
    projectedDurationMs: Math.round(fileMb * msPerMb * qualityMultiplier),
  }
}

function mb(bytes: number): number {
  return Math.round((bytes / BYTES_PER_MB) * 10) / 10
}

const WHAT_TO_DO_INSTEAD =
  'Upload a GLB/STL export or split the assembly before converting.'

/**
 * The gate a file either passes or never will: its size against the format's
 * ceiling, and its projected run time against the converter's deadline.
 * Returns `null` when the conversion may go ahead.
 */
export function checkCadConversionPolicy(
  projection: CadConversionProjection,
  deadlineMs: number,
): CadConversionRefusal | null {
  const formatLabel = projection.format.toUpperCase()
  const fileMb = mb(projection.fileBytes)

  if (projection.fileBytes > projection.limitBytes) {
    return {
      reason: 'size',
      message:
        `CAD file too large for server conversion: ${fileMb} MB ${formatLabel} ` +
        `exceeds the ${mb(projection.limitBytes)} MB limit ` +
        `(projected peak memory ${mb(projection.projectedPeakBytes)} MB). ` +
        WHAT_TO_DO_INSTEAD,
    }
  }

  if (projection.projectedDurationMs > deadlineMs) {
    return {
      reason: 'duration',
      message:
        `CAD file too large for server conversion: converting ${fileMb} MB ${formatLabel} ` +
        `is projected to take ${Math.round(projection.projectedDurationMs / 1000)} s, ` +
        `longer than the ${Math.round(deadlineMs / 1000)} s conversion deadline. ` +
        WHAT_TO_DO_INSTEAD,
    }
  }

  return null
}

/**
 * The gate that depends on the moment: whether the host has the memory free
 * right now. `availableBytes === null` means the platform could not say (a
 * development machine that is not Linux), and the check is skipped — the
 * child's memory ceiling is then the only guard, which the caller logs.
 *
 * Ask this only once the conversion slot is held. Before that, the memory a
 * conversion already running is using reads as "the host is full", and the
 * file is refused for something that ends when its turn comes.
 */
export function checkCadConversionMemory(
  projection: CadConversionProjection,
  availableBytes: number | null,
  limits: CadConversionLimits,
): CadConversionRefusal | null {
  if (availableBytes === null || projection.requiredBytes <= availableBytes) {
    return null
  }
  return {
    reason: 'memory',
    message:
      `Not enough free memory to convert this file: ${mb(projection.fileBytes)} MB ` +
      `${projection.format.toUpperCase()} projects to ` +
      `${mb(projection.projectedPeakBytes)} MB peak plus a ` +
      `${mb(limits.safetyMarginBytes)} MB safety margin ` +
      `(${mb(projection.requiredBytes)} MB required), but only ` +
      `${mb(availableBytes)} MB is available on the conversion host.`,
  }
}
