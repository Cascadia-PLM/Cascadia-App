// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Cascadia PLM LLC

/**
 * Design-scoped change-order workflow policies — data-integrity gate.
 *
 * The map table replaced five nullable columns so a change type can be added
 * without a v1 API removal, and it must behave as one map: a create writes the
 * supplied entries, an update replaces the whole map (the "Use default" choice
 * is the absence of a row), and only an existing, active Driving workflow can
 * be pointed at. The FK is RESTRICT, so a workflow still named by a design
 * cannot be deleted out from under it.
 *
 * Run: npx vitest run cascadia-api/src/services/DesignService.workflow-policies.test.ts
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
import { eq } from 'drizzle-orm'
import { LIFECYCLE_IDS } from '@cascadia/commons/items/lifecycle-ids'
import type { TestUser } from '@/__tests__/fixtures/users'
import type { DesignWorkflowPolicies } from '@cascadia/commons/types/design'
import { TestDatabase } from '@/__tests__/helpers/db'
import { insertTestUser } from '@/__tests__/fixtures/users'
import {
  designWorkflowPolicies,
  designs,
  lifecycleDefinitions,
} from '@/db/schema'
import { takeFirst } from '@/db/take-first'
import { asPostgresError } from '@/errors/pg'
import { ConflictError, ValidationError } from '@/errors'
import { LifecycleDefinitionService } from '@/lifecycles/LifecycleDefinitionService'
import { DesignService } from '@/services/DesignService'

// ON DELETE RESTRICT raises restrict_violation (23001), not foreign_key_violation.
const RESTRICT_VIOLATION = '23001'

describe('DesignService workflow policies', () => {
  const testDb = new TestDatabase()
  let user: TestUser
  let unique: string
  let standardWorkflowId: string
  let flexibleWorkflowId: string
  let inactiveWorkflowId: string
  let freeWorkflowId: string
  let seededDefinition: Record<string, unknown>
  let counter = 0

  beforeAll(async () => {
    await testDb.setup()
  })

  afterAll(async () => {
    await testDb.teardown()
  })

  beforeEach(async () => {
    await testDb.beginTransaction()
    user = await insertTestUser(testDb.db)
    unique = `${Date.now()}-${Math.random().toString(36).slice(2, 6).toUpperCase()}`
    standardWorkflowId = LIFECYCLE_IDS.changeOrder
    flexibleWorkflowId = LIFECYCLE_IDS.flexibleChangeOrder

    // The shipped Driving definitions exist from the global setup. The two
    // rows under test are copies whose only difference is the property being
    // rejected, so a failure cannot be blamed on a malformed definition.
    const seeded = takeFirst(
      await testDb.db
        .select({ definition: lifecycleDefinitions.definition })
        .from(lifecycleDefinitions)
        .where(eq(lifecycleDefinitions.id, standardWorkflowId)),
    )
    seededDefinition = seeded.definition as Record<string, unknown>
    inactiveWorkflowId = randomUUID()
    freeWorkflowId = randomUUID()
    await testDb.db.insert(lifecycleDefinitions).values([
      {
        id: inactiveWorkflowId,
        name: `Policy Test Inactive ${unique}`,
        version: 1,
        workflowType: 'strict',
        definition: seeded.definition,
        isActive: false,
        lifecycleType: 'Driving',
      },
      {
        id: freeWorkflowId,
        name: `Policy Test Free ${unique}`,
        version: 1,
        workflowType: 'strict',
        definition: seeded.definition,
        isActive: true,
        lifecycleType: 'Free',
      },
    ])
  })

  afterEach(async () => {
    await testDb.rollback()
  })

  function designCode(): string {
    counter += 1
    return `POL-${unique}-${counter}`
  }

  async function createDesign(workflowPolicies?: DesignWorkflowPolicies) {
    return DesignService.create(
      {
        name: `Policy Design ${counter}`,
        code: designCode(),
        designType: 'Engineering',
        ...(workflowPolicies && { workflowPolicies }),
      },
      user.id,
    )
  }

  it('writes the supplied map on create and serves it back on read', async () => {
    const design = await createDesign({
      ECO: standardWorkflowId,
      ECN: flexibleWorkflowId,
    })

    const rows = await testDb.db
      .select({
        changeType: designWorkflowPolicies.changeType,
        workflowDefinitionId: designWorkflowPolicies.workflowDefinitionId,
      })
      .from(designWorkflowPolicies)
      .where(eq(designWorkflowPolicies.designId, design.id))
    expect(rows).toHaveLength(2)

    const loaded = await DesignService.getById(design.id)
    expect(loaded?.workflowPolicies).toMatchObject({
      ECO: standardWorkflowId,
      ECN: flexibleWorkflowId,
    })
  })

  it('replaces the whole map on update: an omitted type falls back to default', async () => {
    const design = await createDesign({
      ECO: standardWorkflowId,
      ECN: flexibleWorkflowId,
    })

    const updated = await DesignService.update(
      design.id,
      { workflowPolicies: { ECN: standardWorkflowId } },
      user.id,
    )
    expect(updated.workflowPolicies).toMatchObject({
      ECO: null,
      ECN: standardWorkflowId,
      MCO: null,
      Deviation: null,
      XCO: null,
    })

    const rows = await testDb.db
      .select({ changeType: designWorkflowPolicies.changeType })
      .from(designWorkflowPolicies)
      .where(eq(designWorkflowPolicies.designId, design.id))
    expect(rows).toHaveLength(1)
  })

  it('keeps the map when an update does not mention it', async () => {
    const design = await createDesign({ XCO: flexibleWorkflowId })

    const updated = await DesignService.update(
      design.id,
      { description: 'Plain edit' },
      user.id,
    )
    expect(updated.workflowPolicies).toMatchObject({
      XCO: flexibleWorkflowId,
    })
    expect((await DesignService.getById(design.id))?.description).toBe(
      'Plain edit',
    )
  })

  it('rejects an inactive, non-Driving or unknown workflow', async () => {
    const cases: Array<[string, string]> = [
      [inactiveWorkflowId, 'is not active'],
      [freeWorkflowId, 'is not a change-order workflow'],
      [randomUUID(), 'not found'],
    ]
    for (const [workflowId, message] of cases) {
      const attempt = createDesign({ ECO: workflowId }).catch(
        (error: unknown) => error,
      )
      const error = await attempt
      expect(error).toBeInstanceOf(ValidationError)
      expect((error as Error).message).toContain(message)
    }
  })

  it('lets an unchanged entry through after its workflow is deactivated', async () => {
    const id = randomUUID()
    await testDb.db.insert(lifecycleDefinitions).values({
      id,
      name: `Policy Test Retired ${unique}`,
      version: 1,
      workflowType: 'strict',
      definition: seededDefinition,
      isActive: true,
      lifecycleType: 'Driving',
    })
    const design = await createDesign({ ECO: id })
    await testDb.db
      .update(lifecycleDefinitions)
      .set({ isActive: false })
      .where(eq(lifecycleDefinitions.id, id))

    // The detail form sends the whole map with every edit
    const updated = await DesignService.update(
      design.id,
      { description: 'Plain edit', workflowPolicies: { ECO: id, ECN: null } },
      user.id,
    )
    expect(updated.description).toBe('Plain edit')
    expect(updated.workflowPolicies.ECO).toBe(id)

    // Choosing it anew is still refused
    await expect(
      DesignService.update(
        design.id,
        { workflowPolicies: { ECO: id, ECN: id } },
        user.id,
      ),
    ).rejects.toThrow('is not active')
  })

  it('refuses to delete a workflow a design still points at', async () => {
    // Its own row: the shared shipped definitions are referenced by workflow
    // instances this suite did not create, and that FK would fire first.
    const ownWorkflowId = randomUUID()
    await testDb.db.insert(lifecycleDefinitions).values({
      id: ownWorkflowId,
      name: `Policy Test Owned ${unique}`,
      version: 1,
      workflowType: 'strict',
      definition: seededDefinition,
      isActive: true,
      lifecycleType: 'Driving',
    })
    await createDesign({ ECO: ownWorkflowId })

    // The service says why; the foreign key is what guarantees it
    const refusal = await LifecycleDefinitionService.delete(
      ownWorkflowId,
    ).catch((error: unknown) => error)
    expect(refusal).toBeInstanceOf(ConflictError)
    expect((refusal as Error).message).toContain('on 1 design(s)')

    let caught: unknown
    try {
      await testDb.db
        .delete(lifecycleDefinitions)
        .where(eq(lifecycleDefinitions.id, ownWorkflowId))
    } catch (error) {
      caught = error
    }
    expect(asPostgresError(caught)?.code).toBe(RESTRICT_VIOLATION)
  })

  it('cascades the policy rows away with the design', async () => {
    const design = await createDesign({ ECO: standardWorkflowId })
    await testDb.db.delete(designs).where(eq(designs.id, design.id))

    const rows = await testDb.db
      .select({ designId: designWorkflowPolicies.designId })
      .from(designWorkflowPolicies)
      .where(eq(designWorkflowPolicies.designId, design.id))
    expect(rows).toHaveLength(0)
  })
})
