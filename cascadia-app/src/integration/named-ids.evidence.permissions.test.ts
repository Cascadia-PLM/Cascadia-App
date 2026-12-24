// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Cascadia PLM LLC

/**
 * Evidence is given for a requirement the person can open
 *
 * Security gate, where Manufacturing and Requirements meet: a physical part
 * is offered as evidence for a requirement named in the body, and the
 * evidence is then read back from the requirement as its proof. The unit is
 * the person's own; the requirement has to be theirs to open as well.
 *
 * Run: npx vitest run cascadia-app/src/integration/named-ids.evidence.permissions.test.ts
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
import type { TestUser } from '@/__tests__/fixtures/users'
import { createPhysicalPartEvidenceRoutes } from '@/server/routes/physical-part-evidence'
import { TestDatabase } from '@/__tests__/helpers/db'
import {
  makeItem,
  requestsTo,
  seedTwoPrograms,
} from '@/__tests__/fixtures/two-programs'

// Import to register item types
import '@/items/registerItemTypes.server'

describe('a requirement named as what a physical part proves', () => {
  const testDb = new TestDatabase()
  const as = requestsTo(
    new Hono().route(
      '/api/v1/physical-parts',
      createPhysicalPartEvidenceRoutes({
        read: ['physical_parts', 'read'],
        update: ['physical_parts', 'update'],
      }),
    ),
  )

  beforeAll(async () => {
    await testDb.setup()
  })

  afterAll(async () => {
    await testDb.teardown()
  })

  beforeEach(async () => {
    await testDb.beginTransaction()
  })

  afterEach(async () => {
    await testDb.rollback()
  })

  it('is one the person may open', async () => {
    const { owner, outsider, both, home, away } = await seedTwoPrograms(testDb)
    const requirementIn = (designId: string, user: TestUser) =>
      makeItem('Requirement', { designId }, user.id)
    const theirs = await requirementIn(home.designId, owner)
    const own = await requirementIn(away.designId, outsider)
    const part = await makeItem(
      'Part',
      { designId: away.designId },
      outsider.id,
    )
    const unit = await makeItem(
      'PhysicalPart',
      {
        instanceKind: 'unit',
        serialNumber: 'SN-1',
        partMasterId: part.masterId,
      },
      outsider.id,
    )
    const path = `/api/v1/physical-parts/${unit.id}/evidence`
    const prove = async (user: TestUser, requirementId: string) =>
      (await as(user)('POST', path, { requirementId })).status

    expect(await prove(outsider, theirs.id)).toBe(403)
    expect(await prove(outsider, own.id)).toBe(201)
    expect(await prove(both, theirs.id)).toBe(201)
  })
})
