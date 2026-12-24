// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Cascadia PLM LLC

import { ValidationError } from '../../errors'

/**
 * The object-store key for a vault-relative path: separators normalised to
 * forward slashes, the traversal guard applied, the optional prefix prepended.
 *
 * Shared by every object-store adapter, so one vault path means one key
 * whichever of them holds it — copying a vault from one store to another is a
 * copy of the objects, with no `storage_path` to rewrite.
 *
 * Throws `ValidationError`, matching `LocalFileStorage`'s traversal guard —
 * see `types.ts` for the shared `VaultStorage` throw contract.
 */
export function toObjectKey(relativePath: string, keyPrefix: string): string {
  const normalized = relativePath.replace(/\\/g, '/')

  if (normalized.includes('..') || normalized.startsWith('/')) {
    throw new ValidationError('Invalid path: directory traversal detected')
  }

  return keyPrefix ? `${keyPrefix}/${normalized}` : normalized
}
