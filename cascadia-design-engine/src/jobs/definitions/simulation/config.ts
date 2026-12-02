// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Cascadia PLM LLC

import {
  simFeaPayloadSchema,
  simFeaResultSchema,
  simMassPayloadSchema,
  simMassResultSchema,
  simMotionPayloadSchema,
  simMotionResultSchema,
  simScriptPayloadSchema,
  simScriptResultSchema,
  simSpicePayloadSchema,
  simSpiceResultSchema,
} from './types'
import type {
  SimFeaPayload,
  SimFeaResult,
  SimMassPayload,
  SimMassResult,
  SimMotionPayload,
  SimMotionResult,
  SimScriptPayload,
  SimScriptResult,
  SimSpicePayload,
  SimSpiceResult,
} from './types'
import type { JobTypeConfig } from '@/jobs/types'

/**
 * All five are executed by the Python simulation worker
 * (`cascadia-workers-sim/`, queue `sim-worker`, binding `jobs.sim.#`); there
 * is no Node handler.
 *
 * Each timeout leaves room above the budget the worker gives the solver
 * itself, so the worker's watchdog only fires on a wedged process and never
 * on a simulation its own deadline was about to stop. And each allows one
 * retry, for the worker dying under the job: a simulation that finds a
 * problem is a completed job (see types.ts), so a retry never re-runs a deck
 * or a script that was merely wrong.
 */

export const simSpiceConfig: JobTypeConfig<SimSpicePayload, SimSpiceResult> = {
  type: 'sim.spice',
  label: 'SPICE Circuit Simulation',
  routingKey: 'jobs.sim.spice',
  payloadSchema: simSpicePayloadSchema,
  resultSchema: simSpiceResultSchema,
  timeout: 180000, // 3 minutes; the deck's own budget tops out at 2
  maxAttempts: 2,
  retryDelays: [5000],
  priority: 'high',
}

export const simFeaConfig: JobTypeConfig<SimFeaPayload, SimFeaResult> = {
  type: 'sim.fea',
  label: 'Finite-Element Stress Analysis',
  routingKey: 'jobs.sim.fea',
  payloadSchema: simFeaPayloadSchema,
  resultSchema: simFeaResultSchema,
  timeout: 900000, // 15 minutes; meshing + solve are budgeted 13
  maxAttempts: 2,
  retryDelays: [5000],
  priority: 'normal',
}

export const simMotionConfig: JobTypeConfig<SimMotionPayload, SimMotionResult> =
  {
    type: 'sim.motion',
    label: 'Motion-Range Interference Sweep',
    routingKey: 'jobs.sim.motion',
    payloadSchema: simMotionPayloadSchema,
    resultSchema: simMotionResultSchema,
    timeout: 720000, // 12 minutes; the sweep is budgeted 10
    maxAttempts: 2,
    retryDelays: [5000],
    priority: 'normal',
  }

export const simMassConfig: JobTypeConfig<SimMassPayload, SimMassResult> = {
  type: 'sim.mass',
  label: 'Mass and Tip-Over Analysis',
  routingKey: 'jobs.sim.mass',
  payloadSchema: simMassPayloadSchema,
  resultSchema: simMassResultSchema,
  timeout: 300000, // 5 minutes; the computation is budgeted 3
  maxAttempts: 2,
  retryDelays: [5000],
  priority: 'normal',
}

export const simScriptConfig: JobTypeConfig<SimScriptPayload, SimScriptResult> =
  {
    type: 'sim.script',
    label: 'Calculation Script',
    routingKey: 'jobs.sim.script',
    payloadSchema: simScriptPayloadSchema,
    resultSchema: simScriptResultSchema,
    timeout: 120000, // 2 minutes; the script's own budget tops out at 1
    maxAttempts: 2,
    retryDelays: [5000],
    priority: 'high',
  }
