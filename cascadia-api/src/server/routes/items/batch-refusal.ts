// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Cascadia PLM LLC

import { PermissionDeniedError } from '@/errors'

/**
 * One item's entry in a batch route's `errors`, for what stopped it.
 *
 * A batch answers 200 / 207 / 400 over a list, so an item the caller may not
 * reach, or may not change, is that item's own result rather than the whole
 * request's. Such an entry says only that access was denied. The other
 * failures carry the service's message, which can name the item.
 */
export function batchItemError(
  error: unknown,
  failure: string,
): { error: string; details?: string } {
  // `requirePermission` throws the response it wants sent
  if (error instanceof PermissionDeniedError || error instanceof Response) {
    return { error: 'Access denied' }
  }
  return { error: failure, details: (error as Error).message }
}
