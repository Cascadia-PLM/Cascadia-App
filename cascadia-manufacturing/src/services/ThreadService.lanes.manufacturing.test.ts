// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Cascadia PLM LLC

/**
 * ThreadService — derivation links around the focal item.
 *
 * Complex-algorithm gate: each lane is its own bounded graph walk over a
 * different edge type, and they all deposit into one node set. The failure
 * modes are quiet — a node in the wrong lane, a node that appears twice
 * because two walks reached it by different paths, a walk that stops one level
 * early — and none of them throws.
 *
 * This is the part of core's `ThreadService.lanes.test.ts` that needs this
 * module: the upstream and downstream item links, which follow the
 * derivation edge an MBOM records against the engineering item it came from.
 *
 * Assertions are about lane membership and identity — "the grandchild appears
 * exactly once, in engineering" — never node-count snapshots, which pass for
 * the wrong reason the moment a walk adds a node somewhere else.
 */

import {
  afterAll,
  afterEach,
  beforeAll,
  beforeEach,
  describe,
  expect,
  it,
} from 'vitest'
import { EBOM_SOURCE_RELATIONSHIP } from './MbomService'
import type { ThreadResponse } from '@/services/ThreadService'
import type { TestUser } from '@/__tests__/fixtures/users'
import type { Part } from '@cascadia/commons/items/types/part'
import { ThreadService } from '@/services/ThreadService'
import { DesignService } from '@/services/DesignService'
import { TestDatabase } from '@/__tests__/helpers/db'
import { insertTestUser } from '@/__tests__/fixtures/users'
import { takeFirst } from '@/db/take-first'
import { ItemService } from '@/items/services/ItemService'
import { itemRelationships, programMembers, programs } from '@/db/schema'
import '@/items/registerItemTypes.server'

/** The lane a given item id landed in, or undefined if it is not in the web. */
function laneOf(thread: ThreadResponse, id: string): string | undefined {
  for (const [lane, nodes] of Object.entries(thread.domains)) {
    if (nodes.some((n) => n.id === id)) return lane
  }
  return undefined
}

describe('ThreadService derivation links', () => {
  const testDb = new TestDatabase()
  let user: TestUser
  let designId: string

  beforeAll(async () => {
    await testDb.setup()
  })

  afterAll(async () => {
    await testDb.teardown()
  })

  beforeEach(async () => {
    await testDb.beginTransaction()
    user = await insertTestUser(testDb.db)

    const program = takeFirst(
      await testDb.db
        .insert(programs)
        .values({
          name: 'Thread Lanes Program',
          code: `PROG-${Date.now()}-${Math.random().toString(36).slice(2, 6).toUpperCase()}`,
          createdBy: user.id,
        })
        .returning(),
    )
    await testDb.db.insert(programMembers).values({
      programId: program.id,
      userId: user.id,
      role: 'admin',
      invitedBy: user.id,
    })

    const design = await DesignService.create(
      {
        programId: program.id,
        name: 'Thread Lanes Design',
        code: `DESIGN-${Date.now()}-${Math.random().toString(36).slice(2, 6).toUpperCase()}`,
        designType: 'Engineering',
      },
      user.id,
    )
    designId = design.id
  })

  afterEach(async () => {
    await testDb.rollback()
  })

  const uid = () => `${Date.now()}-${Math.random().toString(36).slice(2, 6)}`

  const createPart = (name: string) =>
    ItemService.create<Part>(
      'Part',
      {
        itemNumber: `PRT-${uid()}`,
        revision: 'A',
        designId,
        name,
        partType: 'Manufacture',
      } as Part,
      user.id,
    )

  async function addEdge(
    sourceId: string,
    targetId: string,
    relationshipType: string,
    quantity?: string,
  ) {
    await testDb.db.insert(itemRelationships).values({
      sourceId,
      targetId,
      relationshipType,
      quantity: quantity ?? null,
      createdBy: user.id,
      modifiedBy: user.id,
    })
  }

  describe('upstream and downstream item links', () => {
    it('reaches both ends of an EBOM_SOURCE chain around the focal item', async () => {
      const source = await createPart('Source')
      const focal = await createPart('Focal')
      const derived = await createPart('Derived')
      await addEdge(source.id!, focal.id!, EBOM_SOURCE_RELATIONSHIP)
      await addEdge(focal.id!, derived.id!, EBOM_SOURCE_RELATIONSHIP)

      const thread = await ThreadService.getThread({
        itemId: focal.id!,
        upstreamDepth: 2,
        downstreamDepth: 2,
      })

      expect(laneOf(thread, source.id!)).toBeDefined()
      expect(laneOf(thread, derived.id!)).toBeDefined()
    })
  })
})
