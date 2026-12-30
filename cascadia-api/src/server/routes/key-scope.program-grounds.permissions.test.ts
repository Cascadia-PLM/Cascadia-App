// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Cascadia PLM LLC

/**
 * API-key scope on routes that admit their caller on a ground other than a
 * role permission — security-gate tests
 *
 * `apiHandler` holds a key to its scope when the route declares a permission
 * tuple, and `requirePermission` does when a handler asks it. A route that
 * lets somebody in because of who they are in the program — its admin or
 * lead — or because the thing is theirs, asks neither, so the scope of the
 * key was never consulted: a key its owner had drawn to read only could
 * rename or delete the owner's program, change who is in it, lock or archive
 * a branch, delete a tag and throw a workspace away.
 *
 * The invariant: a key writes only what its scope names, whatever it was that
 * admitted its owner. Each route below is driven twice with a key of somebody
 * the route admits — once drawn to read only, which must be refused and leave
 * everything as it was, and once drawn to exactly what the write is, which
 * must go through. The second half is there so the fix cannot be "refuse every
 * key".
 *
 * Run: npx vitest run cascadia-api/src/server/routes/key-scope.program-grounds.permissions.test.ts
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
import { and, eq } from 'drizzle-orm'
import branchesRoutes from './branches'
import programsRoutes from './programs'
import tagsRoutes from './tags'
import workspacesRoutes from './workspaces'
import type { TestUser } from '@/__tests__/fixtures/users'
import { TestDatabase } from '@/__tests__/helpers/db'
import { insertTestUserWithRole } from '@/__tests__/fixtures/users'
import { seedStandardPartLifecycle } from '@/__tests__/fixtures/lifecycles'
import { ApiKeyService } from '@/auth/ApiKeyService'
import { permissionService } from '@/auth/permission-service'
import { branchItems, items } from '@/db/schema'
import { ItemTypeRegistry } from '@/items/registry'
import { ItemService } from '@/items/services/ItemService'
import { BranchService } from '@/services/BranchService'
import { DesignService } from '@/services/DesignService'
import { ProgramService } from '@/services/ProgramService'

// Import to register item types
import '@/items/registerItemTypes.server'

/** What every key here may do besides the write under test: look. */
const READ_ONLY = {
  programs: ['read'],
  designs: ['read'],
  parts: ['read'],
  change_orders: ['read'],
}

interface Write {
  method: 'PUT' | 'POST' | 'DELETE'
  path: () => string
  body?: () => unknown
  /** What the route's own declared permission asks of any key, if it has one. */
  declares?: Record<string, Array<string>>
  /** The one grant that, added to such a key, lets the write through. */
  needs: [resource: string, action: string]
  /** Whether the write happened. */
  happened: () => Promise<boolean>
}

describe('a key writes only what its scope names, whatever admitted its owner', () => {
  const testDb = new TestDatabase()
  const app = new Hono()
    .route('/api/v1/programs', programsRoutes)
    .route('/api/v1/branches', branchesRoutes)
    .route('/api/v1/tags', tagsRoutes)
    .route('/api/v1/workspaces', workspacesRoutes)

  // A plain User by role: nothing here is theirs by a role permission. They
  // are the admin of the program, and the owner of the workspace.
  let owner: TestUser
  let teammate: TestUser
  let newcomer: TestUser

  let programId: string
  let emptyProgramId: string
  let workspaceId: string
  let tagId: string
  let draftMasterId: string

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

    owner = (await insertTestUserWithRole(testDb.db, 'User')).user
    teammate = (await insertTestUserWithRole(testDb.db, 'User')).user
    newcomer = (await insertTestUserWithRole(testDb.db, 'User')).user

    const tag = `${Date.now()}-${Math.random().toString(36).slice(2, 6).toUpperCase()}`
    const program = await ProgramService.create(
      { name: 'Key Scope Program', code: `KSP-${tag}` },
      owner.id,
    )
    programId = program.id
    await ProgramService.addMember(programId, teammate.id, 'engineer', owner.id)

    // Deleting a program that holds designs asks for more than this test is
    // about, so the delete is of one that holds none.
    emptyProgramId = (
      await ProgramService.create(
        { name: 'Key Scope Empty Program', code: `KSE-${tag}` },
        owner.id,
      )
    ).id

    const design = await DesignService.create(
      {
        programId,
        name: 'Key Scope Design',
        code: `KSD-${tag}`,
        designType: 'Engineering',
      },
      owner.id,
    )
    tagId = (
      await DesignService.createTag(
        design.id,
        { name: 'baseline-1', tagType: 'baseline' },
        owner.id,
      )
    ).id

    workspaceId = (
      await BranchService.createWorkspaceBranch(design.id, owner.id, 'scope')
    ).id
    const { item } = await ItemService.createOnBranch(
      'Part',
      {
        itemNumber: `PN-KS-${tag}`,
        revision: 'A',
        name: 'Workspace Draft',
        state: 'Draft',
        designId: design.id,
        partType: 'Manufacture',
      } as never,
      workspaceId,
      'Drafted on workspace',
      owner.id,
    )
    draftMasterId = item.masterId!
  })

  afterEach(async () => {
    await testDb.rollback()
  })

  const roleOf = async (userId: string) =>
    (await ProgramService.getMember(programId, userId))?.role ?? null

  const WRITES: Record<string, Write> = {
    'rename a program its owner administers': {
      method: 'PUT',
      path: () => `/api/v1/programs/${programId}`,
      body: () => ({ name: 'Renamed By Key' }),
      needs: ['programs', 'update'],
      happened: async () =>
        (await ProgramService.getById(programId))?.name === 'Renamed By Key',
    },
    'delete a program its owner administers': {
      method: 'DELETE',
      path: () => `/api/v1/programs/${emptyProgramId}`,
      needs: ['programs', 'delete'],
      happened: async () =>
        (await ProgramService.getById(emptyProgramId)) === null,
    },
    'add a member to the program': {
      method: 'POST',
      path: () => `/api/v1/programs/${programId}/members`,
      body: () => ({ userId: newcomer.id, role: 'admin' }),
      needs: ['programs', 'manage'],
      happened: async () => (await roleOf(newcomer.id)) !== null,
    },
    'change a member’s role in the program': {
      method: 'PUT',
      path: () => `/api/v1/programs/${programId}/members/${teammate.id}`,
      body: () => ({ role: 'admin' }),
      needs: ['programs', 'manage'],
      happened: async () => (await roleOf(teammate.id)) !== 'engineer',
    },
    'remove a member from the program': {
      method: 'DELETE',
      path: () => `/api/v1/programs/${programId}/members/${teammate.id}`,
      needs: ['programs', 'manage'],
      happened: async () => (await roleOf(teammate.id)) === null,
    },
    'lock a branch': {
      method: 'PUT',
      path: () => `/api/v1/branches/${workspaceId}`,
      body: () => ({ isLocked: true }),
      needs: ['designs', 'update'],
      happened: async () =>
        (await BranchService.getById(workspaceId))?.isLocked === true,
    },
    'archive a branch': {
      method: 'PUT',
      path: () => `/api/v1/branches/${workspaceId}`,
      body: () => ({ isArchived: true }),
      needs: ['designs', 'update'],
      happened: async () =>
        (await BranchService.getById(workspaceId))?.isArchived === true,
    },
    'delete a tag': {
      method: 'DELETE',
      path: () => `/api/v1/tags/${tagId}`,
      needs: ['designs', 'update'],
      happened: async () => (await DesignService.getTag(tagId)) === null,
    },
    // The conversion is a change-order write and the route declares it. Asked
    // to delete the workspace as well, it does what the route below does.
    'convert a workspace into a change order and delete it': {
      method: 'POST',
      path: () => `/api/v1/workspaces/${workspaceId}/convert-to-change-order`,
      body: () => ({ ecoTitle: 'Converted by key', deleteWorkspace: true }),
      declares: { change_orders: ['read', 'create'] },
      needs: ['designs', 'update'],
      happened: async () =>
        (await BranchService.getById(workspaceId))?.isArchived === true ||
        (
          await testDb.db
            .select({ id: items.id })
            .from(items)
            .where(
              and(
                eq(items.itemType, 'ChangeOrder'),
                eq(items.createdBy, owner.id),
              ),
            )
        ).length > 0,
    },
    'delete a workspace of its owner’s': {
      method: 'DELETE',
      path: () => `/api/v1/workspaces/${workspaceId}`,
      needs: ['designs', 'update'],
      happened: async () =>
        (await BranchService.getById(workspaceId))?.isArchived === true,
    },
    'drop an item from a workspace of its owner’s': {
      method: 'DELETE',
      path: () => `/api/v1/workspaces/${workspaceId}/items/${draftMasterId}`,
      needs: ['designs', 'update'],
      happened: async () =>
        (
          await testDb.db
            .select({ id: branchItems.id })
            .from(branchItems)
            .where(
              and(
                eq(branchItems.branchId, workspaceId),
                eq(branchItems.itemMasterId, draftMasterId),
              ),
            )
        ).length === 0,
    },
  }

  async function sendWithKey(
    write: Write,
    permissions: Record<string, Array<string>> | null,
  ) {
    const { rawKey } = await ApiKeyService.create(owner.id, {
      name: 'a key of the owner’s',
      permissions,
    })
    const body = write.body?.()
    return app.request(write.path(), {
      method: write.method,
      headers: {
        Authorization: `Bearer ${rawKey}`,
        ...(body === undefined ? {} : { 'Content-Type': 'application/json' }),
      },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    })
  }

  describe.each(Object.keys(WRITES))('%s', (name) => {
    const write = WRITES[name]!

    it('is refused to a key drawn to read only, and nothing changes', async () => {
      const res = await sendWithKey(write, { ...READ_ONLY, ...write.declares })

      expect(res.status).toBe(403)
      expect(await write.happened()).toBe(false)
    })

    it('goes through with a key that was given it', async () => {
      const [resource, action] = write.needs
      const res = await sendWithKey(write, {
        ...READ_ONLY,
        ...write.declares,
        [resource]: ['read', action],
      })

      expect(res.status).toBeLessThan(300)
      expect(await write.happened()).toBe(true)
    })

    it('goes through with a key that carries everything its owner may do', async () => {
      const res = await sendWithKey(write, null)

      expect(res.status).toBeLessThan(300)
      expect(await write.happened()).toBe(true)
    })
  })
})
