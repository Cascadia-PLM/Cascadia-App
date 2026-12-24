// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Cascadia PLM LLC

/**
 * An interface joins elements the person can open, and no refusal names one
 * they cannot
 *
 * Security gate. The ends of an interface are named in the body. They have to
 * lie in the design in the path, and the refusal for one that does not gives
 * its number, so the question whether the person may open it comes first.
 *
 * Run: npx vitest run cascadia-system-architecture/src/server/routes/design-architecture.permissions.test.ts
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
import architectureRoutes from './design-architecture'
import type { TestUser } from '@/__tests__/fixtures/users'
import type { TwoPrograms } from '@/__tests__/fixtures/two-programs'
import type { PersistedItem } from '@cascadia/commons/items/types/base'
import { TestDatabase } from '@/__tests__/helpers/db'
import {
  makeItem,
  requestsTo,
  seedTwoPrograms,
} from '@/__tests__/fixtures/two-programs'

// Import to register item types
import '@/items/registerItemTypes.server'

describe('the elements an interface joins', () => {
  const testDb = new TestDatabase()
  const as = requestsTo(new Hono().route('/api/v1/designs', architectureRoutes))

  let people: TwoPrograms
  let foreign: PersistedItem
  let own: Array<PersistedItem>

  beforeAll(async () => {
    await testDb.setup()
  })

  afterAll(async () => {
    await testDb.teardown()
  })

  beforeEach(async () => {
    await testDb.beginTransaction()
    people = await seedTwoPrograms(testDb)
    const elementIn = (designId: string, user: TestUser) =>
      makeItem('SystemElement', { designId }, user.id)
    foreign = await elementIn(people.home.designId, people.owner)
    own = []
    for (let i = 0; i < 3; i++) {
      own.push(await elementIn(people.away.designId, people.outsider))
    }
  })

  afterEach(async () => {
    await testDb.rollback()
  })

  const end = (element: PersistedItem) => ({
    elementId: element.id,
    newPort: { name: 'power', direction: 'in' },
  })
  const interfaces = () =>
    `/api/v1/designs/${people.away.designId}/architecture/interfaces`

  it('are asked about before the interface is made, and before one is extended', async () => {
    const connect = (user: TestUser, elements: Array<PersistedItem>) =>
      as(user)<{ interfaceId: string }>('POST', interfaces(), {
        ends: elements.map(end),
      })
    expect((await connect(people.outsider, [foreign])).status).toBe(403)
    // Openable, but of another design: refused for that, as before
    expect((await connect(people.both, [foreign])).status).toBe(400)

    const { status, data } = await connect(people.outsider, own.slice(0, 2))
    expect(status).toBe(201)
    const attach = async (user: TestUser, element: PersistedItem) =>
      (
        await as(user)('POST', `${interfaces()}/${data.interfaceId}/ends`, {
          end: end(element),
        })
      ).status
    expect(await attach(people.outsider, foreign)).toBe(403)
    expect(await attach(people.both, foreign)).toBe(400)
    expect(await attach(people.outsider, own[2]!)).toBe(201)
  })
})
