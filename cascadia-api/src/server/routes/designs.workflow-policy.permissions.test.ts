// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Cascadia PLM LLC

/**
 * Changing a design's change-order workflow is workflow configuration.
 *
 * Security gate: the design edit permission is not enough to decide which
 * workflow this design's change orders run — that is the same decision the
 * `lifecycles:manage` permission guards on the workflow screens. The gate is
 * deliberately narrow: the detail form submits the whole map with every edit,
 * so an ordinary description change, or a save that repeats the current map,
 * must keep working for a user who cannot edit workflows.
 *
 * Run: npx vitest run cascadia-api/src/server/routes/designs.workflow-policy.permissions.test.ts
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
import { LIFECYCLE_IDS } from '@cascadia/commons/items/lifecycle-ids'
import designsRoutes from './designs'
import type { TestUser } from '@/__tests__/fixtures/users'
import { TestDatabase } from '@/__tests__/helpers/db'
import { insertTestUserWithRole } from '@/__tests__/fixtures/users'
import { DesignService } from '@/services/DesignService'
import { SessionManager } from '@/auth/session'
import { permissionService } from '@/auth/permission-service'
import { ItemTypeRegistry } from '@/items/registry'

// Import to register item types
import '@/items/registerItemTypes.server'

describe('design workflow policy — permissions', () => {
  const testDb = new TestDatabase()
  const app = new Hono().route('/api/v1/designs', designsRoutes)

  let admin: TestUser // designs:update AND lifecycles:manage
  let engineer: TestUser // designs:update, lifecycles:read only
  let designId: string
  const cookies = new Map<string, string>()

  beforeAll(async () => {
    await testDb.setup()
    await ItemTypeRegistry.reload()
  })

  afterAll(async () => {
    await testDb.teardown()
  })

  beforeEach(async () => {
    await testDb.beginTransaction()
    permissionService.clearCache()

    admin = (await insertTestUserWithRole(testDb.db, 'Administrator')).user
    engineer = (await insertTestUserWithRole(testDb.db, 'User')).user
    for (const user of [admin, engineer]) {
      const { sessionToken } = await SessionManager.createSession(user.id)
      cookies.set(user.id, `session=${sessionToken}`)
    }

    const unique = `${Date.now()}-${Math.random().toString(36).slice(2, 6).toUpperCase()}`
    const design = await DesignService.create(
      {
        name: 'Workflow Policy Permission Design',
        code: `WPP-${unique}`,
        designType: 'Engineering',
      },
      admin.id,
    )
    designId = design.id
  })

  afterEach(async () => {
    await testDb.rollback()
  })

  function putDesign(user: TestUser, body: Record<string, unknown>) {
    return app.request(`/api/v1/designs/${designId}`, {
      method: 'PUT',
      headers: {
        'Content-Type': 'application/json',
        Cookie: cookies.get(user.id)!,
      },
      body: JSON.stringify(body),
    })
  }

  function createDesign(user: TestUser, body: Record<string, unknown>) {
    return app.request('/api/v1/designs', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Cookie: cookies.get(user.id)!,
      },
      body: JSON.stringify(body),
    })
  }

  it('lets a design edit through when the workflow map is absent or unchanged', async () => {
    const plainEdit = await putDesign(engineer, { description: 'Plain edit' })
    expect(plainEdit.status).toBe(200)

    const unchangedMap = await putDesign(engineer, {
      description: 'Plain edit again',
      workflowPolicies: {
        ECO: null,
        ECN: null,
        MCO: null,
        Deviation: null,
        XCO: null,
      },
    })
    expect(unchangedMap.status).toBe(200)
  })

  it('refuses a workflow change without lifecycles:manage and allows it with it', async () => {
    const refused = await putDesign(engineer, {
      workflowPolicies: { ECO: LIFECYCLE_IDS.changeOrder },
    })
    expect(refused.status).toBe(403)

    const allowed = await putDesign(admin, {
      workflowPolicies: { ECO: LIFECYCLE_IDS.changeOrder },
    })
    expect(allowed.status).toBe(200)

    const loaded = await DesignService.getById(designId)
    expect(loaded?.workflowPolicies.ECO).toBe(LIFECYCLE_IDS.changeOrder)
  })

  it('refuses setting a policy at creation without lifecycles:manage', async () => {
    const unique = `${Date.now()}-${Math.random().toString(36).slice(2, 6).toUpperCase()}`
    const body = {
      name: 'Created With Policy',
      code: `CWP-${unique}`,
      workflowPolicies: { ECO: LIFECYCLE_IDS.changeOrder },
    }

    const refused = await createDesign(engineer, body)
    expect(refused.status).toBe(403)

    const allowed = await createDesign(admin, body)
    expect(allowed.status).toBe(201)
  })
})
