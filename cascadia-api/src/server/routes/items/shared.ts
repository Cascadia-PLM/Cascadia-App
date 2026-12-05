// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Cascadia PLM LLC

import { permissionService } from '@/auth/permission-service'
import { ITEM_TYPE_RESOURCES } from '@/items/item-type-resources'
import { isItemTypeEnabled } from '@/modules/enablement'

/**
 * Item types whose RBAC resource the user is allowed to read.
 * Exported for the enterprise-search results route, which gates the same way.
 *
 * A type owned by a feature module the deployment switched off is readable by
 * nobody, whatever their role says: the cross-type searches built on this set
 * must not list rows whose own pages and endpoints are gone.
 */
export async function readableItemTypes(userId: string): Promise<Set<string>> {
  // Concurrent, not sequential: the checks are independent, and on a cold
  // permission cache an awaited loop costs one database round trip per item
  // type rather than one for the lot.
  const checks = await Promise.all(
    Object.entries(ITEM_TYPE_RESOURCES)
      .filter(([itemType]) => isItemTypeEnabled(itemType))
      .map(
        async ([itemType, resource]) =>
          [
            itemType,
            await permissionService.canUser(userId, 'read', resource),
          ] as const,
      ),
  )
  return new Set(
    checks.filter(([, canRead]) => canRead).map(([itemType]) => itemType),
  )
}
