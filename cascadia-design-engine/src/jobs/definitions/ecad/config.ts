// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Cascadia PLM LLC

import {
  ecadBoardBuildPayloadSchema,
  ecadBoardBuildResultSchema,
  ecadCircuitRenderPayloadSchema,
  ecadCircuitRenderResultSchema,
  ecadLibrarySearchPayloadSchema,
  ecadLibrarySearchResultSchema,
} from './types'
import type {
  EcadBoardBuildPayload,
  EcadBoardBuildResult,
  EcadCircuitRenderPayload,
  EcadCircuitRenderResult,
  EcadLibrarySearchPayload,
  EcadLibrarySearchResult,
} from './types'
import type { JobTypeConfig } from '@/jobs/types'

/**
 * All three are executed by the Python KiCad worker
 * (`cascadia-workers-kicad/`, queue `kicad-worker`, binding `jobs.ecad.#`);
 * there is no Node handler. A bad circuit is a completed job (see types.ts),
 * so the single retry only ever covers the worker dying under the job.
 */
export const ecadLibrarySearchConfig: JobTypeConfig<
  EcadLibrarySearchPayload,
  EcadLibrarySearchResult
> = {
  type: 'ecad.library.search',
  label: 'KiCad Library Search',
  routingKey: 'jobs.ecad.library',
  payloadSchema: ecadLibrarySearchPayloadSchema,
  resultSchema: ecadLibrarySearchResultSchema,
  timeout: 30000,
  maxAttempts: 2,
  retryDelays: [2000],
  priority: 'high',
}

export const ecadCircuitRenderConfig: JobTypeConfig<
  EcadCircuitRenderPayload,
  EcadCircuitRenderResult
> = {
  type: 'ecad.circuit.render',
  label: 'KiCad Schematic Render and ERC',
  routingKey: 'jobs.ecad.circuit',
  payloadSchema: ecadCircuitRenderPayloadSchema,
  resultSchema: ecadCircuitRenderResultSchema,
  timeout: 120000, // 2 minutes
  maxAttempts: 2,
  retryDelays: [5000],
  priority: 'high',
}

/**
 * The timeout sits above the worker's own budget for one board: the
 * Freerouting time limit (90 s by default) plus pcbnew, DRC, and two 3D
 * exports that load every component model.
 */
export const ecadBoardBuildConfig: JobTypeConfig<
  EcadBoardBuildPayload,
  EcadBoardBuildResult
> = {
  type: 'ecad.board.build',
  label: 'KiCad Board Build, Route and DRC',
  routingKey: 'jobs.ecad.board',
  payloadSchema: ecadBoardBuildPayloadSchema,
  resultSchema: ecadBoardBuildResultSchema,
  timeout: 420000, // 7 minutes
  maxAttempts: 2,
  retryDelays: [5000],
  priority: 'high',
}
