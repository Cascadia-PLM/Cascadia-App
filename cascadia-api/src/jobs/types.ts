// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Cascadia PLM LLC

import { z } from 'zod'

export type JobPriority = 'low' | 'normal' | 'high' | 'critical'
export type JobStatus =
  'pending' | 'queued' | 'running' | 'completed' | 'failed' | 'cancelled'

/**
 * Priority mapping for RabbitMQ (1-9 scale)
 * Higher number = higher priority
 */
export const PRIORITY_MAP: Record<JobPriority, number> = {
  critical: 9,
  high: 6,
  normal: 3,
  low: 1,
}

/**
 * Configuration for a job type
 * Mirrors the ItemTypeConfig pattern from src/items/types/base.ts
 */
export interface JobTypeConfig<TPayload = unknown, TResult = unknown> {
  /** Unique job type identifier (e.g., 'notification.workflow.transition') */
  type: string

  /** Human-readable label */
  label: string

  /** RabbitMQ routing key (e.g., 'jobs.notification.workflow') */
  routingKey: string

  /** Zod schema for payload validation */
  payloadSchema: z.ZodSchema<TPayload>

  /** Zod schema for result validation */
  resultSchema: z.ZodSchema<TResult>

  /** Timeout in milliseconds before job is considered stuck */
  timeout: number

  /** Maximum retry attempts */
  maxAttempts: number

  /** Retry delays in milliseconds (e.g., [30000, 120000, 600000]) */
  retryDelays: Array<number>

  /** Default priority for this job type */
  priority: JobPriority

  /** Global concurrency limit for this job type (optional) */
  maxConcurrent?: number

  /** Rate limit per minute for external API calls (optional) */
  rateLimitPerMinute?: number
}

/**
 * Runtime configuration loaded from database (future extensibility)
 */
export interface RuntimeJobTypeConfig {
  enabled?: boolean
  priority?: JobPriority
  maxConcurrent?: number
  rateLimitPerMinute?: number
}

/**
 * Context provided to job handlers during execution
 */
export interface JobContext {
  /** Job ID */
  jobId: string

  /** Current attempt number (1-based) */
  attempt: number

  /** Report progress (0-100) with optional message */
  updateProgress: (percent: number, message?: string) => Promise<void>

  /** Structured logging attached to job record */
  log: {
    debug: (message: string, data?: Record<string, unknown>) => Promise<void>
    info: (message: string, data?: Record<string, unknown>) => Promise<void>
    warn: (message: string, data?: Record<string, unknown>) => Promise<void>
    error: (message: string, data?: Record<string, unknown>) => Promise<void>
  }

  /** Cancellation signal - check signal.aborted or add listener */
  signal: AbortSignal
}

/**
 * What a handler returns when its execution did not settle the job.
 *
 * A handler normally returns its result and the worker completes the row, or
 * throws and the worker fails it. Two situations are neither. The work could
 * not start yet — the resource it needs is single-flight and busy — or it
 * belongs to another consumer, as when `CAD_CONVERTER=multi` hands a
 * conversion to the Python worker. In both, `JobService.releaseClaimedJob`
 * has already moved the row out of 'running' and given the attempt back, so
 * all that is left for the worker is to acknowledge the delivery: completing
 * the row would erase the handover, and failing it would spend an attempt on
 * work that never ran.
 *
 * A class so the worker recognises it with `instanceof` rather than by the
 * shape of a result. `JobService.releaseClaimedJob` is the only thing that
 * makes one; a handler that can release declares it in its result type
 * (`JobHandler<Payload, Result | JobReleased>`).
 */
export class JobReleased {
  constructor(
    readonly jobId: string,
    /** The job type the row was re-published as, when it was handed over. */
    readonly asType: string | null,
  ) {}
}

/**
 * Handler interface implemented by each job type
 */
export interface JobHandler<TPayload = unknown, TResult = unknown> {
  /** Job type this handler processes */
  type: string

  /** Execute the job with payload and context */
  execute: (payload: TPayload, context: JobContext) => Promise<TResult>
}

/**
 * Message published to RabbitMQ (lightweight reference to DB record).
 *
 * A schema rather than a bare interface because the consume side has to
 * *check* this, not assume it. A worker used to cast the parsed body straight
 * to `JobMessage`, so a body that was valid JSON but not a job message
 * travelled on: the clearest case was a `jobId` that was not a uuid, which
 * reached `JobService.claimJob` and came back as a Postgres invalid-input
 * error — indistinguishable, at the point the worker had to decide what to do
 * with the delivery, from the database being down. Parsing at the boundary
 * gives a bad body its own obvious verdict (dead-letter it) before any
 * connection is touched.
 */
export const jobMessageSchema = z.object({
  jobId: z.string().uuid(),
  type: z.string().min(1),
  priority: z.number(),
  attemptNumber: z.number(),
})

export type JobMessage = z.infer<typeof jobMessageSchema>
