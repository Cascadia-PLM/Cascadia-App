// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Cascadia PLM LLC

/**
 * More simultaneous writers than database connections: system architecture
 *
 * The rule and the reasons are in core's
 * `cascadia-api/src/db/pool-exhaustion.race.test.ts`: code that holds a
 * database connection never waits for a second one. This module opens no
 * transaction of its own, so what is checked is that its item types go
 * through core's without asking for a connection on the way.
 *
 * Run: npx vitest run cascadia-system-architecture/src/services/pool-exhaustion.system-architecture.race.test.ts
 */

import type { SeededScope } from '@/__tests__/helpers/concurrent-db'
import { unique } from '@/__tests__/fixtures/pool-scenarios'
import {
  SmallPoolDatabase,
  describePoolScenarios,
  series,
} from '@/__tests__/helpers/small-pool'
import { ItemService } from '@/items/services/ItemService'
import { InterfaceService } from '@/services/InterfaceService'

// Import to register item types
import '@/items/registerItemTypes.server'

const pool = new SmallPoolDatabase()

async function createElement(scope: SeededScope): Promise<string> {
  const element = (await ItemService.create(
    'SystemElement',
    {
      itemType: 'SystemElement',
      designId: scope.designId,
      name: `Element ${unique()}`,
      elementKind: 'subsystem',
    } as never,
    scope.user.id,
  )) as { id: string }
  return element.id
}

describePoolScenarios(pool, [
  {
    operation: 'creating a system element',
    arrange: (scope, callers) =>
      Promise.resolve(
        Array.from({ length: callers }, () => () => createElement(scope)),
      ),
  },
  {
    operation: 'connecting two system elements',
    arrange: async (scope, callers) =>
      series(callers, async () => {
        const ends = await series(2, () => createElement(scope))
        return () =>
          InterfaceService.connect(
            scope.designId,
            {
              name: 'Power',
              ends: ends.map((elementId) => ({
                elementId,
                newPort: { name: 'J1', direction: 'inout' as const },
              })),
            },
            scope.user.id,
          )
      }),
  },
])
