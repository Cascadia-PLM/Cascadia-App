// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Cascadia PLM LLC

/**
 * A requirement's parent and a test case's plan are the caller's to open
 *
 * Security gate; this module's half of core's
 * `named-ids.permissions.test.ts`. Both are ids on the item, and both are read
 * back as the named item's own data: its number, its name, its state. So
 * nobody links to one they cannot open, and one that is linked already, by
 * somebody with access to both designs, is shown only to those who can open
 * it.
 *
 * Run: npx vitest run cascadia-requirements/src/server/routes/named-ids.requirements.permissions.test.ts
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
import { Hono } from 'hono'
import requirementsRoutes from './requirements'
import type { TestUser } from '@/__tests__/fixtures/users'
import type { TwoPrograms } from '@/__tests__/fixtures/two-programs'
import type { PersistedItem } from '@cascadia/commons/items/types/base'
import itemsRoutes from '@/server/routes/items'
import { TestDatabase } from '@/__tests__/helpers/db'
import {
  makeItem,
  requestsTo,
  seedTwoPrograms,
} from '@/__tests__/fixtures/two-programs'
import { ItemService } from '@/items/services/ItemService'
import { RequirementService } from '@/services/RequirementService'

// Import to register item types
import '@/items/registerItemTypes.server'

describe('a requirement’s parent and a test case’s plan', () => {
  const testDb = new TestDatabase()
  const as = requestsTo(
    new Hono()
      .route('/api/v1/items', itemsRoutes)
      .route('/api/v1/requirements', requirementsRoutes),
  )

  let people: TwoPrograms
  let homeRequirement: PersistedItem
  let homePlan: PersistedItem

  beforeAll(async () => {
    await testDb.setup()
  })

  afterAll(async () => {
    await testDb.teardown()
  })

  const requirementIn = (
    designId: string,
    user: TestUser,
    extra: Record<string, unknown> = {},
  ) => makeItem('Requirement', { designId, ...extra }, user.id)

  beforeEach(async () => {
    await testDb.beginTransaction()
    people = await seedTwoPrograms(testDb)
    const { owner, home } = people
    homeRequirement = await requirementIn(home.designId, owner)
    homePlan = await makeItem('TestPlan', { designId: home.designId }, owner.id)
  })

  afterEach(async () => {
    await testDb.rollback()
  })

  const FIELDS: Array<[string, string, () => string]> = [
    ['Requirement', 'parentRequirementId', () => homeRequirement.id],
    ['TestCase', 'testPlanId', () => homePlan.id],
  ]

  const itemIn = (designId: string, itemType: string) => ({
    itemType,
    name: `A ${itemType}`,
    revision: '-',
    designId,
  })

  it.each(FIELDS)(
    'POST /items makes no %s under a foreign %s',
    async (itemType, field, value) => {
      const body = {
        ...itemIn(people.away.designId, itemType),
        [field]: value(),
      }
      const create = async (user: TestUser) =>
        (await as(user)('POST', '/api/v1/items', body)).status

      expect(await create(people.outsider)).toBe(403)
      expect(await create(people.both)).toBe(201)
    },
  )

  // A requirement's parent is set once: no edit takes one
  it('PUT /items/:id moves no test case into a foreign plan', async () => {
    const { outsider, both, away } = people
    const own = await makeItem(
      'TestCase',
      itemIn(away.designId, 'TestCase'),
      outsider.id,
    )
    const move = async (user: TestUser) =>
      (
        await as(user)('PUT', `/api/v1/items/${own.id}`, {
          testPlanId: homePlan.id,
        })
      ).status

    expect(await move(outsider)).toBe(403)
    expect(await ItemService.findById(own.id)).not.toMatchObject({
      testPlanId: homePlan.id,
    })
    expect(await move(both)).toBe(200)
  })

  describe('linked already, across two programs', () => {
    let child: PersistedItem

    beforeEach(async () => {
      child = await requirementIn(people.away.designId, people.both, {
        parentRequirementId: homeRequirement.id,
      })
    })

    it('the parent is shown to those who can open it', async () => {
      const parentFor = async (user: TestUser) =>
        (
          await as(user)<{ parent: { id: string } | null }>(
            'GET',
            `/api/v1/requirements/${child.id}/parent`,
          )
        ).data.parent

      expect(await parentFor(people.outsider)).toBeNull()
      expect((await parentFor(people.both))?.id).toBe(homeRequirement.id)
    })

    it('the children are shown to those who can open them', async () => {
      const sibling = await requirementIn(people.home.designId, people.owner, {
        parentRequirementId: homeRequirement.id,
      })
      const childrenFor = async (user: TestUser) =>
        (
          await as(user)<{ requirements: Array<{ id: string }> }>(
            'GET',
            `/api/v1/requirements/${homeRequirement.id}/derive`,
          )
        ).data.requirements
          .map(({ id }) => id)
          .sort()

      expect(await childrenFor(people.owner)).toEqual([sibling.id])
      expect(await childrenFor(people.both)).toEqual(
        [sibling.id, child.id].sort(),
      )
    })

    it('the exported sheet names the parent to those who can open it', async () => {
      const parentIn = async (user: TestUser) =>
        (await RequirementService.exportRows(people.away.designId, user.id))[0]
          ?.parentItemNumber

      expect(await parentIn(people.outsider)).toBe('')
      expect(await parentIn(people.both)).toBe(homeRequirement.itemNumber)
    })

    it('the child is still saved by those who cannot open the parent', async () => {
      const { status } = await as(people.outsider)(
        'PUT',
        `/api/v1/requirements/${child.id}`,
        { name: 'Reworded', parentRequirementId: homeRequirement.id },
      )

      expect(status).toBe(200)
      expect(await ItemService.findById(child.id)).toMatchObject({
        name: 'Reworded',
        parentRequirementId: homeRequirement.id,
      })
    })
  })
})
