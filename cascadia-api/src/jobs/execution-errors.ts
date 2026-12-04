// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Cascadia PLM LLC

/**
 * A job failure that retrying cannot fix.
 *
 * `JobService.markFailed` parks a failed job for the type's retry schedule.
 * That is right for transient failures (a dropped connection, a child that
 * died once), and wrong for a policy verdict: a STEP over the size gate fails
 * identically on every attempt, so retrying it only hides the failure from the
 * user for two backoff intervals and burns worker slots.
 *
 * Handlers throw this for those verdicts. The worker marks the job failed
 * immediately instead of parking it.
 */
export class NonRetryableJobError extends Error {
  constructor(message: string) {
    super(message)
    this.name = 'NonRetryableJobError'
  }
}

export function isNonRetryableJobError(
  error: unknown,
): error is NonRetryableJobError {
  return error instanceof NonRetryableJobError
}
