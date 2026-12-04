// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Cascadia PLM LLC

/**
 * Size / memory / time policy for CAD conversion — the single place the limits
 * live.
 *
 * The OCCT WebAssembly converter is a wasm32 process with a hard 4 GB address
 * space, and its peak resident memory is a multiple of the input file:
 * measured at ~47x for STEP (53.3 MB -> 2.5 GB, 58 s) and ~32x for IGES
 * (91.6 MB -> 2.9 GB, 131 s). Above about 4 GB the wasm build cannot complete
 * at all, and even below it the host can be starved. So the job handler refuses
 * a file *before* it waits for the conversion lane or starts a child process:
 *
 * - an absolute per-format file-size ceiling, and
 * - a projected peak (file size x factor) that must fit in currently available
 *   memory with a safety margin.
 *
 * The whole policy is env-tunable per deployment, and the projected memory and
 * duration are logged on the job so an operator can see why a file was refused.
 * A future "large model" worker class would replace/raise these same numbers
 * rather than changing the handler.
 *
 * Env:
 * - `CAD_CONVERT_MAX_STEP_MB` (default 60)
 * - `CAD_CONVERT_MAX_IGES_MB` (default 100)
 * - `CAD_CONVERT_STEP_MEMORY_FACTOR` (default 50 — peak RSS = size x factor)
 * - `CAD_CONVERT_IGES_MEMORY_FACTOR` (default 35)
 * - `CAD_CONVERT_MEMORY_SAFETY_MB` (default 512)
 * - `CAD_CONVERT_MIN_AVAILABLE_MB` (default 1536 — floor regardless of projection)
 * - `CAD_CONVERT_STEP_MS_PER_MB` (default 1100 — projected duration per MB)
 * - `CAD_CONVERT_IGES_MS_PER_MB` (default 1430)
 */

const BYTES_PER_MB = 1024 * 1024

export type CadFormat = 'step' | 'iges'

/** The job payload's mesh-quality enum, as the conversion maps it. */
export type CadMeshQuality = 'preview' | 'standard' | 'high'

/**
 * Mesh-quality presets -> linear deflection in millimetres.
 *
 * The wasm binding takes one linear deflection (the Python worker's angular
 * deflection has no counterpart here), so these are the linear halves of its
 * presets: preview 1.0 mm, standard 0.5 mm (the converter's documented viewer
 * default, and what the deterministic reference GLB was produced at), high
 * 0.25 mm. Coarser/finer tessellation also changes peak memory and time, which
 * the projection below scales for.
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
   * The child's resident-memory ceiling. One value for the gate, the poller and
   * the docs: it has to sit above the largest measured conversion (IGES 91.6 MB
   * peaked at 2.9 GB), and below the worker's container limit.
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

export interface CadConversionGateResult {
  ok: boolean
  /** Present when `ok` is false; goes verbatim into the job's error. */
  message?: string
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
    stepMsPerMb: envNumber('CAD_CONVERT_STEP_MS_PER_MB', 1100),
    igesMsPerMb: envNumber('CAD_CONVERT_IGES_MS_PER_MB', 1430),
    maxRssBytes: envNumber('OCCT_MAX_RSS_MB', 4096) * BYTES_PER_MB,
  }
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

/**
 * Decide whether this conversion may start. `availableBytes === null` means the
 * platform could not report free memory; the size gate still applies, and the
 * memory gate is skipped (the caller logs that).
 *
 * The messages are written for the person who uploaded the file: they name the
 * file, the limit, what to do instead, and never the internal job/db shape.
 */
export function checkCadConversion(
  projection: CadConversionProjection,
  availableBytes: number | null,
  limits: CadConversionLimits,
  timeoutMs: number,
): CadConversionGateResult {
  const formatLabel = projection.format.toUpperCase()
  const fileMb = mb(projection.fileBytes)

  if (projection.fileBytes > projection.limitBytes) {
    return {
      ok: false,
      message:
        `CAD file too large for server conversion: ${fileMb} MB ${formatLabel} ` +
        `exceeds the ${mb(projection.limitBytes)} MB limit ` +
        `(projected peak memory ${mb(projection.projectedPeakBytes)} MB). ` +
        'Upload a GLB/STL export or split the assembly before converting.',
    }
  }

  if (projection.projectedDurationMs > timeoutMs) {
    return {
      ok: false,
      message:
        `CAD file too large for server conversion: converting ${fileMb} MB ${formatLabel} ` +
        `is projected to take ${Math.round(projection.projectedDurationMs / 1000)} s, ` +
        `longer than the ${Math.round(timeoutMs / 1000)} s conversion timeout. ` +
        'Upload a GLB/STL export or split the assembly before converting.',
    }
  }

  if (availableBytes !== null && projection.requiredBytes > availableBytes) {
    return {
      ok: false,
      message:
        `Not enough free memory to convert this file: ${fileMb} MB ${formatLabel} ` +
        `projects to ${mb(projection.projectedPeakBytes)} MB peak plus a ` +
        `${mb(limits.safetyMarginBytes)} MB safety margin ` +
        `(${mb(projection.requiredBytes)} MB required), but only ` +
        `${mb(availableBytes)} MB is available. Retry when the host is less busy, ` +
        'upload a GLB/STL export, or split the assembly.',
    }
  }

  return { ok: true }
}
