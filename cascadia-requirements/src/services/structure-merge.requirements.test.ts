// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Cascadia PLM LLC

/**
 * Trace links of a part that two change orders release one after the other.
 *
 * Core merges an item's lines whatever their type
 * (`cascadia-api/src/services/structure-merge.release.test.ts`). A trace link
 * is the type that needs saying twice, because it carries something no BOM line
 * does: an affirmation, naming the version of the part the claim was checked
 * against. Each checkout, each release and each review writes it anew, so it
 * always differs between two versions of a part and is never a change to the
 * link. Asking about it would put a question in front of every part that has a
 * requirement, and taking main's would undo a review made on the branch.
 *
 * Run: npx vitest run cascadia-requirements/src/services/structure-merge.requirements.test.ts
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
import { and, eq } from 'drizzle-orm'
import { RequirementService } from './RequirementService'
import type { Order } from '@/__tests__/fixtures/structure-scenario'
import { TestDatabase } from '@/__tests__/helpers/db'
import { seedStandardPartLifecycle } from '@/__tests__/fixtures/lifecycles'
import { StructureScenario } from '@/__tests__/fixtures/structure-scenario'
import { items } from '@/db/schema'
import { ItemTypeRegistry } from '@/items/registry'
import { ItemRelationshipService } from '@/items/services/ItemRelationshipService'
import { ConflictDetectionService } from '@/services/ConflictDetectionService'
import { seedRequirementLifecycle } from '@/requirements/testing/lifecycles'
import '@/items/registerItemTypes.server'

const WAYS = ['rebase', 'pull'] as const

describe('the trace links of a part two change orders release in turn', () => {
  const testDb = new TestDatabase()
  const s = new StructureScenario(testDb)
  let a: Order
  let b: Order

  beforeAll(async () => {
    await testDb.setup()
    await seedStandardPartLifecycle(testDb.db)
    await seedRequirementLifecycle(testDb.db)
    await ItemTypeRegistry.reload()
  })

  afterAll(async () => {
    await testDb.teardown()
  })

  beforeEach(async () => {
    await testDb.beginTransaction()
    await s.start()
    await s.part('ARM')
    await s.make('Requirement', 'LOAD')
    await s.make('Requirement', 'MASS')
    await s.addOnMain('ARM', { to: 'LOAD', type: 'SATISFIES' })
    // A requirement is released from Approved. How it gets there is not what
    // this file is about.
    await testDb.db
      .update(items)
      .set({ state: 'Approved' })
      .where(
        and(eq(items.designId, s.designId), eq(items.itemType, 'Requirement')),
      )
    await s.releaseAll()
    a = await s.order('A')
    b = await s.order('B')
    await s.open(a, 'ARM')
    await s.open(b, 'ARM')
    await s.edit(a, 'ARM', { name: 'Arm by A' })
    await s.edit(b, 'ARM', { description: 'described by B' })
  })

  afterEach(async () => {
    await testDb.rollback()
  })

  const claims = async (partId: string) =>
    RequirementService.getRequirementsSatisfiedBy(partId)

  /** Say, on one order, that every claim of the part still holds. */
  async function affirm(order: Order): Promise<void> {
    for (const claim of await claims(await s.on(order, 'ARM'))) {
      await ItemRelationshipService.affirmRelationship(
        claim.relationshipId,
        s.user.id,
      )
    }
  }

  const named = (...names: Array<string>) =>
    names.map((name) => `SATISFIES ${name}`).sort()

  describe.each(WAYS)('after a %s', (way) => {
    it.each<[string, Array<'a' | 'b'>]>([
      ['neither order', []],
      ['main', ['a']],
      ['the branch', ['b']],
      ['both orders', ['a', 'b']],
    ])('a link affirmed by %s is one link, and no question', async (_, by) => {
      if (by.includes('a')) await affirm(a)
      if (by.includes('b')) await affirm(b)
      await s.release(a)

      // Main changed the name, and nothing about the link.
      const { conflicts } =
        await ConflictDetectionService.detectConflictsForBranch(b.branchId)
      expect(
        conflicts
          .filter((conflict) => conflict.severity === 'error')
          .map((conflict) => ({
            type: conflict.conflictType,
            links: conflict.fieldConflicts.filter((c) =>
              c.fieldName.includes(s.item('LOAD').itemNumber),
            ),
          })),
      ).toEqual([{ type: 'concurrent_modification', links: [] }])

      expect((await s[way](b, 'ARM')).success).toBe(true)
      expect(await s.linesOn(b, 'ARM')).toEqual(named('LOAD'))

      await s.release(b)
      expect(await s.linesOnMain('ARM')).toEqual(named('LOAD'))
      // A review made on the branch is the branch's, and is released with it.
      if (by.includes('b')) {
        expect(await claims(await s.onMain('ARM'))).toMatchObject([
          { suspect: false },
        ])
      }
    })

    it('a review follows the requirement to the version the branch made of it', async () => {
      await affirm(b)
      await s.open(b, 'LOAD')
      await s.release(a)

      expect((await s[way](b, 'ARM')).success).toBe(true)

      const [link] = await s.rows(await s.on(b, 'ARM'))
      expect(link!.targetId).toBe(await s.on(b, 'LOAD'))
      expect(await claims(await s.on(b, 'ARM'))).toMatchObject([
        { suspect: false },
      ])
    })

    it('a review does not reach a version of the requirement main has released since', async () => {
      await affirm(b)
      await s.open(a, 'LOAD')
      await s.edit(a, 'LOAD', { name: 'Heavier load' })
      await testDb.db
        .update(items)
        .set({ state: 'Approved' })
        .where(eq(items.id, await s.on(a, 'LOAD')))
      await s.release(a)

      expect((await s[way](b, 'ARM')).success).toBe(true)

      const [link] = await s.rows(await s.on(b, 'ARM'))
      expect(link!.targetId).toBe(await s.onMain('LOAD'))
      expect(await claims(await s.on(b, 'ARM'))).toMatchObject([
        { suspect: true },
      ])
    })

    it('a link main added is on the branch, and in the release', async () => {
      await s.add(a, 'ARM', { to: 'MASS', type: 'SATISFIES' })
      await s.release(a)

      expect((await s[way](b, 'ARM')).success).toBe(true)
      expect(await s.linesOn(b, 'ARM')).toEqual(named('LOAD', 'MASS'))
      await s.release(b)
      expect(await s.linesOnMain('ARM')).toEqual(named('LOAD', 'MASS'))
    })

    it('a link main removed is gone, though the branch had affirmed it', async () => {
      await affirm(b)
      await s.remove(a, 'ARM', { to: 'LOAD', type: 'SATISFIES' })
      await s.release(a)

      expect((await s[way](b, 'ARM')).success).toBe(true)
      expect(await s.linesOn(b, 'ARM')).toEqual([])
      await s.release(b)
      expect(await s.linesOnMain('ARM')).toEqual([])
    })
  })
})
