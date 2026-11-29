// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Cascadia PLM LLC

/**
 * Run one job on a Python worker and wait for its result.
 *
 * The electronics, firmware and simulation stages all talk to workers the
 * same way the FreeCAD agent does: submit, poll the job row, read the report.
 * And they share its distinction between two kinds of bad news. A worker that
 * ran the job and found the input wanting — ERC errors, a compile error, a
 * part that yields — completes the job with `ok: false`, and that report is
 * what a model iterates on. Only the pipeline being unable to run the job at
 * all rejects here: the job failed, nothing consumed it in time, or the
 * caller aborted. No revision of the input fixes those, so callers stop.
 */

import type { z } from 'zod'
import { ExternalServiceError } from '@/errors'

export interface RunWorkerJobOptions<TResult> {
  /** Job type as registered, e.g. `ecad.circuit.render`. */
  type: string
  payload: Record<string, unknown>
  userId: string
  /** Validates and types the worker's result. */
  resultSchema: z.ZodType<TResult>
  /** Named in errors: "KiCad worker", "Firmware worker". */
  service: string
  /** How long to wait for the job overall. */
  maxWaitMs: number
  pollIntervalMs?: number
  signal?: AbortSignal
}

/** A JSON value with every null-valued object member removed, recursively. */
function withoutNulls(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(withoutNulls)
  if (value && typeof value === 'object') {
    return Object.fromEntries(
      Object.entries(value)
        .filter(([, member]) => member !== null)
        .map(([key, member]) => [key, withoutNulls(member)]),
    )
  }
  return value
}

export async function runWorkerJob<TResult>(
  options: RunWorkerJobOptions<TResult>,
): Promise<TResult> {
  // Dynamic import keeps the DB out of the client bundle.
  const { JobService } = await import('@/jobs/JobService')

  const job = await JobService.submit(
    options.type,
    options.payload,
    options.userId,
    { priority: 'high' },
  )

  const pollIntervalMs = options.pollIntervalMs ?? 750
  const startedAt = Date.now()

  while (Date.now() - startedAt < options.maxWaitMs) {
    if (options.signal?.aborted) {
      await JobService.cancel(job.id).catch(() => undefined)
      throw new Error(`${options.service} job cancelled`)
    }

    const current = await JobService.get(job.id)
    if (!current) {
      throw new ExternalServiceError(
        options.service,
        'the job record disappeared while waiting for it',
        { jobId: job.id },
      )
    }

    if (current.status === 'completed') {
      // A Python worker may still serialize an unset optional as null; the
      // schemas' optionals mean "absent".
      const parsed = options.resultSchema.safeParse(
        withoutNulls(current.result),
      )
      if (!parsed.success) {
        throw new ExternalServiceError(
          options.service,
          `returned a malformed result (${parsed.error.issues
            .slice(0, 3)
            .map((issue) => `${issue.path.join('.')}: ${issue.message}`)
            .join('; ')})`,
          { jobId: job.id },
        )
      }
      return parsed.data
    }

    if (current.status === 'failed') {
      throw new ExternalServiceError(
        options.service,
        current.error ?? 'the job failed',
        { jobId: job.id },
      )
    }
    if (current.status === 'cancelled') {
      throw new Error(`${options.service} job was cancelled`)
    }

    await new Promise((resolve) => setTimeout(resolve, pollIntervalMs))
  }

  await JobService.cancel(job.id).catch(() => undefined)
  throw new ExternalServiceError(
    options.service,
    `no result within ${Math.round(options.maxWaitMs / 1000)}s. If the job never left the queue, no worker is consuming "${options.type}".`,
    { jobId: job.id, timeoutMs: options.maxWaitMs },
  )
}
