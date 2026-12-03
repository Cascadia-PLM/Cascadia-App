// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Cascadia PLM LLC

/**
 * The remaining by-id surfaces — program isolation
 *
 * Security gate. AUTH-2 closed the type-specific route files; this covers what
 * was left: the generic `items` sub-routes (transition, lock, relationships,
 * files), and the types whose rows carry no `designId` at all and so need
 * their own derivation.
 *
 * One route per family rather than all seventy-five. Every user here holds the
 * same RBAC role, so a 403 can only come from the instance-level gate:
 *
 *  - a generic sub-route that mutates through a service AUTH-1 does not cover
 *    (`POST /items/:id/transition` goes through LifecycleService)
 *  - a generic sub-route that reads (`GET /items/:id/relationships`)
 *  - a lock, which writes the items row directly (`POST /items/:id/lock`)
 *  - the vault-adjacent file listing (`GET /items/:itemId/files`)
 *  - an issue, scoped on whichever of its three axes it carries, plus the
 *    repair path that keeps a row with none of them fixable
 *  - the three version-context reads (`at-context`, `available-contexts`,
 *    `history`), which hand-rolled a design check that an ECO — whose
 *    `items.design_id` is always NULL — passed vacuously
 *
 * Run: npx vitest run cascadia-api/src/server/routes/by-id-access.permissions.test.ts
 */

import { randomUUID } from 'node:crypto'
import { eq } from 'drizzle-orm'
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
import { ErrorCode } from '@cascadia/commons/errors/codes'
import itemsRoutes from './items'
import issuesRoutes from './issues'
import type { TestUser } from '@/__tests__/fixtures/users'
import type { Part } from '@cascadia/commons/items/types/part'
import { TestDatabase } from '@/__tests__/helpers/db'
import { insertTestUserWithRole } from '@/__tests__/fixtures/users'
import { ItemService } from '@/items/services/ItemService'
import { ChangeOrderService } from '@/items/services/ChangeOrderService'
import { DesignService } from '@/services/DesignService'
import { ProgramService } from '@/services/ProgramService'
import { SessionManager } from '@/auth/session'
import { permissionService } from '@/auth/permission-service'
import { issueDesigns } from '@/db/schema'

// Import to register item types
import '@/items/registerItemTypes.server'

interface ErrorEnvelope {
  error: { code: string }
}

describe('remaining by-id surfaces — program isolation', () => {
  const testDb = new TestDatabase()
  const app = new Hono()
    .route('/api/v1/items', itemsRoutes)
    .route('/api/v1/issues', issuesRoutes)

  let member: TestUser
  let outsider: TestUser
  let crossProgramAdmin: TestUser
  let partId: string
  let programId: string
  let foreignProgramId: string
  let derivedIssueId: string
  let orphanIssueId: string
  let changeOrderId: string

  const cookies = new Map<string, string>()

  beforeAll(async () => {
    await testDb.setup()
  })

  afterAll(async () => {
    await testDb.teardown()
  })

  beforeEach(async () => {
    await testDb.beginTransaction()
    permissionService.clearCache()

    // Same role for both — 'User' carries every read/update verb these routes
    // ask for, and no programs:manage, so neither has the cross-program bypass.
    member = (await insertTestUserWithRole(testDb.db, 'User')).user
    outsider = (await insertTestUserWithRole(testDb.db, 'User')).user
    // The exception, and only for the program-less cases below: an
    // Administrator carries programs:manage, which is the cross-program
    // authority a row with no program now answers to.
    crossProgramAdmin = (
      await insertTestUserWithRole(testDb.db, 'Administrator')
    ).user

    const program = await ProgramService.create(
      {
        name: 'By-id Access Program',
        code: `BAP-${Date.now()}-${randomUUID().slice(0, 4).toUpperCase()}`,
      },
      member.id,
    )
    programId = program.id
    // A program the member is not in — the destination half of the repair
    // path's own gate.
    foreignProgramId = (
      await ProgramService.create(
        {
          name: 'Foreign Program',
          code: `FGN-${Date.now()}-${randomUUID().slice(0, 4).toUpperCase()}`,
        },
        crossProgramAdmin.id,
      )
    ).id
    const design = await DesignService.create(
      {
        programId: program.id,
        name: 'By-id Access Design',
        code: `BAD-${Date.now()}`,
        designType: 'Engineering',
      },
      member.id,
    )

    const part = await ItemService.create<Part>(
      'Part',
      {
        itemType: 'Part',
        designId: design.id,
        revision: 'A',
        name: 'Gated Assembly',
        partType: 'Manufacture',
      },
      member.id,
    )
    partId = part.id!

    // An issue carries no designId of its own here — the program comes from
    // the designs the create form collects, which is the derivation this gate
    // rests on. The orphan is what every row predating that derivation is.
    derivedIssueId = (
      (await ItemService.create(
        'Issue',
        {
          itemType: 'Issue',
          revision: 'A',
          name: 'Gated Issue',
          designIds: [design.id],
        } as never,
        member.id,
      )) as { id: string }
    ).id
    orphanIssueId = (
      (await ItemService.create(
        'Issue',
        { itemType: 'Issue', revision: 'A', name: 'Orphan Issue' } as never,
        member.id,
      )) as { id: string }
    ).id

    // An ECO carries no designId of its own — its designs hang off
    // `change_order_designs`, which is what the gate has to walk.
    changeOrderId = (
      await ChangeOrderService.create(
        { revision: 'A', changeType: 'ECO', name: 'Gated ECO' },
        [design.id],
        member.id,
      )
    ).id!

    cookies.clear()
    for (const u of [member, outsider, crossProgramAdmin]) {
      const { sessionToken } = await SessionManager.createSession(u.id)
      cookies.set(u.id, `session=${sessionToken}`)
    }
  })

  afterEach(async () => {
    await testDb.rollback()
  })

  function request(
    user: TestUser,
    path: string,
    method = 'GET',
    body?: object,
  ) {
    return app.request(path, {
      method,
      headers: {
        Cookie: cookies.get(user.id)!,
        Origin: 'http://localhost',
        ...(body ? { 'Content-Type': 'application/json' } : {}),
      },
      ...(body ? { body: JSON.stringify(body) } : {}),
    })
  }

  async function expectDenied(response: Response, label?: string) {
    expect(response.status, label).toBe(403)
    const payload = (await response.json()) as ErrorEnvelope
    expect(payload.error.code, label).toBe(ErrorCode.PERMISSION_DENIED)
  }

  it('refuses a non-member the generic item sub-routes', async () => {
    // A read, a service-backed write, a direct row write, and the file listing.
    await expectDenied(
      await request(outsider, `/api/v1/items/${partId}/relationships`),
    )
    await expectDenied(
      await request(outsider, `/api/v1/items/${partId}/transition`, 'POST', {
        toState: 'In Review',
      }),
    )
    await expectDenied(
      await request(outsider, `/api/v1/items/${partId}/lock`, 'POST'),
    )
    await expectDenied(await request(outsider, `/api/v1/items/${partId}/files`))
  })

  // ==========================================================================
  // The three version-context reads
  //
  // `at-context`, `available-contexts` and `history` hand-rolled
  // `if (designId) requireDesignAccess(...)` instead of calling
  // `requireItemAccess`. An ECO's `items.design_id` is always NULL and an
  // issue's may be too, so on those two types the branch never ran and
  // authentication was the whole gate — while `at-context` ships the row
  // merged with its type-specific table.
  // ==========================================================================

  const contextReads = ['at-context', 'available-contexts', 'history'] as const

  it('scopes an ECO on its linked designs across the three context reads', async () => {
    for (const route of contextReads) {
      await expectDenied(
        await request(outsider, `/api/v1/items/${changeOrderId}/${route}`),
        `eco ${route}`,
      )
      expect(
        (await request(member, `/api/v1/items/${changeOrderId}/${route}`))
          .status,
        `eco ${route}`,
      ).toBe(200)
    }
  })

  it('scopes an issue on its derived program across the three context reads', async () => {
    // The same vacuous-design-check shape, reached through the `Issue` arm
    // rather than the `ChangeOrder` one.
    for (const route of contextReads) {
      await expectDenied(
        await request(outsider, `/api/v1/items/${derivedIssueId}/${route}`),
        `issue ${route}`,
      )
      expect(
        (await request(member, `/api/v1/items/${derivedIssueId}/${route}`))
          .status,
        `issue ${route}`,
      ).toBe(200)
    }
  })

  it('serves the same item sub-routes to a member', async () => {
    expect(
      (await request(member, `/api/v1/items/${partId}/relationships`)).status,
    ).toBe(200)
    expect(
      (await request(member, `/api/v1/items/${partId}/files`)).status,
    ).toBe(200)
  })

  it('gates GET /api/v1/items/:id on the dispatched helper', async () => {
    // The route hand-rolled the design check, so it was vacuous on the types
    // whose `items.design_id` is NULL.
    for (const id of [changeOrderId, derivedIssueId]) {
      await expectDenied(await request(outsider, `/api/v1/items/${id}`), id)
      expect((await request(member, `/api/v1/items/${id}`)).status, id).toBe(
        200,
      )
    }
  })

  // ==========================================================================
  // Issues
  //
  // The by-id half of the disjunctive arm in `accessScopeCondition`. Both
  // surfaces moved in one change on purpose: closing only the list, or only
  // this, makes the two disagree.
  // ==========================================================================

  it('scopes an issue on the program its designs derived', async () => {
    await expectDenied(
      await request(outsider, `/api/v1/issues/${derivedIssueId}`),
    )
    await expectDenied(
      await request(outsider, `/api/v1/items/${derivedIssueId}/relationships`),
    )

    expect(
      (await request(member, `/api/v1/issues/${derivedIssueId}`)).status,
    ).toBe(200)
    expect(
      (await request(member, `/api/v1/items/${derivedIssueId}/relationships`))
        .status,
    ).toBe(200)
  })

  // What makes the derivation load-bearing rather than cosmetic. Clearing the
  // design links leaves only `issues.program_id` standing, so this passes only
  // if creation actually wrote one.
  it('keeps an issue reachable after its design links are cleared', async () => {
    await testDb.db
      .delete(issueDesigns)
      .where(eq(issueDesigns.issueItemId, derivedIssueId))

    expect(
      (await request(member, `/api/v1/issues/${derivedIssueId}`)).status,
    ).toBe(200)
    await expectDenied(
      await request(outsider, `/api/v1/issues/${derivedIssueId}`),
    )
  })

  it('refuses an issue with no axis at all to a caller without cross-program authority', async () => {
    // No program, no design, no links — a data gap, not a row outside every
    // boundary, so it fails closed.
    await expectDenied(await request(member, `/api/v1/issues/${orphanIssueId}`))
    await expectDenied(
      await request(outsider, `/api/v1/issues/${orphanIssueId}`),
    )
  })

  it('leaves an issue with no axis reachable by cross-program authority, and repairable', async () => {
    // The repair path the fail-closed rule rests on: `programId` on
    // `issueUpdateSchema` is the only way to give an orphan an axis, and
    // without it this row would be visible to an administrator and still
    // unfixable through any route.
    expect(
      (await request(crossProgramAdmin, `/api/v1/issues/${orphanIssueId}`))
        .status,
    ).toBe(200)

    const repaired = await request(
      crossProgramAdmin,
      `/api/v1/issues/${orphanIssueId}`,
      'PUT',
      { programId },
    )
    expect(repaired.status).toBe(200)

    expect(
      (await request(member, `/api/v1/issues/${orphanIssueId}`)).status,
    ).toBe(200)
    await expectDenied(
      await request(outsider, `/api/v1/issues/${orphanIssueId}`),
    )
  })

  it('refuses to move an issue into a program the caller cannot reach', async () => {
    // Setting the program is a write into the destination: reaching the issue
    // where it sits says nothing about where it is being sent.
    await expectDenied(
      await request(member, `/api/v1/issues/${derivedIssueId}`, 'PUT', {
        programId: foreignProgramId,
      }),
    )
    await expectDenied(
      await request(member, `/api/v1/items/${derivedIssueId}`, 'PUT', {
        programId: foreignProgramId,
      }),
    )
  })
})
