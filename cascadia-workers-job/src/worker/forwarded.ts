// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Cascadia PLM LLC

/**
 * A handler's signal that it handed a claimed job to another consumer.
 *
 * The worker must not complete or fail a job that was forwarded: the row was
 * put back to 'queued' and published under the fallback routing key, so the
 * next consumer owns it. The handler returns this object instead of a result,
 * and the worker acknowledges the delivery without touching the row.
 *
 * It is a property marker rather than a symbol because the worker's result is
 * typed as the handler's result and serialized otherwise; nothing writes this
 * object anywhere.
 */

export const FORWARDED_JOB_RESULT = '__cascadiaForwardedJob' as const

export interface ForwardedJobResult {
  readonly [FORWARDED_JOB_RESULT]: true
}

export function forwardedJobResult(): ForwardedJobResult {
  return { [FORWARDED_JOB_RESULT]: true }
}

export function isForwardedJobResult(
  value: unknown,
): value is ForwardedJobResult {
  return (
    typeof value === 'object' &&
    value !== null &&
    (value as Record<string, unknown>)[FORWARDED_JOB_RESULT] === true
  )
}
