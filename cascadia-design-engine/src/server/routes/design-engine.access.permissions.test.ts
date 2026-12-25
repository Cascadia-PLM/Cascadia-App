// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Cascadia PLM LLC

/**
 * Design-engine routes — what a session may name, and what it may write
 *
 * Security gate. A session's design, stage and artifacts are the client's to
 * write, and materialization turns them into PLM rows. So the invariant is
 * that the design engine writes only what its user could write by hand:
 *
 *   - a session names a design only when its user may open it and it belongs to
 *     the session's program — at creation, on a fork or variant, and again when
 *     the session materializes, because either can change in between; the same
 *     goes for a design a failed run made, when the session runs again
 *   - materializing takes the role permission for everything it will create or
 *     change, an API key's scope included
 *   - every item a session names, wherever it stands in the tree and whatever
 *     copying it brings along, is one its user may open
 *   - all of that is settled before the first write: a refusal leaves no
 *     design, change order, item, line or journal claim behind
 *   - every route that takes an id refuses a caller outside the program it
 *     leads to, and admits a member
 *
 * Each refusal is paired with the nearest request that must still be admitted,
 * so a gate that simply refuses everything fails here too.
 *
 * Run: npx vitest run cascadia-design-engine/src/server/routes/design-engine.access.permissions.test.ts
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
  vi,
} from 'vitest'
import { Hono } from 'hono'
import { and, eq, inArray } from 'drizzle-orm'
import { RESOURCE_TYPES } from '@cascadia/commons/auth/permissions'
import designEngineRoutes from './design-engine'
import partsCadRoutes from './parts-cad'
import type {
  BomNodeDraft,
  DesignArtifacts,
  RequirementDraft,
} from '@/design-engine/types'
import type { WorkInstructionDraft } from '@/design-engine/multidomain-types'
import type { TestUser } from '@/__tests__/fixtures/users'
import type {
  BaseItem,
  PersistedItem,
} from '@cascadia/commons/items/types/base'
import {
  TEST_CHANGE_ORDER_WORKFLOW,
  bomOf,
  existingPart,
  newPart,
  readPlm,
  requirementDraft,
  rowChanges,
} from '@/design-engine/testing/materialize-fixtures'
import { designEngine } from '@/design-engine/engine'
import { DesignSessionService } from '@/design-engine/session-service'
import { DesignSnapshotService } from '@/design-engine/snapshot-service'
import { registerInstructionContentWriter } from '@/design-engine/work-instructions/content-writer'
import { TestDatabase } from '@/__tests__/helpers/db'
import {
  assignRoleToUser,
  createCustomTestRole,
  insertTestRole,
  insertTestUser,
  insertTestUserWithRole,
} from '@/__tests__/fixtures/users'
import {
  overrideItemTypeConfig,
  seedStandardPartLifecycle,
} from '@/__tests__/fixtures/lifecycles'
import { ApiKeyService } from '@/auth/ApiKeyService'
import { SessionManager } from '@/auth/session'
import { permissionService } from '@/auth/permission-service'
import { ItemService } from '@/items/services/ItemService'
import { BranchService } from '@/services/BranchService'
import { CheckoutService } from '@/services/CheckoutService'
import { DesignService } from '@/services/DesignService'
import { ProgramService } from '@/services/ProgramService'
import { RabbitMQClient } from '@/jobs/rabbitmq/client'
import {
  designs,
  itemRelationships,
  items,
  jobs,
  programMembers,
} from '@/db/schema'
import { designSessionFiles, designSessions } from '@/db/schema/design-engine'
import { lifecycleDefinitions } from '@/db/schema/lifecycles'
import { vaultFiles } from '@/db/schema/vault'
import { takeFirst } from '@/db/take-first'

// Import to register item types
import '@/items/registerItemTypes.server'

// The assessment asks an AI provider; who may ask is this suite's question,
// the answer is not. A plain function, because the configured mock reset would
// empty a `vi.fn`.
vi.mock('@/cad-generation/assessment', () => ({
  assessPartForCadGeneration: () =>
    Promise.resolve({ canParametric: false, reasoning: 'Not asked in tests' }),
}))

const WORKFLOW_ID = '00000000-0000-4000-8000-0000000004f1'

type Permissions = Record<string, Array<string>>

/** Everything materializing can need, and nothing that crosses programs. */
const ENGINEER: Permissions = {
  parts: ['create', 'read', 'update'],
  requirements: ['create', 'read', 'update'],
  work_instructions: ['create', 'read', 'update'],
  change_orders: ['create', 'read', 'update'],
  designs: ['create', 'read', 'update'],
  programs: ['read'],
}

/** The engineer's permissions less the named ones, as `resource:action`. */
function engineerWithout(...tuples: Array<string>): Permissions {
  return Object.fromEntries(
    Object.entries(ENGINEER).map(([resource, actions]) => [
      resource,
      actions.filter((action) => !tuples.includes(`${resource}:${action}`)),
    ]),
  )
}

const DRAFTED_INSTRUCTION: WorkInstructionDraft = {
  id: 'wi-1',
  kind: 'assembly',
  outputTempId: 'asm',
  name: 'Assemble it',
  description: 'Fasten the part.',
  instances: [],
  steps: [
    {
      id: 's1',
      operation: 'Fasten',
      title: 'Drive the screws',
      text: 'Drive the four screws.',
      adds: [],
      consumes: [],
      tools: [],
      checks: [],
    },
  ],
  status: 'drafted',
}

interface Written {
  root: BomNodeDraft
  requirements?: Array<RequirementDraft>
}

describe('design-engine routes — access', () => {
  const testDb = new TestDatabase()
  const app = new Hono()
    .route('/api/v1/design-engine', designEngineRoutes)
    .route('/api/v1/parts', partsCadRoutes)

  /** Creates both programs and their designs, and never sends a request. */
  let founder: TestUser
  let homeId: string
  let elsewhereId: string
  let suffix: string
  /** Every user a test acts as: a row any of them wrote is counted. */
  let userIds: Array<string>
  const cookies = new Map<string, string>()

  beforeAll(async () => {
    await testDb.setup()
    await seedStandardPartLifecycle(testDb.db)
    await testDb.db
      .insert(lifecycleDefinitions)
      .values({
        id: WORKFLOW_ID,
        name: 'Test ECO Workflow - DesignEngineAccess',
        version: 1,
        workflowType: 'strict',
        definition: TEST_CHANGE_ORDER_WORKFLOW,
        isActive: true,
        lifecycleType: 'Driving',
      })
      .onConflictDoNothing()
    // A composition root supplies the writer; with one, a drafted procedure
    // becomes a WorkInstruction item, which is what its permission is about.
    registerInstructionContentWriter(() => Promise.resolve())
  })

  afterAll(async () => {
    await testDb.teardown()
  })

  beforeEach(async () => {
    await testDb.beginTransaction()
    // In the test's own transaction: the row is shared with every other suite,
    // and suites that commit to it and put it back undo each other
    await overrideItemTypeConfig(testDb.db, 'ChangeOrder', {
      lifecycleDefinitionId: WORKFLOW_ID,
      lifecyclesByChangeType: { ECO: WORKFLOW_ID },
    })
    permissionService.clearCache()
    cookies.clear()
    // `submit` connects before it writes the job row, and no broker runs in CI.
    vi.spyOn(RabbitMQClient, 'connect').mockResolvedValue(undefined)
    vi.spyOn(RabbitMQClient, 'publish').mockResolvedValue(undefined)

    suffix = randomUUID().slice(0, 8).toUpperCase()
    founder = await insertTestUser(testDb.db)
    userIds = [founder.id]
    homeId = (
      await ProgramService.create(
        { name: 'Home Program', code: `DEH-${suffix}` },
        founder.id,
      )
    ).id
    elsewhereId = (
      await ProgramService.create(
        { name: 'Elsewhere Program', code: `DEE-${suffix}` },
        founder.id,
      )
    ).id
  })

  afterEach(async () => {
    vi.restoreAllMocks()
    await testDb.rollback()
  })

  // --- people --------------------------------------------------------------

  async function signIn(user: TestUser): Promise<TestUser> {
    const { sessionToken } = await SessionManager.createSession(user.id)
    cookies.set(user.id, `session=${sessionToken}`)
    userIds.push(user.id)
    return user
  }

  async function join(
    user: TestUser,
    programId: string,
    flags: { canManageDesigns?: boolean; canCreateEco?: boolean } = {},
  ) {
    await testDb.db.insert(programMembers).values({
      programId,
      userId: user.id,
      role: 'engineer',
      canCreateEco: flags.canCreateEco ?? true,
      canManageDesigns: flags.canManageDesigns ?? true,
    })
  }

  /** A signed-in user holding exactly these permissions, in no program. */
  async function userWith(permissions: Permissions): Promise<TestUser> {
    const role = await insertTestRole(
      testDb.db,
      createCustomTestRole(`Design ${randomUUID().slice(0, 8)}`, permissions),
    )
    const user = await insertTestUser(testDb.db)
    await assignRoleToUser(testDb.db, user.id, role.id)
    permissionService.clearCache()
    return signIn(user)
  }

  /** …and a member of the home program. */
  async function memberWith(
    permissions: Permissions = ENGINEER,
    flags?: Parameters<typeof join>[2],
  ): Promise<TestUser> {
    const user = await userWith(permissions)
    await join(user, homeId, flags)
    return user
  }

  // --- designs and parts -----------------------------------------------------

  async function createDesign(
    programId: string,
    designType: 'Engineering' | 'Library' = 'Engineering',
  ): Promise<string> {
    const design = await DesignService.create(
      {
        programId,
        name: `${designType} Design`,
        code: `DED-${randomUUID().slice(0, 8).toUpperCase()}`,
        designType,
      },
      founder.id,
    )
    return design.id
  }

  async function createPart(
    designId: string,
    name: string,
    children: Array<string> = [],
  ): Promise<string> {
    const part = (await ItemService.create<BaseItem>(
      'Part',
      { itemType: 'Part', name, revision: '-', designId },
      founder.id,
    )) as PersistedItem
    if (children.length > 0) {
      // Straight to the table: the service keeps a line inside one design or
      // its libraries, and rows from before it did are still there.
      await testDb.db.insert(itemRelationships).values(
        children.map((targetId) => ({
          sourceId: part.id,
          targetId,
          relationshipType: 'BOM',
          quantity: '1',
          createdBy: founder.id,
        })),
      )
    }
    return part.id
  }

  async function setReleased(...ids: Array<string>) {
    await testDb.db
      .update(items)
      .set({ state: 'Released', revision: 'A' })
      .where(inArray(items.id, ids))
  }

  /** A design whose main is protected, because one of its parts is released. */
  async function releasedDesign() {
    const designId = await createDesign(homeId)
    await setReleased(await createPart(designId, 'Released'))
    return designId
  }

  async function moveDesign(designId: string, programId: string) {
    await testDb.db
      .update(designs)
      .set({ programId })
      .where(eq(designs.id, designId))
  }

  // --- requests --------------------------------------------------------------

  async function send(
    who: TestUser | { apiKey: string },
    method: string,
    path: string,
    body?: unknown,
  ): Promise<Response> {
    const headers: Record<string, string> =
      'apiKey' in who
        ? { Authorization: `Bearer ${who.apiKey}` }
        : { Cookie: cookies.get(who.id)! }
    if (body !== undefined) headers['Content-Type'] = 'application/json'
    return app.request(path, {
      method,
      headers,
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    })
  }

  const SESSIONS = '/api/v1/design-engine/sessions'

  function createSession(
    who: TestUser | { apiKey: string },
    body: { designId?: string; programId?: string } = {},
  ) {
    return send(who, 'POST', SESSIONS, {
      description: 'A bracket',
      programId: homeId,
      ...body,
    })
  }

  async function sessionIdOf(response: Response): Promise<string> {
    expect(response.status).toBe(201)
    const { data } = (await response.json()) as {
      data: { session: { id: string } }
    }
    return data.session.id
  }

  /** A session of the user's on this design, or on none. */
  async function openSession(
    user: TestUser,
    designId?: string,
  ): Promise<string> {
    return sessionIdOf(await createSession(user, { designId }))
  }

  /** Put hand-written artifacts on a session and take it to its last stage. */
  function write(
    user: TestUser,
    sessionId: string,
    { root, requirements = [] }: Written,
  ) {
    return send(user, 'PATCH', `${SESSIONS}/${sessionId}`, {
      artifacts: { bom: bomOf(root), requirements },
      stage: 'materialization',
    })
  }

  function materialize(who: TestUser | { apiKey: string }, sessionId: string) {
    return send(who, 'POST', `${SESSIONS}/${sessionId}/materialize`)
  }

  /**
   * Write the artifacts, then materialize. Either step may be the one that
   * refuses; what the caller asserts is the refusal and what it left behind.
   */
  async function writeAndMaterialize(
    user: TestUser,
    sessionId: string,
    written: Written,
  ): Promise<Response> {
    const patched = await write(user, sessionId, written)
    if (!patched.ok) return patched
    return materialize(user, sessionId)
  }

  // --- what is stored --------------------------------------------------------

  const plm = () =>
    readPlm(testDb.db, { programIds: [homeId, elsewhereId], userIds })

  async function sessionsNaming(designId: string) {
    return testDb.db
      .select({ id: designSessions.id, userId: designSessions.userId })
      .from(designSessions)
      .where(eq(designSessions.designId, designId))
  }

  /** The session is as it was before anyone tried: nothing claimed, nothing done. */
  async function expectUnclaimed(sessionId: string) {
    const session = await DesignSessionService.getById(sessionId)
    expect(session?.materializationJournal ?? null).toBeNull()
    expect(session?.materializedDesignId ?? null).toBeNull()
    expect(session?.completedAt ?? null).toBeNull()
    expect(session?.artifacts?.materializationResult).toBeUndefined()
  }

  /** Refused, and nothing in PLM or on the session is any different. */
  async function expectRefusal(
    statuses: Array<number>,
    sessionId: string,
    attempt: () => Promise<Response>,
  ) {
    const before = await plm()
    const response = await attempt()
    // Rows first: they are the harm, the status only names it.
    expect(rowChanges(before, await plm())).toEqual([])
    await expectUnclaimed(sessionId)
    expect(statuses).toContain(response.status)
  }

  async function expectMaterialized(response: Response) {
    const body = (await response.json()) as {
      data?: {
        result: {
          mode: string
          designId: string
          createdItems: Array<{ tempId: string; itemId: string }>
          bomRelationshipsCreated: number
        }
      }
      error?: unknown
    }
    expect(body.error).toBeUndefined()
    expect(response.status).toBe(200)
    return body.data!.result
  }

  // --- the design a session names --------------------------------------------

  describe('the design a session names', () => {
    it('may be left open, or be any design of the program', async () => {
      const engineer = await memberWith()
      const designId = await createDesign(homeId)

      await openSession(engineer)
      const sessionId = await openSession(engineer, designId)

      expect((await DesignSessionService.getById(sessionId))?.designId).toBe(
        designId,
      )
    })

    it('is never one its user may not open', async () => {
      const engineer = await memberWith()
      const foreignDesign = await createDesign(elsewhereId)

      const response = await createSession(engineer, {
        designId: foreignDesign,
      })

      expect(await sessionsNaming(foreignDesign)).toEqual([])
      expect([400, 403, 404]).toContain(response.status)
    })

    it.each(['a member of both programs', 'an administrator'])(
      'is never one of another program, though its user may open it (%s)',
      async (who) => {
        let user: TestUser
        if (who === 'an administrator') {
          user = await signIn(
            (await insertTestUserWithRole(testDb.db, 'Administrator')).user,
          )
          permissionService.clearCache()
        } else {
          user = await memberWith()
          await join(user, elsewhereId)
        }
        const otherDesign = await createDesign(elsewhereId)

        const response = await createSession(user, { designId: otherDesign })

        expect(await sessionsNaming(otherDesign)).toEqual([])
        expect([400, 403, 404]).toContain(response.status)
      },
    )

    it("is not the client's to change afterwards", async () => {
      const engineer = await memberWith()
      const designId = await createDesign(homeId)
      const foreignDesign = await createDesign(elsewhereId)
      const sessionId = await openSession(engineer, designId)

      await send(engineer, 'PATCH', `${SESSIONS}/${sessionId}`, {
        description: 'Renamed',
        designId: foreignDesign,
        programId: elsewhereId,
      })

      const session = await DesignSessionService.getById(sessionId)
      expect(session?.designId).toBe(designId)
      expect(session?.programId).toBe(homeId)
    })

    it('is carried onto a fork by anyone in the program', async () => {
      const engineer = await memberWith()
      const colleague = await memberWith()
      const designId = await createDesign(homeId)
      const sessionId = await openSession(engineer, designId)

      const response = await send(
        colleague,
        'POST',
        `${SESSIONS}/${sessionId}/fork`,
        {},
      )

      const forkId = await sessionIdOf(response)
      const fork = await DesignSessionService.getById(forkId)
      expect(fork?.userId).toBe(colleague.id)
      expect(fork?.designId).toBe(designId)
    })

    it('is not carried onto a fork once it has left the program', async () => {
      const engineer = await memberWith()
      const colleague = await memberWith()
      const designId = await createDesign(homeId)
      const sessionId = await openSession(engineer, designId)
      await testDb.db
        .update(designs)
        .set({ programId: elsewhereId })
        .where(eq(designs.id, designId))

      const response = await send(
        colleague,
        'POST',
        `${SESSIONS}/${sessionId}/fork`,
        {},
      )

      // Refusing the fork and forking without the design both keep the rule.
      expect(await sessionsNaming(designId)).toEqual([
        { id: sessionId, userId: engineer.id },
      ])
      expect(response.status).toBeLessThan(500)
    })

    it('is checked again when the session materializes', async () => {
      const engineer = await memberWith()
      const designId = await createDesign(homeId)
      const sessionId = await openSession(engineer, designId)
      expect(
        (await write(engineer, sessionId, { root: newPart('asm') })).status,
      ).toBe(200)
      await testDb.db
        .update(designs)
        .set({ programId: elsewhereId })
        .where(eq(designs.id, designId))

      await expectRefusal([400, 403, 404], sessionId, () =>
        materialize(engineer, sessionId),
      )
    })

    it('is checked again when what materializing would do is shown', async () => {
      const engineer = await memberWith()
      const designId = await createDesign(homeId)
      const sessionId = await openSession(engineer, designId)
      await write(engineer, sessionId, { root: newPart('asm') })
      const preview = () =>
        send(engineer, 'GET', `${SESSIONS}/${sessionId}/materialize`)
      expect((await preview()).status).toBe(200)

      await moveDesign(designId, elsewhereId)

      expect([400, 403, 404]).toContain((await preview()).status)
    })

    it('is out of reach once its user has left the program', async () => {
      const engineer = await memberWith()
      const designId = await createDesign(homeId)
      const sessionId = await openSession(engineer, designId)
      await write(engineer, sessionId, { root: newPart('asm') })
      await testDb.db
        .delete(programMembers)
        .where(
          and(
            eq(programMembers.programId, homeId),
            eq(programMembers.userId, engineer.id),
          ),
        )

      await expectRefusal([403], sessionId, () =>
        materialize(engineer, sessionId),
      )
    })
  })

  // --- the design a failed run left ------------------------------------------

  describe('the design a failed run made', () => {
    /** A session whose run stopped after making its design, before any item. */
    async function failedRun(engineer: TestUser, journalNamesDesign: boolean) {
      const sessionId = await openSession(engineer)
      await write(engineer, sessionId, { root: newPart('asm') })
      vi.spyOn(ItemService, 'create').mockRejectedValueOnce(
        new Error('Connection lost'),
      )
      expect((await materialize(engineer, sessionId)).status).toBe(500)

      const session = await DesignSessionService.getById(sessionId)
      const { designId, designName, ...rest } = session!.materializationJournal!
      expect(designId).toBeDefined()
      if (!journalNamesDesign) {
        // As a crash leaves it between making the design and recording it
        await DesignSessionService.saveMaterializationJournal(sessionId, rest)
      }
      return { sessionId, designId: designId! }
    }

    it.each([
      ['named by the journal', true],
      ['found again by its code', false],
    ])(
      'takes nothing more once it has left the program (%s)',
      async (_, journalNamesDesign) => {
        const engineer = await memberWith()
        const { sessionId, designId } = await failedRun(
          engineer,
          journalNamesDesign,
        )
        await moveDesign(designId, elsewhereId)
        const before = await plm()
        const { materializationJournal: journal } =
          (await DesignSessionService.getById(sessionId))!

        const refused = await materialize(engineer, sessionId)

        expect(rowChanges(before, await plm())).toEqual([])
        expect(
          (await DesignSessionService.getById(sessionId))
            ?.materializationJournal,
        ).toEqual(journal)
        expect([400, 403, 404]).toContain(refused.status)

        // Back within reach, the same run finishes in the same design.
        await moveDesign(designId, homeId)
        const result = await expectMaterialized(
          await materialize(engineer, sessionId),
        )
        expect(result.designId).toBe(designId)
      },
    )

    it('is not written to by a run that was checked before it was made', async () => {
      const engineer = await memberWith()
      const sessionId = await openSession(engineer)
      await write(engineer, sessionId, { root: newPart('asm') })
      const made = await createDesign(elsewhereId)
      const claim =
        DesignSessionService.claimMaterialization.bind(DesignSessionService)
      vi.spyOn(
        DesignSessionService,
        'claimMaterialization',
      ).mockImplementationOnce(async (id) => {
        // Another run of the session comes and goes in between
        await DesignSessionService.saveMaterializationJournal(id, {
          status: 'failed',
          startedAt: new Date().toISOString(),
          designId: made,
          items: {},
          relationships: [],
        })
        return claim(id)
      })
      const before = await plm()

      const refused = await materialize(engineer, sessionId)

      expect(rowChanges(before, await plm())).toEqual([])
      expect(refused.status).toBe(409)
    })
  })

  // --- permissions -------------------------------------------------------------

  describe('the permissions materializing needs', () => {
    /** Where the session writes: a new design, a draft one, a released one. */
    type Target = 'a new design' | 'a draft design' | 'a released design'

    async function targetDesign(target: Target): Promise<string | undefined> {
      if (target === 'a new design') return undefined
      if (target === 'a draft design') return createDesign(homeId)
      return releasedDesign()
    }

    it.each<[string, Target]>([
      ['parts:create', 'a new design'],
      ['parts:create', 'a draft design'],
      ['parts:create', 'a released design'],
      ['change_orders:create', 'a released design'],
      ['requirements:create', 'a new design'],
      ['requirements:create', 'a draft design'],
      ['requirements:create', 'a released design'],
    ])('refuses a role without %s on %s', async (missing, target) => {
      const user = await memberWith(engineerWithout(missing))
      const sessionId = await openSession(user, await targetDesign(target))
      const written = {
        root: newPart('asm', [newPart('part')]),
        requirements: [requirementDraft('req')],
      }

      await expectRefusal([403], sessionId, () =>
        writeAndMaterialize(user, sessionId, written),
      )
    })

    it.each<Target>(['a new design', 'a draft design', 'a released design'])(
      'refuses a read-only role on %s',
      async (target) => {
        const { user } = await insertTestUserWithRole(testDb.db, 'View Only')
        permissionService.clearCache()
        await signIn(user)
        await join(user, homeId)
        const sessionId = await openSession(user, await targetDesign(target))

        await expectRefusal([403], sessionId, () =>
          writeAndMaterialize(user, sessionId, { root: newPart('asm') }),
        )
      },
    )

    it.each<Target>(['a new design', 'a draft design', 'a released design'])(
      'admits a role with exactly what it takes on %s',
      async (target) => {
        // Nothing here changes a part that already exists, and only a released
        // design needs a change order.
        const permissions = engineerWithout(
          'parts:update',
          'requirements:update',
          'work_instructions:create',
          // A design in a program is its members' to create, by their flag.
          'designs:create',
          ...(target === 'a released design' ? [] : ['change_orders:create']),
        )
        const user = await memberWith(permissions)
        const sessionId = await openSession(user, await targetDesign(target))

        const result = await expectMaterialized(
          await writeAndMaterialize(user, sessionId, {
            root: newPart('asm', [newPart('part')]),
            requirements: [requirementDraft('req')],
          }),
        )

        expect(result.createdItems).toHaveLength(3)
        expect(result.bomRelationshipsCreated).toBe(1)
      },
    )

    it('needs requirements:create only when it creates a requirement', async () => {
      const user = await memberWith(engineerWithout('requirements:create'))
      const sessionId = await openSession(user)

      const result = await expectMaterialized(
        await writeAndMaterialize(user, sessionId, {
          root: newPart('asm'),
          requirements: [requirementDraft('req', { reviewStatus: 'rejected' })],
        }),
      )

      expect(result.createdItems.map((item) => item.tempId)).toEqual(['asm'])
    })

    it('makes a design only for a member who may manage designs', async () => {
      // `designs:create` is the rule for a design outside every program; in
      // one it is the membership's flag, as on `POST /designs`.
      const user = await memberWith(ENGINEER, { canManageDesigns: false })
      const sessionId = await openSession(user)

      await expectRefusal([403], sessionId, () =>
        writeAndMaterialize(user, sessionId, { root: newPart('asm') }),
      )

      // Into a design that already stands, the flag is not asked for.
      const intoExisting = await openSession(user, await createDesign(homeId))
      await expectMaterialized(
        await writeAndMaterialize(user, intoExisting, {
          root: newPart('asm'),
        }),
      )
    })

    it('raises a change order only for a member who may raise one', async () => {
      const user = await memberWith(ENGINEER, { canCreateEco: false })
      const designId = await releasedDesign()
      const sessionId = await openSession(user, designId)

      await expectRefusal([403], sessionId, () =>
        writeAndMaterialize(user, sessionId, { root: newPart('asm') }),
      )
    })

    it.each(['a draft design', 'a released design'] as const)(
      'refuses a role without parts:update a line under a part that already exists (%s)',
      async (target) => {
        const user = await memberWith(engineerWithout('parts:update'))
        const designId = (await targetDesign(target))!
        const [assembly] = await testDb.db
          .select({ id: items.id })
          .from(items)
          .where(eq(items.designId, designId))
        const assemblyId =
          assembly?.id ?? (await createPart(designId, 'Existing assembly'))
        const sessionId = await openSession(user, designId)

        await expectRefusal([403], sessionId, () =>
          writeAndMaterialize(user, sessionId, {
            root: existingPart('asm', assemblyId, [newPart('part')]),
          }),
        )
      },
    )

    it('does not take parts:update to list an existing part under a new one', async () => {
      const user = await memberWith(engineerWithout('parts:update'))
      const designId = await createDesign(homeId)
      const partId = await createPart(designId, 'Existing part')
      const sessionId = await openSession(user, designId)

      const result = await expectMaterialized(
        await writeAndMaterialize(user, sessionId, {
          root: newPart('asm', [existingPart('part', partId)]),
        }),
      )

      expect(result.bomRelationshipsCreated).toBe(1)
    })

    /** Procedures are the engine's to draft, never the client's. */
    async function withDraftedInstruction(user: TestUser): Promise<string> {
      const sessionId = await openSession(user)
      await write(user, sessionId, { root: newPart('asm') })
      const session = await DesignSessionService.getById(sessionId)
      const artifacts: DesignArtifacts = {
        ...session!.artifacts!,
        workInstructions: { instructions: [DRAFTED_INSTRUCTION] },
      }
      await DesignSessionService.updateArtifacts(sessionId, artifacts)
      return sessionId
    }

    it('takes work_instructions:create to write a drafted procedure', async () => {
      const refused = await memberWith(
        engineerWithout('work_instructions:create'),
      )
      const refusedSession = await withDraftedInstruction(refused)
      await expectRefusal([403], refusedSession, () =>
        materialize(refused, refusedSession),
      )

      const admitted = await memberWith()
      const result = await expectMaterialized(
        await materialize(admitted, await withDraftedInstruction(admitted)),
      )
      expect(result.createdItems.map((item) => item.tempId)).toEqual([
        'asm',
        'wi:wi-1',
      ])
    })

    it("counts an API key's scope, not only its owner's role", async () => {
      const user = await memberWith()
      const { rawKey: narrow } = await ApiKeyService.create(user.id, {
        name: 'narrow',
        permissions: { ...ENGINEER, parts: ['read'] },
      })
      const { rawKey: wide } = await ApiKeyService.create(user.id, {
        name: 'wide',
        permissions: ENGINEER,
      })
      const sessionId = await openSession(user, await createDesign(homeId))
      await write(user, sessionId, { root: newPart('asm') })

      await expectRefusal([403], sessionId, () =>
        materialize({ apiKey: narrow }, sessionId),
      )
      await expectMaterialized(await materialize({ apiKey: wide }, sessionId))
    })

    it('makes a design only for an API key that covers it', async () => {
      const user = await memberWith()
      const { rawKey } = await ApiKeyService.create(user.id, {
        name: 'no new designs',
        permissions: engineerWithout('designs:create'),
      })
      const sessionId = await openSession(user)
      await write(user, sessionId, { root: newPart('asm') })

      await expectRefusal([403], sessionId, () =>
        materialize({ apiKey: rawKey }, sessionId),
      )

      // Into a design that already stands, the scope is not asked for.
      const intoExisting = await openSession(user, await createDesign(homeId))
      await write(user, intoExisting, { root: newPart('asm') })
      await expectMaterialized(
        await materialize({ apiKey: rawKey }, intoExisting),
      )
    })
  })

  // --- a key drawn narrower than its owner -----------------------------------

  describe('what an API key needs to start or steer a session', () => {
    // No role permission is asked for these: being in the program, and the
    // session being one's own, is what admits a person. A key's scope says
    // neither, so it has to be asked for itself.
    const keyOf = async (user: TestUser, permissions: Permissions) => ({
      apiKey: (
        await ApiKeyService.create(user.id, { name: 'a key', permissions })
      ).rawKey,
    })
    const sessionsOf = (user: TestUser) =>
      testDb.db
        .select({ id: designSessions.id })
        .from(designSessions)
        .where(eq(designSessions.userId, user.id))

    type Who = Parameters<typeof send>[0]
    const STEERING: Record<
      string,
      (who: Who, sessionId: string) => Promise<Response>
    > = {
      'change it': (who, id) =>
        send(who, 'PATCH', `${SESSIONS}/${id}`, { description: 'By key' }),
      'fork it': (who, id) => send(who, 'POST', `${SESSIONS}/${id}/fork`, {}),
      'derive a variant of it': (who, id) =>
        send(who, 'POST', `${SESSIONS}/${id}/variant`, {
          changeBrief: 'Twice as long',
        }),
      // Nothing is sent to a model: without a part named, the action is
      // refused as invalid, after everything that decides who may ask.
      'run the engine on it': (who, id) =>
        send(who, 'POST', `${SESSIONS}/${id}/stream`, {
          action: 'regenerate_part',
        }),
    }

    it('starts none with a key drawn to read only', async () => {
      const user = await memberWith()
      const narrow = await keyOf(user, engineerWithout('parts:create'))

      expect((await createSession(narrow)).status).toBe(403)
      expect(await sessionsOf(user)).toHaveLength(0)

      await sessionIdOf(await createSession(await keyOf(user, ENGINEER)))
      expect(await sessionsOf(user)).toHaveLength(1)
    })

    it.each(Object.keys(STEERING))(
      'does not %s with a key drawn to read only',
      async (act) => {
        const user = await memberWith()
        const sessionId = await openSession(user)
        const before = await DesignSessionService.getById(sessionId)

        const refused = await STEERING[act]!(
          await keyOf(user, engineerWithout('parts:create')),
          sessionId,
        )

        expect(refused.status).toBe(403)
        expect(await sessionsOf(user)).toHaveLength(1)
        expect(
          (await DesignSessionService.getById(sessionId))?.artifacts,
        ).toEqual(before?.artifacts)

        // The same request with a key that was given it is not refused for
        // want of a permission, whatever else it comes to.
        const admitted = await STEERING[act]!(
          await keyOf(user, ENGINEER),
          sessionId,
        )
        expect(admitted.status).not.toBe(403)
      },
    )
  })

  describe('what a materialized session generates onto its parts', () => {
    // Its files go onto the parts it made, which is an edit of those parts.
    const regenerate = (who: Parameters<typeof send>[0], sessionId: string) =>
      send(who, 'POST', `${SESSIONS}/${sessionId}/stream`, {
        action: 'regenerate_part',
      })

    async function materializedSession(user: TestUser): Promise<string> {
      const sessionId = await openSession(user, await createDesign(homeId))
      await expectMaterialized(
        await writeAndMaterialize(user, sessionId, { root: newPart('asm') }),
      )
      return sessionId
    }

    it('takes parts:update of the role', async () => {
      const without = await memberWith(engineerWithout('parts:update'))
      expect(
        (await regenerate(without, await materializedSession(without))).status,
      ).toBe(403)

      // Past the gate, the request is turned down only for naming no part.
      const engineer = await memberWith()
      expect(
        (await regenerate(engineer, await materializedSession(engineer)))
          .status,
      ).toBe(400)
    })

    it("takes parts:update of an API key's scope", async () => {
      const user = await memberWith()
      const sessionId = await materializedSession(user)
      const keyWith = async (permissions: Permissions) => ({
        apiKey: (
          await ApiKeyService.create(user.id, { name: 'a key', permissions })
        ).rawKey,
      })

      expect(
        (
          await regenerate(
            await keyWith(engineerWithout('parts:update')),
            sessionId,
          )
        ).status,
      ).toBe(403)
      expect(
        (await regenerate(await keyWith(ENGINEER), sessionId)).status,
      ).toBe(400)
    })
  })

  // --- the other way in --------------------------------------------------------

  describe('the engine and its stream', () => {
    it('writes nothing for a session whose owner may not create parts', async () => {
      const user = await memberWith(engineerWithout('parts:create'))
      const sessionId = await openSession(user)
      await write(user, sessionId, { root: newPart('asm') })
      const before = await plm()

      // The engine may offer materialization itself or leave it to the route;
      // offered, it answers to the same rule.
      const own: unknown = Reflect.get(designEngine, 'materialize')
      if (typeof own === 'function') {
        await Promise.resolve(
          Reflect.apply(own, designEngine, [sessionId]),
        ).catch(() => undefined)
      }

      expect(rowChanges(before, await plm())).toEqual([])
      await expectUnclaimed(sessionId)
    })

    it('does not materialize on the way to, or at, the last stage', async () => {
      const user = await memberWith()
      const sessionId = await openSession(user)
      await write(user, sessionId, { root: newPart('asm') })
      const before = await plm()
      const stream = (body: Record<string, unknown>) =>
        send(user, 'POST', `${SESSIONS}/${sessionId}/stream`, body)

      const resumed = await stream({ action: 'resume' })
      expect(resumed.status).toBe(400)

      await DesignSessionService.updateStage(
        sessionId,
        'work_instructions_review',
      )
      const confirmed = await stream({ action: 'confirm_work_instructions' })
      expect(confirmed.status).toBe(200)
      expect((await DesignSessionService.getById(sessionId))?.stage).toBe(
        'materialization',
      )

      expect(rowChanges(before, await plm())).toEqual([])
      await expectUnclaimed(sessionId)
    })

    it('stops for a session whose items have left its program', async () => {
      // A session of the old order has its items before its CAD, and what it
      // generates goes onto them.
      const user = await memberWith()
      const sessionId = await openSession(user)
      await write(user, sessionId, { root: newPart('asm') })
      const { designId } = await expectMaterialized(
        await materialize(user, sessionId),
      )
      await DesignSessionService.setMaterializedDesign(
        sessionId,
        designId,
        'cad_review',
      )
      const confirm = () =>
        send(user, 'POST', `${SESSIONS}/${sessionId}/stream`, {
          action: 'confirm_cad',
        })
      const stage = async () =>
        (await DesignSessionService.getById(sessionId))?.stage

      await moveDesign(designId, elsewhereId)
      expect([400, 403, 404]).toContain((await confirm()).status)
      expect(await stage()).toBe('cad_review')

      await moveDesign(designId, homeId)
      expect((await confirm()).status).toBe(200)
      expect(await stage()).not.toBe('cad_review')
    })
  })

  // --- the items a session names -------------------------------------------------

  describe('the items a session names', () => {
    /** Trees that name one item, by where it stands. */
    const PLACES: Array<[string, (id: string) => BomNodeDraft]> = [
      ['as the root', (id) => existingPart('asm', id, [newPart('part')])],
      [
        'as a part of a new assembly',
        (id) => newPart('asm', [newPart('part'), existingPart('named', id)]),
      ],
      [
        'three levels down, last of all',
        (id) =>
          newPart('asm', [
            newPart('part'),
            newPart('sub', [
              newPart('subsub', [newPart('leaf'), existingPart('named', id)]),
            ]),
          ]),
      ],
      [
        'as an assembly that gains a new part',
        (id) => newPart('asm', [existingPart('named', id, [newPart('part')])]),
      ],
      [
        'by the only id the node carries',
        (id) =>
          newPart('asm', [existingPart(id, undefined, [newPart('part')])]),
      ],
    ]

    it.each(PLACES)(
      'must be ones its user may open: %s',
      async (_place, treeNaming) => {
        const engineer = await memberWith()
        const foreignDesign = await createDesign(elsewhereId)
        const foreignChild = await createPart(foreignDesign, 'Their part')
        const foreignPart = await createPart(foreignDesign, 'Their assembly', [
          foreignChild,
        ])
        const sessionId = await openSession(engineer)

        await expectRefusal([400, 403, 404], sessionId, () =>
          writeAndMaterialize(engineer, sessionId, {
            root: treeNaming(foreignPart),
            requirements: [requirementDraft('req')],
          }),
        )
      },
    )

    it.each(['a draft design', 'a released design'] as const)(
      'must be ones its user may open, on %s too',
      async (target) => {
        const engineer = await memberWith()
        const designId =
          target === 'a draft design'
            ? await createDesign(homeId)
            : await releasedDesign()
        const foreignPart = await createPart(
          await createDesign(elsewhereId),
          'Their part',
        )
        const sessionId = await openSession(engineer, designId)

        await expectRefusal([400, 403, 404], sessionId, () =>
          writeAndMaterialize(engineer, sessionId, {
            root: newPart('asm', [existingPart('named', foreignPart)]),
          }),
        )
      },
    )

    it('must be ones its user may open, everything beneath them included', async () => {
      // The part named is the user's to open. Copying it into the session's
      // design brings its whole structure, and that reaches a part that is not.
      const engineer = await memberWith()
      const foreignPart = await createPart(
        await createDesign(elsewhereId),
        'Their part',
      )
      const sourceDesign = await createDesign(homeId)
      const middle = await createPart(sourceDesign, 'Middle', [foreignPart])
      const openable = await createPart(sourceDesign, 'Openable', [middle])
      const sessionId = await openSession(engineer)

      await expectRefusal([400, 403, 404], sessionId, () =>
        writeAndMaterialize(engineer, sessionId, {
          root: newPart('asm', [existingPart('named', openable)]),
        }),
      )
    })

    it('must exist', async () => {
      const engineer = await memberWith()
      const sessionId = await openSession(engineer)

      await expectRefusal([400, 403, 404], sessionId, () =>
        writeAndMaterialize(engineer, sessionId, {
          root: newPart('asm', [
            newPart('part'),
            existingPart('named', randomUUID()),
          ]),
        }),
      )
    })

    it('gain no part while somebody else has them checked out', async () => {
      const engineer = await memberWith()
      const colleague = await memberWith()
      const designId = await createDesign(homeId)
      const assembly = await createPart(designId, 'Held assembly')
      const { masterId } = (await ItemService.findById(assembly))!
      await CheckoutService.checkout(
        {
          itemMasterId: masterId,
          branchId: (await BranchService.getMainBranch(designId))!.id,
        },
        colleague.id,
      )
      const sessionId = await openSession(engineer, designId)

      await expectRefusal([403, 409, 423], sessionId, () =>
        writeAndMaterialize(engineer, sessionId, {
          root: existingPart('named', assembly, [newPart('part')]),
        }),
      )
    })

    it('gain no part once they are retired', async () => {
      const engineer = await memberWith()
      const designId = await createDesign(homeId)
      const assembly = await createPart(designId, 'Retired assembly')
      await setReleased(await createPart(designId, 'Released'))
      await testDb.db
        .update(items)
        .set({ state: 'Obsolete', revision: 'A' })
        .where(eq(items.id, assembly))
      const sessionId = await openSession(engineer, designId)

      await expectRefusal([400, 403, 409], sessionId, () =>
        writeAndMaterialize(engineer, sessionId, {
          root: existingPart('named', assembly, [newPart('part')]),
        }),
      )
    })

    it.each([
      ['another design', 'Engineering'],
      ['a library', 'Library'],
    ] as const)(
      'gain no part where they belong to %s, and the drawn part is not left out unsaid',
      async (_owner, designType) => {
        const engineer = await memberWith()
        const assembly = await createPart(
          await createDesign(homeId, designType),
          'Shared assembly',
        )
        const sessionId = await openSession(
          engineer,
          await createDesign(homeId),
        )

        await expectRefusal([400, 403, 409], sessionId, () =>
          writeAndMaterialize(engineer, sessionId, {
            root: newPart('asm', [
              existingPart('named', assembly, [newPart('part')]),
            ]),
          }),
        )
      },
    )

    it("may be parts of the program's other designs and of its libraries", async () => {
      const engineer = await memberWith()
      const otherDesign = await createDesign(homeId)
      const child = await createPart(otherDesign, 'Shared child')
      const shared = await createPart(otherDesign, 'Shared assembly', [child])
      const libraryPart = await createPart(
        await createDesign(homeId, 'Library'),
        'Library screw',
      )
      const sessionId = await openSession(engineer)

      const result = await expectMaterialized(
        await writeAndMaterialize(engineer, sessionId, {
          root: newPart('asm', [
            existingPart('shared', shared),
            existingPart('screw', libraryPart),
          ]),
        }),
      )

      // The library's part is listed as it is; the other design's arrives as
      // a usage of it, structure and all.
      const root = result.createdItems.find((item) => item.tempId === 'asm')!
      const lines = await testDb.db
        .select({ targetId: items.id, usageOf: items.usageOf })
        .from(itemRelationships)
        .innerJoin(items, eq(items.id, itemRelationships.targetId))
        .where(eq(itemRelationships.sourceId, root.itemId))
      expect(lines).toHaveLength(2)
      expect(lines).toContainEqual({ targetId: libraryPart, usageOf: null })
      const usage = lines.find((line) => line.usageOf === shared)
      expect(usage).toBeDefined()
      const beneath = await testDb.db
        .select({ usageOf: items.usageOf, designId: items.designId })
        .from(itemRelationships)
        .innerJoin(items, eq(items.id, itemRelationships.targetId))
        .where(eq(itemRelationships.sourceId, usage!.targetId))
      expect(beneath).toEqual([{ usageOf: child, designId: result.designId }])
    })
  })

  // --- a variant -------------------------------------------------------------------

  describe('a variant', () => {
    /** Another member's variant of a session that materialized two parts. */
    async function variantOfFinished() {
      const engineer = await memberWith()
      const sourceId = await openSession(engineer)
      const source = await expectMaterialized(
        await writeAndMaterialize(engineer, sourceId, {
          root: newPart('asm', [newPart('part')]),
        }),
      )
      const colleague = await memberWith()
      const variantId = await sessionIdOf(
        await send(colleague, 'POST', `${SESSIONS}/${sourceId}/variant`, {
          changeBrief: 'Make it longer',
        }),
      )
      // The change reaches the assembly, and leaves the part it lists alone.
      const variant = await DesignSessionService.getById(variantId)
      const { rootAssembly } = variant!.artifacts!.bom!
      return {
        source,
        colleague,
        variantId,
        written: { root: { ...rootAssembly, name: 'Longer assembly' } },
      }
    }

    it('starts in its own right and shares the parts it leaves alone', async () => {
      const { source, colleague, variantId, written } =
        await variantOfFinished()
      expect(
        (await DesignSessionService.getById(variantId))?.designId,
      ).toBeNull()

      const result = await expectMaterialized(
        await writeAndMaterialize(colleague, variantId, written),
      )

      expect(result.designId).not.toBe(source.designId)
      expect(result.createdItems.map((item) => item.tempId)).toEqual(['asm'])
    })

    it('does not share parts its user may no longer open', async () => {
      const { source, colleague, variantId, written } =
        await variantOfFinished()
      await testDb.db
        .update(designs)
        .set({ programId: elsewhereId })
        .where(eq(designs.id, source.designId))

      await expectRefusal([400, 403, 404], variantId, () =>
        writeAndMaterialize(colleague, variantId, written),
      )
    })
  })

  // --- every route that takes an id --------------------------------------------------

  describe('every route that takes an id', () => {
    interface Route {
      method: string
      path: string
    }

    /**
     * Hono publishes its registered routes. Not a contractual API, so the
     * access is pinned here: a Hono upgrade that changes the shape breaks one
     * function.
     */
    function registeredRoutes(router: Hono, mount: string): Array<Route> {
      const { routes } = router as unknown as { routes: Array<Route> }
      const seen = new Map<string, Route>()
      for (const { method, path } of routes) {
        // Middleware registers itself as ALL; only real handlers are endpoints.
        if (method === 'ALL') continue
        seen.set(`${method} ${path}`, { method, path: `${mount}${path}` })
      }
      return [...seen.values()]
    }

    /** Bodies that pass validation, so that the gate is what answers. */
    const BODIES: Record<string, unknown> = {
      'PATCH /api/v1/design-engine/sessions/:id': { description: 'Renamed' },
      'POST /api/v1/design-engine/sessions/:id/fork': {},
      'POST /api/v1/design-engine/sessions/:id/variant': {
        changeBrief: 'Make it longer',
      },
      'POST /api/v1/design-engine/sessions/:id/stream': { action: 'resume' },
      'POST /api/v1/parts/:id/generate-cad': {
        method: 'parametric',
        template: 'plate',
        parameters: { width: 10 },
      },
      'POST /api/v1/parts/:id/generate-cad/convert': {
        vaultFileId: randomUUID(),
      },
    }

    let owner: TestUser
    let outsider: TestUser
    let targets: Array<{ label: string; method: string; url: string }>

    beforeEach(async () => {
      // Every verb on every resource except programs:manage, the cross-program
      // authority. A role can therefore never be why either is refused.
      const everything = Object.fromEntries(
        RESOURCE_TYPES.map((resource) => [
          resource,
          resource === 'programs'
            ? ['read']
            : ['create', 'read', 'update', 'delete', 'manage'],
        ]),
      )
      owner = await memberWith(everything)
      outsider = await userWith(everything)

      const sessionId = await openSession(owner)
      await write(owner, sessionId, { root: newPart('asm') })
      const session = await DesignSessionService.getById(sessionId)
      const snapshot = await DesignSnapshotService.create(
        sessionId,
        'bom_review',
        session!.artifacts!,
        0,
      )
      const file = takeFirst(
        await testDb.db
          .insert(designSessionFiles)
          .values({
            sessionId,
            kind: 'schematic',
            fileName: 'board.txt',
            mimeType: 'text/plain',
            fileSize: 4,
            fileHash: '0'.repeat(64),
            storagePath: `design-engine-test/${suffix}/board.txt`,
          })
          .returning(),
      )
      const partId = await createPart(await createDesign(homeId), 'CAD part')

      const ids: Record<string, string> = {
        ':snapshotId': snapshot.id,
        ':fileId': file.id,
      }
      targets = [
        ...registeredRoutes(designEngineRoutes, '/api/v1/design-engine').map(
          (route) => ({ ...route, id: sessionId }),
        ),
        ...registeredRoutes(partsCadRoutes, '/api/v1/parts').map((route) => ({
          ...route,
          id: partId,
        })),
      ]
        .filter(({ path }) => path.includes(':id'))
        .map(({ method, path, id }) => ({
          label: `${method} ${path}`,
          method,
          url: path
            .replace(/:id\b/, id)
            .replace(/:[A-Za-z]+/g, (param) => ids[param] ?? randomUUID()),
        }))
        // Materializing ends the session, so it goes last.
        .sort(
          (a, b) =>
            Number(
              a.label.startsWith('POST') && a.url.includes('materialize'),
            ) -
            Number(b.label.startsWith('POST') && b.url.includes('materialize')),
        )
    })

    it('is enumerated', () => {
      // A guard on the guard: if the Hono property ever stops yielding routes,
      // both legs below would pass vacuously against an empty list.
      expect(targets.length).toBeGreaterThan(12)
    })

    it('refuses a caller outside the program', async () => {
      const before = await plm()
      const answered: Record<string, number> = {}
      for (const { label, method, url } of targets) {
        const response = await send(
          outsider,
          method,
          url,
          method === 'GET' ? undefined : (BODIES[label] ?? {}),
        )
        if (response.status !== 403) answered[label] = response.status
      }

      expect(answered).toEqual({})
      expect(rowChanges(before, await plm())).toEqual([])
    })

    it('does not refuse a member', async () => {
      const refused: Record<string, number> = {}
      for (const { label, method, url } of targets) {
        const response = await send(
          owner,
          method,
          url,
          method === 'GET' ? undefined : (BODIES[label] ?? {}),
        )
        if ([401, 403].includes(response.status)) {
          refused[label] = response.status
        }
      }

      expect(refused).toEqual({})
    })

    it('lets another member read a session, and only its owner write it', async () => {
      const colleague = await memberWith()
      const writes = new Set([
        'PATCH /api/v1/design-engine/sessions/:id',
        'POST /api/v1/design-engine/sessions/:id/materialize',
        'POST /api/v1/design-engine/sessions/:id/stream',
      ])
      const before = await plm()
      const answers: Record<string, boolean> = {}
      for (const { label, method, url } of targets) {
        if (!label.includes('/design-engine/')) continue
        const response = await send(
          colleague,
          method,
          url,
          method === 'GET' ? undefined : (BODIES[label] ?? {}),
        )
        answers[label] = response.status !== 403
      }

      expect(answers).toEqual(
        Object.fromEntries(
          Object.keys(answers).map((label) => [label, !writes.has(label)]),
        ),
      )
      expect(rowChanges(before, await plm())).toEqual([])
    })

    it('refuses a program named in a query or a body to a caller outside it', async () => {
      const list = `${SESSIONS}?programId=${homeId}`

      expect((await send(outsider, 'GET', list)).status).toBe(403)
      expect((await createSession(outsider)).status).toBe(403)

      expect((await send(owner, 'GET', list)).status).toBe(200)
      expect((await createSession(owner)).status).toBe(201)
    })

    it('refuses a file named in a body to a caller who may not open it', async () => {
      const partId = await createPart(await createDesign(homeId), 'Own part')
      const foreignDesign = await createDesign(elsewhereId)
      const foreignPart = await createPart(foreignDesign, 'Their part')
      const fileOn = async (itemId: string) =>
        takeFirst(
          await testDb.db
            .insert(vaultFiles)
            .values({
              itemId,
              fileName: 'model.step',
              originalFileName: 'model.step',
              fileSize: 4,
              mimeType: 'application/step',
              storagePath: `design-engine-test/${randomUUID()}/model.step`,
              fileHash: '0'.repeat(64),
              fileCategory: 'cad_model',
              uploadedBy: founder.id,
            })
            .returning(),
        ).id
      const convert = (vaultFileId: string) =>
        send(owner, 'POST', `/api/v1/parts/${partId}/generate-cad/convert`, {
          vaultFileId,
        })
      const queued = () =>
        testDb.db
          .select({ id: jobs.id })
          .from(jobs)
          .where(eq(jobs.createdBy, owner.id))

      const refused = await convert(await fileOn(foreignPart))
      expect(await queued()).toEqual([])
      expect([400, 403, 404]).toContain(refused.status)

      const admitted = await convert(await fileOn(partId))
      expect(admitted.status).toBe(201)
      expect(await queued()).toHaveLength(1)
    })
  })
})
