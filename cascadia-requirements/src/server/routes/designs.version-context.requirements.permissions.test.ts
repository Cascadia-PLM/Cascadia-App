// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Cascadia PLM LLC

/**
 * Reading a design's traceability matrix at a version context — security gate
 *
 * The module-side half of core's `designs.version-context.permissions.test.ts`,
 * for the reads of this kind the module adds: `GET /designs/:id/rtm`, which
 * takes `branch`, `tag` or `commit`, and `GET /test-plans/:id/test-cases`,
 * which takes a `branch` of the plan's design. A branch's rows, a commit's
 * ancestry and a tag's commit each belong to one design, so a read that
 * charged the caller against the design and then resolved the context without
 * asking whose it was served another design's requirements as this design's.
 *
 * The invariants are core's:
 *
 *  - a version context a design read names must be one of that design's own
 *  - another design's is answered exactly as one that does not exist, and the
 *    refusal carries nothing the context holds
 *  - the rule is ownership, not reach: a caller who can read both designs is
 *    refused too
 *  - a context of the design itself still resolves
 *
 * Run: npx vitest run cascadia-requirements/src/server/routes/designs.version-context.requirements.permissions.test.ts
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
import designRequirementsRoutes from './design-requirements'
import testPlanRoutes from './test-plans'
import type { BaseItem } from '@cascadia/commons/items/types/base'
import type { TestUser } from '@/__tests__/fixtures/users'
import { TestDatabase } from '@/__tests__/helpers/db'
import { insertTestUserWithRole } from '@/__tests__/fixtures/users'
import { seedStandardPartLifecycle } from '@/__tests__/fixtures/lifecycles'
import { ItemService } from '@/items/services/ItemService'
import { ItemTypeRegistry } from '@/items/registry'
import { BranchService } from '@/services/BranchService'
import { DesignService } from '@/services/DesignService'
import { ProgramService } from '@/services/ProgramService'
import { SessionManager } from '@/auth/session'
import { permissionService } from '@/auth/permission-service'
import { tags } from '@/db/schema'
import { takeFirst } from '@/db/take-first'

// Import to register item types
import '@/items/registerItemTypes.server'

type ContextKind = 'branch' | 'tag' | 'commit'

/**
 * A design's workspace branch, holding a draft part created in a commit on
 * that branch, and a tag naming that commit. The draft is on neither design's
 * main, so a read that shows it resolved one of these contexts.
 */
interface DraftContexts {
  ids: Record<ContextKind, string>
  draft: { itemNumber: string; name: string }
  /** A requirement drafted on the same branch, for the reads that list only requirements. */
  requirement: { itemNumber: string; name: string }
  branchName: string
  tagName: string
}

describe('reading a design’s traceability matrix at a version context', () => {
  const testDb = new TestDatabase()
  const app = new Hono()
    .route('/api/v1/designs', designRequirementsRoutes)
    .route('/api/v1/test-plans', testPlanRoutes)

  let progAdmin: TestUser // created both programs, so a member of each
  let engineer: TestUser // a member of the home program only

  let homeDesignId: string
  let foreignDesignId: string
  let foreignDesignCode: string

  let home: DraftContexts
  let foreign: DraftContexts

  const cookies = new Map<string, string>()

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

    progAdmin = (await insertTestUserWithRole(testDb.db, 'User')).user
    engineer = (await insertTestUserWithRole(testDb.db, 'User')).user

    const unique = `${Date.now()}-${Math.random().toString(36).slice(2, 6).toUpperCase()}`

    const homeProgram = await ProgramService.create(
      { name: 'Home Program', code: `VCH-${unique}` },
      progAdmin.id,
    )
    const foreignProgram = await ProgramService.create(
      { name: 'Foreign Program', code: `VCF-${unique}` },
      progAdmin.id,
    )
    await ProgramService.addMember(
      homeProgram.id,
      engineer.id,
      'engineer',
      progAdmin.id,
    )

    homeDesignId = (
      await DesignService.create(
        {
          programId: homeProgram.id,
          name: 'Home Design',
          code: `VCHOME-${unique}`,
          designType: 'Engineering',
        },
        progAdmin.id,
      )
    ).id
    foreignDesignCode = `VCFGN-${unique}`
    foreignDesignId = (
      await DesignService.create(
        {
          programId: foreignProgram.id,
          name: 'Foreign Design',
          code: foreignDesignCode,
          designType: 'Engineering',
        },
        progAdmin.id,
      )
    ).id

    home = await draftInContexts(homeDesignId, `VCHOME-${unique}`)
    foreign = await draftInContexts(foreignDesignId, `VCFGN-${unique}`)

    cookies.clear()
    for (const u of [progAdmin, engineer]) {
      const { sessionToken } = await SessionManager.createSession(u.id)
      cookies.set(u.id, `session=${sessionToken}`)
    }
  })

  afterEach(async () => {
    await testDb.rollback()
  })

  async function draftInContexts(
    designId: string,
    label: string,
  ): Promise<DraftContexts> {
    const branch = await BranchService.createWorkspaceBranch(
      designId,
      progAdmin.id,
      label,
    )
    // Drafted first, so the commit the tag names holds both.
    const requirement = {
      itemNumber: `${label}-DRAFT-REQ`,
      name: `${label} Draft Requirement`,
    }
    await ItemService.createOnBranch(
      'Requirement',
      { ...requirement, designId } as never,
      branch.id,
      'Drafted a requirement on workspace',
      progAdmin.id,
    )
    const draft = { itemNumber: `${label}-DRAFT`, name: `${label} Draft Part` }
    const { commit } = await ItemService.createOnBranch(
      'Part',
      { ...draft, designId, partType: 'Manufacture' } as never,
      branch.id,
      'Drafted on workspace',
      progAdmin.id,
    )
    // Written directly: `DesignService.createTag` always tags main's head, and
    // this tag has to name the commit holding the draft.
    const tagName = `${label}-TAG`
    const tag = takeFirst(
      await testDb.db
        .insert(tags)
        .values({
          designId,
          name: tagName,
          commitId: commit.id,
          createdBy: progAdmin.id,
        })
        .returning(),
    )
    return {
      ids: { branch: branch.id, tag: tag.id, commit: commit.id },
      draft,
      requirement,
      branchName: branch.name,
      tagName,
    }
  }

  async function read(user: TestUser, path: string) {
    const res = await app.request(path, {
      headers: { Cookie: cookies.get(user.id)! },
    })
    const text = await res.text()
    const body = JSON.parse(text) as { error?: { code?: string } }
    return { status: res.status, text, code: body.error?.code }
  }

  const reads: Array<{
    label: string
    kinds: Array<ContextKind>
    path: (designId: string, kind: ContextKind, id: string) => string
  }> = [
    {
      label: 'GET /designs/:id/rtm',
      kinds: ['branch', 'tag', 'commit'],
      path: (designId, kind, id) =>
        `/api/v1/designs/${designId}/rtm?${kind}=${id}`,
    },
  ]

  for (const route of reads) {
    describe(route.label, () => {
      for (const kind of route.kinds) {
        it(`refuses another design’s ${kind} as one that does not exist, and serves nothing of it`, async () => {
          const refused = await read(
            engineer,
            route.path(homeDesignId, kind, foreign.ids[kind]),
          )
          expect(refused.status).toBe(404)
          for (const echo of [
            foreign.draft.itemNumber,
            foreign.draft.name,
            foreign.requirement.itemNumber,
            foreign.requirement.name,
            foreign.branchName,
            foreign.tagName,
            foreignDesignCode,
          ]) {
            expect(refused.text).not.toContain(echo)
          }

          const missing = await read(
            engineer,
            route.path(homeDesignId, kind, randomUUID()),
          )
          expect(missing.status).toBe(refused.status)
          expect(missing.code).toBe(refused.code)
        })

        it(`refuses another design’s ${kind} to a caller who can read both designs`, async () => {
          const refused = await read(
            progAdmin,
            route.path(homeDesignId, kind, foreign.ids[kind]),
          )
          expect(refused.status).toBe(404)
          expect(refused.text).not.toContain(foreign.draft.itemNumber)
          expect(refused.text).not.toContain(foreign.requirement.itemNumber)
        })

        // The over-refusal guard. A gate that refused every context would
        // satisfy both tests above and break the version picker, so what a
        // design's own context shows is pinned as hard as what another's may
        // not.
        it(`still reads the design at a ${kind} of its own`, async () => {
          const own = await read(
            engineer,
            route.path(homeDesignId, kind, home.ids[kind]),
          )
          expect(own.status).toBe(200)
          expect(own.text).toContain(home.requirement.itemNumber)
        })
      }
    })
  }

  it('reads a test plan at a branch of its own design and at no other', async () => {
    const number = randomUUID()
    const plan = await ItemService.create<BaseItem>(
      'TestPlan',
      {
        itemType: 'TestPlan',
        itemNumber: `TP-${number}`,
        name: 'Plan',
        designId: homeDesignId,
        revision: '-',
      },
      progAdmin.id,
    )
    const testCase: BaseItem & { testPlanId?: string } = {
      itemType: 'TestCase',
      itemNumber: `TC-${number}`,
      name: 'Drafted on the branch',
      designId: homeDesignId,
      revision: '-',
      testPlanId: plan.id,
    }
    await ItemService.createOnBranch(
      'TestCase',
      testCase,
      home.ids.branch,
      'Drafted a test case on workspace',
      progAdmin.id,
    )
    const path = `/api/v1/test-plans/${plan.id}/test-cases`

    const own = await read(engineer, `${path}?branch=${home.ids.branch}`)
    expect(own.status).toBe(200)
    expect(own.text).toContain(testCase.itemNumber)

    for (const user of [engineer, progAdmin]) {
      const refused = await read(user, `${path}?branch=${foreign.ids.branch}`)
      const missing = await read(user, `${path}?branch=${randomUUID()}`)
      expect(refused.status).toBe(404)
      expect(missing.status).toBe(refused.status)
      expect(missing.code).toBe(refused.code)
    }

    const onMain = await read(engineer, path)
    expect(onMain.status).toBe(200)
    expect(onMain.text).not.toContain(testCase.itemNumber)
  })

  // Guards the fixture rather than the route. The refusals prove nothing
  // unless the foreign design is out of the engineer's reach and each of its
  // contexts really holds the drafted requirement, and the own-context reads
  // prove nothing if it were on main, where no context is needed to see it.
  it('uses a foreign design out of the engineer’s reach, with the requirement in each context and not on main', async () => {
    expect(
      (await read(engineer, `/api/v1/designs/${foreignDesignId}/rtm`)).status,
    ).toBe(403)

    for (const kind of ['branch', 'tag', 'commit'] as const) {
      const atContext = await read(
        progAdmin,
        `/api/v1/designs/${foreignDesignId}/rtm?${kind}=${foreign.ids[kind]}`,
      )
      expect(atContext.status, kind).toBe(200)
      expect(atContext.text, kind).toContain(foreign.requirement.itemNumber)
    }

    const onMain = await read(engineer, `/api/v1/designs/${homeDesignId}/rtm`)
    expect(onMain.status).toBe(200)
    expect(onMain.text).not.toContain(home.requirement.itemNumber)
  })
})
