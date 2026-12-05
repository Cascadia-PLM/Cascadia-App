// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Cascadia PLM LLC

/**
 * `GET /items/:id/satisfied-requirements` charges the item's own resource
 *
 * Security gate. The route hangs beneath core's generic `/items/:id/*`
 * router, which serves every item type, so its tuple has to be charged on the
 * row rather than fixed at `parts:read`. Core's `items.permissions.test.ts`
 * pins that dispatch for core's own item-detail reads; this is the same claim
 * for the one this module adds.
 *
 * Two program members whose grants differ ONLY in which item resource holds
 * `read`. Membership — the other 403 source — is held constant, so a 403 can
 * come from nothing but the tuple, and the pair of mirrored refusals is what
 * distinguishes a dispatch from a hardcoded resource. Admitted legs assert
 * "anything but 403": pinning a success code would pin service behaviour this
 * suite is not about.
 *
 * Run: npx vitest run cascadia-requirements/src/server/routes/item-requirements.permissions.test.ts
 */

import { randomUUID } from 'node:crypto'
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
import itemRequirementsRoutes from './item-requirements'
import type { Document } from '@cascadia/commons/items/types/document'
import type { Part } from '@cascadia/commons/items/types/part'
import { TestDatabase } from '@/__tests__/helpers/db'
import {
  assignRoleToUser,
  createCustomTestRole,
  insertTestRole,
  insertTestUser,
  insertTestUserWithRole,
} from '@/__tests__/fixtures/users'
import { ItemService } from '@/items/services/ItemService'
import { DesignService } from '@/services/DesignService'
import { ProgramService } from '@/services/ProgramService'
import { SessionManager } from '@/auth/session'
import { permissionService } from '@/auth/permission-service'
import { programMembers } from '@/db/schema'

// Import to register item types
import '@/items/registerItemTypes.server'

describe('GET /items/:id/satisfied-requirements — the tuple dispatches on the item type', () => {
  const testDb = new TestDatabase()
  const app = new Hono().route('/api/v1/items', itemRequirementsRoutes)

  let partId: string
  let documentId: string
  let partsOnlyCookie: string
  let docsOnlyCookie: string

  beforeAll(async () => {
    await testDb.setup()
  })

  afterAll(async () => {
    await testDb.teardown()
  })

  beforeEach(async () => {
    await testDb.beginTransaction()
    // Users are new each test, but the permission cache is process-global.
    permissionService.clearCache()

    const admin = (await insertTestUserWithRole(testDb.db, 'Administrator'))
      .user

    // Neither holds programs:manage; the cross-program bypass would mask the
    // tuple.
    const suffix = randomUUID().slice(0, 8)
    const partsOnlyRole = await insertTestRole(
      testDb.db,
      createCustomTestRole(`Parts Only ${suffix}`, { parts: ['read'] }),
    )
    const docsOnlyRole = await insertTestRole(
      testDb.db,
      createCustomTestRole(`Docs Only ${suffix}`, { documents: ['read'] }),
    )
    const partsOnly = await insertTestUser(testDb.db)
    const docsOnly = await insertTestUser(testDb.db)
    await assignRoleToUser(testDb.db, partsOnly.id, partsOnlyRole.id)
    await assignRoleToUser(testDb.db, docsOnly.id, docsOnlyRole.id)
    permissionService.clearCache()

    const program = await ProgramService.create(
      {
        name: 'Satisfied Requirements Program',
        code: `SATR-${Date.now()}-${suffix.slice(0, 4).toUpperCase()}`,
      },
      admin.id,
    )
    // Both readers are program members: these legs must fail on the RBAC
    // type permission, not on program access.
    await testDb.db.insert(programMembers).values(
      [partsOnly, docsOnly].map((u) => ({
        programId: program.id,
        userId: u.id,
        role: 'engineer',
      })),
    )
    const design = await DesignService.create(
      {
        programId: program.id,
        name: 'Satisfied Requirements Design',
        code: `SATRD-${Date.now()}`,
        designType: 'Engineering',
      },
      admin.id,
    )

    partId = (
      await ItemService.create<Part>(
        'Part',
        {
          itemType: 'Part',
          designId: design.id,
          revision: 'A',
          name: 'Tupled Part',
          partType: 'Manufacture',
        },
        admin.id,
      )
    ).id!
    documentId = (
      await ItemService.create<Document>(
        'Document',
        {
          itemType: 'Document',
          designId: design.id,
          revision: 'A',
          name: 'Tupled Document',
        },
        admin.id,
      )
    ).id!

    partsOnlyCookie = `session=${(await SessionManager.createSession(partsOnly.id)).sessionToken}`
    docsOnlyCookie = `session=${(await SessionManager.createSession(docsOnly.id)).sessionToken}`
  })

  afterEach(async () => {
    await testDb.rollback()
  })

  const read = (id: string, cookie: string) =>
    app.request(`/api/v1/items/${id}/satisfied-requirements`, {
      headers: { Cookie: cookie },
    })

  it('admits the holder of the item’s own resource and refuses the holder of another', async () => {
    expect(
      (await read(partId, partsOnlyCookie)).status,
      'part / parts-only reader',
    ).not.toBe(403)
    expect(
      (await read(partId, docsOnlyCookie)).status,
      'part / docs-only reader',
    ).toBe(403)

    expect(
      (await read(documentId, docsOnlyCookie)).status,
      'document / docs-only reader',
    ).not.toBe(403)
    expect(
      (await read(documentId, partsOnlyCookie)).status,
      'document / parts-only reader',
    ).toBe(403)
  })
})
