// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Cascadia PLM LLC

/**
 * Items of one design on the branches of another — security-gate tests
 *
 * A branch holds the items of its own design, and a change order is released
 * by someone who may open every design it changes. Both have to hold however
 * the item gets named: in a batch, in the body of a rebase, by adopting a
 * workspace, or because a row from an earlier version is already there. These
 * tests pin, over the real routes with real sessions:
 *
 *  - an item named in a request body is gated like one named in the path, and
 *    nothing is written for one the caller may not open
 *  - an item goes on no branch of another design, whoever asks
 *  - a rebase and a pull take main's current version of the same item and
 *    nothing else, need the right to update the item, and wait for a checkout
 *    somebody else holds
 *  - a change order is submitted and released only by someone who reaches every
 *    design it changes, and never carries another design's item onto main
 *  - a workspace is adopted only into a change order its owner may open
 *
 * What must keep working is here too, marked by `keeps` titles: batch
 * checkout, change orders across two designs, rebase, pull and adoption.
 *
 * Refusals are asserted on what the database holds afterwards. The status is
 * only narrowed to where the rule fixes it.
 *
 * Run: npx vitest run cascadia-api/src/server/routes/foreign-items.permissions.test.ts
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
import { and, asc, eq, inArray } from 'drizzle-orm'
import { LIFECYCLE_IDS } from '@cascadia/commons/items/lifecycle-ids'
import branchItemsRoutes from './branch-items'
import changeOrdersRoutes from './change-orders'
import itemsRoutes from './items'
import workspacesRoutes from './workspaces'
import type { RoleName } from '@cascadia/commons/auth/permissions'
import type { BaseItem } from '@cascadia/commons/items/types/base'
import type { Part } from '@cascadia/commons/items/types/part'
import type { TestUser } from '@/__tests__/fixtures/users'
import type { ReleasePreview } from '@/services/ChangeOrderMergeService'
import { TestDatabase } from '@/__tests__/helpers/db'
import { insertTestUserWithRole } from '@/__tests__/fixtures/users'
import { seedStandardPartLifecycle } from '@/__tests__/fixtures/lifecycles'
import { ItemTypeRegistry } from '@/items/registry'
import { ItemService } from '@/items/services/ItemService'
import { ChangeOrderService } from '@/items/services/ChangeOrderService'
import { LifecycleService } from '@/services/LifecycleService'
import { BranchService } from '@/services/BranchService'
import { ChangeOrderMergeService } from '@/services/ChangeOrderMergeService'
import { CheckoutService } from '@/services/CheckoutService'
import { DesignService } from '@/services/DesignService'
import { ProgramService } from '@/services/ProgramService'
import { ApiKeyService } from '@/auth/ApiKeyService'
import { SessionManager } from '@/auth/session'
import { permissionService } from '@/auth/permission-service'
import { FOREIGN_BRANCH_ITEM } from '@/services/design-boundary'
import { AppError } from '@/errors'
import {
  authEvents,
  branchItems,
  branches,
  changeOrderAffectedItems,
  changeOrderDesigns,
  commits,
  itemRelationships,
  items,
  lifecycleInstances,
  parts,
} from '@/db/schema'
import { takeFirst } from '@/db/take-first'

import '@/items/registerItemTypes.server'

interface Scope {
  programId: string
  designId: string
  mainBranchId: string
}
interface PartRef {
  id: string
  masterId: string
  itemNumber: string
  name: string
}
interface Eco {
  id: string
  branchId: string
}

const REVIEW = 'InReview'
const APPROVED = 'Approved'

describe('items of another design', () => {
  const testDb = new TestDatabase()
  const app = new Hono()
    .route('/api/v1/items', itemsRoutes)
    .route('/api/v1/branch-items', branchItemsRoutes)
    .route('/api/v1/change-orders', changeOrdersRoutes)
    .route('/api/v1/workspaces', workspacesRoutes)

  // Power User is the ordinary engineering role: it may create, edit and
  // release, and reaches only the programs it is a member of. So a refusal
  // below is about the item or the design, never about a missing verb.
  /** Member of the home program only. */
  let engineer: TestUser
  /** Member of the home program only. */
  let colleague: TestUser
  /** May read the home program, and change nothing. */
  let viewer: TestUser
  /** Member of the other program only. */
  let outsider: TestUser
  /** Member of both programs. */
  let both: TestUser
  let admin: TestUser

  let home: Scope
  let other: Scope
  /** Released revision A on the main of the home design. */
  let homePart: PartRef
  /** Released revision A on the main of the other design. */
  let otherPart: PartRef

  const cookies = new Map<string, string>()
  let counter = 0

  beforeAll(async () => {
    await testDb.setup()
    await seedStandardPartLifecycle(testDb.db)
    await ItemTypeRegistry.reload()
  })

  afterAll(async () => {
    await testDb.teardown()
  })

  beforeEach(async () => {
    await testDb.beginTransaction()
    permissionService.clearCache()
    cookies.clear()

    const user = async (role: RoleName) =>
      (await insertTestUserWithRole(testDb.db, role)).user
    engineer = await user('Power User')
    colleague = await user('Power User')
    viewer = await user('View Only')
    outsider = await user('Power User')
    both = await user('Power User')
    admin = await user('Administrator')
    for (const u of [engineer, colleague, viewer, outsider, both, admin]) {
      const { sessionToken } = await SessionManager.createSession(u.id)
      cookies.set(u.id, `session=${sessionToken}`)
    }

    home = await makeScope('Home', engineer)
    other = await makeScope('Other', outsider)
    await ProgramService.addMember(
      home.programId,
      colleague.id,
      'engineer',
      engineer.id,
    )
    await ProgramService.addMember(
      home.programId,
      viewer.id,
      'viewer',
      engineer.id,
    )
    await ProgramService.addMember(home.programId, both.id, 'lead', engineer.id)
    await ProgramService.addMember(
      other.programId,
      both.id,
      'lead',
      outsider.id,
    )

    homePart = await releasedPart(home, 'Home bracket', engineer)
    otherPart = await releasedPart(other, 'Other bracket', outsider)
  })

  afterEach(async () => {
    await testDb.rollback()
  })

  // --------------------------------------------------------------------------
  // Fixtures
  // --------------------------------------------------------------------------

  const unique = () =>
    `${Date.now()}-${counter++}-${Math.random().toString(36).slice(2, 6).toUpperCase()}`

  async function makeScope(name: string, creator: TestUser): Promise<Scope> {
    const program = await ProgramService.create(
      { name: `${name} program`, code: `FI-${unique()}` },
      creator.id,
    )
    const designId = await makeDesign(program.id, name, creator)
    return {
      programId: program.id,
      designId,
      mainBranchId: (await BranchService.getMainBranch(designId))!.id,
    }
  }

  async function makeDesign(programId: string, name: string, by: TestUser) {
    const design = await DesignService.create(
      {
        programId,
        name: `${name} design`,
        code: `FID-${unique()}`,
        designType: 'Engineering',
        // Named, because other suites commit a default of their own while they
        // run, and releasing over HTTP depends on the states being these.
        workflowPolicies: { ECO: LIFECYCLE_IDS.changeOrder },
      },
      by.id,
    )
    return design.id
  }

  async function makePart(
    scope: Scope,
    name: string,
    by: TestUser,
    options?: { bypassBranchProtection?: boolean; importAsReleased?: boolean },
  ): Promise<PartRef> {
    const itemNumber = `PN-FI-${unique()}`
    const part = await ItemService.create<Part>(
      'Part',
      {
        itemType: 'Part',
        designId: scope.designId,
        itemNumber,
        revision: 'A',
        name,
        partType: 'Manufacture',
        description: `${name} description`,
      },
      by.id,
      options,
    )
    return { id: part.id!, masterId: part.masterId!, itemNumber, name }
  }

  const releasedPart = (scope: Scope, name: string, by: TestUser) =>
    makePart(scope, name, by, {
      bypassBranchProtection: true,
      importAsReleased: true,
    })

  /** A part of the design that has never been released. */
  const draftPart = (scope: Scope, name: string, by: TestUser) =>
    makePart(scope, name, by, { bypassBranchProtection: true })

  async function changeOrder(
    scopes: Array<Scope>,
    by: TestUser,
  ): Promise<string> {
    const created = await ChangeOrderService.create(
      { revision: 'A', changeType: 'ECO', name: `ECO ${unique()}` },
      scopes.map((scope) => scope.designId),
      by.id,
    )
    return created.id!
  }

  /** The branch a change order has on a design it links. */
  async function branchOf(ecoId: string, scope: Scope): Promise<string> {
    const link = takeFirst(
      await testDb.db
        .select({ branchId: changeOrderDesigns.branchId })
        .from(changeOrderDesigns)
        .where(
          and(
            eq(changeOrderDesigns.changeOrderId, ecoId),
            eq(changeOrderDesigns.designId, scope.designId),
          ),
        ),
    )
    return link.branchId!
  }

  async function eco(scope: Scope, by: TestUser): Promise<Eco> {
    const id = await changeOrder([scope], by)
    return { id, branchId: await branchOf(id, scope) }
  }

  function as(user: TestUser) {
    const send = (method: string) => (path: string, body?: unknown) =>
      app.request(`/api/v1${path}`, {
        method,
        headers: {
          'Content-Type': 'application/json',
          Cookie: cookies.get(user.id)!,
        },
        body: body === undefined ? undefined : JSON.stringify(body),
      })
    return {
      get: send('GET'),
      post: send('POST'),
      put: send('PUT'),
      delete: send('DELETE'),
    }
  }

  const transition = (user: TestUser, ecoId: string, toStateId: string) =>
    as(user).post(`/change-orders/${ecoId}/workflow/transition`, { toStateId })

  const workflowState = async (ecoId: string) =>
    takeFirst(
      await testDb.db
        .select({ state: lifecycleInstances.currentState })
        .from(lifecycleInstances)
        .where(eq(lifecycleInstances.itemId, ecoId)),
    ).state

  async function itemRow(id: string) {
    const row = takeFirst(
      await testDb.db.select().from(items).where(eq(items.id, id)),
    )
    const part = takeFirst(
      await testDb.db.select().from(parts).where(eq(parts.itemId, id)),
    )
    return { ...row, description: part.description }
  }

  async function branchRow(branchId: string, masterId: string) {
    return testDb.db
      .select()
      .from(branchItems)
      .where(
        and(
          eq(branchItems.branchId, branchId),
          eq(branchItems.itemMasterId, masterId),
        ),
      )
      .then((rows) => rows.at(0))
  }

  /**
   * Everything the database says about an item: its versions with their
   * type-specific rows, every branch that tracks it, every change order that
   * lists it. Equal before and after means nothing was written for it.
   */
  async function footprint(masterId: string) {
    const versions = await testDb.db
      .select()
      .from(items)
      .where(eq(items.masterId, masterId))
      .orderBy(asc(items.id))
    const ids = versions.map((version) => version.id)
    return {
      versions,
      parts: await testDb.db
        .select()
        .from(parts)
        .where(inArray(parts.itemId, ids))
        .orderBy(asc(parts.itemId)),
      tracking: await testDb.db
        .select()
        .from(branchItems)
        .where(eq(branchItems.itemMasterId, masterId))
        .orderBy(asc(branchItems.id)),
      scope: await testDb.db
        .select()
        .from(changeOrderAffectedItems)
        .where(eq(changeOrderAffectedItems.affectedItemMasterId, masterId))
        .orderBy(asc(changeOrderAffectedItems.id)),
    }
  }

  /** What a design consists of: its branches, its history and its links. */
  async function designFootprint(designId: string) {
    const own = await testDb.db
      .select()
      .from(branches)
      .where(eq(branches.designId, designId))
      .orderBy(asc(branches.id))
    return {
      branches: own,
      commits: await testDb.db
        .select({ id: commits.id, branchId: commits.branchId })
        .from(commits)
        .where(
          inArray(
            commits.branchId,
            own.map((branch) => branch.id),
          ),
        )
        .orderBy(asc(commits.id)),
      links: await testDb.db
        .select()
        .from(changeOrderDesigns)
        .where(eq(changeOrderDesigns.designId, designId))
        .orderBy(asc(changeOrderDesigns.id)),
    }
  }

  /** A refusal is the caller's to read: a 4xx, whichever the rule leaves open. */
  function expectRefused(response: Response) {
    expect.soft(response.status).toBeGreaterThanOrEqual(400)
    expect.soft(response.status).toBeLessThan(500)
  }

  /** Nothing the answer says identifies the item or repeats its content. */
  function expectNothingOf(part: PartRef, body: string) {
    expect(body).not.toContain(part.itemNumber)
    expect(body).not.toContain(part.name)
  }

  /** Check an item out to a branch over HTTP, as the item page does. */
  async function checkout(user: TestUser, part: PartRef, branchId: string) {
    const response = await as(user).post(`/items/${part.id}/checkout`, {
      branchId,
    })
    expect(response.status).toBe(201)
    return (await branchRow(branchId, part.masterId))!
  }

  /**
   * Main moves on: another change order renames the part and releases it.
   * Returns main's new row.
   */
  async function releaseNextRevision(
    scope: Scope,
    part: PartRef,
    name: string,
    by: TestUser,
  ) {
    const next = await eco(scope, by)
    const current = await mainRow(scope, part)
    const { currentItemId } = await checkout(
      by,
      { ...part, id: current.id },
      next.branchId,
    )
    await CheckoutService.saveChanges(
      {
        branchId: next.branchId,
        itemId: currentItemId!,
        changes: { name },
        commitMessage: 'rename',
      },
      by.id,
    )
    await ChangeOrderMergeService.merge(next.id, by.id)
    const released = await mainRow(scope, part)
    // The setup is sound: main serves a new version, with the new name.
    expect(released.id).not.toBe(current.id)
    expect(released.name).toBe(name)
    return released
  }

  /** The version of the part the main branch of its design tracks. */
  async function mainRow(scope: Scope, part: PartRef) {
    const row = await branchRow(scope.mainBranchId, part.masterId)
    return itemRow(row!.currentItemId!)
  }

  /**
   * The state a version of the application without these rules could leave
   * behind: a row on a change order's branch that tracks another design's
   * item, listed in the change order's scope like any other change. `modified`
   * and `deleted` are about a released part of that design; `added` is a new
   * part for it. Returns the row and the master it is about. A workspace has
   * no scope to list the item in, so for one there is the row alone.
   */
  async function plantForeignRow(
    target: { id: string | null; branchId: string },
    changeType: 'added' | 'modified' | 'deleted',
  ) {
    const added = changeType === 'added'
    const masterId = added ? randomUUID() : homePart.masterId
    let currentItemId = homePart.id
    if (changeType !== 'deleted') {
      const copy = takeFirst(
        await testDb.db
          .insert(items)
          .values({
            masterId,
            designId: home.designId,
            itemNumber: added ? `PN-FI-${unique()}` : homePart.itemNumber,
            itemType: 'Part',
            revision: `-${target.branchId.substring(0, 8)}`,
            name: 'Changed from another design',
            state: await LifecycleService.getInitialStateId('Part'),
            isCurrent: added,
            createdBy: outsider.id,
            modifiedBy: outsider.id,
          })
          .returning(),
      )
      await testDb.db
        .insert(parts)
        .values({ itemId: copy.id, partType: 'Manufacture' })
      currentItemId = copy.id
    }
    const row = takeFirst(
      await testDb.db
        .insert(branchItems)
        .values({
          branchId: target.branchId,
          itemMasterId: masterId,
          currentItemId,
          baseItemId: added ? null : homePart.id,
          changeType,
        })
        .returning(),
    )
    if (target.id === null) return { row, masterId }
    await testDb.db.insert(changeOrderAffectedItems).values({
      changeOrderId: target.id,
      affectedItemId: added ? currentItemId : homePart.id,
      affectedItemMasterId: masterId,
      changeAction: {
        added: 'release',
        modified: 'revise',
        deleted: 'obsolete',
      }[changeType],
      createdBy: outsider.id,
    })
    return { row, masterId }
  }

  // ==========================================================================
  // Items named in the body of a batch
  // ==========================================================================

  describe('batch checkout', () => {
    it('writes nothing for an item the caller may not open', async () => {
      const target = await eco(other, outsider)
      const before = await footprint(homePart.masterId)

      const response = await as(outsider).post('/items/batch-checkout', {
        itemIds: [homePart.id],
        branchId: target.branchId,
      })

      expect.soft([400, 403]).toContain(response.status)
      expectNothingOf(homePart, await response.text())
      expect(await footprint(homePart.masterId)).toEqual(before)
    })

    it('writes nothing for such an item when the batch also names one the caller may open', async () => {
      const target = await eco(other, outsider)
      const before = await footprint(homePart.masterId)

      const response = await as(outsider).post('/items/batch-checkout', {
        itemIds: [otherPart.id, homePart.id],
        branchId: target.branchId,
      })

      // Either convention the batch routes already use: the item is reported
      // on its own and the rest goes through, or the whole batch is refused.
      expect.soft([207, 403]).toContain(response.status)
      expectNothingOf(homePart, await response.text())
      expect(await footprint(homePart.masterId)).toEqual(before)
      const own = await branchRow(target.branchId, otherPart.masterId)
      expect(own?.checkedOutBy ?? null).toBe(
        response.status === 207 ? outsider.id : null,
      )
    })

    it('puts no item on a branch of another design, whatever the caller may open', async () => {
      const target = await eco(other, both)
      const before = await footprint(homePart.masterId)

      const response = await as(both).post('/items/batch-checkout', {
        itemIds: [homePart.id],
        branchId: target.branchId,
      })

      expect.soft(response.status).toBe(400)
      expect(await footprint(homePart.masterId)).toEqual(before)
    })

    it('keeps checking out the items of the branch’s own design', async () => {
      const second = await releasedPart(home, 'Home cover', engineer)
      const draft = await draftPart(home, 'Home draft', engineer)
      const target = await eco(home, engineer)

      const response = await as(engineer).post('/items/batch-checkout', {
        itemIds: [homePart.id, second.id, draft.id],
        branchId: target.branchId,
      })

      expect(response.status).toBe(201)
      const { data } = (await response.json()) as {
        data: {
          checkedOut: Array<{ itemId: string; currentItemId: string | null }>
        }
      }
      for (const part of [homePart, second, draft]) {
        const row = await branchRow(target.branchId, part.masterId)
        expect(row?.checkedOutBy).toBe(engineer.id)
        // The answer names the row the next save has to go to
        const named = data.checkedOut.find((entry) => entry.itemId === part.id)
        expect(named?.currentItemId).toBe(row?.currentItemId)
      }
      // A released part is edited on a copy; main keeps its own row.
      const row = await branchRow(target.branchId, homePart.masterId)
      expect(row?.currentItemId).not.toBe(homePart.id)
      expect((await mainRow(home, homePart)).id).toBe(homePart.id)
    })
  })

  describe('batch check-in', () => {
    it('writes nothing for an item the caller may not open', async () => {
      const target = await eco(other, outsider)
      const planted = await plantForeignRow(target, 'modified')
      await testDb.db
        .update(branchItems)
        .set({ checkedOutBy: outsider.id, checkedOutAt: new Date() })
        .where(eq(branchItems.id, planted.row.id))
      const before = await footprint(homePart.masterId)

      const response = await as(outsider).post('/items/batch-checkin', {
        itemIds: [homePart.id],
        branchId: target.branchId,
      })

      expect.soft([400, 403]).toContain(response.status)
      expectNothingOf(homePart, await response.text())
      expect(await footprint(homePart.masterId)).toEqual(before)
    })

    it('keeps checking in the items of the branch’s own design', async () => {
      const target = await eco(home, engineer)
      await checkout(engineer, homePart, target.branchId)

      const response = await as(engineer).post('/items/batch-checkin', {
        itemIds: [homePart.id],
        branchId: target.branchId,
      })

      expect(response.status).toBe(200)
      const row = await branchRow(target.branchId, homePart.masterId)
      expect(row?.checkedOutBy).toBeNull()
      expect(row?.changeType).toBe('modified')
    })
  })

  // ==========================================================================
  // The other routes that put an item on a branch
  // ==========================================================================

  describe('single checkout', () => {
    it('puts no item on a branch of another design, whatever the caller may open', async () => {
      const target = await eco(other, both)
      const before = await footprint(homePart.masterId)

      const response = await as(both).post(`/items/${homePart.id}/checkout`, {
        branchId: target.branchId,
      })

      expect.soft(response.status).toBe(400)
      expect(await footprint(homePart.masterId)).toEqual(before)
    })
  })

  describe('a change order’s own routes', () => {
    it.each<[string, () => unknown]>([
      [
        'affected-items',
        () => ({ affectedItemId: homePart.id, changeAction: 'revise' }),
      ],
      [
        'affected-items (batch)',
        () => ({
          items: [{ affectedItemId: homePart.id, changeAction: 'revise' }],
        }),
      ],
      ['checkout', () => ({ itemId: homePart.id })],
    ])(
      '%s writes nothing for an item the caller may not open',
      async (route, body) => {
        const target = await eco(other, outsider)
        const before = await footprint(homePart.masterId)
        const designBefore = await designFootprint(home.designId)

        const response = await as(outsider).post(
          `/change-orders/${target.id}/${route.split(' ')[0]}`,
          body(),
        )

        expect.soft(response.status).toBe(403)
        expectNothingOf(homePart, await response.text())
        expect(await footprint(homePart.masterId)).toEqual(before)
        expect(await designFootprint(home.designId)).toEqual(designBefore)
      },
    )

    it('designs links no design the caller may not open', async () => {
      const target = await eco(other, outsider)
      const designBefore = await designFootprint(home.designId)

      const response = await as(outsider).post(
        `/change-orders/${target.id}/designs`,
        { designId: home.designId },
      )

      expect.soft(response.status).toBe(403)
      expect(await designFootprint(home.designId)).toEqual(designBefore)
    })

    it('keeps bringing a second design in with its item, for someone who may open both', async () => {
      const target = await eco(home, both)

      const response = await as(both).post(
        `/change-orders/${target.id}/checkout`,
        { itemId: otherPart.id },
      )

      expect(response.status).toBe(201)
      // On the change order's branch of the item's own design.
      const row = await branchRow(
        await branchOf(target.id, other),
        otherPart.masterId,
      )
      expect(row?.checkedOutBy).toBe(both.id)
      expect(await branchRow(target.branchId, otherPart.masterId)).toBe(
        undefined,
      )
    })
  })

  // ==========================================================================
  // End to end: what another program may do to a released part
  // ==========================================================================

  it('a released part is changed by nobody outside its program, through checkout, edit and release', async () => {
    const before = await footprint(homePart.masterId)
    const designBefore = await designFootprint(home.designId)

    // Every step is taken whatever the one before answered: the rule is about
    // where the sequence ends, not about which step stops it.
    const target = await eco(other, outsider)
    const ownPart = await releasedPart(other, 'Other plate', outsider)
    await as(outsider).post('/items/batch-checkout', {
      itemIds: [homePart.id],
      branchId: target.branchId,
    })
    const row = await branchRow(target.branchId, homePart.masterId)
    if (row) {
      await as(outsider).put(
        `/items/${row.currentItemId}?branchId=${target.branchId}`,
        { name: 'Changed by another program' },
      )
      await as(outsider).post(`/branch-items/${row.id}/pull-from-main`, {
        mainItemId: ownPart.id,
      })
      await as(outsider).post('/items/batch-checkin', {
        itemIds: [homePart.id],
        branchId: target.branchId,
      })
    }
    // Something of its own, so the change order has work to release.
    await checkout(outsider, otherPart, target.branchId)
    await transition(outsider, target.id, REVIEW)
    const release = await transition(outsider, target.id, APPROVED)

    // What the home program is served, first: that is the harm.
    const served = (await footprint(homePart.masterId)).versions
      .filter((version) => version.isCurrent)
      .map(({ id, name, revision }) => ({ id, name, revision }))
    expect
      .soft(served)
      .toEqual([{ id: homePart.id, name: 'Home bracket', revision: 'A' }])
    // The sequence did reach a release, and the change order's own work went.
    expect.soft(release.status).toBe(200)
    expect.soft((await mainRow(other, otherPart)).revision).toBe('B')
    expect.soft(await footprint(homePart.masterId)).toEqual(before)
    expect(await designFootprint(home.designId)).toEqual(designBefore)
  })

  // ==========================================================================
  // Rebase and pull
  // ==========================================================================

  describe.each<
    [string, (id: string, resolutions?: Record<string, unknown>) => unknown]
  >([
    ['rebase', (id, resolutions) => ({ newBaseItemId: id, resolutions })],
    ['pull-from-main', (id) => ({ mainItemId: id })],
  ])('%s', (route, body) => {
    let target: Eco
    let rowId: string
    let copyId: string

    /** The change order holds an edited working copy, checked in. */
    beforeEach(async () => {
      target = await eco(home, engineer)
      const row = await checkout(engineer, homePart, target.branchId)
      rowId = row.id
      copyId = row.currentItemId!
      await CheckoutService.saveChanges(
        {
          branchId: target.branchId,
          itemId: copyId,
          changes: { name: 'Renamed on the branch' },
          commitMessage: 'edit',
        },
        engineer.id,
      )
      await CheckoutService.checkin(
        homePart.masterId,
        target.branchId,
        engineer.id,
      )
    })

    const post = (
      user: TestUser,
      mainItemId: string,
      resolutions?: Record<string, unknown>,
    ) =>
      as(user).post(
        `/branch-items/${rowId}/${route}`,
        body(mainItemId, resolutions),
      )

    const branchContent = async () => ({
      row: await branchRow(target.branchId, homePart.masterId),
      copy: await itemRow(copyId),
    })

    /**
     * Refused with and without answers to the conflicts, nothing of the named
     * item in either answer, and the branch as it was.
     */
    async function expectOtherItemRefused(part: PartRef) {
      const before = await branchContent()
      for (const resolutions of [undefined, {}]) {
        const response = await post(engineer, part.id, resolutions)
        const text = await response.text()
        expectRefused(response)
        expect.soft(text).not.toContain(part.itemNumber)
        expect.soft(text).not.toContain(part.name)
        expect.soft(await branchContent()).toEqual(before)
      }
    }

    it('refuses another program’s item, and says nothing of what it holds', async () => {
      await expectOtherItemRefused(otherPart)
    })

    it('refuses another item of the same design', async () => {
      await expectOtherItemRefused(
        await releasedPart(home, 'Home cover', engineer),
      )
    })

    it('refuses the working copy another change order holds of the item', async () => {
      const second = await eco(home, colleague)
      const theirs = await checkout(colleague, homePart, second.branchId)
      await CheckoutService.saveChanges(
        {
          branchId: second.branchId,
          itemId: theirs.currentItemId!,
          changes: { name: 'Not released yet' },
          commitMessage: 'edit',
        },
        colleague.id,
      )
      await expectOtherItemRefused({
        ...homePart,
        id: theirs.currentItemId!,
        name: 'Not released yet',
      })
    })

    it('answers a version main has moved past with a conflict, and writes nothing', async () => {
      const stale = await releaseNextRevision(
        home,
        homePart,
        'Second release',
        colleague,
      )
      await releaseNextRevision(home, homePart, 'Third release', colleague)
      const before = await branchContent()

      for (const resolutions of [undefined, { name: 'Resolved' }]) {
        const response = await post(engineer, stale.id, resolutions)
        expect.soft(response.status).toBe(409)
        // Not the conflict that offers fields to choose between: what it would
        // offer is a version nobody should build on any more.
        const payload = (await response.json()) as {
          data?: { fieldConflicts?: unknown }
        }
        expect.soft(payload.data?.fieldConflicts).toBeUndefined()
        expect.soft(await branchContent()).toEqual(before)
      }
    })

    it('needs the right to update the item', async () => {
      const current = await releaseNextRevision(
        home,
        homePart,
        'Second release',
        colleague,
      )
      const before = await branchContent()

      const response = await post(viewer, current.id, { name: 'Resolved' })

      expect.soft(response.status).toBe(403)
      expect(await branchContent()).toEqual(before)
    })

    it('waits for a checkout another user holds', async () => {
      const current = await releaseNextRevision(
        home,
        homePart,
        'Second release',
        colleague,
      )
      await checkout(engineer, homePart, target.branchId)
      const before = await branchContent()
      expect(before.row?.checkedOutBy).toBe(engineer.id)

      const response = await post(colleague, current.id, { name: 'Resolved' })

      expect.soft([409, 423]).toContain(response.status)
      expect(await branchContent()).toEqual(before)
    })

    it.each([
      ['the user who holds the checkout', true],
      ['a member when nobody holds the checkout', false],
    ])('keeps taking main’s current version for %s', async (_who, held) => {
      const current = await releaseNextRevision(
        home,
        homePart,
        'Second release',
        colleague,
      )
      if (held) await checkout(engineer, homePart, target.branchId)

      const response = await post(engineer, current.id, { name: 'Resolved' })

      expect(response.status).toBe(200)
      const { row, copy } = await branchContent()
      expect(row?.baseItemId).toBe(current.id)
      expect(row?.currentItemId).toBe(copyId)
      expect(copy.name).toBe(route === 'rebase' ? 'Resolved' : 'Second release')
      // Still a working copy of this branch, and main as it was.
      expect(copy.isCurrent).toBe(false)
      expect((await mainRow(home, homePart)).id).toBe(current.id)
    })
  })

  describe('resolving a change order’s conflicts', () => {
    async function contested() {
      const target = await eco(home, engineer)
      const { currentItemId } = await checkout(
        engineer,
        homePart,
        target.branchId,
      )
      await CheckoutService.saveChanges(
        {
          branchId: target.branchId,
          itemId: currentItemId!,
          changes: { name: 'Renamed on the branch' },
          commitMessage: 'edit',
        },
        engineer.id,
      )
      const current = await releaseNextRevision(
        home,
        homePart,
        'Second release',
        colleague,
      )
      return { target, copyId: currentItemId!, current }
    }

    const resolve = (user: TestUser, ecoId: string) =>
      as(user).post(`/change-orders/${ecoId}/resolve-conflicts`, {
        resolutions: [{ itemId: homePart.masterId, resolution: 'keep_theirs' }],
      })

    it('waits for a checkout another user holds', async () => {
      const { target, copyId } = await contested()
      const before = {
        row: await branchRow(target.branchId, homePart.masterId),
        copy: await itemRow(copyId),
      }
      expect(before.row?.checkedOutBy).toBe(engineer.id)

      await resolve(colleague, target.id)

      expect({
        row: await branchRow(target.branchId, homePart.masterId),
        copy: await itemRow(copyId),
      }).toEqual(before)
    })

    it('keeps applying the choice of the user who holds the checkout', async () => {
      const { target, copyId, current } = await contested()

      const response = await resolve(engineer, target.id)

      expect(response.status).toBe(200)
      const row = await branchRow(target.branchId, homePart.masterId)
      expect(row?.baseItemId).toBe(current.id)
      expect((await itemRow(copyId)).name).toBe('Second release')
    })
  })

  // ==========================================================================
  // The release gate
  // ==========================================================================

  describe('release', () => {
    /** An outsider's change order with a releasable change of its own. */
    async function ownWork(): Promise<Eco> {
      const target = await eco(other, outsider)
      await checkout(outsider, otherPart, target.branchId)
      await CheckoutService.checkin(
        otherPart.masterId,
        target.branchId,
        outsider.id,
      )
      return target
    }

    /** Listed in the scope of a change order that does not link its design. */
    const listAffected = (target: Eco, part: PartRef) =>
      testDb.db.insert(changeOrderAffectedItems).values({
        changeOrderId: target.id,
        affectedItemId: part.id,
        affectedItemMasterId: part.masterId,
        changeAction: 'release',
        createdBy: outsider.id,
      })

    it.each([
      ['submitted', 'Draft', REVIEW],
      ['released', REVIEW, APPROVED],
    ])(
      'a change order whose branch holds an item of a design the caller may not open is not %s',
      async (_step, from, to) => {
        const target = await ownWork()
        if (from === REVIEW) {
          expect((await transition(outsider, target.id, REVIEW)).status).toBe(
            200,
          )
        }
        await plantForeignRow(target, 'modified')
        const before = await footprint(homePart.masterId)

        const response = await transition(outsider, target.id, to)

        expect.soft(response.status).toBe(403)
        expect.soft(await workflowState(target.id)).toBe(from)
        expect(await footprint(homePart.masterId)).toEqual(before)
      },
    )

    it.each([
      ['submitted', 'Draft', REVIEW],
      ['released', REVIEW, APPROVED],
    ])(
      'a change order that lists an item of a design the caller may not open is not %s',
      async (_step, from, to) => {
        const draft = await draftPart(home, 'Home draft', engineer)
        const target = await ownWork()
        if (from === REVIEW) {
          expect((await transition(outsider, target.id, REVIEW)).status).toBe(
            200,
          )
        }
        await listAffected(target, draft)
        const before = await footprint(draft.masterId)

        const response = await transition(outsider, target.id, to)

        expect.soft(response.status).toBe(403)
        expect.soft(await workflowState(target.id)).toBe(from)
        expect(await footprint(draft.masterId)).toEqual(before)
      },
    )

    it.each(['modified', 'added', 'deleted'] as const)(
      'nobody releases a branch that holds another design’s item (%s)',
      async (changeType) => {
        const target = await ownWork()
        expect((await transition(outsider, target.id, REVIEW)).status).toBe(200)
        const { masterId } = await plantForeignRow(target, changeType)
        const before = await footprint(masterId)

        // Administrator reaches every design, so the reach of the caller is
        // not what refuses this.
        const response = await transition(admin, target.id, APPROVED)

        expectRefused(response)
        expect.soft(await workflowState(target.id)).toBe(REVIEW)
        expect.soft(await footprint(masterId)).toEqual(before)
        // All or nothing: the change order's own work did not go either.
        expect((await mainRow(other, otherPart)).id).toBe(otherPart.id)
      },
    )

    it.each<[string, (target: Eco) => Promise<string>]>([
      [
        'whose base alone is another design’s',
        async (target) => {
          await testDb.db.insert(branchItems).values({
            branchId: target.branchId,
            itemMasterId: homePart.masterId,
            currentItemId: null,
            baseItemId: homePart.id,
            changeType: 'deleted',
          })
          await testDb.db.insert(changeOrderAffectedItems).values({
            changeOrderId: target.id,
            affectedItemId: homePart.id,
            affectedItemMasterId: homePart.masterId,
            changeAction: 'obsolete',
            createdBy: outsider.id,
          })
          return homePart.masterId
        },
      ],
      [
        'about an item of no design',
        async (target) => {
          const { row, masterId } = await plantForeignRow(target, 'added')
          await testDb.db
            .update(items)
            .set({ designId: null })
            .where(eq(items.id, row.currentItemId!))
          return masterId
        },
      ],
    ])('nor a branch with a row %s', async (_what, plant) => {
      const target = await ownWork()
      expect((await transition(outsider, target.id, REVIEW)).status).toBe(200)
      const masterId = await plant(target)
      const before = await footprint(masterId)

      const response = await transition(admin, target.id, APPROVED)

      expectRefused(response)
      expect.soft(await workflowState(target.id)).toBe(REVIEW)
      expect.soft(await footprint(masterId)).toEqual(before)
      expect((await mainRow(other, otherPart)).id).toBe(otherPart.id)
    })

    it('the merge itself refuses such a branch, for a caller that skips the workflow', async () => {
      const target = await ownWork()
      await plantForeignRow(target, 'modified')
      const before = await footprint(homePart.masterId)

      const outcome = await ChangeOrderMergeService.mergeBranchToMain(
        target.branchId,
        target.id,
        admin.id,
      ).then(
        () => 'merged',
        (error: unknown) => error,
      )

      expect.soft(outcome).toBeInstanceOf(AppError)
      expect(await footprint(homePart.masterId)).toEqual(before)
    })

    it('the release preview reports such a branch', async () => {
      const target = await ownWork()
      expect((await transition(outsider, target.id, REVIEW)).status).toBe(200)
      const preview = async () => {
        const response = await as(admin).get(
          `/change-orders/${target.id}/release`,
        )
        expect(response.status).toBe(200)
        const { data } = (await response.json()) as {
          data: Pick<
            ReleasePreview,
            'canRelease' | 'validationIssues' | 'allConflicts'
          >
        }
        return {
          canRelease: data.canRelease,
          problems: [...data.validationIssues, ...data.allConflicts].length,
        }
      }
      // The setup is sound: without the planted row it is releasable.
      expect(await preview()).toEqual({ canRelease: true, problems: 0 })

      await plantForeignRow(target, 'modified')

      const after = await preview()
      expect.soft(after.canRelease).toBe(false)
      expect(after.problems).toBeGreaterThan(0)
    })

    it('keeps releasing a change order across two designs, for someone who may open both', async () => {
      const id = await changeOrder([home, other], both)
      for (const [scope, part] of [
        [home, homePart],
        [other, otherPart],
      ] as const) {
        const branchId = await branchOf(id, scope)
        const { currentItemId } = await checkout(both, part, branchId)
        const saved = await as(both).put(
          `/items/${currentItemId}?branchId=${branchId}`,
          { name: `${part.name}, revised` },
        )
        expect(saved.status).toBe(200)
        await CheckoutService.checkin(part.masterId, branchId, both.id)
      }

      expect((await transition(both, id, REVIEW)).status).toBe(200)
      expect((await transition(both, id, APPROVED)).status).toBe(200)

      for (const [scope, part] of [
        [home, homePart],
        [other, otherPart],
      ] as const) {
        const main = await mainRow(scope, part)
        expect(main.name).toBe(`${part.name}, revised`)
        expect(main.revision).toBe('B')
        expect(main.isCurrent).toBe(true)
        expect(main.designId).toBe(scope.designId)
      }
    })

    it('keeps refusing a change order across two designs to someone who may open one', async () => {
      const id = await changeOrder([home, other], both)
      await checkout(both, homePart, await branchOf(id, home))

      expect((await transition(engineer, id, REVIEW)).status).toBe(403)
      expect(await workflowState(id)).toBe('Draft')
    })
  })

  // ==========================================================================
  // Workspace adoption
  // ==========================================================================

  describe.each(['merge-to-change-order', 'merge-to-eco'])('%s', (route) => {
    let workspaceId: string
    let draft: PartRef

    /** The outsider's workspace, with a part drafted on it. */
    beforeEach(async () => {
      const workspace = await BranchService.createWorkspaceBranch(
        other.designId,
        outsider.id,
        `ws-${unique()}`,
      )
      workspaceId = workspace.id
      const itemNumber = `PN-FI-${unique()}`
      const { item } = await ItemService.createOnBranch(
        'Part',
        {
          itemType: 'Part',
          designId: other.designId,
          itemNumber,
          revision: 'A',
          name: 'Drafted on the workspace',
          partType: 'Manufacture',
        } as Part,
        workspaceId,
        'draft',
        outsider.id,
      )
      draft = {
        id: item.id!,
        masterId: item.masterId!,
        itemNumber,
        name: 'Drafted on the workspace',
      }
    })

    const adopt = (ecoId: string, deleteWorkspace = false) =>
      as(outsider).post(`/workspaces/${workspaceId}/${route}`, {
        ecoId,
        deleteWorkspace,
      })

    it('leaves a change order the caller may not open alone', async () => {
      const target = await eco(home, engineer)
      const changeOrderContent = async () => ({
        item: await testDb.db
          .select()
          .from(items)
          .where(eq(items.id, target.id)),
        links: await testDb.db
          .select()
          .from(changeOrderDesigns)
          .where(eq(changeOrderDesigns.changeOrderId, target.id)),
        scope: await testDb.db
          .select()
          .from(changeOrderAffectedItems)
          .where(eq(changeOrderAffectedItems.changeOrderId, target.id)),
        branches: await testDb.db
          .select()
          .from(branches)
          .where(eq(branches.changeOrderItemId, target.id)),
      })
      const before = await changeOrderContent()
      const draftBefore = await footprint(draft.masterId)

      const response = await adopt(target.id, true)

      expect.soft(response.status).toBe(403)
      expect(await changeOrderContent()).toEqual(before)
      expect(await footprint(draft.masterId)).toEqual(draftBefore)
      expect((await BranchService.getById(workspaceId))?.isArchived).toBe(false)
    })

    it('refuses such a change order before looking at the workspace’s content', async () => {
      const target = await eco(home, engineer)
      await testDb.db
        .delete(branchItems)
        .where(eq(branchItems.branchId, workspaceId))

      // An empty workspace is a 400 for a change order the caller may open, so
      // a 403 here says which question was asked first.
      expect((await adopt(target.id)).status).toBe(403)
    })

    it('keeps adopting into the caller’s own change order, through to release', async () => {
      const target = await eco(other, outsider)

      const response = await adopt(target.id, true)

      expect(response.status).toBe(200)
      const row = await branchRow(target.branchId, draft.masterId)
      expect(row?.changeType).toBe('added')
      expect((await BranchService.getById(workspaceId))?.isArchived).toBe(true)

      expect((await transition(outsider, target.id, REVIEW)).status).toBe(200)
      expect((await transition(outsider, target.id, APPROVED)).status).toBe(200)
      const main = await mainRow(other, draft)
      expect(main.name).toBe('Drafted on the workspace')
      expect(main.isCurrent).toBe(true)
    })
  })

  // ==========================================================================
  // The role permission a checkout asks for
  // ==========================================================================

  describe('a checkout, for someone whose role may not update the item', () => {
    it.each([
      ['checkout', 'post', '/checkout'],
      ['checkin', 'post', '/checkin'],
      ['cancel-checkout', 'post', '/cancel-checkout'],
      ['DELETE checkout', 'delete', '/checkout'],
    ] as const)('refuses %s and writes nothing', async (_l, method, path) => {
      const target = await eco(home, engineer)
      const before = await footprint(homePart.masterId)

      const url = `/items/${homePart.id}${path}`
      const response =
        method === 'post'
          ? await as(viewer).post(url, { branchId: target.branchId })
          : await as(viewer).delete(`${url}?branchId=${target.branchId}`)

      expect.soft(response.status).toBe(403)
      expect(await footprint(homePart.masterId)).toEqual(before)
    })

    it.each(['batch-checkout', 'batch-checkin'])(
      'reports each item of a %s as denied, and writes nothing',
      async (route) => {
        const target = await eco(home, engineer)
        const second = await releasedPart(home, 'Home cover', engineer)
        const draft = await draftPart(home, 'Home draft', engineer)
        const denied = [homePart, second, draft]
        const everything = () =>
          Promise.all(denied.map((part) => footprint(part.masterId)))
        const before = await everything()

        const response = await as(viewer).post(`/items/${route}`, {
          itemIds: denied.map((part) => part.id),
          branchId: target.branchId,
        })

        expect.soft(response.status).toBe(400)
        const body = await response.text()
        expect(JSON.parse(body).data.errors).toEqual(
          denied.map((part) => ({ itemId: part.id, error: 'Access denied' })),
        )
        expect(await everything()).toEqual(before)
        // The role is asked, and its refusal recorded, once for the type: what
        // a batch costs must not grow with a question it has the answer to
        expect(
          await testDb.db
            .select({ type: authEvents.eventType })
            .from(authEvents)
            .where(eq(authEvents.userId, viewer.id)),
        ).toEqual([{ type: 'permission_denied' }])
      },
    )

    it('asks about the type of each item, and honours the scope of an API key', async () => {
      const document = await ItemService.create<BaseItem>(
        'Document',
        {
          itemType: 'Document',
          designId: home.designId,
          itemNumber: `DOC-FI-${unique()}`,
          revision: 'A',
          name: 'Home datasheet',
        },
        engineer.id,
        { bypassBranchProtection: true },
      )
      const target = await eco(home, engineer)
      const { rawKey } = await ApiKeyService.create(engineer.id, {
        name: 'parts only',
        permissions: { parts: ['read', 'update'], documents: ['read'] },
      })

      const response = await app.request('/api/v1/items/batch-checkout', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${rawKey}`,
        },
        body: JSON.stringify({
          itemIds: [homePart.id, document.id],
          branchId: target.branchId,
        }),
      })

      expect(response.status).toBe(207)
      const own = await branchRow(target.branchId, homePart.masterId)
      expect(own?.checkedOutBy).toBe(engineer.id)
      expect(
        await branchRow(target.branchId, document.masterId!),
      ).toBeUndefined()
    })

    it('asks the same on the change order’s own checkout', async () => {
      const target = await eco(home, engineer)
      const checkoutWith = async (onParts: Array<string>) => {
        const { rawKey } = await ApiKeyService.create(engineer.id, {
          name: `change orders, parts ${onParts.join(' ')}`,
          permissions: { change_orders: ['read', 'update'], parts: onParts },
        })
        return app.request(`/api/v1/change-orders/${target.id}/checkout`, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${rawKey}`,
          },
          body: JSON.stringify({ itemId: homePart.id }),
        })
      }
      const before = await footprint(homePart.masterId)

      expect((await checkoutWith(['read'])).status).toBe(403)
      expect(await footprint(homePart.masterId)).toEqual(before)

      // The same key, once it may update parts
      expect((await checkoutWith(['read', 'update'])).status).toBe(201)
    })
  })

  // ==========================================================================
  // Items a change order or a batch names in its body
  // ==========================================================================

  describe('batch delete', () => {
    it('stages no deletion of an item the caller may not open, and does the rest', async () => {
      const target = await eco(other, outsider)
      const before = await footprint(homePart.masterId)

      const response = await as(outsider).post('/items/batch-delete', {
        itemIds: [homePart.id, otherPart.id],
        branchId: target.branchId,
      })

      expect.soft(response.status).toBe(207)
      const { data } = (await response.json()) as {
        data: { errors: Array<unknown> }
      }
      expect
        .soft(data.errors)
        .toEqual([{ id: homePart.id, error: 'Access denied' }])
      expect.soft(await footprint(homePart.masterId)).toEqual(before)
      const own = await branchRow(target.branchId, otherPart.masterId)
      expect(own?.changeType).toBe('deleted')
    })
  })

  describe('the structure of a change order', () => {
    it.each(['add', 'remove'] as const)(
      'refuses to %s a line whose child the caller may not open',
      async (action) => {
        const ownChild = await releasedPart(other, 'Other child', outsider)
        const target = await eco(other, outsider)
        const { workingCopyId } = await ChangeOrderService.addAffectedItem(
          target.id,
          { affectedItemId: otherPart.id, changeAction: 'revise' },
          outsider.id,
        )
        const change = (child: PartRef) =>
          as(outsider).post(`/change-orders/${target.id}/bom-changes`, {
            parentItemId: otherPart.id,
            childItemId: child.id,
            action,
          })
        const lines = () =>
          testDb.db
            .select()
            .from(itemRelationships)
            .where(eq(itemRelationships.sourceId, workingCopyId!))

        const response = await change(homePart)

        expect.soft(response.status).toBe(403)
        expectNothingOf(homePart, await response.text())
        expect(await lines()).toEqual([])
        // The setup is sound: a child of the design itself is accepted
        expect((await change(ownChild)).status).toBe(
          action === 'add' ? 201 : 200,
        )
      },
    )

    it('removes no line by id that joins items the caller may not open', async () => {
      const child = await draftPart(home, 'Home child', engineer)
      const line = takeFirst(
        await testDb.db
          .insert(itemRelationships)
          .values({
            sourceId: child.id,
            targetId: homePart.id,
            relationshipType: 'BOM',
            quantity: '1',
            createdBy: engineer.id,
          })
          .returning(),
      )
      const target = await eco(other, outsider)

      const response = await as(outsider).delete(
        `/change-orders/${target.id}/bom-changes?relationshipId=${line.id}`,
      )

      expect.soft(response.status).toBe(403)
      const kept = await testDb.db
        .select()
        .from(itemRelationships)
        .where(eq(itemRelationships.id, line.id))
      expect(kept).toHaveLength(1)
    })
  })

  describe('previewing affected items', () => {
    it('says nothing about an item the caller may not open', async () => {
      const target = await eco(other, outsider)

      const response = await as(outsider).post(
        `/change-orders/${target.id}/affected-items/preview`,
        { itemIds: [otherPart.id, homePart.id] },
      )

      expect.soft(response.status).toBe(403)
      expectNothingOf(homePart, await response.text())
    })
  })

  it('an affected item is listed under its own master, whatever master the request names', async () => {
    const target = await eco(other, both)

    const response = await as(both).post(
      `/change-orders/${target.id}/affected-items`,
      {
        affectedItemId: otherPart.id,
        affectedItemMasterId: homePart.masterId,
        changeAction: 'revise',
      },
    )

    expect(response.status).toBe(201)
    const listed = await testDb.db
      .select({ masterId: changeOrderAffectedItems.affectedItemMasterId })
      .from(changeOrderAffectedItems)
      .where(eq(changeOrderAffectedItems.changeOrderId, target.id))
    expect(listed).toEqual([{ masterId: otherPart.masterId }])
  })

  // ==========================================================================
  // Rebase and pull work on a branch, never on main itself
  // ==========================================================================

  it.each([
    ['rebase', 'newBaseItemId'],
    ['pull-from-main', 'mainItemId'],
  ])('%s writes no working copy onto main', async (action, idField) => {
    const main = (await branchRow(home.mainBranchId, homePart.masterId))!
    const before = await footprint(homePart.masterId)

    const response = await as(engineer).post(
      `/branch-items/${main.id}/${action}`,
      { [idField]: homePart.id },
    )

    expectRefused(response)
    expect(await footprint(homePart.masterId)).toEqual(before)
  })

  it('skipping a conflict waits for a checkout another user holds', async () => {
    const target = await eco(home, engineer)
    await checkout(engineer, homePart, target.branchId)
    const before = await footprint(homePart.masterId)

    const skip = (user: TestUser) =>
      as(user).post(`/change-orders/${target.id}/resolve-conflicts`, {
        resolutions: [{ itemId: homePart.masterId, resolution: 'skip' }],
      })
    const outcome = async (response: Response) =>
      ((await response.json()) as { data: { success: boolean } }).data.success

    expect.soft(await outcome(await skip(colleague))).toBe(false)
    expect(await footprint(homePart.masterId)).toEqual(before)

    expect(await outcome(await skip(engineer))).toBe(true)
    expect(await branchRow(target.branchId, homePart.masterId)).toBeUndefined()
  })

  // ==========================================================================
  // A change order that already holds another design's item
  // ==========================================================================

  describe('a change order that already holds an item of another design', () => {
    async function withOwnWork(scopes: Array<Scope>, by: TestUser) {
      const id = await changeOrder(scopes, by)
      const target = { id, branchId: await branchOf(id, other) }
      await checkout(by, otherPart, target.branchId)
      await CheckoutService.checkin(otherPart.masterId, target.branchId, by.id)
      return target
    }

    it.each(['modified', 'added', 'deleted'] as const)(
      'is cleaned up by its owner before submit, and then releases (%s)',
      async (changeType) => {
        const target = await withOwnWork([other], outsider)
        const { row, masterId } = await plantForeignRow(target, changeType)
        const mainBefore = await branchRow(home.mainBranchId, masterId)
        const planted = await itemRow(row.currentItemId!)

        const removed = await as(outsider).delete(
          `/change-orders/${target.id}/affected-items` +
            `?itemMasterId=${masterId}&discardBranchChanges=true`,
        )

        expect(removed.status).toBe(200)
        expect(await branchRow(target.branchId, masterId)).toBeUndefined()
        // The row was theirs to take off; the item it named is not
        expect(await itemRow(row.currentItemId!)).toEqual(planted)
        expect((await transition(outsider, target.id, REVIEW)).status).toBe(200)
        expect((await transition(outsider, target.id, APPROVED)).status).toBe(
          200,
        )
        // Its own work went out; the other design never noticed
        expect((await mainRow(other, otherPart)).id).not.toBe(otherPart.id)
        expect(await branchRow(home.mainBranchId, masterId)).toEqual(mainBefore)
        expect(await itemRow(homePart.id)).toMatchObject({
          state: 'Released',
          isCurrent: true,
          isDeleted: false,
        })
      },
    )

    it.each([['Draft'], [REVIEW]])(
      'is cancelled from %s by someone who reaches every design',
      async (from) => {
        const target = await withOwnWork([other], outsider)
        if (from === REVIEW) {
          expect((await transition(outsider, target.id, REVIEW)).status).toBe(
            200,
          )
        }
        await plantForeignRow(target, 'modified')
        const before = await footprint(homePart.masterId)

        // Its owner does not reach everything the change order touches
        expect(
          (await transition(outsider, target.id, 'Cancelled')).status,
        ).toBe(403)
        expect((await transition(admin, target.id, 'Cancelled')).status).toBe(
          200,
        )

        expect(await workflowState(target.id)).toBe('Cancelled')
        expect((await BranchService.getById(target.branchId))?.isArchived).toBe(
          true,
        )
        expect(await footprint(homePart.masterId)).toEqual(before)
        expect((await mainRow(other, otherPart)).id).toBe(otherPart.id)
      },
    )

    it('releases none of its designs, not only the one whose branch holds it', async () => {
      const target = await withOwnWork([home, other], both)
      const homeBranch = await branchOf(target.id, home)
      await checkout(both, homePart, homeBranch)
      await CheckoutService.checkin(homePart.masterId, homeBranch, both.id)
      expect((await transition(both, target.id, REVIEW)).status).toBe(200)
      // One foreign row on each branch in turn, so that whichever design the
      // release takes first, the other one is the one to refuse
      const third = await releasedPart(home, 'Home cover', engineer)
      const own = await releasedPart(other, 'Other cover', outsider)

      for (const [branchId, part] of [
        [target.branchId, third],
        [homeBranch, own],
      ] as const) {
        const row = takeFirst(
          await testDb.db
            .insert(branchItems)
            .values({
              branchId,
              itemMasterId: part.masterId,
              currentItemId: part.id,
              baseItemId: part.id,
              // Never changed: no more than an old checkout
              changeType: null,
            })
            .returning(),
        )

        expectRefused(await transition(both, target.id, APPROVED))

        expect.soft(await workflowState(target.id)).toBe(REVIEW)
        expect.soft((await mainRow(home, homePart)).id).toBe(homePart.id)
        expect.soft((await mainRow(other, otherPart)).id).toBe(otherPart.id)
        await testDb.db.delete(branchItems).where(eq(branchItems.id, row.id))
      }

      // The setup is sound: without either row it releases both
      expect((await transition(both, target.id, APPROVED)).status).toBe(200)
      expect((await mainRow(home, homePart)).id).not.toBe(homePart.id)
      expect((await mainRow(other, otherPart)).id).not.toBe(otherPart.id)
    })

    it('tells its reader that part of it is out of reach', async () => {
      const target = await withOwnWork([other], outsider)
      const summary = async () => {
        const response = await as(outsider).get(
          `/change-orders/${target.id}/summary`,
        )
        expect(response.status).toBe(200)
        return response.text()
      }
      const before = JSON.parse(await summary())
      const planted = await plantForeignRow(target, 'modified')
      // On the branch alone, so nothing in the listed scope gives it away
      await testDb.db
        .delete(changeOrderAffectedItems)
        .where(
          eq(changeOrderAffectedItems.affectedItemMasterId, planted.masterId),
        )

      const after = await summary()

      expect(JSON.stringify(before)).toContain('"hasRestricted":false')
      expect(after).toContain('"hasRestricted":true')
      expectNothingOf(homePart, after)
      // The conflicts and the preview say as much, and name nothing of it
      for (const about of ['conflicts', 'release']) {
        const response = await as(outsider).get(
          `/change-orders/${target.id}/${about}`,
        )
        expect(response.status).toBe(200)
        const text = await response.text()
        expect(text).toContain('"hasRestricted":true')
        expectNothingOf(homePart, text)
      }
    })
  })

  // ==========================================================================
  // A workspace that already holds another design's item
  // ==========================================================================

  describe('a workspace that already holds an item of another design', () => {
    let workspaceId: string
    let draft: PartRef

    /** The outsider's workspace, with a part of their own drafted on it. */
    beforeEach(async () => {
      workspaceId = (
        await BranchService.createWorkspaceBranch(
          other.designId,
          outsider.id,
          `ws-${unique()}`,
        )
      ).id
      const itemNumber = `PN-FI-${unique()}`
      const name = 'Drafted on the workspace'
      const { item } = await ItemService.createOnBranch(
        'Part',
        {
          itemType: 'Part',
          designId: other.designId,
          itemNumber,
          revision: 'A',
          name,
          partType: 'Manufacture',
        } as Part,
        workspaceId,
        'draft',
        outsider.id,
      )
      draft = { id: item.id!, masterId: item.masterId!, itemNumber, name }
    })

    const plant = (changeType: 'added' | 'modified' | 'deleted') =>
      plantForeignRow({ id: null, branchId: workspaceId }, changeType)

    /** What the other design holds of an item, whatever tracks it here. */
    const itself = async (masterId: string) => {
      const { versions, parts: partRows } = await footprint(masterId)
      return { versions, partRows }
    }

    const adopt = async () => {
      const ecoId = await changeOrder([other], outsider)
      return as(outsider).post(
        `/workspaces/${workspaceId}/merge-to-change-order`,
        { ecoId },
      )
    }

    it.each(['modified', 'added', 'deleted'] as const)(
      'lets its owner take the item out, which leaves the item as it was (%s)',
      async (changeType) => {
        const { masterId } = await plant(changeType)
        const before = await itself(masterId)
        const mainBefore = await branchRow(home.mainBranchId, masterId)
        expect((await adopt()).status).toBe(400)

        const removed = await as(outsider).delete(
          `/workspaces/${workspaceId}/items/${masterId}`,
        )

        expect(removed.status).toBe(200)
        expect(await branchRow(workspaceId, masterId)).toBeUndefined()
        expect(await itself(masterId)).toEqual(before)
        expect(await branchRow(home.mainBranchId, masterId)).toEqual(mainBefore)
        // And the workspace goes on
        const adopted = await adopt()
        expect(adopted.status).toBe(200)
        expect(await adopted.json()).toMatchObject({ data: { itemsAdded: 1 } })
      },
    )

    it.each(['modified', 'added', 'deleted'] as const)(
      'is deleted by its owner without the item it does not own (%s)',
      async (changeType) => {
        const { masterId } = await plant(changeType)
        const before = await itself(masterId)

        const response = await as(outsider).delete(`/workspaces/${workspaceId}`)

        expect(response.status).toBe(200)
        expect((await BranchService.getById(workspaceId))?.isArchived).toBe(
          true,
        )
        expect(await itself(masterId)).toEqual(before)
        // Nothing is left tracking it, and the workspace's own draft is gone
        expect(await branchRow(workspaceId, masterId)).toBeUndefined()
        expect((await itself(draft.masterId)).versions).toEqual([])
      },
    )

    it('leaves no change order behind when it cannot be turned into one', async () => {
      await plant('modified')
      const changeOrders = () =>
        testDb.db
          .select({ id: items.id })
          .from(items)
          .where(
            and(
              eq(items.itemType, 'ChangeOrder'),
              eq(items.createdBy, outsider.id),
            ),
          )
      const before = await changeOrders()

      const response = await as(outsider).post(
        `/workspaces/${workspaceId}/convert-to-change-order`,
        { ecoTitle: 'Converted', changeType: 'ECO' },
      )

      expect(response.status).toBe(400)
      expect(await changeOrders()).toEqual(before)
    })

    it('is told apart from a change order, whose advice does not fit it', async () => {
      await plant('modified')
      const response = await adopt()
      expect(response.status).toBe(400)
      expect(await response.text()).not.toContain(FOREIGN_BRANCH_ITEM)
    })

    it('lists the item without saying what it is', async () => {
      const { masterId } = await plant('modified')
      const list = async (user: TestUser) => {
        const response = await as(user).get(`/workspaces/${workspaceId}/items`)
        expect(response.status).toBe(200)
        return response.text()
      }

      const own = await list(outsider)

      // Named by the one thing that takes it out again
      expect(own).toContain(masterId)
      expectNothingOf(homePart, own)
      expect(own).toContain(draft.itemNumber)
      expect(await list(both)).toContain(homePart.itemNumber)
    })
  })
})
